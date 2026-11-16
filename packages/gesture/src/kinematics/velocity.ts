/**
 * The velocity contract (G-6.1). Pure: positions and times in, px/s out.
 *
 * - **Time.** Samples carry the input events' own `timeStamp` (ms), never the
 *   time a listener ran or a frame time.
 * - **Window.** The velocity is the mean between the newest sample and the
 *   oldest sample at least {@link VELOCITY_MIN_SPAN_MS} and at most
 *   {@link VELOCITY_WINDOW_MS} older.
 * - **Fallback.** With no sample in that range, the nearest sample at least
 *   {@link VELOCITY_MIN_SPAN_MS} older is used when it is at most
 *   {@link VELOCITY_FALLBACK_MS} older; otherwise the velocity is 0 (the
 *   pointer stopped, or its timestamps cannot be trusted).
 * - **Memory.** A history keeps every sample within
 *   {@link VELOCITY_FALLBACK_MS} of the newest, at most
 *   {@link VELOCITY_MAX_SAMPLES}.
 * - **Samples.** Equal times keep the latest position (no zero-duration speed);
 *   a sample older than the newest is a clock discontinuity, which resets the
 *   speed but keeps the position.
 *
 * The three constants are provisional until a real 60 Hz touch drag is
 * recorded (ARCHITECTURE.md §12).
 */
import type { Point, Velocity } from '../types'

/** One position at an input event's own time. */
export interface PointerSample {
    readonly x: number
    readonly y: number
    /** The event's `timeStamp`, in ms. */
    readonly time: number
}

/** The longest span (ms) the windowed mean is taken over. */
export const VELOCITY_WINDOW_MS = 32
/** The shortest span (ms) a velocity is measured over. */
export const VELOCITY_MIN_SPAN_MS = 8
/** The oldest (ms) a fallback sample, and any kept sample, may be. */
export const VELOCITY_FALLBACK_MS = 100
/** The most samples a history keeps (a memory bound under coalesced input). */
export const VELOCITY_MAX_SAMPLES = 32

const ZERO: Velocity = Object.freeze({ x: 0, y: 0 })

/** Something stamped with a time: a position sample or a scalar sample. */
export interface Timed {
    readonly time: number
}

/**
 * Appends `sample` to `samples` in place under the contract's rules. A
 * non-finite time is ignored (the caller ends such a pointer with `'input'`).
 */
export function recordTimed<T extends Timed>(samples: T[], sample: T): void {
    if (!Number.isFinite(sample.time)) return
    const last = samples[samples.length - 1]
    if (last && sample.time < last.time) samples.length = 0
    if (last && sample.time === last.time) samples[samples.length - 1] = sample
    else samples.push(sample)
    let stale = 0
    while (
        stale < samples.length - 1 &&
        samples[stale]!.time < sample.time - VELOCITY_FALLBACK_MS
    )
        stale += 1
    const drop = Math.max(stale, samples.length - VELOCITY_MAX_SAMPLES)
    if (drop > 0) samples.splice(0, drop)
}

/**
 * The index of the sample the newest one is measured against, or −1 when the
 * contract reads 0 (window first, then the fallback).
 */
export function baseIndex(samples: readonly Timed[]): number {
    const newest = samples.length - 1
    if (newest < 1) return -1
    const now = samples[newest]!.time
    let windowed = -1
    let nearest = -1
    for (let i = newest - 1; i >= 0; i--) {
        const span = now - samples[i]!.time
        if (span < VELOCITY_MIN_SPAN_MS) continue
        if (nearest < 0) nearest = i
        if (span > VELOCITY_WINDOW_MS) break
        windowed = i
    }
    if (windowed >= 0) return windowed
    if (nearest >= 0 && now - samples[nearest]!.time <= VELOCITY_FALLBACK_MS)
        return nearest
    return -1
}

/** Appends a position sample (non-finite coordinates are ignored). */
export function recordSample(
    samples: PointerSample[],
    sample: PointerSample
): void {
    if (!Number.isFinite(sample.x) || !Number.isFinite(sample.y)) return
    recordTimed(samples, sample)
}

/** The velocity (px/s) of a history built by {@link recordSample}. */
export function sampleVelocity(samples: readonly PointerSample[]): Velocity {
    const base = baseIndex(samples)
    if (base < 0) return ZERO
    const last = samples[samples.length - 1]!
    const first = samples[base]!
    const seconds = (last.time - first.time) / 1000
    return { x: (last.x - first.x) / seconds, y: (last.y - first.y) / seconds }
}

/** Shifts every sample by `delta` in place (re-anchoring, G-2.5). */
export function shiftSamples(samples: PointerSample[], delta: Point): void {
    for (let i = 0; i < samples.length; i++) {
        const s = samples[i]!
        samples[i] = { x: s.x + delta.x, y: s.y + delta.y, time: s.time }
    }
}

/** A sample history with the contract's rules (see the module comment). */
export interface VelocityEstimator {
    /** Records one sample ({@link recordSample}). */
    add(sample: PointerSample): void
    /** Forgets the history (a new gesture). */
    reset(): void
    /** The current velocity in px/s ({@link sampleVelocity}). */
    velocity(): Velocity
    /** The newest recorded sample, or `null` for an empty history. */
    readonly last: PointerSample | null
}

class SampleHistory implements VelocityEstimator {
    private readonly samples: PointerSample[] = []

    get last(): PointerSample | null {
        return this.samples[this.samples.length - 1] ?? null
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
