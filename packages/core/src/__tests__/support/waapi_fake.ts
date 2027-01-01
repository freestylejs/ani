import { vi } from 'vitest'

/**
 * A Web Animations fake with the timing model the browser engine relies on (Web
 * Animations Level 1): an idle animation paused gets a hold time of 0;
 * `play()` from a hold is pending (`startTime` null, `currentTime` the hold)
 * until the test resolves it at a timeline time; setting `startTime` runs the
 * animation at once; `cancel()` rejects `finished` and a pending `ready`;
 * `ready` is resolved except while a play is pending. Wall time is the test's
 * `now` (ms, `performance.now()` and rAF timestamps); a running animation's
 * `currentTime` reads the sampled `timeline` time, which `stall()` leaves
 * behind wall time, as a busy main thread does.
 */

/**
 * The keyframe list a browser reads from either form: a property-indexed
 * object becomes one keyframe per index, its properties in their order, the
 * offset last, as `getKeyframes()` reports them.
 */
function toKeyframeList(
    keyframes: Keyframe[] | PropertyIndexedKeyframes | null
): Keyframe[] | null {
    if (keyframes === null || Array.isArray(keyframes)) return keyframes
    const lists = Object.entries(keyframes) as [string, unknown][]
    const n = Math.max(
        0,
        ...lists.map(([, v]) => (Array.isArray(v) ? v.length : 1))
    )
    const out: Keyframe[] = []
    for (let i = 0; i < n; i++) {
        const frame: Record<string, unknown> = {}
        let offset: unknown
        for (const [property, value] of lists) {
            const v = Array.isArray(value) ? value[i] : value
            if (property === 'offset') offset = v
            else frame[property] = v
        }
        if (offset !== undefined) frame.offset = offset
        out.push(frame as Keyframe)
    }
    return out
}

export interface FakeEffect {
    readonly target: unknown
    readonly keyframes: Keyframe[] | null
    readonly options: KeyframeEffectOptions
}

interface Deferred {
    promise: Promise<unknown>
    resolve(): void
    reject(reason: unknown): void
}

function settled(): Deferred {
    const d = deferred()
    d.resolve()
    return d
}

function deferred(): Deferred {
    let resolve!: () => void
    let reject!: (reason: unknown) => void
    const promise = new Promise<unknown>((res, rej) => {
        resolve = () => res(undefined)
        reject = rej
    })
    // a cancelled animation rejects `finished`; nothing may be unhandled
    promise.catch(() => undefined)
    return { promise, resolve, reject }
}

export class FakeAnimation {
    static env: WaapiFake
    readonly effect: FakeEffect
    readonly timeline: unknown
    playState: 'idle' | 'paused' | 'running' | 'finished' = 'idle'
    pending = false
    cancelled = 0
    /** Set by a test to make the next `pause()` throw (a platform fault). */
    failPause = false
    #start: number | null = null
    #hold: number | null = null
    #ready = settled()
    #finished = deferred()

    constructor(effect: FakeEffect, timeline: unknown) {
        this.effect = effect
        this.timeline = timeline
        FakeAnimation.env.animations.push(this)
    }

    get ready(): Promise<unknown> {
        return this.#ready.promise
    }

    get finished(): Promise<unknown> {
        return this.#finished.promise
    }

    /** Its end time: its delay (which may be less than 0), its duration, then its end delay (which may be too). */
    get duration(): number {
        const { duration, delay, endDelay } = this.effect.options
        return Math.max(
            0,
            Number(delay ?? 0) + Number(duration ?? 0) + Number(endDelay ?? 0)
        )
    }

    get startTime(): number | null {
        return this.#start
    }

    set startTime(value: number | null) {
        this.#start = value
        if (value !== null) {
            this.#hold = null
            this.pending = false
            this.playState = 'running'
            this.#ready.resolve()
        }
    }

    get currentTime(): number | null {
        if (this.#start !== null) {
            return Math.min(
                this.duration,
                FakeAnimation.env.timeline - this.#start
            )
        }
        return this.#hold
    }

