import { describe, expect, it } from 'vitest'
import { type ChannelMotion, channel, JUMP, physics } from '~/index'

/**
 * The closed-form channel (ARCHITECTURE §4): legs on its owner's time, a
 * command keeps value and velocity (C-4.3), a launch starts from the given
 * state (C-4.4), a delayed change continues the running motion until its
 * delay (J-002), and every reading is a pure function of the plan.
 */

const SNAP: ChannelMotion = {
    kind: 'spring',
    spring: { duration: 0.42, bounce: 0.1 },
}
const SOFT: ChannelMotion = {
    kind: 'spring',
    spring: { duration: 0.6, bounce: 0.3 },
}
const EPS = 1e-9

type Ch = ReturnType<typeof channel>
/** `c` at `t` equals `reference` at `t` in value and velocity (continuity at a turn). */
function expectSameState(c: Ch, reference: Ch, t: number) {
    expect(c.valueAt(t)).toBeCloseTo(reference.valueAt(t), 9)
    expect(c.velocityAt(t)).toBeCloseTo(reference.velocityAt(t), 6)
}

describe('a spring leg is the physical spring in closed form (C-4.1, C-3.2)', () => {
    it('valueAt and velocityAt equal physics.spring at every time', () => {
        const c = channel(0)
        c.launch(100, 1, SOFT, { value: 0, velocity: 400 })
        const s = physics.spring({ duration: 0.6, bounce: 0.3 })
        for (const dt of [0, 0.001, 0.05, 0.2, 0.37, 0.9]) {
            expect(c.valueAt(1 + dt)).toBeCloseTo(100 + s.at(dt, -100, 400), 12)
            expect(c.velocityAt(1 + dt)).toBeCloseTo(
                s.velocity(dt, -100, 400),
                9
            )
        }
    })

    it('settlesAt is the start plus the exact settle time; afterwards it rests at the target', () => {
        const tolerance = { position: 0.01, speed: 0.5 }
        const c = channel(0, tolerance)
        c.retarget(50, 2, SNAP)
        const s = physics.spring({ duration: 0.42, bounce: 0.1 })
        expect(c.settlesAt).toBe(2 + s.settleTime(-50, 0, tolerance))
        expect(c.settledAt(c.settlesAt - 1e-6)).toBe(false)
        expect(c.settledAt(c.settlesAt)).toBe(true)
        expect(c.valueAt(c.settlesAt + 1)).toBe(50)
        expect(c.velocityAt(c.settlesAt + 1)).toBe(0)
        expect(c.target).toBe(50)
    })
})

describe('retarget is a command: it keeps value and velocity (C-4.3)', () => {
    it('has no velocity parameter', () => {
        expect(channel(0).retarget.length).toBe(3)
    })

    it('a retarget mid-flight is continuous in value and velocity', () => {
        const c = channel(0)
        const reference = channel(0)
        for (const x of [c, reference])
            x.launch(200, 0, SOFT, { value: 0, velocity: 1500 })
        expect(Math.abs(c.velocityAt(0.12))).toBeGreaterThan(100)
        c.retarget(-80, 0.12, SNAP)
        expectSameState(c, reference, 0.12)
        expect(c.valueAt(0.3)).not.toBeCloseTo(reference.valueAt(0.3), 1)
        expect(c.target).toBe(-80)
    })

    it('a delayed retarget leaves the running motion untouched until its delay, then turns from the state then (J-002)', () => {
        const c = channel(0)
        c.retarget(100, 0, SOFT)
        const reference = channel(0)
        reference.retarget(100, 0, SOFT)
        c.retarget(-40, 0.1, { ...SNAP, delay: 0.15 })
        for (const t of [0.1, 0.15, 0.2, 0.2499])
            expect(c.valueAt(t)).toBe(reference.valueAt(t))
        expectSameState(c, reference, 0.25)
        expect(c.target).toBe(-40)
    })

    it('a later change that starts earlier replaces a queued one', () => {
        const c = channel(0)
        c.retarget(100, 0, { ...SNAP, delay: 0.5 })
        c.retarget(30, 0.1, SNAP)
        const only = channel(0)
        only.retarget(30, 0.1, SNAP)
        expect(c.target).toBe(30)
        for (const t of [0.3, 0.5, 0.55, 0.7, 10])
            expect(c.valueAt(t)).toBe(only.valueAt(t))
    })
})

