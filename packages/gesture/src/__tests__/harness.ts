/**
 * Shared test tools: a seeded PRNG with the property-run count, a manual
 * clock for the recognizers that wait, and the DOM driver the jsdom tests use
 * (real tracker, real arena, dispatched pointer events).
 */
import { afterEach, vi } from 'vitest'
import type { Clock } from '../types'
import { type PointerOptions, pointerEvent } from './pointer'

/** `ANI_PROPERTY_RUNS` (default 100): how many random cases a property test runs. */
export function propertyRuns(): number {
    const value = Number(process.env.ANI_PROPERTY_RUNS)
    return Number.isInteger(value) && value > 0 ? value : 100
}

/** mulberry32: a small seeded PRNG, so a failing case replays from its seed. */
export function seeded(seed: number): () => number {
    let state = seed >>> 0
    return () => {
        state = (state + 0x6d2b79f5) >>> 0
        let t = state
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

/** A clock the test advances by hand. */
export class ManualClock implements Clock {
    time = 0
    private nextId = 1
    private readonly timers = new Map<number, { at: number; run: () => void }>()

    now(): number {
        return this.time
    }

    setTimeout(callback: () => void, ms: number): unknown {
        const id = this.nextId++
        this.timers.set(id, { at: this.time + ms, run: callback })
        return id
    }

    clearTimeout(handle: unknown): void {
        this.timers.delete(handle as number)
    }

    get pending(): number {
        return this.timers.size
    }

    /** Moves time forward, running every timer that falls due, in order. */
    advance(ms: number): void {
        const target = this.time + ms
        for (;;) {
            let next: [number, { at: number; run: () => void }] | null = null
            for (const entry of this.timers)
                if (
                    entry[1].at <= target &&
                    (!next || entry[1].at < next[1].at)
                )
                    next = entry
            if (!next) break
            this.timers.delete(next[0])
            this.time = Math.max(this.time, next[1].at)
            next[1].run()
        }
        this.time = target
    }
}

/** A recognizer-like thing the cleanup can detach. */
interface Detachable {
    attach(element: Element | null): void
}

const attached: Detachable[] = []

/** Registers a recognizer for the cleanup after the test. */
export function use<T extends Detachable>(recognizer: T): T {
    attached.push(recognizer)
    return recognizer
}

/**
 * After every test of the calling file: detach what was attached, flush the
 * detach microtask, empty the document, drop the diagnostic sink and restore
 * real timers.
 */
export function installDomCleanup(drop: () => void = () => undefined): void {
    afterEach(async () => {
        for (const recognizer of attached.splice(0)) recognizer.attach(null)
        await Promise.resolve()
        drop()
        document.body.innerHTML = ''
        document.head.innerHTML = ''
        vi.useRealTimers()
        vi.restoreAllMocks()
    })
}

export function mount(
    parent: Element = document.body,
    tag = 'div'
): HTMLElement {
    const element = document.createElement(tag)
    parent.appendChild(element)
    return element
}

type Kind = 'touch' | 'mouse' | 'pen'

/** A scripted pointer: down, move and up at explicit positions and times. */
export class Finger {
    constructor(
        readonly kind: Kind = 'touch',
        readonly id = 1,
        private readonly primary = true
    ) {}

    private options(extra: PointerOptions = {}): PointerOptions {
        return { kind: this.kind, id: this.id, primary: this.primary, ...extra }
    }

    down(
        at: EventTarget,
        x: number,
        y: number,
        time: number,
        extra?: PointerOptions
    ): PointerEvent {
        const event = pointerEvent(
            'pointerdown',
            x,
            y,
            time,
            this.options(extra)
        )
        at.dispatchEvent(event)
        return event
    }

    move(
        at: EventTarget,
        x: number,
        y: number,
        time: number,
        extra?: PointerOptions
    ): PointerEvent {
        const event = pointerEvent(
            'pointermove',
            x,
            y,
            time,
            this.options(extra)
        )
        at.dispatchEvent(event)
        return event
    }

    up(
        at: EventTarget,
        x: number,
        y: number,
        time: number,
        extra?: PointerOptions
    ): PointerEvent {
        const event = pointerEvent('pointerup', x, y, time, this.options(extra))
        at.dispatchEvent(event)
        return event
    }

    /** `pointercancel` carries (0, 0), as on iPadOS Safari (G-2.4). */
    cancel(at: EventTarget, time = 0, extra?: PointerOptions): PointerEvent {
        const event = pointerEvent(
            'pointercancel',
            0,
            0,
            time,
            this.options(extra)
        )
        at.dispatchEvent(event)
        return event
    }

    lostCapture(at: EventTarget): PointerEvent {
        const event = pointerEvent(
            'lostpointercapture',
            0,
            0,
            0,
            this.options()
        )
        at.dispatchEvent(event)
        return event
    }
}

/** Appends `name` (and a short payload) to `log` from each recognizer handler. */
export function handlers(
    log: string[],
    prefix = '',
    format: (e: { translation: { x: number; y: number } }) => string = (e) =>
        `${e.translation.x},${e.translation.y}`
) {
    const tag = (name: string) => (prefix ? `${prefix}.${name}` : name)
    return {
        onPress: () => void log.push(tag('press')),
        onBegin: (e: { translation: { x: number; y: number } }) =>
            void log.push(`${tag('begin')} ${format(e)}`),
        onChange: (e: { translation: { x: number; y: number } }) =>
            void log.push(`${tag('change')} ${format(e)}`),
        onEnd: (e: { translation: { x: number; y: number } }) =>
            void log.push(`${tag('end')} ${format(e)}`),
        onCancel: (_e: unknown, reason: string) =>
            void log.push(`${tag('cancel')} ${reason}`),
        onFail: (reason: string) => void log.push(`${tag('fail')} ${reason}`),
    }
}
