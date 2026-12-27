import { describe, expect, it } from 'vitest'
import { TRACES } from '../../test-data/traces'
import {
    baseIndex,
    type PointerSample,
    recordSample,
    recordTimed,
    SampleRing,
    sampleVelocity,
    VELOCITY_FALLBACK_MS,
    VELOCITY_MAX_SAMPLES,
    VELOCITY_MIN_SPAN_MS,
    VELOCITY_WINDOW_MS,
} from '../kinematics/velocity'
import type { Velocity } from '../types'
import { seeded } from './harness'

/** The package's own history, driven by samples. */
function createVelocityEstimator() {
    const ring = new SampleRing()
    return {
        add: (s: PointerSample): void => ring.record(s.x, s.y, s.time),
        reset: (): void => ring.clear(),
        velocity: (): Velocity => ring.velocity(),
        get last(): PointerSample | null {
            const i = ring.length - 1
            if (i < 0) return null
            return { x: ring.xAt(i), y: ring.yAt(i), time: ring.timeAt(i) }
        },
    }
}

const at = (time: number, x: number, y = 0): PointerSample => ({ x, y, time })

/** A history built the way the tracker builds it. */
function history(samples: readonly PointerSample[]): PointerSample[] {
    const out: PointerSample[] = []
    for (const sample of samples) recordSample(out, sample)
    return out
}

/**
 * The contract's text as an oracle, written as filters over the history rather
 * than as the library's single backward scan: the base is the OLDEST sample
 * 8..32 ms older than the newest; with none, the NEAREST sample at least 8 ms
 * older if it is at most 100 ms older; else the velocity is 0.
 */
function oracle(samples: readonly PointerSample[]): {
    velocity: { x: number; y: number }
    base: PointerSample | null
} {
    const newest = samples.at(-1)
    if (!newest) return { velocity: { x: 0, y: 0 }, base: null }
    const older = samples
        .slice(0, -1)
        .filter((s) => newest.time - s.time >= VELOCITY_MIN_SPAN_MS)
    const inWindow = older.filter(
        (s) => newest.time - s.time <= VELOCITY_WINDOW_MS
    )
    const nearest = older.at(-1)
    const base =
        inWindow[0] ??
        (nearest && newest.time - nearest.time <= VELOCITY_FALLBACK_MS
            ? nearest
            : null)
    if (!base) return { velocity: { x: 0, y: 0 }, base: null }
    const seconds = (newest.time - base.time) / 1000
    return {
        velocity: {
            x: (newest.x - base.x) / seconds,
            y: (newest.y - base.y) / seconds,
        },
        base,
    }
}

describe('the velocity contract constants (G-6.1)', () => {
    it('are 32 ms window, 8 ms minimum span, 100 ms fallback and memory, 32 samples', () => {
        expect(VELOCITY_WINDOW_MS).toBe(32)
        expect(VELOCITY_MIN_SPAN_MS).toBe(8)
        expect(VELOCITY_FALLBACK_MS).toBe(100)
        expect(VELOCITY_MAX_SAMPLES).toBe(32)
    })
})