    set currentTime(value: number | null) {
        if (this.#start !== null && value !== null) {
            this.#start = FakeAnimation.env.timeline - value
        } else {
            this.#hold = value
        }
    }

    pause(): void {
        if (this.failPause) throw new Error('platform fault')
        if (this.#start !== null) {
            this.#hold = FakeAnimation.env.now - this.#start
            this.#start = null
        } else if (this.#hold === null) {
            this.#hold = 0
        }
        this.pending = false
        this.playState = 'paused'
    }

    play(): void {
        if (this.#hold === null) this.#hold = 0
        // Web Animations auto-rewind: play() at or past the end seeks to 0
        if (this.duration > 0 && this.#hold >= this.duration) this.#hold = 0
        if (this.duration === 0) this.#hold = 0
        this.#start = null
        if (!this.pending) this.#ready = deferred()
        this.pending = true
        this.playState = 'running'
    }

    cancel(): void {
        this.cancelled++
        if (this.playState === 'idle') return
        if (this.pending) {
            const ready = this.#ready
            this.#ready = settled()
            ready.reject(new Error('AbortError'))
        }
        this.playState = 'idle'
        this.#start = null
        this.#hold = null
        this.pending = false
        const finished = this.#finished
        this.#finished = deferred()
        finished.reject(new Error('AbortError'))
    }

    /** The browser resolves a pending play at timeline time `at`. */
    resolve(at: number): void {
        if (!this.pending) return
        this.startTime = at - (this.#hold ?? 0)
    }

    /** Finishes the animation if its time reached its duration. */
    tick(): void {
        if (this.playState !== 'running' || this.#start === null) return
        if (FakeAnimation.env.timeline - this.#start >= this.duration) {
            this.playState = 'finished'
            this.#finished.resolve()
        }
    }

    get keyframes(): Keyframe[] {
        return this.effect.keyframes ?? []
    }
}

export class WaapiFake {
    /** Wall time, ms: `performance.now()` and rAF timestamps. */
    now = 1000
    /** The sampled timeline time, ms: wall time except during a `stall()`. */
    timeline = 1000
    readonly animations: FakeAnimation[] = []
    /** Wall time each `performance.now()` read costs, ms (0: reads are free). */
    readCost = 0
    /** Whether its effects say they are the browser's own, which an effect may be copied from (set before `install`). */
    copies = false
    /** How many effects were made, copies included. */
    effects = 0
    /** Every frame callback ever requested, cancelled ones included. */
    readonly requested: FrameRequestCallback[] = []
    readonly #frames = new Map<number, FrameRequestCallback>()
    #nextFrame = 1

    install(): void {
        FakeAnimation.env = this
        const copies = this.copies
        const env = this
        class KeyframeEffectFake implements FakeEffect {
            target: unknown
            readonly keyframes: Keyframe[] | null
            options: KeyframeEffectOptions
            /** The browser's own, where the fake says it copies: an effect may be made of another. */
            static toString(): string {
                return copies
                    ? 'function KeyframeEffect() { [native code] }'
                    : 'class KeyframeEffectFake'
            }
            constructor(
                target: unknown,
                keyframes?: Keyframe[] | PropertyIndexedKeyframes | null,
                options?: KeyframeEffectOptions
            ) {
                env.effects++
                if (target instanceof KeyframeEffectFake) {
                    this.target = target.target
                    this.keyframes = target.keyframes
                    this.options = { ...target.options }
                    return
                }
                this.target = target
                this.keyframes = toKeyframeList(keyframes ?? null)
                this.options = options ?? {}
            }
            getTiming(): EffectTiming {
                return { delay: 0, ...this.options } as EffectTiming
            }
            updateTiming(timing: OptionalEffectTiming): void {
                this.options = { ...this.options, ...timing }
            }
        }
        vi.stubGlobal('KeyframeEffect', KeyframeEffectFake)
        vi.stubGlobal('Animation', FakeAnimation)
        const timeline = { currentTime: this.now }
        if (typeof document === 'undefined') {
            vi.stubGlobal('document', { timeline })
        } else {
            // a DOM environment (jsdom): keep its document, add a timeline
            Object.defineProperty(document, 'timeline', {
                configurable: true,
                value: timeline,
            })
        }
        vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
            const id = this.#nextFrame++
            this.#frames.set(id, cb)
            this.requested.push(cb)
            return id
        })
        vi.stubGlobal('cancelAnimationFrame', (id: number) => {
            this.#frames.delete(id)
        })
        vi.spyOn(performance, 'now').mockImplementation(() => {
            const time = this.now
            this.now += this.readCost
            return time
        })
    }

    get pendingFrames(): number {
        return this.#frames.size
    }

    /** Runs the queued animation-frame callbacks at timestamp `ts` (default: now). */
    frame(ts = this.now): void {
        const callbacks = [...this.#frames.values()]
        this.#frames.clear()
        for (const cb of callbacks) cb(ts)
    }

    /** The browser resolves every pending play at timeline time `at` (default: now). */
    resolvePending(at = this.now): void {
        for (const animation of this.animations) animation.resolve(at)
    }

    /** Advances wall and timeline time; finishes every animation whose time is up. */
    advance(ms: number): void {
        this.now += ms
        this.timeline = this.now
        for (const animation of this.animations) animation.tick()
    }

    /** Advances wall time only: a busy main thread whose timeline sample is stale. */
    stall(ms: number): void {
        this.now += ms
    }

    live(): FakeAnimation[] {
        return this.animations.filter((a) => a.playState !== 'idle')
    }

    /** The live element animations (targeted effects). */
    elements(): FakeAnimation[] {
        return this.live().filter((a) => a.effect.target !== null)
    }

    /** The live targetless run clocks. */
    clocks(): FakeAnimation[] {
        return this.live().filter((a) => a.effect.target === null)
    }

    /**
     * What each live leg times itself on (C-11.5), in creation order: the
     * targetless clocks while there are any, else the element animations (a
     * bound leg times itself on its first element animation; with one
     * binding, one per leg).
     */
    timers(): FakeAnimation[] {
        const clocks = this.clocks()
        return clocks.length > 0 ? clocks : this.elements()
    }

    /** The one live leg's timer. */
    timer(): FakeAnimation {
        return this.timers()[0]!
    }
}

/** Settles pending promise callbacks. */
export async function flush(): Promise<void> {
    for (let i = 0; i < 5; i++) await Promise.resolve()
}

/** A bindable element whose inline writes are logged. */
export function fakeElement(): {
    element: HTMLElement
    style: Record<string, unknown>
    writes: [string, unknown][]
} {
    const writes: [string, unknown][] = []
    const store: Record<string, unknown> = {}
    const style = new Proxy(store, {
        set(target, key, value) {
            writes.push([String(key), value])
            target[String(key)] = value
            return true
        },
    })
    const element = { style } as unknown as HTMLElement
    return { element, style: store, writes }
}

/**
 * The progress a keyframe's `easing` gives at its segment's time fraction
 * `u`: linear, or the `cubic-bezier(1/3, y1, 2/3, y2)` of a curved segment
 * (C-11.6), whose x is `u` itself.
 */
export function eased(easing: unknown, u: number): number {
    if (easing === undefined || easing === 'linear') return u
    const m = /^cubic-bezier\(([^,]+), ([^,]+), ([^,]+), ([^)]+)\)$/.exec(
        String(easing)
    )
    if (m === null) throw new Error(`unexpected easing ${String(easing)}`)
    const [x1, y1, x2, y2] = m.slice(1).map(Number) as [
        number,
        number,
        number,
        number,
    ]
    if (Math.abs(x1 - 1 / 3) > 1e-12 || Math.abs(x2 - 2 / 3) > 1e-12)
        throw new Error(`a curved segment's x is its time: ${String(easing)}`)
    const v = 1 - u
    return 3 * u * v * (v * y1 + u * y2) + u * u * u
}
