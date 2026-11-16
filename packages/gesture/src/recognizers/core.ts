/**
 * The shared recognizer state machine (G-3) behind every public recognizer.
 * Each recognizer's criteria live in a subclass; this class owns the press,
 * the centroid and its re-anchoring (G-2.5), the velocity history (G-6.1),
 * handler dispatch with one terminal per press (G-3.2), arbitration requests
 * (G-5) and the attach lifecycle (G-3.5).
 */
import { type ArenaMember, GestureArena } from '../arena/arena'
import { Dispatch } from '../dispatch'
import { relationCycle } from '../errors'
import {
    type PointerSample,
    recordSample,
    sampleVelocity,
    shiftSamples,
    VELOCITY_FALLBACK_MS,
} from '../kinematics/velocity'
import { type LeaseMember, TouchActionLease } from '../lease/lease'
import type { TouchActionNeed } from '../lease/touch_action'
import type { PointerEnd, TrackedPointer } from '../tracker/pointer'
import type {
    CancelReason,
    FailReason,
    GestureEvent,
    Point,
    PointerKind,
    Velocity,
} from '../types'
import type { RecognizerOptions } from './options'

/** A recognizer's state (G-3.1). */
export type RecognizerState =
    | 'possible'
    | 'began'
    | 'changed'
    | 'ended'
    | 'cancelled'
    | 'failed'
    | 'recognized'

const ZERO: Point = Object.freeze({ x: 0, y: 0 })

interface PointerState {
    readonly pointer: TrackedPointer
    x: number
    y: number
}

/** Public recognizer → its core (relations are declared with public instances). */
const cores = new WeakMap<
    object,
    RecognizerCore<GestureEvent, RecognizerOptions<GestureEvent>>
>()

export function registerCore(
    shell: object,
    core: RecognizerCore<GestureEvent, RecognizerOptions<GestureEvent>>
): void {
    cores.set(shell, core)
}

function coreOf(
    shell: object
): RecognizerCore<GestureEvent, RecognizerOptions<GestureEvent>> | undefined {
    return cores.get(shell)
}

function failReasonOf(end: PointerEnd): FailReason {
    return end === 'lost-capture' || end === 'up' ? 'browser' : end
}

function cancelReasonOf(end: PointerEnd): CancelReason {
    return end === 'up' ? 'browser' : end
}

export abstract class RecognizerCore<
    E extends GestureEvent,
    O extends RecognizerOptions<E>,