describe('window, minimum span and fallback', () => {
    it('reads px/s over exactly the minimum span; one ms less reads 0', () => {
        expect(sampleVelocity([at(0, 0), at(8, 8)])).toEqual({ x: 1000, y: 0 })
        expect(sampleVelocity([at(0, 0), at(7, 7)])).toEqual({ x: 0, y: 0 })
    })

    it('an empty or single-sample history reads 0', () => {
        expect(sampleVelocity([])).toEqual({ x: 0, y: 0 })
        expect(sampleVelocity([at(5, 5)])).toEqual({ x: 0, y: 0 })
    })

    it('takes the OLDEST sample inside the window as the base', () => {
        // newest 90; spans: 60 -> 30, 70 -> 20, 80 -> 10: all in the window
        const v = sampleVelocity([
            at(60, 10),
            at(70, 20),
            at(80, 40),
            at(90, 100),
        ])
        expect(v.x).toBeCloseTo((90 / 30) * 1000, 9)
    })

    it('the window edge is inclusive at 32 ms and exclusive beyond', () => {
        expect(sampleVelocity([at(0, 0), at(32, 64)]).x).toBeCloseTo(2000, 9)
        // 33 ms: not in the window: the fallback takes it (span <= 100), same base
        expect(sampleVelocity([at(0, 0), at(33, 66)]).x).toBeCloseTo(2000, 9)
        // 33 ms older sample is passed over for a sample inside the window
        expect(
            sampleVelocity([at(0, 0), at(10, 500), at(40, 540)]).x
        ).toBeCloseTo(((540 - 500) / 30) * 1000, 9)
    })

    it('falls back to the NEAREST sample at least 8 ms older, up to 100 ms', () => {
        // newest 100: 60 ms older is the nearest (outside the window), 100 ms the other
        expect(
            sampleVelocity([at(0, 0), at(40, 10), at(100, 100)]).x
        ).toBeCloseTo(((100 - 10) / 60) * 1000, 9)
        // exactly 100 ms older: still the fallback
        expect(sampleVelocity([at(0, 0), at(100, 50)]).x).toBeCloseTo(500, 9)
        // 101 ms older: the pointer stopped, or its timestamps cannot be trusted
        expect(sampleVelocity([at(0, 0), at(101, 50)])).toEqual({ x: 0, y: 0 })
    })

    it('a base inside the window wins over a nearer fallback candidate', () => {
        // newest 90: x = 40 (50 ms older, fallback candidate) and x = 60 at 70 (20 ms, window)
        const v = sampleVelocity([
            at(0, 0),
            at(40, 20),
            at(70, 60),
            at(90, 100),
        ])
        expect(v.x).toBeCloseTo(((100 - 60) / 20) * 1000, 9)
    })

    it('both axes are measured independently', () => {
        const v = sampleVelocity([at(0, 0, 100), at(16, 16, 68)])
        expect(v.x).toBeCloseTo(1000, 9)
        expect(v.y).toBeCloseTo(-2000, 9)
    })

    it('baseIndex serves a scalar history (scale, angle) under the same rules', () => {
        const scalar = [
            { time: 0, value: 1 },
            { time: 50, value: 1.5 },
            { time: 60, value: 2 },
        ]
        // newest 60: 10 ms older is in the window; 60 ms older is not
        expect(baseIndex(scalar)).toBe(1)
        expect(baseIndex([{ time: 0 }])).toBe(-1)
        expect(baseIndex([{ time: 0 }, { time: 5 }])).toBe(-1)
        expect(baseIndex([{ time: 0 }, { time: 80 }])).toBe(0)
        expect(baseIndex([{ time: 0 }, { time: 101 }])).toBe(-1)
    })
})

describe('memory: within 100 ms of the newest sample, at most 32 samples', () => {
    it('trims the history from the front as time advances', () => {
        const samples: PointerSample[] = []
        for (let t = 0; t <= 400; t += 10) recordSample(samples, at(t, t))
        expect(samples[0]!.time).toBe(400 - VELOCITY_FALLBACK_MS)
        expect(samples.at(-1)!.time).toBe(400)
    })

    it('keeps a sample exactly 100 ms older, drops one 101 ms older', () => {
        const kept = history([at(0, 0), at(100, 10)])
        expect(kept).toHaveLength(2)
        const dropped = history([at(0, 0), at(101, 10)])
        expect(dropped).toEqual([at(101, 10)])
    })

    it('never keeps more than 32 samples, however dense the input', () => {
        const samples: PointerSample[] = []
        for (let i = 0; i < 1000; i++) recordSample(samples, at(i, i))
        expect(samples).toHaveLength(VELOCITY_MAX_SAMPLES)
        expect(samples.at(-1)!.time).toBe(999)
    })
})

