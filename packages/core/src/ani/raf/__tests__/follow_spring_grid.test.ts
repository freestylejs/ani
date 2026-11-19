import { describe, expect, it } from 'vitest'
import { follow, physics } from '~/index'
import { createManualClock } from '~/testing'

/**
 * The live follower against the closed form, per frame (C-6, ARCHITECTURE
 * C-3.2). This restores the 16-case grid that lived in
 * `physics/__tests__/spring_constants.test.ts` (deleted with `springConstants`
 * at `e354852`..`2dbe3dd`), re-based on the one spring vocabulary
 * `{ duration, bounce }`: the same four durations and four bounces, the same
 * 16 ms frames and the same 100-unit step, but the bound is no longer 0.05
 * (the integrator's error): the follower IS `Spring.at` (the follower is
 * closed form), so every frame before the settle agrees to 1e-9, and from
 * the exact settle time on it rests on its target.
 */

const SAMPLE_MS = 16
const DISTANCE = 100
const DURATIONS = [0.25, 0.4, 0.55, 0.8] as const
const BOUNCES = [-0.3, 0, 0.15, 0.3] as const
const TOLERANCE = { position: 1e-3, speed: 1e-3 } as const
const EXACT = 1e-9

describe('follow vs Spring.at, per frame', () => {
    describe.each(
        DURATIONS.flatMap((duration) =>
            BOUNCES.map((bounce) => ({ duration, bounce }))
        )
    )('duration $duration, bounce $bounce', ({ duration, bounce }) => {
        it(`is the closed form to ${EXACT} every ${SAMPLE_MS} ms until the exact settle, then rests on the target`, () => {
            const spring = physics.spring({ duration, bounce })
            const mc = createManualClock()
            const follower = follow(
                { value: DISTANCE },
                {
                    clock: mc.clock,
                    spring: { duration, bounce },
                    tolerance: TOLERANCE,
                }
            )
            void follower.set({ value: 0 })
            const settle = spring.settleTime(DISTANCE, 0, TOLERANCE)
            const origin = mc.now
            let samples = 0
            let rested = false
            for (let frame = 0; frame < 400 && !rested; frame++) {
                mc.frame(SAMPLE_MS)
                const t = (mc.now - origin) / 1000
                if (t >= settle) {
                    // the exact settle: on the target, at rest, idle
                    expect(follower.value.value, `t=${t}`).toBe(0)
                    expect(follower.velocity.value).toBe(0)
                    expect(follower.status).toBe('IDLE')
                    rested = true
                    break
                }
                const want = spring.at(t, DISTANCE, 0)
                expect(
                    Math.abs(follower.value.value - want),
                    `t=${t.toFixed(3)} s: follower ${follower.value.value}, closed form ${want}`
                ).toBeLessThanOrEqual(EXACT)
                expect(
                    Math.abs(
                        follower.velocity.value -
                            spring.velocity(t, DISTANCE, 0)
                    ),
                    `velocity at t=${t.toFixed(3)} s`
                ).toBeLessThanOrEqual(
                    EXACT * (1 + Math.abs(spring.velocity(t, DISTANCE, 0)))
                )
                expect(follower.status).toBe('PLAYING')
                samples++
            }
            expect(rested).toBe(true)
            expect(samples).toBeGreaterThan(5)
            follower.dispose()
        })
    })

    it('a mid-flight retarget carries value and velocity and follows the closed form of the new leg', () => {
        const spring = physics.spring({ duration: 0.4, bounce: 0.15 })
        const mc = createManualClock()
        const follower = follow(
            { value: 0 },
            {
                clock: mc.clock,
                spring: { duration: 0.4, bounce: 0.15 },
                tolerance: TOLERANCE,
            }
        )
        void follower.set({ value: 100 })
        for (let i = 0; i < 6; i++) mc.frame(SAMPLE_MS)
        const at = follower.value.value
        const speed = follower.velocity.value
        expect(Math.abs(speed)).toBeGreaterThan(1)
        const origin = mc.now
        void follower.set({ value: 20 })
        for (let i = 1; i <= 10; i++) {
            mc.frame(SAMPLE_MS)
            const t = (mc.now - origin) / 1000
            expect(
                Math.abs(
                    follower.value.value - (20 + spring.at(t, at - 20, speed))
                )
            ).toBeLessThanOrEqual(EXACT * 100)
        }
        follower.dispose()
    })
})
