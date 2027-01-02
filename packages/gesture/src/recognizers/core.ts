/**
 * The shared recognizer state machine (G-3) behind every public recognizer.
 * Each recognizer's criteria live in a subclass; this class owns the press,
 * the centroid and its re-anchoring (G-2.5), the velocity history (G-6.1),
 * handler dispatch with one terminal per press (G-3.2), arbitration requests
 * (G-5) and the attach lifecycle (G-3.5).
 */
import { type ArenaMember, GestureArena } from '../arena/arena'
import { Dispatch } from '../dispatch'
import { invalidOptions, relationCycle } from '../errors'
import { NEXT, type PointerSample, SampleRing } from '../kinematics/velocity'
import { type LeaseMember, TouchActionLease } from '../lease/lease'
import { PressPromotion } from '../lease/promotion'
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

const ZERO: Point = /*@__PURE__*/ Object.freeze({ x: 0, y: 0 })

/** The live handlers {@link RecognizerCore} emits through. */
type LiveHandler = 'onPress' | 'onBegin' | 'onChange'

/** Whether an option is a handler, also one cleared with `undefined`. */
function isHandler(key: string, value: unknown): boolean {
    return (
        typeof value === 'function' ||
        key.startsWith('on') ||
        key === 'shouldReceive'
    )
}

export interface PointerState {
    readonly pointer: TrackedPointer
    x: number
    y: number
}

export type AnyCore = RecognizerCore<
    GestureEvent,
    RecognizerOptions<GestureEvent>
>

/** Public recognizer → its core (relations are declared with public instances). */
export const cores = /*@__PURE__*/ new WeakMap<object, AnyCore>()

/**
 * Whether an option value is the one last given, so validation would accept
 * it and keep what it made of it: the same primitive, or an array of the same
 * members (a relation list, read live, that a binding rebuilds on every
 * render). Any other object is a change even when it is the same object:
 * validation keeps a copy of what it read (a per-pointer-type `slop`), so an
 * object changed in place and given again must be read again.
 */
function sameOption(a: unknown, b: unknown): boolean {
    if (Array.isArray(a))
        return (
            Array.isArray(b) &&
            a.length === b.length &&
            a.every((member, i) => member === b[i])
        )
    return (typeof a !== 'object' || a === null) && Object.is(a, b)
}

export abstract class RecognizerCore<
    E extends GestureEvent,
    O extends RecognizerOptions<E>,