describe('launch starts from the given state (C-4.4)', () => {
    it('undelayed: value and velocity at the start are the given ones', () => {
        const c = channel(10)
        c.retarget(20, 0, SNAP)
        c.launch(0, 0.05, SNAP, { value: 70, velocity: -900 })
        expect(c.valueAt(0.05)).toBeCloseTo(70, 12)
        expect(c.velocityAt(0.05)).toBeCloseTo(-900, 9)
    })

    it('a release velocity is used as delivered, never sign-clamped', () => {
        const c = channel(0)
        c.launch(0, 0, SNAP, { value: 0, velocity: 2000 })
        expect(c.velocityAt(0)).toBeCloseTo(2000, 9)
        expect(c.valueAt(0.03)).toBeGreaterThan(0)
    })

    it('delayed: carries on from the state toward the previous heading on the same spring, then turns', () => {
        const c = channel(0)
        c.retarget(100, 0, SOFT)
        c.launch(
            -50,
            0.2,
            { ...SNAP, delay: 0.1 },
            { value: 140, velocity: 300 }
        )
        const s = physics.spring({ duration: 0.42, bounce: 0.1 })
        for (const dt of [0, 0.03, 0.0999])
            expect(c.valueAt(0.2 + dt)).toBeCloseTo(100 + s.at(dt, 40, 300), 9)
        // the turn starts from the carried state at the delay
        expect(c.valueAt(0.3)).toBeCloseTo(100 + s.at(0.1, 40, 300), 9)
        expect(c.velocityAt(0.3)).toBeCloseTo(s.velocity(0.1, 40, 300), 6)
        expect(c.target).toBe(-50)
    })

    it('delayed tween: holds the given value until the delay (a substitute carries no velocity)', () => {
        const c = channel(0)
        c.retarget(100, 0, SOFT)
        c.launch(
            0,
            0.2,
            { kind: 'tween', duration: 0.2, delay: 0.1 },
            { value: 60, velocity: 900 }
        )
        expect(c.valueAt(0.2)).toBe(60)
        expect(c.valueAt(0.29)).toBe(60)
        expect(c.velocityAt(0.25)).toBe(0)
        expect(c.valueAt(0.4)).toBeCloseTo(30, 12)
        expect(c.valueAt(0.6)).toBe(0)
    })
})

describe('tweens and jumps (C-4.2, C-4.5)', () => {
    it('a tween is the quintic smootherstep from rest to rest', () => {
        const c = channel(0)
        c.retarget(10, 1, { kind: 'tween', duration: 0.2 })
        expect(c.valueAt(1)).toBe(0)
        expect(c.velocityAt(1)).toBe(0)
        expect(c.valueAt(1.1)).toBeCloseTo(5, 12)
        expect(c.velocityAt(1.1)).toBeCloseTo((10 * 30 * 0.0625) / 0.2, 9)
        expect(c.valueAt(1.2)).toBe(10)
        expect(c.velocityAt(1.2)).toBe(0)
        expect(c.settlesAt).toBeCloseTo(1.2, 12)
    })

    it('a zero-duration tween and JUMP land at once', () => {
        const c = channel(3)
        c.retarget(9, 0.5, { kind: 'tween', duration: 0 })
        expect(c.valueAt(0.5)).toBe(9)
        c.retarget(-1, 0.6, JUMP)
        expect(c.valueAt(0.6)).toBe(-1)
        expect(c.settlesAt).toBe(0.6)
    })

    it('jump() lands now and drops every planned leg', () => {
        const c = channel(0)
        c.retarget(100, 0, { ...SNAP, delay: 1 })
        c.jump(42)
        expect(c.target).toBe(42)
        expect(c.settlesAt).toBe(Number.NEGATIVE_INFINITY)
        expect(c.valueAt(5)).toBe(42)
        expect(c.velocityAt(5)).toBe(0)
    })

    it('before its first leg a channel reads the leg start, at rest', () => {
        const c = channel(0)
        c.retarget(100, 1, SNAP)
        expect(c.valueAt(0.5)).toBe(0)
        expect(c.velocityAt(0.5)).toBe(0)
    })
})

describe('readings are a pure function of the plan (exact replay)', () => {
    it('two channels built by the same calls read bit for bit, in any query order', () => {
        const build = () => {
            const c = channel(0)
            c.launch(120, 0, SOFT, { value: 0, velocity: 800 })
            c.retarget(-30, 0.17, { ...SNAP, delay: 0.05 })
            c.launch(60, 0.4, SNAP, { value: -10, velocity: -300 })
            return c
        }
        const a = build()
        const b = build()
        const times = Array.from({ length: 64 }, (_, i) => i * 0.013)
        const forward = times.map((t) => [a.valueAt(t), a.velocityAt(t)])
        const backward = [...times]
            .reverse()
            .map((t) => [b.valueAt(t), b.velocityAt(t)])
            .reverse()
        expect(backward).toEqual(forward)
    })
})

describe('validation (C-4.6)', () => {
    it('rejects non-finite numbers with a RangeError and unknown motions with a TypeError, changing nothing', () => {
        const c = channel(5)
        expect(() => c.retarget(Number.NaN, 0, SNAP)).toThrow(RangeError)
        expect(() => c.retarget(1, Number.POSITIVE_INFINITY, SNAP)).toThrow(
            RangeError
        )
        expect(() => c.retarget(1, 0, { ...SNAP, delay: -1 })).toThrow(
            RangeError
        )
        expect(() =>
            c.retarget(1, 0, { kind: 'tween', duration: Number.NaN })
        ).toThrow(RangeError)
        expect(() =>
            c.launch(1, 0, SNAP, { value: 0, velocity: Number.NaN })
        ).toThrow(RangeError)
        expect(() =>
            c.retarget(1, 0, { kind: 'bogus' } as unknown as ChannelMotion)
        ).toThrow(TypeError)
        expect(() => channel(Number.NaN)).toThrow(RangeError)
        expect(() => channel(0, { position: 0, speed: 1 })).toThrow(RangeError)
        expect(c.target).toBe(5)
        expect(c.settlesAt).toBe(Number.NEGATIVE_INFINITY)
    })
})
