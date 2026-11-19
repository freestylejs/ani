/**
 * Shared test tools: a seeded PRNG with the property-run count, a manual
 * clock for the recognizers that wait, and the DOM driver the jsdom tests use
 * (real tracker, real arena, dispatched pointer events).
 */
import { afterEach, vi } from 'vitest'
import { Diagnostics } from '../diagnostics'
import { Finger as TestingFinger } from '../testing'
import type { Timers } from '../types'

// The gesture tests run as a production page unless a case turns the default
// route on: no sink, no development checks, nothing printed (G-8.1).
Diagnostics.defaultRoute(false)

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
export class ManualClock implements Timers {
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

/**
 * The public `Finger` (G-1.6) with this suite's positional constructor:
 * `new Finger('touch', 2, false)`; times are always explicit in these tests.
 */
export class Finger extends TestingFinger {
    constructor(kind: Kind = 'touch', id = 1, primary = true) {
        super({ kind, id, primary })
    }

    /** The cancel of these tests carries time 0 unless given. */
    override cancel(
        at: EventTarget,
        time = 0,
        options?: Parameters<TestingFinger['cancel']>[2]
    ): PointerEvent {
        return super.cancel(at, time, options)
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
