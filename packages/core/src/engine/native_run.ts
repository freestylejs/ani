import { SAMPLE_RATE } from '~/ani/waapi/sampling'
import { createAniError } from '~/error'
import type { Sheet, SheetStyle, SheetWriter } from './sheet'

declare const __ANI_DEV__: boolean

/**
 * The longest native run, in seconds (C-5.8): a motion that lasts longer is
 * played as consecutive runs, the next one baked when one lands.
 */
export const NATIVE_HORIZON = 10

/** The most a run's first frame advances, in ms: one 60 Hz frame (C-11.7). */
const FIRST_FRAME_MS = 1000 / 60

/** Bisection steps that place a discrete switch: below 1 µs over 10 s. */
const SWITCH_STEPS = 24

/** Times closer than this to the horizon are the horizon (float noise of `k · step`). */
const GRID_EPSILON = 1e-9

/**
 * Properties the browsers run on their compositor (C-5.8): Chromium's and
 * WebKit's accelerated sets agree on these. They share one animation per
 * element, apart from every other property, so a main-thread property never
 * takes them off the compositor.
 */
const COMPOSITED = new Set([
    'transform',
    'opacity',
    'filter',
    'backdropFilter',
    'translate',
    'scale',
    'rotate',
])

/** Properties whose values switch rather than interpolate: placed as exact steps. */
const DISCRETE = new Set([
    'visibility',
    'pointerEvents',
    'zIndex',
    'display',
    'contentVisibility',
    'overflow',
    'cursor',
])

/** A number in CSS text (C-5.8 compares the shape of values around them). */
const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi

function shapeOf(value: string): string {
    return value.replace(NUMBER, '#')
}

function msOf(time: CSSNumberish | null | undefined): number | null {
    return typeof time === 'number' ? time : null
}

/** What a run calls back into: its engine, which owns the landing. */
export interface NativeRunHost {
    landed(run: NativeRun): void
}

/** Whether the platform has what a native run needs. */
export function nativePlatform(): boolean {
    return (
        typeof KeyframeEffect === 'function' &&
        typeof Animation === 'function' &&
        typeof requestAnimationFrame === 'function' &&
        typeof document !== 'undefined' &&
        document.timeline != null
    )
}

const PREPARED = 0
const PLAYED = 1
const FINISHED = 2
const OVER = 3

/**
 * One native run of a sheet-based engine (ARCHITECTURE C-5.8): the engine's
 * sheet from `from` to `until` (engine seconds), sampled every
 * `SAMPLE_RATE`, played as keyframes on the document timeline with a
 * targetless clock that maps wall time back to engine time.
 */
export class NativeRun {
    /** Engine time of τ = 0. */
    readonly from: number
    /** Engine time the run lands at: `from` plus its horizon. */
    readonly until: number
    readonly #horizon: number
    readonly #animations: Animation[] = []
    readonly #clock: Animation
    /** `performance.now()` at the command: the first frame's origin (C-11.7). */
    readonly #origin: number
    #phase = PREPARED
    #frame: number | null = null
    #host: NativeRunHost | null = null