describe('sample rules: equal time, older time, non-finite', () => {
    it('equal times keep the latest position and invent no elapsed time', () => {
        const samples = history([at(100, 0), at(110, 5), at(110, 8)])
        expect(samples).toEqual([at(100, 0), at(110, 8)])
        expect(sampleVelocity(samples).x).toBe(800)
        // a burst at one timestamp collapses to one sample and reads 0
        const burst = history([at(5, 1), at(5, 2), at(5, 3), at(5, 4)])
        expect(burst).toEqual([at(5, 4)])
        expect(sampleVelocity(burst)).toEqual({ x: 0, y: 0 })
    })

    it('a burst after motion only moves the newest position; the speed is over real time', () => {
        const samples = history([
            at(0, 0),
            at(16, 16),
            at(32, 32),
            at(32, 40),
            at(32, 48),
        ])
        expect(samples.at(-1)).toEqual(at(32, 48))
        expect(sampleVelocity(samples).x).toBeCloseTo((48 / 32) * 1000, 9)
    })

    it('an older-time sample is a clock discontinuity: the history restarts at it, speed 0, position kept', () => {
        const samples = history([at(100, 0), at(116, 16), at(132, 32)])
        recordSample(samples, at(90, 500))
        expect(samples).toEqual([at(90, 500)])
        expect(sampleVelocity(samples)).toEqual({ x: 0, y: 0 })
        // the speed rebuilds from the new base
        recordSample(samples, at(106, 516))
        expect(sampleVelocity(samples).x).toBeCloseTo(1000, 9)
    })

    it('ignores a sample with a non-finite coordinate or time', () => {
        const samples = [at(0, 0)]
        for (const bad of [Number.NaN, Infinity, -Infinity]) {
            recordSample(samples, at(10, bad))
            recordSample(samples, { x: 0, y: bad, time: 10 })
            recordSample(samples, at(bad, 0))
        }
        expect(samples).toEqual([at(0, 0)])
        const timed = [{ time: 0 }]
        recordTimed(timed, { time: Number.NaN })
        expect(timed).toEqual([{ time: 0 }])
    })

    it('an estimator wraps the same rules and resets to an empty history', () => {
        const estimator = createVelocityEstimator()
        expect(estimator.last).toBeNull()
        estimator.add(at(0, 0))
        estimator.add(at(10, 10))
        expect(estimator.velocity()).toEqual({ x: 1000, y: 0 })
        estimator.reset()
        expect(estimator.last).toBeNull()
        expect(estimator.velocity()).toEqual({ x: 0, y: 0 })
        // after a reset, an earlier time is a fresh start, not a discontinuity
        estimator.add(at(3, 5, 5))
        expect(estimator.last).toEqual(at(3, 5, 5))
    })
})

describe('closed-form traces, re-derived from their laws (traces.ts)', () => {
    for (const trace of TRACES)
        it(`trace ${trace.name}`, () => {
            const estimator = createVelocityEstimator()
            for (const sample of trace.samples) estimator.add(sample)
            const v = estimator.velocity()
            expect(v.x).toBeCloseTo(trace.expected.x, 6)
            expect(v.y).toBeCloseTo(trace.expected.y, 6)
            expect(estimator.last).toEqual(trace.samples.at(-1))
        })

    it('the spec oracle agrees with every trace', () => {
        for (const trace of TRACES) {
            const { velocity } = oracle(history(trace.samples))
            expect(velocity.x).toBeCloseTo(trace.expected.x, 6)
            expect(velocity.y).toBeCloseTo(trace.expected.y, 6)
        }
    })
})

describe('named mutation: VELOCITY_WINDOW_MS = 80 must fail (G-6.1, §9)', () => {
    it('reads the 32 ms window, not an 80 ms one', () => {
        // x = 0.01 t² (0.02 px/ms² from rest) at 8 ms, lift at t = 200.
        // 32 ms window: base t = 168, mean velocity 0.01 (168 + 200) = 3.68 px/ms.
        // An 80 ms window would take base t = 120: 0.01 (120 + 200) = 3.2 px/ms.
        // If VELOCITY_WINDOW_MS were 80, this assertion fails (3200 != 3680).
        const samples = history(
            Array.from({ length: 26 }, (_, k) => at(8 * k, 0.01 * (8 * k) ** 2))
        )
        expect(samples.at(-1)!.time).toBe(200)
        expect(sampleVelocity(samples).x).toBeCloseTo(3680, 6)
        expect(Math.abs(sampleVelocity(samples).x - 3200)).toBeGreaterThan(400)
    })
})

/** Positions on a straight line at `speed` px/s, events at `hz`, stamped (optionally jittered). */
function stream(
    hz: number,
    durationMs: number,
    speed: number,
    stamp: (trueTime: number) => number = (t) => t
): { trueTime: number; sample: PointerSample }[] {
    const interval = 1000 / hz
    const out: { trueTime: number; sample: PointerSample }[] = []
    for (let k = 0; k * interval <= durationMs + 1e-9; k++) {
        const trueTime = k * interval
        out.push({
            trueTime,
            sample: {
                x: 100 + (speed * trueTime) / 1000,
                y: 0,
                time: 1000 + stamp(trueTime),
            },
        })
    }
    return out
}

