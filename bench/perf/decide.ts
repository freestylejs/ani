// The Tier-1 decision rule (3.B, perf W2 Tier 1). Pure and seeded, so
// `node --test` pins it.
// - Each fresh process gives one number: the median of its samples (per-frame
//   or per-commit CPU thread time).
// - Processes run interleaved A, B, A, B …; pair i is (A_i, B_i); the ratio is
//   B_i / A_i, and the statistic is the median of the paired ratios.
// - A bootstrap over the pairs (resampled with replacement) gives the 95 %
//   interval of that median.
// - Fail only when the ratio > 1.15 and the lower bound > 1.05: noise on a
//   shared host is common-mode and one-sided, so a slowdown must be both large
//   and clear of the noise.
// - A run whose calibration spins vary by more than 10 % (coefficient of
//   variation) is advisory: it is retried, and never fails the gate.

export const RULE = {
    failRatio: 1.15,
    failLower: 1.05,
    confidence: 0.95,
    resamples: 10_000,
    calibrationCv: 0.1,
    retries: 3,
} as const

export function median(values: readonly number[]): number {
    if (values.length === 0) return Number.NaN
    const sorted = [...values].sort((a, b) => a - b)
    const mid = sorted.length >> 1
    return sorted.length % 2
        ? (sorted[mid] ?? Number.NaN)
        : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
}

/** Coefficient of variation (population standard deviation / mean). */
export function coefficientOfVariation(values: readonly number[]): number {
    if (values.length < 2) return 0
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length
    if (!(mean > 0)) return Number.POSITIVE_INFINITY
    const variance =
        values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length
    return Math.sqrt(variance) / mean
}

/** mulberry32: a small seeded generator, so a decision replays exactly. */
export function seeded(seed: number): () => number {
    let state = seed >>> 0
    return () => {
        state = (state + 0x6d2b79f5) >>> 0
        let t = state
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

export interface Pair {
    /** Merge-base process median. */
    readonly a: number
    /** Head process median. */
    readonly b: number
}

export interface Decision {
    readonly ratio: number
    readonly lower: number
    readonly upper: number
    readonly fail: boolean
}

/** Percentile bootstrap of the median paired ratio. */
export function decide(pairs: readonly Pair[], seed = 1): Decision {
    const ratios = pairs.map((pair) => pair.b / pair.a)
    if (ratios.length === 0 || ratios.some((r) => !Number.isFinite(r))) {
        throw new Error(`decide: need finite paired ratios, got ${ratios}`)
    }
    const ratio = median(ratios)
    const random = seeded(seed)
    const medians: number[] = new Array(RULE.resamples)
    const sample: number[] = new Array(ratios.length)
    for (let i = 0; i < RULE.resamples; i++) {
        for (let j = 0; j < ratios.length; j++) {
            sample[j] = ratios[Math.floor(random() * ratios.length)] ?? ratio
        }
        medians[i] = median(sample)
    }
    medians.sort((x, y) => x - y)
    const tail = (1 - RULE.confidence) / 2
    const at = (q: number) =>
        medians[Math.min(medians.length - 1, Math.floor(q * medians.length))] ??
        ratio
    const lower = at(tail)
    const upper = at(1 - tail)
    return {
        ratio,
        lower,
        upper,
        fail: ratio > RULE.failRatio && lower > RULE.failLower,
    }
}

export type Verdict = 'pass' | 'fail' | 'advisory'

export interface Attempt {
    /** Calibration spins of every process in the attempt (CPU thread time or wall). */
    readonly calibration: readonly number[]
    readonly decisions: readonly Decision[]
}

/**
 * The verdict of one scenario over its attempts (at most 1 + `retries`): the
 * first attempt whose calibration CV is within 10 % decides; when none is, the
 * scenario is advisory (load is evidence, not failure).
 */
export function verdict(attempts: readonly Attempt[]): {
    verdict: Verdict
    attempt: number | null
} {
    for (let i = 0; i < attempts.length; i++) {
        const attempt = attempts[i]
        if (!attempt) continue
        if (coefficientOfVariation(attempt.calibration) > RULE.calibrationCv)
            continue
        return {
            verdict: attempt.decisions.some((d) => d.fail) ? 'fail' : 'pass',
            attempt: i,
        }
    }
    return { verdict: 'advisory', attempt: null }
}

/** Whether another attempt is owed: the last was advisory and retries remain. */
export function needsRetry(attempts: readonly Attempt[]): boolean {
    const last = attempts.at(-1)
    return (
        last !== undefined &&
        coefficientOfVariation(last.calibration) > RULE.calibrationCv &&
        attempts.length <= RULE.retries
    )
}
