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
    lo.fill(Number.NEGATIVE_INFINITY)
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
            lo.fill(Number.NEGATIVE_INFINITY)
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
