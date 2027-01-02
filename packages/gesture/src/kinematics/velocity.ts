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

/** `x`, `y` and `time` of each slot, side by side. */
const STRIDE = 3
const NONE = /*@__PURE__*/ new Float64Array(0)

/**
 * `x`, `y` and `time` of the sample {@link SampleRing.take} records. The hot
 * path writes them here: the engine allocates a box for a fractional number
 * given to a call it did not inline, and never for one in typed memory.
 */
export const NEXT = /*@__PURE__*/ new Float64Array(STRIDE)

/**
 * A fixed-capacity sample history under the contract's rules (G-6.1), the
 * package's own storage (G-11.2, "Hot path"): {@link VELOCITY_MAX_SAMPLES}
 * samples in one typed array, oldest first from `head`, allocated at the first
 * sample, so a recognizer nobody pressed holds none. Recording, shifting and
 * reading a rate allocate nothing else; only {@link velocity} returns a new
 * {@link Velocity}. A scalar history (scale, angle) uses `x` alone.
 *
 * It keeps exactly what {@link recordSample} keeps in an array: a non-finite
 * sample is ignored; an equal time replaces the newest; an older time is a
 * clock discontinuity that forgets the speed and keeps the new position;
 * samples older than {@link VELOCITY_FALLBACK_MS} before the newest are
 * dropped, always keeping the newest; at capacity the oldest goes.
 */
export class SampleRing implements TimeSeries {
    private data = NONE
    /** The slot of the oldest sample. */
    private head = 0
    private count = 0

    /** The number of samples kept. */
    get length(): number {
        return this.count
    }

    /** Where the `index`-th sample starts in `data`, oldest first. */
    private at(index: number): number {
        const slot = this.head + index
        return (
            (slot < VELOCITY_MAX_SAMPLES ? slot : slot - VELOCITY_MAX_SAMPLES) *
            STRIDE
        )
    }

    timeAt(index: number): number {
        return this.data[this.at(index) + 2]!
    }

    xAt(index: number): number {
        return this.data[this.at(index)]!
    }

    yAt(index: number): number {
        return this.data[this.at(index) + 1]!
    }

    /** Forgets every sample. */
    clear(): void {
        this.head = 0
        this.count = 0
    }

    /** Records one sample under the contract's rules (see the class comment). */
    record(x: number, y: number, time: number): void {
        NEXT[0] = x
        NEXT[1] = y
        NEXT[2] = time
        this.take()
    }

    /** {@link record} of the sample in {@link NEXT}, which it leaves as it is. */
    take(): void {
        const x = NEXT[0]!
        const y = NEXT[1]!
        const time = NEXT[2]!
        if (
            !Number.isFinite(x) ||
            !Number.isFinite(y) ||
            !Number.isFinite(time)
        )
            return
        if (this.count > 0) {
            const last = this.timeAt(this.count - 1)
            if (time === last) this.count -= 1
            else if (time < last) this.clear()
        } else if (this.data === NONE)
            this.data = new Float64Array(VELOCITY_MAX_SAMPLES * STRIDE)
        if (this.count === VELOCITY_MAX_SAMPLES) this.dropOldest()
        const { data } = this
        const at = this.at(this.count)
        data[at] = x
        data[at + 1] = y
        data[at + 2] = time
        this.count += 1
        // times rise strictly, so the stale samples are the oldest ones
        while (
            this.count > 1 &&
            data[this.head * STRIDE + 2]! < time - VELOCITY_FALLBACK_MS
        )
            this.dropOldest()
    }

    private dropOldest(): void {
        this.head = this.head + 1 === VELOCITY_MAX_SAMPLES ? 0 : this.head + 1
        this.count -= 1
    }

    /** Moves every kept position by (`dx`, `dy`) in place (re-anchoring, G-2.5). */
    shift(dx: number, dy: number): void {
        const { data } = this
        for (let i = 0; i < this.count; i++) {
            const at = this.at(i)
            data[at] = data[at]! + dx
            data[at + 1] = data[at + 1]! + dy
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
        return base < 0
            ? 0
            : (this.xAt(this.count - 1) - this.xAt(base)) / this.seconds(base)
    }

    /** The velocity in px/s under the contract ({@link sampleVelocity}). */
    velocity(): Velocity {
        const base = windowBase(this)
        if (base < 0) return ZERO
        const newest = this.count - 1
        const seconds = this.seconds(base)
        return {
            x: (this.xAt(newest) - this.xAt(base)) / seconds,
            y: (this.yAt(newest) - this.yAt(base)) / seconds,
        }
    }

    /** From the `base`-th sample to the newest. */
    private seconds(base: number): number {
        return (this.timeAt(this.count - 1) - this.timeAt(base)) / 1000
    }
}
