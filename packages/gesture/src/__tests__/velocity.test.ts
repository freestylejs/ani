import { describe, expect, it } from 'vitest'
import {
    createVelocityEstimator,
    type PointerSample,
    recordSample,
    sampleVelocity,
    VELOCITY_MAX_SAMPLES,
    VELOCITY_MIN_SPAN_MS,
    VELOCITY_WINDOW_MS,
} from '../velocity'
import { TRACES } from './traces'

describe('the release-velocity contract', () => {
    it('states its window, minimum span and memory bound', () => {
        expect(VELOCITY_WINDOW_MS).toBe(80)
        expect(VELOCITY_MIN_SPAN_MS).toBe(8)
        expect(VELOCITY_MAX_SAMPLES).toBe(32)
    })

    it('recent velocity ignores stale, duplicate and non-monotone samples', () => {
        const samples: PointerSample[] = []
        recordSample(samples, { x: 0, y: 0, time: 100 })
        recordSample(samples, { x: 0, y: 20, time: 120 })
        recordSample(samples, { x: 0, y: 20, time: 120 })
        recordSample(samples, { x: 999, y: 999, time: 110 })
        expect(samples).toHaveLength(2)
        expect(sampleVelocity(samples)).toEqual({ x: 0, y: 1000 })
        recordSample(samples, { x: 0, y: 20, time: 300 })
        expect(sampleVelocity(samples)).toEqual({ x: 0, y: 0 })
        for (let i = 0; i < 1000; i++)
            recordSample(samples, { x: i, y: 20, time: 301 + i })
        expect(samples.length).toBeLessThanOrEqual(VELOCITY_MAX_SAMPLES)
    })

    it('equal-timestamp position updates replace the last sample without inventing elapsed time', () => {
        const samples: PointerSample[] = []
        recordSample(samples, { x: 0, y: 0, time: 100 })
        recordSample(samples, { x: 5, y: 0, time: 110 })
        recordSample(samples, { x: 8, y: 0, time: 110 })
        expect(samples).toHaveLength(2)
        expect(samples.at(-1)!.x).toBe(8)
        expect(sampleVelocity(samples).x).toBe(800)
        recordSample(samples, { x: 999, y: 0, time: 109 })
        expect(samples.at(-1)!.x).toBe(8)
    })

    it('ignores non-finite samples', () => {
        const samples: PointerSample[] = []
        recordSample(samples, { x: 0, y: 0, time: 0 })
        for (const bad of [Number.NaN, Infinity, -Infinity]) {
            recordSample(samples, { x: bad, y: 0, time: 10 })
            recordSample(samples, { x: 0, y: bad, time: 10 })
            recordSample(samples, { x: 0, y: 0, time: bad })
        }
        expect(samples).toEqual([{ x: 0, y: 0, time: 0 }])
    })

    it('measures over at most the window and at least the minimum span, in px/s', () => {
        // exactly the minimum span reads; one ms less does not
        expect(
            sampleVelocity([
                { x: 0, y: 0, time: 0 },
                { x: 8, y: 0, time: 8 },
            ])
        ).toEqual({ x: 1000, y: 0 })
        expect(
            sampleVelocity([
                { x: 0, y: 0, time: 0 },
                { x: 7, y: 0, time: 7 },
            ])
        ).toEqual({ x: 0, y: 0 })
        // a sample just outside the window is not the base: the oldest
        // in-window one is
        expect(
            sampleVelocity([
                { x: 0, y: 0, time: 0 },
                { x: 10, y: 0, time: 10 },
                { x: 90, y: 0, time: 90 },
            ])
        ).toEqual({ x: 1000, y: 0 })
        expect(sampleVelocity([])).toEqual({ x: 0, y: 0 })
    })

    it('the window trims history from the front as time advances', () => {
        const samples: PointerSample[] = []
        for (let t = 0; t <= 400; t += 10)
            recordSample(samples, { x: t, y: 0, time: t })
        expect(samples[0]!.time).toBe(400 - VELOCITY_WINDOW_MS)
        expect(samples.at(-1)!.time).toBe(400)
    })

    for (const trace of TRACES) {
        it(`trace ${trace.name}: the release velocity is the closed form`, () => {
            const estimator = createVelocityEstimator()
            for (const sample of trace.samples) estimator.add(sample)
            const v = estimator.velocity()
            expect(v.x).toBeCloseTo(trace.expected.x, 6)
            expect(v.y).toBeCloseTo(trace.expected.y, 6)
            expect(estimator.last).toEqual(trace.samples.at(-1))
        })
    }

    it('an estimator resets to an empty history', () => {
        const estimator = createVelocityEstimator()
        expect(estimator.last).toBeNull()
        estimator.add({ x: 0, y: 0, time: 0 })
        estimator.add({ x: 10, y: 0, time: 10 })
        expect(estimator.velocity()).toEqual({ x: 1000, y: 0 })
        estimator.reset()
        expect(estimator.last).toBeNull()
        expect(estimator.velocity()).toEqual({ x: 0, y: 0 })
        // after a reset, an earlier time is a fresh start, not a stale sample
        estimator.add({ x: 5, y: 5, time: 3 })
        expect(estimator.last).toEqual({ x: 5, y: 5, time: 3 })
    })
})
