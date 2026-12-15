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
 *
 * The package's own histories are {@link SampleRing}s: fixed typed storage, so
 * recording a sample allocates nothing (G-11.2, "Hot path"). The array helpers
 * below apply the same rules to a caller's array (the public
 * {@link recordSample} and {@link sampleVelocity}).
 */
import type { Velocity } from '../types'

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

const ZERO: Velocity = /*@__PURE__*/ Object.freeze({ x: 0, y: 0 })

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

/** A time-ordered history, oldest first: an array of samples or a {@link SampleRing}. */
interface TimeSeries {
    readonly length: number
    timeAt(index: number): number
}

/**
 * The index of the sample the newest one is measured against, or −1 when the
 * contract reads 0 (window first, then the fallback). The one implementation
 * of the window and fallback rules, for arrays and rings alike.
 */
function windowBase(series: TimeSeries): number {
    const newest = series.length - 1
    if (newest < 1) return -1
    const now = series.timeAt(newest)
    let windowed = -1
    let nearest = -1
    for (let i = newest - 1; i >= 0; i--) {
        const span = now - series.timeAt(i)
        if (span < VELOCITY_MIN_SPAN_MS) continue
        if (nearest < 0) nearest = i
        if (span > VELOCITY_WINDOW_MS) break
        windowed = i
    }
    if (windowed >= 0) return windowed
    if (nearest >= 0 && now - series.timeAt(nearest) <= VELOCITY_FALLBACK_MS)
        return nearest
    return -1
}

/** {@link windowBase} of an array of timed samples. */
export function baseIndex(samples: readonly Timed[]): number {
    return windowBase({
        length: samples.length,
        timeAt: (index) => samples[index]!.time,
    })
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

/**
 * A fixed-capacity sample history under the contract's rules (G-6.1), the
 * package's own storage (G-11.2, "Hot path"): {@link VELOCITY_MAX_SAMPLES}
 * positions and times in typed arrays, oldest first from `head`. Recording,
 * shifting and reading a rate allocate nothing; only {@link velocity} returns
 * a new {@link Velocity}. A scalar history (scale, angle) uses `x` alone.
 *
 * It keeps exactly what {@link recordSample} keeps in an array: a non-finite
 * sample is ignored; an equal time replaces the newest; an older time is a
 * clock discontinuity that forgets the speed and keeps the new position;
 * samples older than {@link VELOCITY_FALLBACK_MS} before the newest are
 * dropped, always keeping the newest; at capacity the oldest goes.
 */
export class SampleRing implements TimeSeries {
    private readonly xs = new Float64Array(VELOCITY_MAX_SAMPLES)
    private readonly ys = new Float64Array(VELOCITY_MAX_SAMPLES)
    private readonly times = new Float64Array(VELOCITY_MAX_SAMPLES)
    /** The slot of the oldest sample. */
    private head = 0
    private count = 0

    /** The number of samples kept. */
    get length(): number {
        return this.count
    }

    /** The slot of the `index`-th sample, oldest first. */
    private slot(index: number): number {
        const slot = this.head + index
        return slot < VELOCITY_MAX_SAMPLES ? slot : slot - VELOCITY_MAX_SAMPLES
    }

    timeAt(index: number): number {
        return this.times[this.slot(index)]!
    }

    xAt(index: number): number {
        return this.xs[this.slot(index)]!
    }

    yAt(index: number): number {
        return this.ys[this.slot(index)]!
    }

    /** Forgets every sample. */
    clear(): void {
        this.head = 0
        this.count = 0
    }

    /** Records one sample under the contract's rules (see the class comment). */
    record(x: number, y: number, time: number): void {
        if (
            !Number.isFinite(x) ||
            !Number.isFinite(y) ||
            !Number.isFinite(time)
        )
            return
        if (this.count > 0) {
            const newest = this.slot(this.count - 1)
            const last = this.times[newest]!
            if (time === last) {
                this.xs[newest] = x
                this.ys[newest] = y
                return
            }
            if (time < last) this.clear()
        }
        if (this.count === VELOCITY_MAX_SAMPLES) this.dropOldest()
        const slot = this.slot(this.count)
        this.xs[slot] = x
        this.ys[slot] = y
        this.times[slot] = time
        this.count += 1
        // times rise strictly, so the stale samples are the oldest ones
        while (
            this.count > 1 &&
            this.times[this.head]! < time - VELOCITY_FALLBACK_MS
        )
            this.dropOldest()
    }

    private dropOldest(): void {
        this.head = this.slot(1)
        this.count -= 1
    }

    /** Moves every kept position by (`dx`, `dy`) in place (re-anchoring, G-2.5). */
    shift(dx: number, dy: number): void {
        for (let i = 0; i < this.count; i++) {
            const slot = this.slot(i)
            this.xs[slot] = this.xs[slot]! + dx
            this.ys[slot] = this.ys[slot]! + dy
        }
    }

    /**
     * Whether the history is empty or its newest sample is more than
     * {@link VELOCITY_FALLBACK_MS} before `now`: a stopped pointer, which
     * reads 0.
     */
    isStaleAt(now: number): boolean {
        return (
            this.count === 0 ||
            now - this.timeAt(this.count - 1) > VELOCITY_FALLBACK_MS
        )
    }

    /** The `x` rate per second (a scalar history's rate); 0 when the contract reads 0. */
    rateX(): number {
        const base = windowBase(this)
        return base < 0 ? 0 : this.rate(this.xs, base)
    }

    /** The velocity in px/s under the contract ({@link sampleVelocity}). */
    velocity(): Velocity {
        const base = windowBase(this)
        if (base < 0) return ZERO
        return { x: this.rate(this.xs, base), y: this.rate(this.ys, base) }
    }

    /** The mean rate per second of `values` from the `base`-th sample to the newest. */
    private rate(values: Float64Array, base: number): number {
        const newest = this.count - 1
        const seconds = (this.timeAt(newest) - this.timeAt(base)) / 1000
        return (values[this.slot(newest)]! - values[this.slot(base)]!) / seconds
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
    private readonly ring = new SampleRing()

    get last(): PointerSample | null {
        const newest = this.ring.length - 1
        if (newest < 0) return null
        return {
            x: this.ring.xAt(newest),
            y: this.ring.yAt(newest),
            time: this.ring.timeAt(newest),
        }
    }

    add(sample: PointerSample): void {
        this.ring.record(sample.x, sample.y, sample.time)
    }

    reset(): void {
        this.ring.clear()
    }

    velocity(): Velocity {
        return this.ring.velocity()
    }
}

/** A new, empty {@link VelocityEstimator}. */
export function createVelocityEstimator(): VelocityEstimator {
    return new SampleHistory()
}
