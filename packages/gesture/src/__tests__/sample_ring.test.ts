/**
 * The fixed sample ring (G-6.1 storage, G-11.2): the same history as the
 * array contract ({@link recordSample}, {@link sampleVelocity}), kept in typed
 * arrays with a moving head. The array functions are the oracle; the cases
 * aim at the ring's own edges: wraparound, the discontinuity reset, an
 * equal-time replacement in the slot before the head, the stale drop and a
 * shift across the wrap.
 */
import { describe, expect, it } from 'vitest'
import {
    type PointerSample,
    recordSample,
    SampleRing,
    sampleVelocity,
    VELOCITY_FALLBACK_MS,
    VELOCITY_MAX_SAMPLES,
} from '../kinematics/velocity'
import { propertyRuns, seeded } from './harness'

const at = (time: number, x: number, y = 0): PointerSample => ({ x, y, time })

function contents(ring: SampleRing): PointerSample[] {
    const out: PointerSample[] = []
    for (let i = 0; i < ring.length; i++)
        out.push(at(ring.timeAt(i), ring.xAt(i), ring.yAt(i)))
    return out
}

function ringOf(samples: readonly PointerSample[]): SampleRing {
    const ring = new SampleRing()
    for (const s of samples) ring.record(s.x, s.y, s.time)
    return ring
}

/** `count` samples 1 ms apart from `from`, x = the time. */
function run(count: number, from = 0): PointerSample[] {
    return Array.from({ length: count }, (_, i) => at(from + i, from + i))
}

describe('SampleRing keeps the array contract (G-6.1) in fixed storage', () => {
    it('wraps past its capacity, keeping the newest 32 in order', () => {
        const ring = ringOf(run(100))
        expect(ring.length).toBe(VELOCITY_MAX_SAMPLES)
        expect(contents(ring)).toEqual(run(VELOCITY_MAX_SAMPLES, 68))
        expect(ring.velocity()).toEqual(sampleVelocity(run(32, 68)))
    })

    it('an older time after the wrap is a discontinuity: the speed resets, the position stays', () => {
        const ring = ringOf(run(45))
        ring.record(7, 9, 10)
        expect(contents(ring)).toEqual([at(10, 7, 9)])
        expect(ring.velocity()).toEqual({ x: 0, y: 0 })
        expect(ring.rateX()).toBe(0)
        ring.record(15, 9, 26)
        expect(ring.velocity()).toEqual({ x: 500, y: 0 })
    })

    it('an equal time replaces the newest in the slot before the head (the wrap boundary)', () => {
        // 33 samples: the head is slot 1, the newest is slot 0
        const ring = ringOf(run(VELOCITY_MAX_SAMPLES + 1))
        ring.record(500, 3, VELOCITY_MAX_SAMPLES)
        const expected = run(VELOCITY_MAX_SAMPLES, 1)
        expected[expected.length - 1] = at(VELOCITY_MAX_SAMPLES, 500, 3)
        expect(contents(ring)).toEqual(expected)
        expect(ring.velocity()).toEqual(sampleVelocity(expected))
    })

    it('drops samples older than the fallback span, always keeping the newest', () => {
        const ring = ringOf([at(0, 0), at(50, 10), at(100, 20)])
        expect(ring.length).toBe(3) // exactly 100 ms old: kept
        ring.record(30, 0, 101)
        expect(contents(ring)).toEqual([at(50, 10), at(100, 20), at(101, 30)])
        ring.record(40, 0, 101 + VELOCITY_FALLBACK_MS + 1)
        expect(contents(ring)).toEqual([at(202, 40)])
        expect(ring.velocity()).toEqual({ x: 0, y: 0 })
    })

    it('shifts every kept position across the wrap in place; times and speed unchanged', () => {
        const ring = ringOf(run(40))
        const speed = ring.velocity()
        ring.shift(5, -3)
        expect(contents(ring)).toEqual(
            run(VELOCITY_MAX_SAMPLES, 8).map((s) => at(s.time, s.x + 5, -3))
        )
        expect(ring.velocity()).toEqual(speed)
        ring.record(100, 0, 48)
        expect(ring.length).toBe(VELOCITY_MAX_SAMPLES)
        expect(ring.xAt(VELOCITY_MAX_SAMPLES - 1)).toBe(100)
    })

    it('ignores a non-finite position or time', () => {
        const ring = ringOf([at(0, 0), at(10, 10)])
        ring.record(Number.NaN, 0, 20)
        ring.record(0, Number.POSITIVE_INFINITY, 20)
        ring.record(30, 0, Number.NaN)
        expect(contents(ring)).toEqual([at(0, 0), at(10, 10)])
    })

    it('reads stale only past the fallback span after its newest sample, or when empty', () => {
        const ring = new SampleRing()
        expect(ring.isStaleAt(0)).toBe(true)
        ring.record(0, 0, 50)
        expect(ring.isStaleAt(50 + VELOCITY_FALLBACK_MS)).toBe(false)
        expect(ring.isStaleAt(50 + VELOCITY_FALLBACK_MS + 1)).toBe(true)
        ring.clear()
        expect(ring.length).toBe(0)
        expect(ring.isStaleAt(50)).toBe(true)
    })

    it('a scalar history: the rate of x alone', () => {
        const ring = ringOf([at(0, 1), at(16, 1.5)])
        expect(ring.rateX()).toBeCloseTo(31.25, 12)
    })

    it('matches the array contract on random histories (equal, older, stale, non-finite, shifts)', () => {
        const runs = propertyRuns()
        for (let seed = 1; seed <= runs; seed++) {
            const random = seeded(seed)
            const ring = new SampleRing()
            let array: PointerSample[] = []
            let time = 0
            for (let step = 0; step < 300; step++) {
                const roll = random()
                if (roll < 0.05) {
                    const dx = Math.round(random() * 20 - 10)
                    const dy = Math.round(random() * 20 - 10)
                    ring.shift(dx, dy)
                    array = array.map((s) => at(s.time, s.x + dx, s.y + dy))
                } else {
                    if (roll < 0.15)
                        time += 0 // equal time
                    else if (roll < 0.2)
                        time -= Math.round(random() * 50) // older
                    else if (roll < 0.25) time += 80 + Math.round(random() * 60)
                    else time += 1 + Math.round(random() * 12)
                    const x =
                        roll > 0.98 ? Number.NaN : Math.round(random() * 400)
                    const y = Math.round(random() * 400)
                    ring.record(x, y, time)
                    recordSample(array, at(time, x, y))
                }
                const where = `seed ${seed}, step ${step}`
                expect(contents(ring), where).toEqual(array)
                expect(ring.velocity(), where).toEqual(sampleVelocity(array))
                expect(ring.rateX(), where).toBe(sampleVelocity(array).x)
            }
        }
    })
})