    /**
     * Samples the sheet and builds every animation, playing nothing; the
     * declarations it keeps constant are written inline through `writer`.
     * Throws (and writes nothing) on a sheet a run cannot play.
     */
    constructor(
        sheetAt: (time: number) => Sheet,
        from: number,
        until: number,
        writer: SheetWriter
    ) {
        this.from = from
        this.#horizon = Math.min(until - from, NATIVE_HORIZON)
        this.until = from + this.#horizon
        this.#origin = performance.now()
        const horizon = this.#horizon
        const times: number[] = []
        for (let k = 0; ; k++) {
            const t = k * SAMPLE_RATE
            if (k > 0 && t >= horizon - GRID_EPSILON) break
            times.push(t)
        }
        times.push(horizon)
        const samples = times.map((t) => sheetAt(from + t))
        const first = samples[0]!
        for (const sample of samples) {
            if (
                sample.length !== first.length ||
                sample.some((entry, i) => entry.element !== first[i]!.element)
            ) {
                throw invalid(
                    'a sheet must list the same elements, in the same order, at every time of a native run'
                )
            }
        }
        const constants: { element: Element; style: Record<string, string> }[] =
            []
        const plans: {
            element: Element
            keyframes: Keyframe[]
        }[] = []
        first.forEach(({ element }, index) => {
            const names = new Set<string>()
            for (const sample of samples)
                for (const name in sample[index]!.style) names.add(name)
            const constant: Record<string, string> = {}
            const animated = new Map<string, readonly string[]>()
            const composited: string[] = []
            const main: string[] = []
            const discrete: string[] = []
            for (const name of names) {
                const values = filled(
                    name,
                    samples.map((s) => declarationOf(s[index]!.style, name))
                )
                const v0 = values[0]!
                if (values.every((v) => v === v0)) {
                    constant[name] = v0
                    continue
                }
                animated.set(name, values)
                const shape = shapeOf(v0)
                if (
                    DISCRETE.has(name) ||
                    values.some((v) => shapeOf(v) !== shape)
                ) {
                    discrete.push(name)
                } else if (COMPOSITED.has(name)) composited.push(name)
                else main.push(name)
            }
            constants.push({ element, style: constant })
            for (const group of [composited, main]) {
                if (group.length === 0) continue
                plans.push({
                    element,
                    keyframes: times.map((t, k) => {
                        const frame: Keyframe = { offset: offsetOf(t, horizon) }
                        for (const name of group)
                            frame[name] = animated.get(name)![k]!
                        return frame
                    }),
                })
            }
            for (const name of discrete) {
                plans.push({
                    element,
                    keyframes: steps(
                        name,
                        times,
                        animated.get(name)!,
                        horizon,
                        (t) => declarationOf(sheetAt(from + t)[index]!.style, name)
                    ),
                })
            }
        })
        const duration = horizon * 1000
        for (const { element, keyframes } of plans) {
            this.#animations.push(
                new Animation(
                    new KeyframeEffect(element, keyframes, {
                        duration,
                        // the end is held until the landing writes it inline
                        fill: 'forwards',
                    }),
                    document.timeline
                )
            )
        }
        this.#clock = new Animation(
            new KeyframeEffect(null, null, { duration }),
            document.timeline
        )
        for (const { element, style } of constants)
            writer.writeStyle(element, style)
    }

    /** Engine seconds the run is scheduled to show at wall instant `at` (ms, `performance.now()`). */
    time(at: number = performance.now()): number {
        return this.from + this.#tau(at)
    }

    /** Pauses every animation at τ = 0, so the command's frame shows the run's start (C-11.4). */
    activate(): void {
        const activated: Animation[] = []
        try {
            for (const animation of this.#all()) {
                animation.pause()
                activated.push(animation)
            }
        } catch (error) {
            for (const animation of activated) animation.cancel()
            throw error
        }
    }

    /** Starts the run at its first frame (C-11.7) and arms its landing. */
    start(host: NativeRunHost): void {
        this.#host = host
        this.#clock.finished.then(
            () => {
                if (this.#phase === PLAYED) this.#finish()
            },
            // cancel() surfaces as a rejection; the canceller owns the outcome
            () => undefined
        )
        this.#frame = requestAnimationFrame((timestamp) => {
            this.#frame = null
            this.#first(timestamp)
        })
    }

    /** Ends the run: no frame, no landing, every animation cancelled. */
    cancel(): void {
        this.#phase = OVER
        if (this.#frame !== null) {
            cancelAnimationFrame(this.#frame)
            this.#frame = null
        }
        for (const animation of this.#all()) animation.cancel()
    }

    /** The element animations of the run (for tests and instruments). */
    get animations(): readonly Animation[] {
        return this.#animations
    }

    #tau(at: number): number {
        if (this.#phase === FINISHED) return this.#horizon
        if (this.#phase !== PLAYED) return 0
        const start = msOf(this.#clock.startTime)
        if (start === null) {
            const held = msOf(this.#clock.currentTime)
            return held === null ? 0 : held / 1000
        }
        return Math.min(this.#horizon, Math.max(0, (at - start) / 1000))
    }

    #first(timestamp: number): void {
        if (this.#phase !== PREPARED) return
        const duration = this.#horizon * 1000
        const hold = Math.min(
            Math.max(0, timestamp - this.#origin),
            FIRST_FRAME_MS
        )
        if (hold >= duration) {
            for (const animation of this.#all())
                animation.currentTime = duration
            this.#finish()
            return
        }
        this.#phase = PLAYED
        // one callback for all: the browser gives them one start time
        for (const animation of this.#all()) {
            animation.currentTime = hold
            animation.play()
        }
    }

    #finish(): void {
        this.#phase = FINISHED
        this.#host?.landed(this)
    }

    #all(): Animation[] {
        return [this.#clock, ...this.#animations]
    }
}

function declarationOf(style: SheetStyle, name: string): string {
    return style[name] ?? ''
}

/**
 * A declaration's values over a run, with an absence (`''`) at either end
 * held at the nearest value given (C-5.8): an element that wears a
 * declaration only while it moves (a clip, a press) shows that value up to
 * the run's start or end, where the inline write takes it off. An absence
 * between two values cannot be animated and throws.
 */
function filled(name: string, values: string[]): string[] {
    const first = values.findIndex((v) => v !== '')
    if (first < 0) return values
    let last = values.length - 1
    while (values[last] === '') last--
    for (let k = first; k <= last; k++) {
        if (values[k] === '') {
            throw invalid(
                `a native run cannot animate '${name}' through an absence: give it a value from its first to its last`
            )
        }
    }
    return values.map((v, k) =>
        k < first ? values[first]! : k > last ? values[last]! : v
    )
}

function offsetOf(t: number, horizon: number): number {
    return horizon > 0 ? Math.min(1, t / horizon) : 1
}

/**
 * A discrete property's keyframes: its value held between exact switches,
 * each placed by bisection between the samples it falls between (C-5.8).
 */
function steps(
    name: string,
    times: readonly number[],
    values: readonly string[],
    horizon: number,
    at: (t: number) => string
): Keyframe[] {
    const valueAt = (k: number) => values[k]!
    const frames: Keyframe[] = [{ offset: 0, [name]: valueAt(0) }]
    for (let k = 0; k + 1 < times.length; k++) {
        const before = valueAt(k)
        const after = valueAt(k + 1)
        if (before === after) continue
        let lo = times[k]!
        let hi = times[k + 1]!
        for (let i = 0; i < SWITCH_STEPS; i++) {
            const mid = (lo + hi) / 2
            if (at(mid) === before) lo = mid
            else hi = mid
        }
        const offset = offsetOf(hi, horizon)
        frames.push({ offset, [name]: before }, { offset, [name]: after })
    }
    frames.push({ offset: 1, [name]: valueAt(times.length - 1) })
    return frames
}

function invalid(message: string): TypeError {
    return createAniError(
        TypeError,
        'ANI_INVALID_CONFIG',
        __ANI_DEV__ ? `[FrameEngine] ${message}.` : ''
    )
}