describe('contract: steady motion never reads 0 while moving > 100 px/s (20 to 120 Hz)', () => {
    for (const hz of [20, 30, 45, 60, 90, 120])
        for (const speed of [101, 250, 1000, 4000])
            it(`${hz} Hz at ${speed} px/s reads the speed at every event after the second`, () => {
                const samples: PointerSample[] = []
                let index = 0
                for (const { sample } of stream(hz, 1000, speed)) {
                    recordSample(samples, sample)
                    index += 1
                    if (index < 3) continue
                    expect(sampleVelocity(samples).x).toBeCloseTo(speed, 6)
                }
            })

    it('with +-4 ms timestamp jitter the sign survives and the value is never 0 after warm-up', () => {
        const rng = seeded(7)
        for (const hz of [20, 30, 60, 120]) {
            const samples: PointerSample[] = []
            let index = 0
            for (const { sample } of stream(
                hz,
                1000,
                500,
                (t) => t + (rng() * 8 - 4)
            )) {
                recordSample(samples, sample)
                index += 1
                if (index < 4) continue
                expect(sampleVelocity(samples).x).toBeGreaterThan(0)
            }
        }
    })
})

describe('contract: ±4 ms timestamp jitter', () => {
    /**
     * Positions follow the true times, stamps are jittered by at most 4 ms, so a
     * span of true length T is stamped S with |S − T| <= 8, and the reading is
     * speed · T / S. The base has S in [8, 32] (window) and T = k · interval, so
     * the reading lies between the extremes of T / S over that feasible set.
     */
    function ratioBounds(interval: number): { lo: number; hi: number } {
        let lo = Number.POSITIVE_INFINITY
        let hi = 0
        for (let k = 1; k * interval <= VELOCITY_WINDOW_MS + 8; k++) {
            const T = k * interval
            const sMin = Math.max(VELOCITY_MIN_SPAN_MS, T - 8)
            const sMax = Math.min(VELOCITY_WINDOW_MS, T + 8)
            if (sMin > sMax) continue
            lo = Math.min(lo, T / sMax)
            hi = Math.max(hi, T / sMin)
        }
        return { lo, hi }
    }

    for (const hz of [60, 120]) {
        it(`${hz} Hz stays inside the analytic bound of the jitter`, () => {
            const rng = seeded(11 + hz)
            const speed = 800
            const { lo, hi } = ratioBounds(1000 / hz)
            const samples: PointerSample[] = []
            let checked = 0
            for (const { sample } of stream(
                hz,
                2000,
                speed,
                (t) => t + (rng() * 8 - 4)
            )) {
                recordSample(samples, sample)
                if (samples.length < 4) continue
                const v = sampleVelocity(samples).x
                expect(v).toBeGreaterThanOrEqual(speed * lo * (1 - 1e-9))
                expect(v).toBeLessThanOrEqual(speed * hi * (1 + 1e-9))
                checked += 1
            }
            expect(checked).toBeGreaterThan(40)
        })
    }

    it('the sign of a reversal is read at the reversal, within a window', () => {
        // jitter cannot flip the sign of a movement far larger than the jitter's reach
        const rng = seeded(3)
        const samples: PointerSample[] = []
        for (let k = 0; k <= 30; k++) {
            const t = k * 8.333
            const x = k <= 15 ? 4 * t : 4 * 15 * 8.333 - 4 * (t - 15 * 8.333)
            recordSample(samples, { x, y: 0, time: t + (rng() * 8 - 4) })
        }
        expect(sampleVelocity(samples).x).toBeLessThan(0)
    })
})

describe('contract: 5 % dropped events', () => {
    for (const hz of [20, 30, 60, 120])
        it(`${hz} Hz: exact while the gap to the previous kept sample is within the memory, else 0`, () => {
            const rng = seeded(100 + hz)
            const speed = 700
            const samples: PointerSample[] = []
            let previous: number | null = null
            let drops = 0
            for (const { sample } of stream(hz, 6000, speed)) {
                if (rng() < 0.05) {
                    drops += 1
                    continue
                }
                recordSample(samples, sample)
                const gap = previous === null ? null : sample.time - previous
                previous = sample.time
                if (gap === null) continue
                const v = sampleVelocity(samples).x
                if (gap <= VELOCITY_FALLBACK_MS) expect(v).toBeCloseTo(speed, 6)
                else expect(v).toBe(0)
            }
            expect(drops).toBeGreaterThan(0)
        })
})

