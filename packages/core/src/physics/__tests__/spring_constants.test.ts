import { describe, expect, it } from 'vitest'
import { follow, physics } from '~/index'
import { createManualClock } from '~/testing'

/**
 * `physics.springConstants` against the closed form.
 *
 * The follower integrates `x″ = (−k·(x − to) − c·x′)/m` with RK4 on whole
 * substeps of `min(1/120 s, 0.5/ω)` (at least 1/2000 s) and evaluates the
 * remainder of a frame exactly to the queried time, so its value is a function
 * of time alone. `Spring.at` is the closed form of the same oscillator. Both
 * are sampled every 16 ms (the manual clock's default frame) and must agree
 * within 0.05 value units (px here), until the closed form has settled.
 */

const SAMPLE_MS = 16
const TOLERANCE_PX = 0.05
const DISTANCE = 100
const DURATIONS = [0.25, 0.4, 0.55, 0.8] as const
const BOUNCES = [-0.3, 0, 0.15, 0.3] as const

describe('physics.springConstants', () => {
    describe.each(
        DURATIONS.flatMap((duration) =>
            BOUNCES.map((bounce) => ({ duration, bounce }))
        )
    )('follow vs Spring.at: duration $duration, bounce $bounce', ({
        duration,
        bounce,
    }) => {
        it(`stays within ${TOLERANCE_PX} px of the closed form every ${SAMPLE_MS} ms until settled`, () => {
            const spring = physics.spring({ duration, bounce })
            const mc = createManualClock()
            const follower = follow(
                { value: DISTANCE },
                {
                    clock: mc.clock,
                    spring: physics.springConstants({ duration, bounce }),
                }
            )
            void follower.set({ value: 0 })
            const settle = spring.settleTime(DISTANCE, 0)
            const origin = mc.now
            let worst = 0
            let samples = 0
            for (;;) {
                mc.frame(SAMPLE_MS)
                const t = (mc.now - origin) / 1000
                if (t > settle) break
                const error = Math.abs(
                    follower.value.value - spring.at(t, DISTANCE, 0)
                )
                worst = Math.max(worst, error)
                samples++
                expect(
                    error,
                    `t=${t.toFixed(3)} s: follower ${follower.value.value}, closed form ${spring.at(t, DISTANCE, 0)}`
                ).toBeLessThanOrEqual(TOLERANCE_PX)
            }
            expect(samples).toBeGreaterThan(5)
            expect(worst).toBeLessThanOrEqual(TOLERANCE_PX)
            follower.dispose()
        })
    })

    it('is k = m·ω², c = 2·m·ζ·ω with m = mass', () => {
        const spring = physics.spring({ duration: 0.5, bounce: 0.2 })
        expect(
            physics.springConstants({ duration: 0.5, bounce: 0.2 }, 3)
        ).toEqual({
            m: 3,
            k: 3 * spring.omega ** 2,
            c: 2 * 3 * spring.zeta * spring.omega,
        })
        // mass defaults to 1, bounce to 0 (critically damped: c = 2ω)
        const critical = physics.springConstants({ duration: 0.4 })
        const omega = (2 * Math.PI) / 0.4
        expect(critical).toEqual({ m: 1, k: omega * omega, c: 2 * omega })
    })

    it('takes a Spring or its options alike', () => {
        const options = { duration: 0.55, bounce: -0.3 }
        expect(physics.springConstants(physics.spring(options), 2)).toEqual(
            physics.springConstants(options, 2)
        )
    })

    it('has constants follow accepts as they are', () => {
        const constants = physics.springConstants({
            duration: 0.4,
            bounce: 0.15,
        })
        const mc = createManualClock()
        const follower = follow(
            { value: 0 },
            { clock: mc.clock, spring: { ...constants, tolerance: 0.001 } }
        )
        void follower.set({ value: 10 })
        mc.frame(SAMPLE_MS)
        expect(follower.value.value).toBeGreaterThan(0)
        follower.dispose()
    })

    it.each([
        ['a zero mass', { duration: 0.5 }, 0],
        ['a negative mass', { duration: 0.5 }, -1],
        ['an infinite mass', { duration: 0.5 }, Number.POSITIVE_INFINITY],
        ['a NaN mass', { duration: 0.5 }, Number.NaN],
        ['a non-number mass', { duration: 0.5 }, '1' as unknown as number],
        ['a zero duration', { duration: 0 }, 1],
        ['a non-finite duration', { duration: Number.NaN }, 1],
        ['a bounce of 1', { duration: 0.5, bounce: 1 }, 1],
        ['a bounce of -1', { duration: 0.5, bounce: -1 }, 1],
        ['a non-finite bounce', { duration: 0.5, bounce: Number.NaN }, 1],
        ['null options', null as unknown as { duration: number }, 1],
    ])('throws ANI_INVALID_CONFIG for %s', (_, options, mass) => {
        expect(() => physics.springConstants(options, mass)).toThrow(
            expect.objectContaining({ code: 'ANI_INVALID_CONFIG' })
        )
    })
})

// API.md "Errors": a wrong type is a `TypeError`, a value out of range a
// `RangeError`.
describe('physics settleTime: error classes', () => {
    const s = physics.spring({ duration: 0.5, bounce: 0 })

    it('rejects a tolerance that is not an object with a TypeError', () => {
        expect(() => s.settleTime(1, 0, 5 as never)).toThrow(TypeError)
    })

    it('rejects a string tolerance member with a TypeError', () => {
        expect(() => s.settleTime(1, 0, { position: '0.1' } as never)).toThrow(
            TypeError
        )
    })

    it('rejects an out-of-range tolerance with a RangeError', () => {
        expect(() => s.settleTime(1, 0, { position: 0 })).toThrow(RangeError)
    })

    it('rejects a non-Spring with a TypeError', () => {
        expect(() => physics.settleTime({} as never, 1, 0)).toThrow(TypeError)
    })

    // a number where an object belongs is a wrong type, not a value out of range
    it.each([
        ['physics.spring(5)', () => physics.spring(5 as never)],
        [
            'physics.springConstants(5)',
            () => physics.springConstants(5 as never),
        ],
        [
            'physics.settleTime(5, 1, 0)',
            () => physics.settleTime(5 as never, 1, 0),
        ],
    ])('%s is a TypeError, not a RangeError (ANI_INVALID_CONFIG)', (_, run) => {
        let caught: unknown
        try {
            run()
        } catch (error) {
            caught = error
        }
        expect(caught).toBeInstanceOf(TypeError)
        expect(caught).not.toBeInstanceOf(RangeError)
        expect((caught as { code?: string }).code).toBe('ANI_INVALID_CONFIG')
    })

    it('a non-finite number in the right place stays a RangeError', () => {
        expect(() => physics.spring({ duration: Number.NaN })).toThrow(
            RangeError
        )
        expect(() => s.settleTime(Number.NaN, 0)).toThrow(RangeError)
    })

    it('rejects a string initial state with a TypeError', () => {
        expect(() => s.settleTime('1' as never, 0)).toThrow(TypeError)
    })
})
