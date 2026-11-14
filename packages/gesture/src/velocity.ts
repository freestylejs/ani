/**
 * The release-velocity contract. Pure: positions and times in, px/s out.
 *
 * - **Time domain.** Sample times are the input events' own `timeStamp` (ms),
 *   never the time a listener ran or a frame time: velocity describes the
 *   finger, not the page's scheduling.
 * - **Window.** The velocity is the mean over the most recent samples whose
 *   span is at least {@link VELOCITY_MIN_SPAN_MS} and at most
 *   {@link VELOCITY_WINDOW_MS}: the oldest sample inside the window that is at
 *   least the minimum span older than the newest. A shorter history reads
 *   `{ x: 0, y: 0 }`: a speed is never invented from one timer bucket.
 * - **Final-up sampling.** The release event's own position is a sample, so a
 *   flick that accelerates into the lift is measured up to the lift.
 * - **Output.** `{ x, y }` in px/s, the value a layout drive's
 *   `handle.release(velocity)` accepts.
 */

/** One pointer position at an input event's own time. */
export interface PointerSample {
    readonly x: number
    readonly y: number
    /** The event's `timeStamp`, in ms. */
    readonly time: number
}

/** A velocity in px/s. */
export interface Velocity {
    readonly x: number
    readonly y: number
}

/** Samples older than this (ms) before the newest are dropped. */
export const VELOCITY_WINDOW_MS = 80
/** The shortest span (ms) a velocity is measured over. */
export const VELOCITY_MIN_SPAN_MS = 8
/** The most samples a history keeps (memory bound under coalesced input). */
export const VELOCITY_MAX_SAMPLES = 32

const ZERO: Velocity = Object.freeze({ x: 0, y: 0 })

/**
 * Appends `sample` to `samples` under the contract's rules, in place: a
 * non-finite sample is ignored; one older than the newest is ignored (time
 * never runs backwards inside one history); one at the newest's time replaces
 * it (coalesced and final-up events can share a timer bucket: the latest
 * position wins, no zero-duration speed is made); then samples outside the
 * window, and beyond the memory bound, are dropped from the front.
 */
export function recordSample(
    samples: PointerSample[],
    sample: PointerSample
): void {
    if (
        !Number.isFinite(sample.x) ||
        !Number.isFinite(sample.y) ||
        !Number.isFinite(sample.time)
    )
        return
    const last = samples.at(-1)
    if (last && sample.time < last.time) return
    if (last && sample.time === last.time) samples[samples.length - 1] = sample
    else samples.push(sample)
    let stale = 0
    while (
        stale < samples.length - 1 &&
        samples[stale]!.time < sample.time - VELOCITY_WINDOW_MS
    )
        stale += 1
    const excess = samples.length - stale - VELOCITY_MAX_SAMPLES
    const drop = stale + Math.max(0, excess)
    if (drop > 0) samples.splice(0, drop)
}

/** The velocity (px/s) of a history built by {@link recordSample}. */
export function sampleVelocity(samples: readonly PointerSample[]): Velocity {
    const last = samples.at(-1)
    if (!last) return ZERO
    const first = samples.find((sample) => {
        const span = last.time - sample.time
        return span >= VELOCITY_MIN_SPAN_MS && span <= VELOCITY_WINDOW_MS
    })
    if (!first) return ZERO
    const seconds = (last.time - first.time) / 1000
    return { x: (last.x - first.x) / seconds, y: (last.y - first.y) / seconds }
}

/** A sample history with the contract's rules (see the module comment). */
export interface VelocityEstimator {
    /** Records one sample ({@link recordSample}). */
    add(sample: PointerSample): void
    /** Forgets the history (a clock discontinuity, a new gesture). */
    reset(): void
    /** The current velocity in px/s ({@link sampleVelocity}). */
    velocity(): Velocity
    /** The newest recorded sample, or `null` for an empty history. */
    readonly last: PointerSample | null
}

class SampleHistory implements VelocityEstimator {
    private readonly samples: PointerSample[] = []

    get last(): PointerSample | null {
        return this.samples.at(-1) ?? null
    }

    add(sample: PointerSample): void {
        recordSample(this.samples, sample)
    }

    reset(): void {
        this.samples.length = 0
    }

    velocity(): Velocity {
        return sampleVelocity(this.samples)
    }
}

/** A new, empty {@link VelocityEstimator}. */
export function createVelocityEstimator(): VelocityEstimator {
    return new SampleHistory()
}