> implements ArenaMember, LeaseMember
{
    state: RecognizerState = 'possible'
    element: Element | null = null
    protected options: O
    protected arena: GestureArena | null = null
    private lease: TouchActionLease | null = null
    private detachScheduled = false

    protected readonly pointers = new Map<number, PointerState>()
    protected kind: PointerKind = 'mouse'
    protected target: Element | null = null
    protected press: Point = ZERO
    protected startTranslation: Point = ZERO
    protected lastTime = 0
    /** The newest recorded centroid: an event built after the last pointer left reports it. */
    private lastPoint: Point = ZERO
    private readonly history: PointerSample[] = []
    /** `onPress` already ran in this sequence (or series). */
    protected pressed = false
    /** A terminal was reached; the recognizer waits for its pointers to end. */
    protected settled = false
    /** A request is held by the arena (G-5.3). */
    private holding = false
    /** Inside one event's samples. */
    private sampling = false
    /** The criteria were met by a sample of the current event. */
    private criteriaMet = false

    constructor(options: O) {
        this.options = this.validate(options)
    }

    // Subclass contract ------------------------------------------------------

    /** Validates and fills defaults; throws `ANI_GESTURE_INVALID_OPTIONS`. */
    protected abstract validate(options: O): O
    /** Whether a further pointer joins (a pointer budget). */
    protected abstract accepts(pointer: TrackedPointer): boolean
    /** Per sample while `possible`: the criteria (may call `fail` or `meet`). */
    protected abstract evaluate(pointer: TrackedPointer): void
    /** A pointer of this recognizer was released with `pointerup`. */
    protected abstract lifted(pointer: TrackedPointer): void
    /** The event a handler receives now. */
    protected abstract event(time: number): E
    /** Continuous recognizers begin; discrete ones recognize. */
    protected abstract readonly continuous: boolean
    abstract isDragging(): boolean
    abstract touchActionNeed(): TouchActionNeed | null
    abstract slopFor(
        kind: PointerKind
    ): { role: 'tap' | 'pan'; slop: number } | null

    /** A pointer joined (timers start here). */
    protected joined(_pointer: TrackedPointer): void {
        // a hook: no default behaviour
    }
    /** A terminal was reached (timers and guards stop here). */
    protected stopped(): void {
        // a hook: no default behaviour
    }
    /** The recognizer returned to `possible`. */
    protected cleared(): void {
        // a hook: no default behaviour
    }
    /** Whether a series is still open with no pointer down (Tap). */
    protected seriesOpen(): boolean {
        return false
    }
    /** Discrete recognizers report through `onRecognize`. */
    protected emitRecognize(_event: E): void {
        // continuous recognizers have no onRecognize
    }
    suppressesNativeUi(): boolean {
        return false
    }

    // Public operations (through the shell) -----------------------------------

    attach(element: Element | null): void {
        Dispatch.run(() => this.attachTo(element))
    }

    update(options: Partial<O>): void {
        Dispatch.run(() => {
            const next = this.validate({ ...this.options, ...options })
            this.assertNoCycle(next)
            this.options = next
            this.lease?.refresh()
            if (next.enabled === false) this.endByOwner()
        })
    }

    cancelByOwner(): void {
        Dispatch.run(() => this.endByOwner())
    }

    // ArenaMember -------------------------------------------------------------

    isEnabled(): boolean {
        return this.element !== null && this.options.enabled !== false
    }

    receives(target: Element): boolean {
        return this.options.shouldReceive
            ? this.options.shouldReceive(target)
            : true
    }

    holds(pointer: TrackedPointer): boolean {
        return this.pointers.get(pointer.id)?.pointer === pointer
    }

    pointerDown(pointer: TrackedPointer): boolean {
        if (this.settled || !this.accepts(pointer)) return false
        if (this.pointers.size === 0) this.startPress(pointer)
        else this.addPointer(pointer)
        if (!this.settled) this.joined(pointer)
        return true
    }

    pointerMove(
        pointer: TrackedPointer,
        samples: readonly PointerSample[]
    ): void {
        if (!this.holds(pointer)) return
        const wasLive = this.isLive()
        this.sampling = true
        try {
            for (const sample of samples) {
                this.apply(pointer, sample)
                if (!this.settled && this.state === 'possible')
                    this.evaluate(pointer)
            }
        } finally {
            this.sampling = false
        }
        if (this.settled) return
        if (this.criteriaMet) {
            this.criteriaMet = false
            if (this.state === 'possible') this.meet()
            return
        }
        if (!wasLive || !this.isLive()) return
        this.state = 'changed'
        this.emit((handlers, event) => handlers.onChange?.(event), 'cancel')
    }

    pointerEnd(
        pointer: TrackedPointer,
        reason: PointerEnd,
        sample: PointerSample | null
    ): void {
        if (!this.holds(pointer)) return
        if (reason === 'up' && sample && this.pointers.size === 1) {
            this.apply(pointer, sample)
            // The up position is a sample: the criteria see it too (G-2.4).
            if (!this.settled && this.state === 'possible') {
                this.evaluate(pointer)
                if (this.criteriaMet && !this.settled) {
                    this.criteriaMet = false
                    this.meet()
                }
            }
        }
        if (this.settled) {
            this.removePointer(pointer)
        } else if (reason === 'up') this.lifted(pointer)
        else {
            if (this.isLive()) this.cancel(cancelReasonOf(reason))
            else this.fail(failReasonOf(reason))
            this.removePointer(pointer)
        }
        if (this.pointers.has(pointer.id)) this.removePointer(pointer)
        this.clearIfDone()
    }

    armsClickFor(pointer: TrackedPointer): boolean {
        return this.continuous && this.isLive() && this.holds(pointer)
    }

    granted(): void {
        this.holding = false
        if (!this.settled && this.state === 'possible') this.activate()
    }

    excluded(): void {
        this.holding = false
        // A member whose press already ended (it reached its terminal and
        // cleared earlier in the same release) has nothing left to exclude:
        // one terminal per press (G-3.2).
        if (this.settled) return
        if (this.isLive()) this.cancel('arbitration')
        else if (this.pointers.size > 0 || this.seriesOpen())
            this.fail('arbitration')
        this.clearIfDone()
    }

    isPending(): boolean {
        return (
            !this.settled &&
            this.state === 'possible' &&
            this.isEnabled() &&
            (this.pointers.size > 0 || this.seriesOpen())
        )
    }

    isLive(): boolean {
        return this.state === 'began' || this.state === 'changed'
    }

    isSimultaneousWith(other: ArenaMember): boolean {
        return (this.options.simultaneousWith ?? []).some(
            (shell) => coreOf(shell) === other
        )
    }

    awaited(): readonly ArenaMember[] {
        const out: ArenaMember[] = []
        for (const shell of this.options.requireFailureOf ?? []) {
            const core = coreOf(shell)
            if (core && core !== this && core.isEnabled()) out.push(core)
        }
        return out
    }

    touchActionInForce(): string {
        return this.lease?.inForce() ?? 'auto'
    }

    // State machine -------------------------------------------------------------

    /**
     * The criteria are met: ask the arena (G-5.2). Within one event's samples
     * the request waits for the event's last sample, so `onBegin` reports the
     * dispatched position.
     */
    protected meet(): void {
        if (this.sampling) {
            this.criteriaMet = true
            return
        }
        if (this.holding || this.settled || !this.arena) return
        const grant = this.arena.request(this)
        if (grant === 'granted') this.activate()
        else if (grant === 'held') this.holding = true
        else this.fail('arbitration')
    }

    private activate(): void {
        if (!this.continuous) {
            this.terminal('recognized', true)
            const event = this.event(this.lastTime)
            Dispatch.isolate(() => this.emitRecognize(event))
            this.clearIfDone()
            return
        }
        // Capture first (G-2.3): a pointer the browser no longer has ends it
        // here, before `began`, so the press fails with 'browser' and a
        // consumer never sees `onCancel` without `onBegin`.
        const element = this.element
        if (element && this.arena)
            for (const { pointer } of Array.from(this.pointers.values()))
                this.arena.tracker.capture(pointer, element)
        if (this.settled || this.pointers.size === 0) return
        this.state = 'began'
        this.startTranslation = this.translation()
        this.arena?.markLive(this)
        this.emit((handlers, event) => handlers.onBegin?.(event), 'cancel')
    }

    protected end(): void {
        if (!this.isLive()) return
        this.terminal('ended', true)
        const event = this.event(this.lastTime)
        Dispatch.isolate(() => this.options.onEnd?.(event))
    }

    protected cancel(reason: CancelReason): void {
        if (!this.isLive()) return
        this.terminal('cancelled', false)
        this.releaseCaptures()
        const event = this.event(this.lastTime)
        Dispatch.isolate(() => this.options.onCancel?.(event, reason))
    }

    protected fail(reason: FailReason): void {
        if (this.settled || this.isLive()) return
        this.terminal('failed', false)
        Dispatch.isolate(() => this.options.onFail?.(reason))
    }

    private terminal(state: RecognizerState, succeeded: boolean): void {
        this.state = state
        this.settled = true
        this.holding = false
        this.stopped()
        this.arena?.settle(this, succeeded)
    }

    /** Runs a live handler; a throw cancels (or fails, before `began`) with `'handler'`. */
    private emit(
        call: (handlers: O, event: E) => void,
        onThrow: 'cancel' | 'fail'
    ): void {
        const event = this.event(this.lastTime)
        const threw = Dispatch.isolate(() => call(this.options, event))
        if (!threw) return
        if (onThrow === 'cancel' && this.isLive()) this.cancel('handler')
        else this.fail('handler')
    }

    private endByOwner(): void {
        if (this.settled) return
        if (this.isLive()) this.cancel('owner')
        else if (this.pointers.size > 0 || this.seriesOpen()) this.fail('owner')
        this.clearIfDone()
    }

    /** Returns to `possible` once a terminal was reached and every pointer ended. */
    protected clearIfDone(): void {
        if (this.settled && this.pointers.size === 0) this.clear()
    }

    private clear(): void {
        this.state = 'possible'
        this.settled = false
        this.pressed = false
        this.holding = false
        this.pointers.clear()
        this.history.length = 0
        this.startTranslation = ZERO
        this.lastPoint = ZERO
        // the pressed element is not kept past its sequence (G-2.7)
        this.target = null
        this.cleared()
    }

    // Pointers, centroid and samples ------------------------------------------------

    private startPress(pointer: TrackedPointer): void {
        this.kind = pointer.kind
        this.target = pointer.target
        this.pointers.set(pointer.id, {
            pointer,
            x: pointer.down.x,
            y: pointer.down.y,
        })
        this.press = { x: pointer.down.x, y: pointer.down.y }
        this.lastPoint = this.press
        this.history.length = 0
        recordSample(this.history, pointer.down)
        this.lastTime = pointer.down.time
        if (this.pressed) return
        this.pressed = true
        this.emit((handlers, event) => handlers.onPress?.(event), 'fail')
    }

    /** A pointer joins: re-anchor first, then record (G-2.5). */
    private addPointer(pointer: TrackedPointer): void {
        const before = this.centroid()
        this.pointers.set(pointer.id, {
            pointer,
            x: pointer.down.x,
            y: pointer.down.y,
        })
        this.reanchor(before)
        this.record(pointer.down.time)
    }

    /** A pointer leaves: re-anchor so the content never moves (G-2.5). */
    protected removePointer(pointer: TrackedPointer): void {
        if (!this.pointers.has(pointer.id)) return
        const before = this.centroid()
        this.pointers.delete(pointer.id)
        if (this.pointers.size > 0) this.reanchor(before)
    }

    private reanchor(before: Point): void {
        const after = this.centroid()
        const delta = { x: after.x - before.x, y: after.y - before.y }
        if (delta.x === 0 && delta.y === 0) return
        this.press = { x: this.press.x + delta.x, y: this.press.y + delta.y }
        shiftSamples(this.history, delta)
    }

    private apply(pointer: TrackedPointer, sample: PointerSample): void {
        const state = this.pointers.get(pointer.id)
        if (!state) return
        state.x = sample.x
        state.y = sample.y
        this.record(sample.time)
    }

    private record(time: number): void {
        const { x, y } = this.centroid()
        this.lastPoint = { x, y }
        recordSample(this.history, { x, y, time })
        this.lastTime = time
    }

    protected centroid(): Point {
        let x = 0
        let y = 0
        for (const state of this.pointers.values()) {
            x += state.x
            y += state.y
        }
        const n = this.pointers.size || 1
        return { x: x / n, y: y / n }
    }

    /**
     * The latest dispatched position (G-1.4): the centroid, or after the last
     * pointer left (a Tap recognizing at lift) the newest recorded centroid.
     */
    protected point(): Point {
        return this.pointers.size > 0 ? this.centroid() : this.lastPoint
    }

    protected translation(): Point {
        const point = this.point()
        return { x: point.x - this.press.x, y: point.y - this.press.y }
    }

    /** The velocity at `now`: 0 once the newest sample is older than the fallback span. */
    protected velocityAt(now: number): Velocity {
        const newest = this.history[this.history.length - 1]
        if (!newest || now - newest.time > VELOCITY_FALLBACK_MS) return ZERO
        return sampleVelocity(this.history)
    }

    /** The common event fields (G-1.4). */
    protected baseEvent(time: number): GestureEvent {
        const point = this.point()
        return Object.freeze({
            point,
            press: this.press,
            translation: {
                x: point.x - this.press.x,
                y: point.y - this.press.y,
            },
            startTranslation: this.startTranslation,
            velocity: this.velocityAt(time),
            pointerType: this.kind,
            pointers: this.pointers.size,
            target: this.target ?? (this.element as Element),
            time,
        })
    }

    /** The largest pointer displacement from its own down position (px). */
    protected displacement(pointer: TrackedPointer): number {
        const state = this.pointers.get(pointer.id)
        if (!state) return 0
        return Math.hypot(state.x - pointer.down.x, state.y - pointer.down.y)
    }

    private releaseCaptures(): void {
        const element = this.element
        if (!element || !this.arena) return
        for (const { pointer } of this.pointers.values())
            this.arena.tracker.releaseCapture(pointer, element)
    }

    // Attach lifecycle (G-3.5) -------------------------------------------------------

    private attachTo(element: Element | null): void {
        if (element === null) {
            if (!this.element || this.detachScheduled) return
            this.detachScheduled = true
            queueMicrotask(() => {
                if (!this.detachScheduled) return
                this.detachScheduled = false
                Dispatch.run(() => this.detach())
            })
            return
        }
        if (element === this.element) {
            this.detachScheduled = false
            return
        }
        if (this.element) this.detach()
        this.detachScheduled = false
        const document = element.ownerDocument
        if (!document?.defaultView) return
        this.element = element
        this.arena = GestureArena.for(document)
        this.arena.register(element, this)
        this.lease = TouchActionLease.acquire(element, this)
    }

    private detach(): void {
        const element = this.element
        if (!element) return
        if (!this.settled) {
            if (this.isLive()) this.cancel('unmount')
            else if (this.pointers.size > 0 || this.seriesOpen())
                this.fail('unmount')
        }
        this.stopped()
        this.arena?.unregister(element, this)
        this.lease?.release(this)
        this.element = null
        this.arena = null
        this.lease = null
        this.clear()
    }

    private assertNoCycle(next: O): void {
        const seen = new Set<object>()
        const visit = (shells: readonly object[] | undefined): void => {
            for (const shell of shells ?? []) {
                const core = coreOf(shell)
                if (!core) continue
                if (core === this) throw relationCycle()
                if (seen.has(core)) continue
                seen.add(core)
                visit(core.options.requireFailureOf)
            }
        }
        visit(next.requireFailureOf)
    }
}
