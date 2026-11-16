/**
 * Pure statistics of the lab HUD: no DOM, no clock, no timers. Every input is a
 * number the caller measured (`performance.now()`-domain milliseconds).
 */

/** Upper bounds (ms, inclusive) of the frame-delta buckets; the last bucket is open. */
export const FRAME_BUCKET_EDGES: readonly number[] = [8.4, 16.8, 25, 33.4]

/** Labels of the buckets in {@link FRAME_BUCKET_EDGES} order, then the open one. */
export const FRAME_BUCKET_LABELS: readonly string[] = [
    '≤8.4',
    '≤16.8',
    '≤25',
    '≤33.4',
    '>33.4',
]

/** A frame longer than this many median deltas is a long frame. */
export const LONG_FRAME_FACTOR = 2

/** The rolling window (ms) the frame rate is measured over. */
export const RATE_WINDOW_MS = 2000

/** The most latency samples kept (a ring: the oldest are dropped). */
export const LATENCY_CAPACITY = 5000

/** The median of `values`; `null` for an empty list. Does not mutate. */
export function median(values: readonly number[]): number | null {
    return percentile(values, 0.5)
}

/**
 * The `p`-quantile (0..1) of `values` with linear interpolation between the
 * two nearest ranks; `null` for an empty list. Does not mutate.
 */
export function percentile(
    values: readonly number[],
    p: number
): number | null {
    if (!(p >= 0 && p <= 1)) throw new RangeError('p must be within 0..1')
    if (values.length === 0) return null
    const sorted = [...values].sort((a, b) => a - b)
    const rank = (sorted.length - 1) * p
    const low = Math.floor(rank)
    const high = Math.ceil(rank)
    return sorted[low]! + (sorted[high]! - sorted[low]!) * (rank - low)
}

/** The bucket index of one frame delta (see {@link FRAME_BUCKET_EDGES}). */
export function bucketOf(delta: number): number {
    const index = FRAME_BUCKET_EDGES.findIndex((edge) => delta <= edge)
    return index === -1 ? FRAME_BUCKET_EDGES.length : index
}

/** A point-in-time reading of {@link FrameStats}. */
export interface FrameSnapshot {
    /** Median rate (Hz) over the rolling window; `null` before two frames. */
    readonly hz: number | null
    /** Counts per bucket since the last reset. */
    readonly histogram: readonly number[]
    /** Frames longer than twice the window's median delta since the last reset. */
    readonly longFrames: number
    /** Frame deltas counted since the last reset. */
    readonly frames: number
}

/**
 * Frame cadence from `requestAnimationFrame` timestamps. The rate is the
 * median over the last {@link RATE_WINDOW_MS}; the histogram and the long-frame
 * count accumulate until {@link FrameStats.reset}.
 */
export class FrameStats {
    private readonly times: number[] = []
    private readonly counts: number[] = FRAME_BUCKET_LABELS.map(() => 0)
    private long = 0
    private total = 0

    constructor(private readonly windowMs: number = RATE_WINDOW_MS) {}

    /** Adds one frame's timestamp (ms). A time that does not advance is ignored. */
    push(time: number): void {
        if (!Number.isFinite(time)) return
        const last = this.times.at(-1)
        if (last !== undefined && time <= last) return
        this.times.push(time)
        while (this.times.length > 1 && this.times[0]! < time - this.windowMs)
            this.times.shift()
        if (last === undefined) return
        const delta = time - last
        this.counts[bucketOf(delta)]! += 1
        this.total += 1
        const typical = median(this.deltas())
        if (typical !== null && delta > LONG_FRAME_FACTOR * typical)
            this.long += 1
    }

    /** The deltas inside the rolling window. */
    private deltas(): number[] {
        const out: number[] = []
        for (let i = 1; i < this.times.length; i += 1)
            out.push(this.times[i]! - this.times[i - 1]!)
        return out
    }

    snapshot(): FrameSnapshot {
        const typical = median(this.deltas())
        return {
            hz: typical === null || typical <= 0 ? null : 1000 / typical,
            histogram: [...this.counts],
            longFrames: this.long,
            frames: this.total,
        }
    }

    reset(): void {
        this.times.length = 0
        this.counts.fill(0)
        this.long = 0
        this.total = 0
    }
}

/** A point-in-time reading of {@link LatencyStats}. */
export interface LatencySnapshot {
    readonly count: number
    readonly median: number | null
    readonly p95: number | null
}

/**
 * Input-to-update latency: for each pointermove, the time of the next animation
 * frame minus the event's own `timeStamp`. Both read the same
 * `performance.now()` clock, so the difference is a duration. A value is kept
 * as measured (it can be slightly negative if a frame's timestamp precedes a
 * late-dispatched event); nothing is clamped.
 */
export class LatencyStats {
    private readonly values: number[] = []

    constructor(private readonly capacity: number = LATENCY_CAPACITY) {}

    add(latency: number): void {
        if (!Number.isFinite(latency)) return
        this.values.push(latency)
        if (this.values.length > this.capacity) this.values.shift()
    }

    snapshot(): LatencySnapshot {
        return {
            count: this.values.length,
            median: median(this.values),
            p95: percentile(this.values, 0.95),
        }
    }

    reset(): void {
        this.values.length = 0
    }
}