> implements ArenaMember, LeaseMember
{
    state: RecognizerState = 'possible'
    element: Element | null = null
    protected options: O
    /**
     * The options as given, before `validate` filled defaults: `update()`
     * merges into these and compares against them (an omitted `axis` stays
     * omitted, where the validated value reads `null`).
     */
    private given: O
    protected arena: GestureArena | null = null
    private lease: TouchActionLease | null = null
    private detachScheduled = false
    /** The element this press promoted (G-5.9), until the press's terminal. */
    private promoted: Element | null = null

    /** The tracked pointers in join order, one per `pointerId`. */
    protected readonly pointers: PointerState[] = []
    protected kind: PointerKind = 'mouse'
    protected target: Element | null = null
    protected press: Point = ZERO
    /** The translation at the recognizing event: the origin of `travel` (G-4.1). */
    protected beganAt: Point = ZERO
    protected lastTime = 0
    /** The centroid; once the last pointer left, where it was. */
    protected lastX = 0
    protected lastY = 0
    /**
     * The last event a handler received (G-3.2, "The lift"), or null while no
     * event was built (no handler, no event). A finger joining or leaving
     * changes the centroid and re-anchors the press with no event, so the lift
     * is compared with this, never with the tracker's newest sample. Cleared
     * with the press (G-2.7).
     */
    private delivered: GestureEvent | null = null
    /** The centroid's velocity history (G-6.1), fixed storage (G-11.2). */
    private readonly history = new SampleRing()
    /** `onPress` already ran in this sequence (or series). */
    protected pressed = false
    /** Pointers leaving with the terminal event being built: counted out of `pointers` (G-3.2). */
    protected departing = 0
    /** A terminal was reached; the recognizer waits for its pointers to end. */
    protected settled = false
    /** A request is held by the arena (G-5.3). */
    private holding = false

    constructor(options: O) {
        this.options = this.resolve(options)
        this.given = { ...options }
    }

    // Subclass contract ------------------------------------------------------

    /** Checks the numbers and fills the defaults; throws `ANI_GESTURE_INVALID_OPTIONS`. */
    protected abstract validate(options: O): O
    /** Whether a further pointer joins (a pointer budget). */
    protected abstract accepts(pointer: TrackedPointer): boolean
    /** Per sample while `possible`: whether the criteria are met (may call `fail`). */
    protected abstract evaluate(state: PointerState): boolean
    /** A pointer of this recognizer was released with `pointerup`. */
    protected abstract lifted(pointer: TrackedPointer): void
    /** Continuous recognizers begin; discrete ones recognize. */
    protected abstract readonly continuous: boolean
    abstract isDragging(): boolean
    /** The `touch-action` its gesture needs (G-5.4). */
    protected abstract need(): TouchActionNeed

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
    /**
     * A centroid sample was recorded at `lastTime` (a pointer joined, moved or
     * lifted): two-pointer recognizers derive their scalar values here.
     */
    protected recorded(): void {
        // a hook: no default behaviour
    }
    /** The recognizer is about to report `began` (its start values are taken here). */
    protected beginning(): void {
        // a hook: no default behaviour
    }
    /** Discrete recognizers report through `onRecognize`. */
    protected emitRecognize(_event: E): void {
        // continuous recognizers have no onRecognize
    }
    suppressesNativeUi(): boolean {
        return false
    }
    slopFor(_kind: PointerKind): { role: 'tap' | 'pan'; slop: number } | null {
        return null
    }

    // Public operations (through the shell) -----------------------------------

    attach(element: Element | null): void {
        Dispatch.run(() => this.attachTo(element))
    }

    update(options: Partial<O>): void {
        if (this.swapHandlers(options)) return
        Dispatch.run(() => {
            const given = { ...this.given, ...options }
            const next = this.resolve(given)
            this.assertNoCycle(next)
            this.given = given
            this.options = next
            this.lease?.refresh()
            if (next.promote === undefined) this.unpromote()
            if (next.enabled === false) this.abort('owner')
        })
    }

    cancelByOwner(): void {
        Dispatch.run(() => this.abort('owner'))
    }

    // ArenaMember -------------------------------------------------------------

    isEnabled(): boolean {
        return this.element !== null && this.options.enabled !== false
    }

    receives(target: Element): boolean {
        return this.options.shouldReceive?.(target) ?? true
    }

    touchActionNeed(): TouchActionNeed | null {
        const { enabled, touchAction } = this.options
        return enabled === false || touchAction === false ? null : this.need()
    }

    holds(pointer: TrackedPointer): boolean {
        return this.stateOf(pointer) !== undefined
    }

    pointerDown(pointer: TrackedPointer): boolean {
        if (this.settled || !this.accepts(pointer)) return false
        if (this.pointers.length === 0) this.startPress(pointer)
        else this.addPointer(pointer)
        // an end delivered from inside `onPress` already closed this press
        if (!this.holds(pointer)) return false
        if (!this.settled) this.joined(pointer)
        return true
    }

    pointerMove(
        pointer: TrackedPointer,
        samples: readonly PointerSample[]
    ): void {
        const state = this.stateOf(pointer)
        if (state === undefined || this.settled) return
        const wasLive = this.isLive()
        // the first sample that meets the criteria decides: a later sample of
        // the same event cannot fail them (G-4.1)
        let met = false
        for (let i = 0; i < samples.length; i++) {
            this.apply(state, samples[i]!)
            if (met || this.state !== 'possible') continue
            met = this.evaluate(state)
            // it failed, and a handler may have detached the recognizer
            if (this.settled || this.pointers.length === 0) return
        }
        if (met) {
            // after the event's last sample, so `onBegin` reports the
            // dispatched position (G-4.1)
            this.meet()
            return
        }
        if (!wasLive) return
        this.state = 'changed'
        this.emit('onChange', 'cancel')
    }

    pointerEnd(
        pointer: TrackedPointer,
        reason: PointerEnd,
        sample: PointerSample | null
    ): void {
        const state = this.stateOf(pointer)
        if (state === undefined) return
        if (sample !== null && !this.settled) {
            if (this.pointers.length === 1) {
                const wasLive = this.isLive()
                this.apply(state, sample)
                // The up position is a sample: the criteria see it too (G-2.4).
                if (this.state === 'possible' && this.evaluate(state))
                    this.meet()
                // A lift that moved a live recognizer is delivered through
                // `onChange` before the terminal, so `onEnd` repeats the last
                // delivered geometry; a begin at the lift is `onBegin` then
                // `onEnd`, with no `onChange` (G-3.2).
                if (wasLive && this.differsFromDelivered()) {
                    this.state = 'changed'
                    this.emit('onChange', 'cancel')
                }
            } else {
                // A lift that leaves pointers down is no position sample (its
                // coordinates leave the centroid, G-2.5), but it is the time of
                // the event it causes (G-1.4): velocities read fresh against it.
                this.lastTime = sample.time
            }
        }
        if (!this.settled) {
            if (reason === 'up') this.lifted(pointer)
            else if (this.isLive()) this.cancel(reason)
            else this.fail(reason === 'lost-capture' ? 'browser' : reason)
        }
        this.removePointer(pointer)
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
        this.abort('arbitration')
    }

    isPending(): boolean {
        return (
            !this.settled &&
            this.state === 'possible' &&
            this.isEnabled() &&
            this.pressing()
        )
    }

    isLive(): boolean {
        return this.state === 'began' || this.state === 'changed'
    }

    isSimultaneousWith(other: ArenaMember): boolean {
        const list = this.options.simultaneousWith
        return list?.some((shell) => cores.get(shell) === other) ?? false
    }

    awaited(): readonly ArenaMember[] {
        const out: ArenaMember[] = []
        for (const shell of this.options.requireFailureOf ?? []) {
            const core = cores.get(shell)
            if (core && core !== this && core.isEnabled()) out.push(core)
        }
        return out
    }

    touchActionInForce(): string {
        return this.lease?.inForce() ?? 'auto'
    }

    // State machine -------------------------------------------------------------

    /** The criteria are met: ask the arena (G-5.2). */
    protected meet(): void {
        if (this.holding || this.settled || !this.arena) return
        const grant = this.arena.request(this)
        if (grant === 'granted') this.activate()
        else if (grant === 'held') this.holding = true
        else this.fail('arbitration')
    }

    private activate(): void {
        if (!this.continuous) {
            // the recognition is the recognizing event: travel starts here
            this.beganAt = this.translation()
            this.terminal('recognized', true)
            const event = this.event()
            Dispatch.run(() => this.emitRecognize(event))
            this.clearIfDone()
            return
        }
        // Capture first (G-2.3): a pointer the browser no longer has ends it
        // here, before `began`, so the press fails with 'browser' and a
        // consumer never sees `onCancel` without `onBegin`.
        const element = this.element
        if (element && this.arena)
            for (const { pointer } of this.pointers.slice())
                this.arena.tracker.capture(pointer, element)
        if (this.settled || this.pointers.length === 0) return
        this.state = 'began'
        this.beganAt = this.translation()
        this.beginning()
        this.arena?.markLive(this)
        this.emit('onBegin', 'cancel')
    }

    protected end(): void {
        if (!this.isLive()) return
        this.terminal('ended', true)
        const event = this.event()
        Dispatch.run(() => this.options.onEnd?.(event))
    }

    protected cancel(reason: CancelReason): void {
        if (!this.isLive()) return
        this.terminal('cancelled', false)
        this.releaseCaptures()
        const event = this.event()
        Dispatch.run(() => this.options.onCancel?.(event, reason))
    }

    protected fail(reason: FailReason): void {
        if (this.settled || this.isLive()) return
        this.terminal('failed', false)
        Dispatch.run(() => this.options.onFail?.(reason))
    }

    private terminal(state: RecognizerState, succeeded: boolean): void {
        this.state = state
        this.settled = true
        this.holding = false
        // the press moves nothing more: its layer goes before the handlers run
        this.unpromote()
        this.stopped()
        this.arena?.settle(this, succeeded)
    }

    /**
     * Whether the position now differs from the last delivered event's (point
     * and translation; `travel` follows from them). The pointer count is not
     * position: a lift that only changed it adds no `onChange`.
     */
    private differsFromDelivered(): boolean {
        const d = this.delivered
        return (
            !d ||
            this.lastX !== d.point.x ||
            this.lastY !== d.point.y ||
            this.lastX - this.press.x !== d.translation.x ||
            this.lastY - this.press.y !== d.translation.y
        )
    }

    /** Runs a live handler; a throw cancels (or fails, before `began`) with `'handler'`. */
    private emit(handler: LiveHandler, onThrow: 'cancel' | 'fail'): void {
        // no handler, no event: a move then allocates nothing (G-11.2)
        const fn = this.options[handler]
        if (!fn) return
        const event = this.event()
        this.delivered = event
        const threw = Dispatch.call(fn, this.options, event)
        if (!threw) return
        if (onThrow === 'cancel' && this.isLive()) this.cancel('handler')
        else this.fail('handler')
    }

    /** A press, or a series between two presses, is under way. */
    private pressing(): boolean {
        return this.pointers.length > 0 || this.seriesOpen()
    }

    /** Ends the press, if one is under way and has no terminal yet (G-3.2). */
    private abort(reason: 'owner' | 'unmount' | 'arbitration'): void {
        if (this.settled) return
        if (this.isLive()) this.cancel(reason)
        else if (this.pressing()) this.fail(reason)
        this.clearIfDone()
    }

    /** Returns to `possible` once a terminal was reached and every pointer ended. */
    protected clearIfDone(): void {
        if (this.settled && this.pointers.length === 0) this.clear()
    }

    private clear(): void {
        this.state = 'possible'
        this.settled = false
        this.pressed = false
        this.holding = false
        this.pointers.length = 0
        this.history.clear()
        this.beganAt = ZERO
        this.delivered = null
        this.lastX = 0
        this.lastY = 0
        // the pressed element is not kept past its sequence (G-2.7)
        this.target = null
        this.unpromote()
        this.cleared()
    }

    /** Ends this recognizer's share of the press promotion, if it holds one. */
    private unpromote(): void {
        const element = this.promoted
        if (element === null) return
        this.promoted = null
        PressPromotion.release(element, this)
    }

    // Pointers, centroid and samples ------------------------------------------------

    private startPress(pointer: TrackedPointer): void {
        const { x, y, time } = pointer.down
        this.kind = pointer.kind
        this.target = pointer.target
        this.pointers.push({ pointer, x, y })
        this.press = { x, y }
        this.lastX = x
        this.lastY = y
        this.history.clear()
        this.history.record(x, y, time)
        this.lastTime = time
        // at pointerdown, so layer creation is not part of the first moving frame
        const promote = this.options.promote
        if (promote !== undefined && this.element && this.promoted === null) {
            this.promoted = this.element
            PressPromotion.press(this.element, this, promote)
        }
        if (this.pressed) return
        this.pressed = true
        this.emit('onPress', 'fail')
    }

    private indexOf(pointer: TrackedPointer): number {
        const { pointers } = this
        for (let i = 0; i < pointers.length; i++)
            if (pointers[i]!.pointer.id === pointer.id) return i
        return -1
    }

    /** The state of `pointer`: `undefined` too when a newer press took its `pointerId`. */
    private stateOf(pointer: TrackedPointer): PointerState | undefined {
        const state = this.pointers[this.indexOf(pointer)]
        return state?.pointer === pointer ? state : undefined
    }

    /** A pointer joins: re-anchor first, then record (G-2.5). */
    private addPointer(pointer: TrackedPointer): void {
        const { x, y, time } = pointer.down
        // a press admitted while the last one of its `pointerId` still ends
        // takes that one's place
        const at = this.indexOf(pointer)
        this.pointers[at < 0 ? this.pointers.length : at] = { pointer, x, y }
        this.reanchor()
        this.lastTime = time
        this.record()
    }

    /** A pointer leaves: re-anchor so the content never moves (G-2.5). */
    protected removePointer(pointer: TrackedPointer): void {
        const at = this.indexOf(pointer)
        if (at < 0) return
        this.pointers.splice(at, 1)
        if (this.pointers.length > 0) this.reanchor()
    }

    /** Measures the centroid of a changed set and moves the origin with it. */
    private reanchor(): void {
        const { lastX, lastY, press } = this
        this.measure()
        const dx = this.lastX - lastX
        const dy = this.lastY - lastY
        if (dx === 0 && dy === 0) return
        this.press = { x: press.x + dx, y: press.y + dy }
        this.history.shift(dx, dy)
    }

    private apply(state: PointerState, sample: PointerSample): void {
        state.x = sample.x
        state.y = sample.y
        this.measure()
        this.lastTime = sample.time
        this.record()
    }

    private measure(): void {
        const { pointers } = this
        let x = 0
        let y = 0
        for (let i = 0; i < pointers.length; i++) {
            x += pointers[i]!.x
            y += pointers[i]!.y
        }
        this.lastX = x / pointers.length
        this.lastY = y / pointers.length
    }

    /** Records the measured centroid at `lastTime`; per sample, so it allocates nothing (G-11.2). */
    private record(): void {
        NEXT[0] = this.lastX
        NEXT[1] = this.lastY
        NEXT[2] = this.lastTime
        this.history.take()
        this.recorded()
    }

    /** The latest dispatched position (G-1.4). */
    protected point(): Point {
        return { x: this.lastX, y: this.lastY }
    }

    protected translation(): Point {
        return this.translationOf(this.point())
    }

    /** The velocity now: 0 once the newest sample is older than the fallback span. */
    protected velocity(): Velocity {
        return this.history.isStaleAt(this.lastTime)
            ? ZERO
            : this.history.velocity()
    }

    /**
     * The event a handler receives now (G-1.4). A recognizer whose event has
     * more fields builds its one frozen object from the same parts: an event
     * is built once, never copied from this one.
     */
    protected event(): E {
        const point = this.point()
        const translation = this.translationOf(point)
        const event: GestureEvent = Object.freeze({
            point,
            press: this.press,
            translation,
            travel: this.travelOf(translation),
            velocity: this.velocity(),
            pointerType: this.kind,
            pointers: this.pointerCount(),
            target: this.pressTarget(),
            time: this.lastTime,
        })
        return event as E
    }

    /** `point − press` (G-4.1). */
    protected translationOf(point: Point): Point {
        return { x: point.x - this.press.x, y: point.y - this.press.y }
    }

    /** `translation` since the recognizing event; the shared zero at `onPress` and `onBegin`. */
    protected travelOf(translation: Point): Point {
        const from = this.beganAt
        return translation.x === from.x && translation.y === from.y
            ? ZERO
            : { x: translation.x - from.x, y: translation.y - from.y }
    }

    /** The pointers an event counts: the tracked ones, less one leaving. */
    protected pointerCount(): number {
        return this.pointers.length - this.departing
    }

    /** The pressed element. */
    protected pressTarget(): Element {
        return this.target ?? (this.element as Element)
    }

    /** A pointer's displacement from its own down position (px). */
    protected displacement({ pointer: { down }, x, y }: PointerState): number {
        return Math.hypot(x - down.x, y - down.y)
    }

    private releaseCaptures(): void {
        const element = this.element
        if (!element || !this.arena) return
        for (const { pointer } of this.pointers)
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
        this.abort('unmount')
        this.stopped()
        this.arena?.unregister(element, this)
        this.lease?.release(this)
        this.element = null
        this.arena = null
        this.lease = null
        this.clear()
    }

    private resolve(options: O): O {
        if (options.promote?.trim() === '')
            throw invalidOptions(
                'promote must be a non-empty will-change value.'
            )
        return this.validate(options)
    }

    /**
     * The update that changes only handlers: a binding calls `update()` after
     * every render with fresh closures (G-10.1), while its other options keep
     * their values. When every given option is a handler or equals the option
     * as given, nothing that validation, the cycle check or the touch-action
     * lease reads has changed, so the handlers are swapped in place (they are
     * read at call time, G-3.2) and that work is skipped. Returns false, with
     * nothing changed, when anything else differs.
     */
    private swapHandlers(options: Partial<O>): boolean {
        const given = this.given as Record<string, unknown>
        const next = options as Record<string, unknown>
        for (const key in next) {
            const value = next[key]
            if (!isHandler(key, value) && !sameOption(value, given[key]))
                return false
        }
        const current = this.options as Record<string, unknown>
        for (const key in next) {
            const value = next[key]
            if (value !== given[key] && isHandler(key, value))
                given[key] = current[key] = value
        }
        return true
    }

    private assertNoCycle(next: O): void {
        const seen = new Set<object>()
        const visit = (shells: readonly object[] | undefined): void => {
            for (const shell of shells ?? []) {
                const core = cores.get(shell)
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
