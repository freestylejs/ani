import type { Channel } from '~/engine/channel'
import { createAniError } from '~/error'
import { SAMPLE_RATE } from './sampling'

declare const __ANI_DEV__: boolean

/** The longest native run, in seconds: a later settle throws (ARCHITECTURE C-11.6). */
export const MAX_HORIZON = 10

/** Times closer than this to the horizon are the horizon (float noise of `k · step`). */
const GRID_EPSILON = 1e-9

/**
 * A run's Channels sampled on the native grid of its local time τ: the
 * keyframes of every bound element are formatted from these numbers.
 */
export interface SampledRun {
    /** Seconds from τ = 0 to the latest settle of the run's Channels. */
    readonly horizon: number
    /** τ of each keyframe: 0, every `SAMPLE_RATE`, then the horizon. */
    readonly times: readonly number[]
    /**
     * Per keyframe, the value of each Channel in Channel order. Each equals
     * `Channel.valueAt` at its time; the last frame is the targets exactly.
     */
    readonly frames: readonly (readonly number[])[]
    /**
     * Per segment (keyframe `i` to `i + 1`), the easing the browser applies:
     * `[y1, y2]` for `cubic-bezier(1/3, y1, 2/3, y2)`, `null` for linear.
     * Absent when every segment is linear (C-11.6).
     */
    readonly curves?: readonly (Curve | null)[] | undefined
}

/**
 * A segment's easing `cubic-bezier(1/3, y1, 2/3, y2)`. With those x control
 * points the curve's x is the segment's own time, so its y is the cubic
 * Hermite in τ of the segment's end values and end velocities (C-11.6).
 */
export type Curve = readonly [y1: number, y2: number]

/** The progress of `cubic-bezier(1/3, y1, 2/3, y2)` at time fraction `u`. */
export function curveAt(curve: Curve, u: number): number {
    const v = 1 - u
    return 3 * u * v * (v * curve[0] + u * curve[1]) + u * u * u
}

/**
 * The horizon of Channels launched at τ = 0: their latest `settlesAt` (0 when
 * every Channel is already at rest on its target). Throws `RangeError`
 * `ANI_INVALID_CONFIG` above `MAX_HORIZON`, including a spring that never
 * settles: a native run never degrades (C-11.6).
 */
export function horizonOf(channels: readonly Channel[]): number {
    let horizon = 0
    for (const c of channels) {
        if (c.settlesAt > horizon) horizon = c.settlesAt
    }
    if (!(horizon <= MAX_HORIZON)) {
        throw createAniError(
            RangeError,
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? `[waapiFollow] the spring settles after ${String(horizon)} s; a native run lasts at most ${MAX_HORIZON} s. Lower \`bounce\` or shorten \`duration\`, or use follow().`
                : ''
        )
    }
    return horizon
}

/**
 * Samples Channels launched at τ = 0 every `SAMPLE_RATE` and at their horizon
 * (C-11.6). Pure: no DOM, no clock.
 */
export function sampleRun(channels: readonly Channel[]): SampledRun {
    const horizon = horizonOf(channels)
    const times: number[] = []
    const frames: number[][] = []
    if (horizon > 0) {
        // the launch sample is kept however short the run; later grid points
        // that coincide with the horizon are the horizon
        for (let k = 0; ; k++) {
            const t = k * SAMPLE_RATE
            if (k > 0 && t >= horizon - GRID_EPSILON) break
            times.push(t)
            frames.push(channels.map((c) => c.valueAt(t)))
        }
    }
    times.push(horizon)
    frames.push(channels.map((c) => c.target))
    return { horizon, times, frames }
}

/**
 * Drops keyframes from `run` while the drawn path stays within
 * `limits[i]` of the full run on Channel `i` at every one of its times.
 *
 * The browser draws chords between keyframes, so two chord chains differ most
 * at their breakpoints: checking the dropped samples bounds the change at
 * every instant. A chord from anchor `a` to sample `b` is allowed when its
 * slope lies, per Channel, inside the cone of every sample between them
 * (`[(x - limit - x_a) / dt, (x + limit - x_a) / dt]`), so one pass suffices.
 * The first and last samples are always kept; times and values of the kept
 * samples are untouched.
 */
export function thinRun(
    run: SampledRun,
    limits: readonly number[]
): SampledRun {
    const { times, frames } = run
    const n = times.length
    if (n <= 2) return run
    const lanes = limits.length
    const keepTimes: number[] = [times[0]!]
    const keepFrames: (readonly number[])[] = [frames[0]!]
    const lo = new Array<number>(lanes)
    const hi = new Array<number>(lanes)
    let a = 0
    let b = 1
    lo.fill(-Number.POSITIVE_INFINITY)
    hi.fill(Number.POSITIVE_INFINITY)
    while (b < n) {
        // can the chord a→b stand for every sample strictly between them?
        const ta = times[a]!
        const fa = frames[a]!
        const dt = times[b]! - ta
        let fits = true
        for (let k = 0; k < lanes; k++) {
            const slope = (frames[b]![k]! - fa[k]!) / dt
            if (!(slope >= lo[k]! && slope <= hi[k]!)) {
                fits = false
                break
            }
        }
        if (!fits) {
            // keep b - 1 and start a new chord there
            a = b - 1
            keepTimes.push(times[a]!)
            keepFrames.push(frames[a]!)
            lo.fill(-Number.POSITIVE_INFINITY)
            hi.fill(Number.POSITIVE_INFINITY)
            continue
        }
        // b becomes an interior candidate: narrow the cone by its limits
        for (let k = 0; k < lanes; k++) {
            const x = frames[b]![k]! - fa[k]!
            const l = (x - limits[k]!) / dt
            const h = (x + limits[k]!) / dt
            if (l > lo[k]!) lo[k] = l
            if (h < hi[k]!) hi[k] = h
        }
        b++
    }
    keepTimes.push(times[n - 1]!)
    keepFrames.push(frames[n - 1]!)
    return { horizon: run.horizon, times: keepTimes, frames: keepFrames }
}

