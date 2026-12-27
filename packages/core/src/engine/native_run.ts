import { createAniError } from '~/error'
import type { Sheet, SheetStyle, SheetWriter } from './sheet'

declare const __ANI_DEV__: boolean

/**
 * The longest native run, in seconds (C-5.8): a motion that lasts longer is
 * played as consecutive runs, the next one baked when one lands.
 */
export const NATIVE_HORIZON = 10

/**
 * The sampling step, in seconds: between keyframes the browser interpolates
 * linearly, so the drawn path is a chain of chords whose error is about
 * `|x″|·SAMPLE_RATE²/8`. At 1/120 s a 400 px spring of 0.5 s stays within 0.5 px.
 */
export const SAMPLE_RATE = 1 / 120

/** The most a run's first frame advances, in ms: one 60 Hz frame (C-5.9). */
const FIRST_FRAME_MS = 1000 / 60

/** Bisection steps that place a discrete switch: below 1 µs over 10 s. */
const SWITCH_STEPS = 24

/**
 * Switches of one declaration placed by bisection; past them a switch is
 * placed halfway between its samples (half a sample, about 4.2 ms, at most
 * from its time), so a declaration that switches often costs no bisection.
 */
const BISECTED_SWITCHES = 8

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

/** A hex colour in CSS text: one shape whatever its digits. */
const HEX = /#[0-9a-f]{3,8}\b/gi

/** A number in CSS text (C-5.8 compares the shape of values around them). */
const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi

/**
 * What two values must share to interpolate (C-5.8): their text with every
 * number and colour taken out. `translateX(4px)` and `translateX(9px)` share
 * it; `none` and `translateX(4px)` do not.
 */
