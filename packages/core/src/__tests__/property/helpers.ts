import { expect } from 'vitest'

export interface Rng {
    readonly seed: number
    /** Uniform in `[0, 1)`. */
    unit(): number
    /** Uniform in `[min, max)`. */
    range(min: number, max: number): number
    /** Uniform integer in `[min, max]`. */
    int(min: number, max: number): number
    pick<T>(values: readonly T[]): T
    chance(probability: number): boolean
}

/** Small, fast, well distributed PRNG; returns the same stream per seed. */
export function mulberry32(seed: number): Rng {
    let state = seed >>> 0
    const unit = (): number => {
        state = (state + 0x6d2b79f5) | 0
        let t = Math.imul(state ^ (state >>> 15), 1 | state)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    return {
        seed,
        unit,
        range: (min, max) => min + (max - min) * unit(),
        int: (min, max) => min + Math.floor(unit() * (max - min + 1)),
        pick: (values) => values[Math.floor(unit() * values.length)]!,
        chance: (probability) => unit() < probability,
    }
}

const DEFAULT_PROPERTY_RUNS = 100
/** `ANI_PROPERTY_RUNS` at which every property runs its pre-policy case count. */
const REFERENCE_RUNS = 100

function configuredRuns(): number {
    const raw = process.env.ANI_PROPERTY_RUNS
    const runs =
        raw === undefined || raw === '' ? DEFAULT_PROPERTY_RUNS : Number(raw)
    if (!Number.isInteger(runs) || runs < 1) {
        throw new RangeError(
            `ANI_PROPERTY_RUNS must be a positive integer, received "${raw}"`
        )
    }
    return runs
}

/**
 * Number of generated cases for a property that used to run `reference`
 * cases. The size comes from `ANI_PROPERTY_RUNS` (default, PR CI and main 100,
 * which reproduces `reference`; nightly 500), never from a wall-clock budget:
 * a loaded machine makes a run slower, never a different verdict. The
 * vitest `testTimeout` is only a hang detector.
 */
export function propertyRuns(reference: number): number {
    return Math.max(
        1,
        Math.round((reference * configuredRuns()) / REFERENCE_RUNS)
    )
}

/** Prints the seeds a property file runs: a failure replays from the log alone. */
export function announceSeeds(
    file: string,
    baseSeed: number,
    ...cases: number[]
): void {
    process.stdout.write(
        `[property] ${file}: seeds 0x${baseSeed.toString(16)} + 0..N, cases ${cases.join(' / ')} (ANI_PROPERTY_RUNS=${configuredRuns()})\n`
    )
}

/**
 * Vacuity guard: of `total` generated cases, more than `share` of them must
 * exercise a feature (`count`), or the properties would pass for lack of
 * input. The shares are statistical thresholds calibrated at the reference
 * sizes, so they are enforced from `ANI_PROPERTY_RUNS=100` up, which covers the
 * default, PR CI, main and nightly; only an explicit smaller value (a smoke
 * run) skips them.
 */
export function expectShare(
    count: number,
    total: number,
    share: number,
    label: string
): void {
    if (configuredRuns() < REFERENCE_RUNS) return
    expect(count, label).toBeGreaterThan(total * share)
}
