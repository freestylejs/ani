import { describe, expect, it } from 'vitest'
import { ManualClock } from '~/ani/core/__tests__/manual_clock'
import { rafTimeline } from '~/ani/raf/timeline'
import { ani, sequence } from '~/nodes'
import { physics } from '~/physics'
import { type SpringTimingFunction, timing } from '~/timing'

type StepContext = Parameters<SpringTimingFunction['step']>[1]

const ctx = (over: Partial<StepContext> = {}): StepContext => ({
    dt: 0,
    from: 0,
    to: 100,
    duration: 100,
    state: {},
    ...over,
})

/** ω₀ = 10, ζ = 0.5 (the old `{ m: 1, k: 100, c: 10 }`) */
const BOUNCY = { duration: (2 * Math.PI) / 10, bounce: 0.5 }
const DEFAULT_TOLERANCE = { position: 1e-3, speed: 1e-3 }

describe('timing.spring: the physical spring as a timing (C-3.1, C-7)', () => {
    it('is stateful and evaluates physics.spring in closed form, in real time', () => {
        const fn = timing.spring(BOUNCY)
        expect(fn.stateful).toBe(true)
        const reference = physics.spring(BOUNCY)
        const context = ctx()
        for (const t of [0, 0.01, 0.1, 0.3, 0.77, 1.2]) {
            const { value, endOfAnimation } = fn.step(t, context)
            expect(endOfAnimation).toBe(false)
            expect(value).toBe(100 + reference.at(t, -100, 0))
            expect(context.state!.velocity).toBe(reference.velocity(t, -100, 0))
        }
    })

    it('starts from the velocity seed', () => {
        const fn = timing.spring(BOUNCY)
        const reference = physics.spring(BOUNCY)
        const context = ctx({ velocity: 800 })
        for (const t of [0, 0.05, 0.4]) {
            expect(fn.step(t, context).value).toBe(
                100 + reference.at(t, -100, 800)
            )
        }
        const at0 = ctx({ velocity: 800 })
        expect(fn.step(0, at0).value).toBe(0)
        expect(at0.state!.velocity).toBe(800)
    })

    it('ends at the exact settle time and lands on `to`', () => {
        const fn = timing.spring(BOUNCY)
        const settle = physics
            .spring(BOUNCY)
            .settleTime(-100, 0, DEFAULT_TOLERANCE)
        const before = fn.step(settle - 1e-9, ctx())
        expect(before.endOfAnimation).toBe(false)
        expect(Math.abs(before.value - 100)).toBeLessThanOrEqual(1e-3)
        const at = ctx()
        expect(fn.step(settle, at)).toEqual({
            value: 100,
            endOfAnimation: true,
        })
        expect(at.state!.velocity).toBe(0)
    })

    it('honours options.tolerance', () => {
        const loose = { position: 1, speed: 1 }
        const fn = timing.spring(BOUNCY, { tolerance: loose })
        const settle = physics.spring(BOUNCY).settleTime(-100, 0, loose)
        expect(settle).toBeLessThan(
            physics.spring(BOUNCY).settleTime(-100, 0, DEFAULT_TOLERANCE)
        )
        expect(fn.step(settle - 1e-9, ctx()).endOfAnimation).toBe(false)
        expect(fn.step(settle, ctx()).endOfAnimation).toBe(true)
    })

    it('lands on `to` at the segment duration even if not settled', () => {
        const fn = timing.spring({ duration: 2, bounce: 0.9 })
        expect(fn.step(0.5, ctx({ duration: 0.5 }))).toEqual({
            value: 100,
            endOfAnimation: true,
        })
    })

    it('keeps the settle time per slot even when one instance is shared', () => {
        const fn = timing.spring(BOUNCY)
        const reference = physics.spring(BOUNCY)
        const a = ctx({ from: 0, to: 100 })
        const b = ctx({ from: 0, to: 1, velocity: -40 })
        const t = reference.settleTime(-1, -40, DEFAULT_TOLERANCE) + 0.01
        // b settles at t, a does not: interleaving must not mix their cache
        fn.step(0.1, a)
        expect(fn.step(t, b).endOfAnimation).toBe(true)
        expect(fn.step(t, a).endOfAnimation).toBe(false)
        // without a state slot the instance's own slot follows the segment
        expect(fn.step(t, { ...a, state: undefined }).endOfAnimation).toBe(
            false
        )
        expect(fn.step(t, { ...b, state: undefined }).endOfAnimation).toBe(true)
    })

    it('takes a physics.spring as it is', () => {
        const spring = physics.spring(BOUNCY)
        expect(timing.spring(spring).spring).toBe(spring)
    })

    it('requires every method on a structural Spring synchronously', () => {
        const reference = physics.spring(BOUNCY)
        const complete = {
            duration: reference.duration,
            bounce: reference.bounce,
            omega: reference.omega,
            zeta: reference.zeta,
            at: reference.at.bind(reference),
            velocity: reference.velocity.bind(reference),
            settleTime: reference.settleTime.bind(reference),
        }

        for (const missing of ['at', 'velocity', 'settleTime'] as const) {
            const incomplete = { ...complete, [missing]: undefined }
            let error: unknown
            try {
                timing.spring(incomplete as never)
            } catch (caught) {
                error = caught
            }
            expect(error, `missing ${missing}`).toBeInstanceOf(TypeError)
            expect(
                (error as { code?: string }).code,
                `missing ${missing}`
            ).toBe('ANI_INVALID_CONFIG')
        }

        const custom = {
            duration: 1,
            bounce: 0,
            omega: 2 * Math.PI,
            zeta: 1,
            at: (_t: number, x0: number) => x0,
            velocity: (_t: number, _x0: number, v0: number) => v0,
            settleTime: (_x0: number, _v0: number) => 1,
        }
        expect(timing.spring(custom).spring).toBe(custom)
    })

    it('rejects the removed { m, k, c } form with ANI_REMOVED_API', () => {
        let error: unknown
        try {
            timing.spring({ m: 1, k: 100, c: 10 } as never)
        } catch (caught) {
            error = caught
        }
        expect(error).toBeInstanceOf(TypeError)
        expect((error as { code?: string }).code).toBe('ANI_REMOVED_API')
    })

    it('rejects invalid springs and tolerances with ANI_INVALID_CONFIG', () => {
        const codeOf = (run: () => unknown) => {
            try {
                run()
            } catch (caught) {
                return [
                    (caught as Error).constructor,
                    (caught as { code?: string }).code,
                ]
            }
            return null
        }
        expect(codeOf(() => timing.spring({ duration: 0 }))).toEqual([
            RangeError,
            'ANI_INVALID_CONFIG',
        ])
        expect(
            codeOf(() => timing.spring({ duration: 0.5, bounce: 1 }))
        ).toEqual([RangeError, 'ANI_INVALID_CONFIG'])
        expect(codeOf(() => timing.spring({ duration: '1' as never }))).toEqual(
            [TypeError, 'ANI_INVALID_CONFIG']
        )
        expect(
            codeOf(() => timing.spring(BOUNCY, { tolerance: { position: 0 } }))
        ).toEqual([RangeError, 'ANI_INVALID_CONFIG'])
        expect(
            codeOf(() =>
                timing.spring(BOUNCY, { tolerance: { speed: 'x' as never } })
            )
        ).toEqual([TypeError, 'ANI_INVALID_CONFIG'])
    })
})