/**
 * Drops keyframes from `run` (sampled from `channels`) while the drawn path
 * stays within `limits[i]` of Channel `i`: at every dropped sample and at
 * the middle of every sampling step it spans (C-11.6). A kept segment is
 * linear when its chord stays within the limits at the dropped samples (as
 * `thinRun`), else a curve: the cubic Hermite in τ of the segment's ends on
 * the Channel that moves most across it, applied to every Channel as one
 * `cubic-bezier` progress. Channels whose paths are proportional over the
 * segment (every Channel of a run launched from rest) take long curved
 * segments; any other falls back to shorter ones. Segments are extended
 * greedily from the first sample. Times and values of the kept samples are
 * untouched, and the first and last are always kept.
 */
export function fitRun(
    run: SampledRun,
    limits: readonly number[],
    channels: readonly Channel[]
): SampledRun {
    const { times, frames } = run
    const n = times.length
    if (n <= 2) return run
    const lanes = limits.length
    const mids: (readonly number[])[] = new Array(n - 1)
    for (let k = 0; k < n - 1; k++) {
        const t = (times[k]! + times[k + 1]!) / 2
        mids[k] = channels.map((c) => c.valueAt(t))
    }
    const speeds: (readonly number[] | undefined)[] = new Array(n)
    const speedAt = (k: number): readonly number[] =>
        (speeds[k] ??= channels.map((c) => c.velocityAt(times[k]!)))
    const chordFits = (a: number, b: number): boolean => {
        const ta = times[a]!
        const dt = times[b]! - ta
        const fa = frames[a]!
        const fb = frames[b]!
        for (let k = a + 1; k < b; k++) {
            const u = (times[k]! - ta) / dt
            const fk = frames[k]!
            for (let i = 0; i < lanes; i++) {
                const drawn = fa[i]! + (fb[i]! - fa[i]!) * u
                if (!(Math.abs(drawn - fk[i]!) <= limits[i]!)) return false
            }
        }
        return true
    }
    const curveFits = (a: number, b: number): Curve | null => {
        const ta = times[a]!
        const dt = times[b]! - ta
        const fa = frames[a]!
        const fb = frames[b]!
        let lane = -1
        let reach = 1
        for (let i = 0; i < lanes; i++) {
            const r = Math.abs(fb[i]! - fa[i]!) / limits[i]!
            if (r > reach) {
                reach = r
                lane = i
            }
        }
        // a curve needs a progress: some Channel must cross its limit
        if (lane < 0) return null
        const span = fb[lane]! - fa[lane]!
        const y1 = (speedAt(a)[lane]! * dt) / (3 * span)
        const y2 = 1 - (speedAt(b)[lane]! * dt) / (3 * span)
        if (!Number.isFinite(y1) || !Number.isFinite(y2)) return null
        const curve: Curve = [y1, y2]
        const fits = (u: number, want: readonly number[]): boolean => {
            const p = curveAt(curve, u)
            for (let i = 0; i < lanes; i++) {
                const drawn = fa[i]! + (fb[i]! - fa[i]!) * p
                if (!(Math.abs(drawn - want[i]!) <= limits[i]!)) return false
            }
            return true
        }
        for (let k = a; k < b; k++) {
            if (k > a && !fits((times[k]! - ta) / dt, frames[k]!)) return null
            const mid = (times[k]! + times[k + 1]!) / 2
            if (!fits((mid - ta) / dt, mids[k]!)) return null
        }
        return curve
    }
    const keepTimes: number[] = [times[0]!]
    const keepFrames: (readonly number[])[] = [frames[0]!]
    const curves: (Curve | null)[] = []
    let curved = false
    let a = 0
    while (a < n - 1) {
        let b = a + 1
        let curve: Curve | null = null
        for (let c = a + 2; c < n; c++) {
            if (chordFits(a, c)) {
                b = c
                curve = null
                continue
            }
            const fit = curveFits(a, c)
            if (fit === null) break
            b = c
            curve = fit
        }
        if (curve !== null) curved = true
        curves.push(curve)
        keepTimes.push(times[b]!)
        keepFrames.push(frames[b]!)
        a = b
    }
    return curved
        ? {
              horizon: run.horizon,
              times: keepTimes,
              frames: keepFrames,
              curves,
          }
        : { horizon: run.horizon, times: keepTimes, frames: keepFrames }
}