function shapeOf(value: string): string {
    return value.replace(HEX, 'C').replace(NUMBER, '#')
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
    /** `performance.now()` at the command: the first frame's origin (C-5.9). */
    readonly #origin: number
    /** The most the first frame advances, in ms: one frame, or all of it for a chained run. */
    readonly #firstFrame: number
    readonly #constants: { element: Element; style: Record<string, string> }[] =
        []
    readonly #writer: SheetWriter
    #phase = PREPARED
    #frame: number | null = null
    #host: NativeRunHost | null = null
    /** The wall instant (ms) of a run that finished in its first frame. */
    #endedAt: number | null = null

    /**
     * Samples the sheet and builds every animation, playing nothing and
     * writing nothing: `activate` writes the declarations it keeps constant
     * through `writer`. Throws on a sheet a run cannot play. A run that
     * continues another passes the wall instant (ms) its τ = 0 belongs to,
     * the instant the other one ended: it shows the time since then in its
     * first frame, so consecutive runs keep one time base.
     */
    constructor(
        sheetAt: (time: number) => Sheet,
        from: number,
        until: number,
        writer: SheetWriter,
        continues?: number
    ) {
        this.from = from
        this.#horizon = Math.min(until - from, NATIVE_HORIZON)
        this.until = from + this.#horizon
        this.#writer = writer
        this.#origin = continues ?? performance.now()
        this.#firstFrame = continues === undefined ? FIRST_FRAME_MS : Infinity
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
        const declared = first.map((entry) => Object.keys(entry.style).sort())
        for (const sample of samples) {
            if (
                sample.length !== first.length ||
                sample.some((entry, i) => entry.element !== first[i]!.element)
            ) {
                throw invalid(
                    'a sheet must list the same elements, in the same order, at every time of a native run'
                )
            }
            sample.forEach((entry, i) => {
                const names = Object.keys(entry.style)
                const expected = declared[i]!
                if (
                    names.length !== expected.length ||
                    names.some((name) => !expected.includes(name))
                ) {
                    throw invalid(
                        'a sheet must list the same declarations of an element at every time of a native run (an absent value is written as an empty string)'
                    )
                }
            })
        }
        const constants = this.#constants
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
            /** Switches of shape, per declaration that interpolates between them. */
            const switches: Keyframe[][] = []
            const valueAt = (name: string) => (t: number) => {
                const entry = sheetAt(from + t)[index]
                if (entry?.element !== element)
                    throw invalid(
                        'a sheet must list the same elements, in the same order, at every time of a native run'
                    )
                if (!(name in entry.style))
                    throw invalid(
                        `a sheet must list the same declarations at every time of a native run: '${name}' is missing`
                    )
                return declarationOf(entry.style, name)
            }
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
                if (DISCRETE.has(name)) {
                    discrete.push(name)
                    continue
                }
                ;(COMPOSITED.has(name) ? composited : main).push(name)
                const shape = shapeOf(v0)
                if (values.some((v) => shapeOf(v) !== shape)) {
                    switches.push(
                        shapeSwitches(
                            name,
                            times,
                            values,
                            horizon,
                            valueAt(name)
                        )
                    )
                }
            }
            constants.push({ element, style: constant })
            for (const group of [composited, main]) {
                if (group.length === 0) continue
                const sampled = times.map((t, k) => {
                    const frame: Keyframe = { offset: offsetOf(t, horizon) }
                    for (const name of group)
                        frame[name] = animated.get(name)![k]!
                    return frame
                })
                const extra = switches
                    .filter((frames) => group.some((n) => n in frames[0]!))
                    .flat()
                plans.push({ element, keyframes: merged(sampled, extra) })
            }
            for (const name of discrete) {
                plans.push({
                    element,
                    keyframes: steps(
                        name,
                        times,
                        animated.get(name)!,
                        horizon,
                        valueAt(name)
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
    }

    /** Engine seconds the run is scheduled to show at wall instant `at` (ms, `performance.now()`). */
    time(at: number = performance.now()): number {
        return this.from + this.#tau(at)
    }

    /**
     * Pauses every animation at τ = 0, so the command's frame shows the
     * run's start (C-5.9), then writes the declarations the run keeps
     * constant: nothing is written for a run that could not activate.
     */
    activate(): void {
        try {
            for (const animation of this.#all()) animation.pause()
            for (const { element, style } of this.#constants)
                this.#writer.writeStyle(element, style)
        } catch (error) {
            for (const animation of this.#all()) animation.cancel()
            throw error
        }
    }

    /** The wall instant (ms) the run ends at, once it plays; `null` before. */
    get endsAt(): number | null {
        const start = msOf(this.#clock.startTime)
        return start === null ? this.#endedAt : start + this.#horizon * 1000
    }

    /** Starts the run at its first frame (C-5.9) and arms its landing. */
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
            this.#firstFrame
        )
        if (hold >= duration) {
            // a chained run past a stall: the next one goes on from here
            this.#endedAt = this.#origin + duration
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
 * that spans more than an end sample is held the same way, so `''` belongs
 * where the value it stands for is the one held (a fade that has reached
 * its rest); a discrete declaration would switch at the wrong time and
 * throws. An absence between two values cannot be animated and throws.
 */
function filled(name: string, values: string[]): string[] {
    const first = values.findIndex((v) => v !== '')
    if (first < 0) return values
    let last = values.length - 1
    while (values[last] === '') last--
    if (DISCRETE.has(name) && (first > 1 || last < values.length - 2)) {
        // held, the switch to or from the absence would move to an end
        throw invalid(
            `a native run cannot switch '${name}' to or from an absence: give it a value from its first to its last sample`
        )
    }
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
    let bisected = 0
    for (let k = 0; k + 1 < times.length; k++) {
        const before = valueAt(k)
        const after = valueAt(k + 1)
        if (before === after) continue
        let lo = times[k]!
        let hi = times[k + 1]!
        if (bisected++ < BISECTED_SWITCHES) {
            for (let i = 0; i < SWITCH_STEPS; i++) {
                const mid = (lo + hi) / 2
                if (at(mid) === before) lo = mid
                else hi = mid
            }
        } else hi = (lo + hi) / 2
        const offset = offsetOf(hi, horizon)
        frames.push({ offset, [name]: before }, { offset, [name]: after })
    }
    frames.push({ offset: 1, [name]: valueAt(times.length - 1) })
    return frames
}

/**
 * Where an interpolating declaration changes shape (`none` and a transform
 * list, a clip with and without a corner): a pair of keyframes at the switch,
 * the last value of the old shape and the first of the new, so each side
 * interpolates within its shape and the switch is exact (C-5.8).
 */
function shapeSwitches(
    name: string,
    times: readonly number[],
    values: readonly string[],
    horizon: number,
    at: (t: number) => string
): Keyframe[] {
    const frames: Keyframe[] = []
    let bisected = 0
    for (let k = 0; k + 1 < times.length; k++) {
        const shape = shapeOf(values[k]!)
        if (shapeOf(values[k + 1]!) === shape) continue
        let lo = times[k]!
        let hi = times[k + 1]!
        let before = values[k]!
        let after = values[k + 1]!
        if (bisected++ < BISECTED_SWITCHES) {
            for (let i = 0; i < SWITCH_STEPS; i++) {
                const mid = (lo + hi) / 2
                const value = at(mid)
                if (shapeOf(value) === shape) {
                    lo = mid
                    before = value
                } else {
                    hi = mid
                    after = value
                }
            }
        } else hi = (lo + hi) / 2
        const offset = offsetOf(hi, horizon)
        frames.push({ offset, [name]: before }, { offset, [name]: after })
    }
    return frames
}

/**
 * Sample keyframes with switch pairs placed among them by offset; a pair
 * goes before a sample at its offset, so the sample shows the new shape.
 */
function merged(sampled: Keyframe[], extra: Keyframe[]): Keyframe[] {
    if (extra.length === 0) return sampled
    const pairs = [...extra].sort(
        (a, b) => (a.offset as number) - (b.offset as number)
    )
    const out: Keyframe[] = []
    let p = 0
    for (const frame of sampled) {
        while (
            p < pairs.length &&
            (pairs[p]!.offset as number) <= (frame.offset as number)
        )
            out.push(pairs[p++]!)
        out.push(frame)
    }
    while (p < pairs.length) out.push(pairs[p++]!)
    return out
}

function invalid(message: string): TypeError {
    return createAniError(
        TypeError,
        'ANI_INVALID_CONFIG',
        __ANI_DEV__ ? `[FrameEngine] ${message}.` : ''
    )
}