describe('timing.spring inside timelines', () => {
    it('one shared instance drives several properties independently (K3)', () => {
        const spring = timing.spring(BOUNCY)
        const clock = new ManualClock()
        const line = rafTimeline(
            ani({
                to: { x: 100, y: 50 },
                duration: 10,
                timing: { x: spring, y: spring },
            }),
            { clock }
        )
        line.play({ from: { x: 0, y: 0 } })
        for (let i = 0; i < 30; i++) {
            clock.tick(1 / 60)
            const v = line.value!
            // linear system, same dynamics: y is half of x
            expect(v.y! * 2).toBeCloseTo(v.x!, 12)
        }
        expect(line.value!.x).toBeGreaterThan(1)
    })

    it('timelines over the same node do not share state', () => {
        const node = ani({
            to: { x: 100 },
            duration: 10,
            timing: timing.spring(BOUNCY),
        })
        const clockA = new ManualClock()
        const clockB = new ManualClock()
        const a = rafTimeline(node, { clock: clockA })
        const b = rafTimeline(node, { clock: clockB })
        const soloClock = new ManualClock()
        const solo = rafTimeline(node, { clock: soloClock })
        a.play({ from: { x: 0 } })
        b.play({ from: { x: 0 } })
        solo.play({ from: { x: 0 } })
        for (let i = 0; i < 25; i++) clockA.tick(1 / 60)
        clockB.tick(1 / 60)
        soloClock.tick(1 / 60)
        expect(b.value!.x).toBe(solo.value!.x)
    })

    it('sequence-injected timing restarts for every segment', () => {
        const spring = timing.spring(BOUNCY)
        const chained = rafTimeline(
            sequence(
                [
                    ani({ to: { x: 100 }, duration: 3 }),
                    ani({ to: { x: 0 }, duration: 3 }),
                ],
                { timing: spring }
            ),
            { clock: new ManualClock() }
        )
        const reference = rafTimeline(
            ani({ to: { x: 0 }, duration: 3, timing: spring }),
            { clock: new ManualClock() }
        )
        chained.play({ from: { x: 0 } })
        reference.play({ from: { x: 100 } })
        chained.seek(3.3)
        reference.seek(0.3)
        expect(chained.value!.x).toBeCloseTo(reference.value!.x, 9)
    })

    it('seek is exact and matches playing to that time', () => {
        const spring = { duration: (2 * Math.PI) / 10, bounce: 0.7 }
        const node = ani({
            to: { x: 100 },
            duration: 10,
            timing: timing.spring(spring),
        })
        const clock = new ManualClock()
        const played = rafTimeline(node, { clock })
        played.play({ from: { x: 0 } })
        clock.run(30) // 0.5 s
        const target = played.value!.x
        expect(target).toBeCloseTo(
            100 + physics.spring(spring).at(0.5, -100, 0),
            9
        )

        const sought = rafTimeline(node, { clock: new ManualClock() })
        sought.play({ from: { x: 0 } })
        sought.seek(0.5)
        expect(sought.value!.x).toBeCloseTo(target, 9)
        sought.seek(0.2)
        sought.seek(0.5)
        expect(sought.value!.x).toBeCloseTo(target, 9)
    })

    it('does not depend on the frame rate', () => {
        const node = ani({
            to: { x: 100 },
            duration: 10,
            timing: timing.spring({ duration: 0.6, bounce: 0.7 }),
        })
        const at = (dt: number, frames: number) => {
            const clock = new ManualClock()
            const line = rafTimeline(node, { clock })
            line.play({ from: { x: 0 } })
            clock.run(frames, dt)
            return line.value!.x
        }
        expect(at(0.1, 5)).toBeCloseTo(at(1 / 60, 30), 9)
    })

    it('play({ velocity }) seeds the spring exactly', () => {
        const node = ani({
            to: { x: 100 },
            duration: 10,
            timing: timing.spring(BOUNCY),
        })
        const line = rafTimeline(node, { clock: new ManualClock() })
        line.play({ from: { x: 0 }, velocity: { x: 900 } })
        line.seek(0.25)
        expect(line.value!.x).toBeCloseTo(
            100 + physics.spring(BOUNCY).at(0.25, -100, 900),
            9
        )
    })

    it('ends early once settled, and lands exactly on `to`', () => {
        const clock = new ManualClock()
        const line = rafTimeline(
            ani({
                to: { x: 100 },
                duration: 200,
                timing: timing.spring({ duration: 0.6283, bounce: 0 }),
            }),
            { clock }
        )
        line.play({ from: { x: 0 } })
        let frames = 0
        while (line.status === 'PLAYING' && frames < 60 * 30) {
            clock.tick(1 / 60)
            frames++
        }
        expect(line.status).toBe('ENDED')
        expect(frames).toBeLessThan(60 * 10)
        expect(line.value).toEqual({ x: 100 })
        expect(clock.size).toBe(0)
    })

    it('re-playing restarts the spring from rest', () => {
        const clock = new ManualClock()
        const line = rafTimeline(
            ani({
                to: { x: 100 },
                duration: 10,
                timing: timing.spring(BOUNCY),
            }),
            { clock }
        )
        line.play({ from: { x: 0 } })
        clock.run(20)
        const first = line.value!.x
        line.pause()
        line.play({ from: { x: 0 } })
        clock.run(20)
        expect(line.value!.x).toBe(first)
    })
})