describe('contract: 20, 30 and 60 Hz subsamples of an accelerating 120 Hz stream', () => {
    // x = 0.01 t² px (a = 0.02 px/ms²); the mean velocity over [t1, t2] is 10 (t1 + t2) px/s.
    const law = (t: number): number => 0.01 * t * t
    const finalReading = (hz: number): number => {
        const samples: PointerSample[] = []
        for (let k = 0; (k * 1000) / hz <= 400 + 1e-9; k++) {
            const t = (k * 1000) / hz
            recordSample(samples, at(t, law(t)))
        }
        expect(samples.at(-1)!.time).toBeCloseTo(400, 9)
        const { base, velocity } = oracle(samples)
        expect(base).not.toBeNull()
        // closed form over the oracle's base: 10 (t_base + t_newest) px/s
        expect(velocity.x).toBeCloseTo(10 * (base!.time + 400), 6)
        expect(sampleVelocity(samples).x).toBeCloseTo(velocity.x, 6)
        return velocity.x
    }

    it('every rate matches the closed form over its own base, under-reads the true speed, never reads 0', () => {
        // The true instantaneous velocity at 400 ms is 0.02 · 400 = 8 px/ms = 8000 px/s.
        // The base is at most 50 ms older at these rates (20 Hz: 50 ms, fallback; 30 Hz:
        // 33.3 ms, fallback; 60 Hz: 16.7 ms; 120 Hz: 25 ms), so the reading is
        // 10 (t_base + 400) >= 10 (350 + 400) = 7500: it lags, it never collapses.
        for (const hz of [120, 60, 30, 20]) {
            const v = finalReading(hz)
            expect(v).toBeGreaterThanOrEqual(7500)
            expect(v).toBeLessThan(8000)
        }
    })
})

describe('contract: rests of 100 ms and more', () => {
    /** 1000 px/s down at 60 Hz for 200 ms, then a rest of `rest` ms, then a lift `lift` px further. */
    function release(rest: number, lift: number): number {
        const samples: PointerSample[] = []
        for (const { sample } of stream(60, 200, 1000))
            recordSample(samples, sample)
        const last = samples.at(-1)!
        recordSample(samples, at(last.time + rest, last.x + lift))
        return sampleVelocity(samples).x
    }

    it('a lift at the same position reads 0 after any rest', () => {
        for (const rest of [20, 50, 99, 100, 101, 150, 400])
            expect(release(rest, 0)).toBe(0)
    })

    it('a lift that moved reads the fallback up to 100 ms of rest and 0 beyond', () => {
        // 20 ms: the last move is in the window: 5 px / 20 ms
        expect(release(20, 5)).toBeCloseTo(250, 6)
        // 50 and 100 ms: outside the window, inside the fallback: 5 px / rest
        expect(release(50, 5)).toBeCloseTo(100, 6)
        expect(release(100, 5)).toBeCloseTo(50, 6)
        // 101 ms and longer: the history is empty but the lift
        expect(release(101, 5)).toBe(0)
        expect(release(400, 5)).toBe(0)
    })
})

describe('the spec oracle agrees with the library on random histories (seeded)', () => {
    it('over 300 random streams', () => {
        const rng = seeded(2026)
        for (let run = 0; run < 300; run++) {
            const samples: PointerSample[] = []
            let time = 1000
            let x = 0
            const count = 2 + Math.floor(rng() * 40)
            for (let i = 0; i < count; i++) {
                time += rng() < 0.15 ? 0 : 1 + rng() * (rng() < 0.2 ? 150 : 30)
                x += (rng() - 0.4) * 30
                recordSample(samples, at(time, x, x / 2))
            }
            const expected = oracle(samples).velocity
            const actual = sampleVelocity(samples)
            expect(actual.x).toBeCloseTo(expected.x, 6)
            expect(actual.y).toBeCloseTo(expected.y, 6)
        }
    })
})
