import { physics } from '@freestylejs/ani-core'
import { describe, expect, it } from 'vitest'
import { bounceOf, INSTANT, SpringChannel, spring } from '../spring_channel'

const S = { response: 0.5, dampingFraction: 0.8 }

describe('bounceOf', () => {
    it('maps every damping ratio to the Ani spring with that ζ', () => {
        for (const zeta of [0.05, 0.62, 0.8, 1, 1.019, 1.5]) {
            const s = physics.spring({ duration: 0.4, bounce: bounceOf(zeta) })
            expect(s.zeta).toBeCloseTo(zeta, 12)
        }
    })
    it('rejects a damping that is not finite and positive', () => {
        expect(() => bounceOf(0)).toThrow(RangeError)
        expect(() => bounceOf(Number.NaN)).toThrow(RangeError)
    })
})

describe('SpringChannel', () => {
    it('follows the closed-form spring from its start state', () => {
        const c = new SpringChannel(0)
        c.set(100, 1, spring(S))
        const ani = physics.spring({ duration: 0.5, bounce: 0.2 })
        for (const t of [1, 1.05, 1.2, 1.4]) {
            expect(c.valueAt(t)).toBeCloseTo(100 + ani.at(t - 1, -100, 0), 9)
            expect(c.velocityAt(t)).toBeCloseTo(ani.velocity(t - 1, -100, 0), 9)
        }
        expect(c.valueAt(0.5)).toBe(0)
    })

    it('retargets from the drawn value and velocity (no jump, no kink)', () => {
        const c = new SpringChannel(0)
        c.set(100, 0, spring(S))
        const before = c.stateAt(0.15)
        c.set(-40, 0.15, spring({ response: 0.3, dampingFraction: 0.6 }))
        const after = c.stateAt(0.15)
        expect(after.value).toBeCloseTo(before.value, 12)
        expect(after.velocity).toBeCloseTo(before.velocity, 12)
        expect(c.target).toBe(-40)
    })

    it('queues a delayed leg behind the running one and lets an earlier set replace it', () => {
        const c = new SpringChannel(0)
        c.set(10, 0, spring(S))
        c.set(50, 0, spring(S, 0.3))
        // until 0.3 s the first leg runs toward 10
        expect(c.valueAt(0.2)).toBeLessThan(11)
        const turn = c.stateAt(0.3)
        expect(c.valueAt(0.3 + 1e-9)).toBeCloseTo(turn.value, 6)
        expect(c.target).toBe(50)
        // a set at 0.1 without delay drops the queued turn
        c.set(-5, 0.1, spring(S))
        expect(c.target).toBe(-5)
        expect(c.valueAt(3)).toBeCloseTo(-5, 2)
    })

    it('keeps the leg running now when it queues a later one', () => {
        const c = new SpringChannel(0)
        c.set(10, 0, spring(S))
        c.set(20, 0, spring(S, 0.3))
        const at = c.valueAt(0.2)
        c.set(30, 0.1, spring(S, 0.5))
        expect(c.valueAt(0.2)).toBeCloseTo(at, 12)
    })

    it('takes a folded start state only on an undelayed leg', () => {
        const c = new SpringChannel(0)
        c.set(10, 0, spring(S), { value: 4, velocity: 20 })
        expect(c.valueAt(0)).toBe(4)
        expect(c.velocityAt(0)).toBe(20)
    })

    it('settles: rest after the computed settle time, exactly at its target', () => {
        const c = new SpringChannel(0)
        c.set(100, 0, spring(S))
        expect(c.settledAt(0.1)).toBe(false)
        const end = c.settlesAt
        expect(Number.isFinite(end)).toBe(true)
        expect(c.settledAt(end)).toBe(true)
        expect(c.valueAt(end)).toBe(100)
        expect(c.velocityAt(end)).toBe(0)
    })

    it('tweens without overshoot and lands at once on instant or a zero response', () => {
        const c = new SpringChannel(0)
        c.set(10, 0, { kind: 'tween', duration: 0.2 })
        let last = 0
        for (let t = 0; t <= 0.2; t += 0.01) {
            const v = c.valueAt(t)
            expect(v).toBeGreaterThanOrEqual(last - 1e-12)
            expect(v).toBeLessThanOrEqual(10)
            last = v
        }
        expect(c.valueAt(0.2)).toBe(10)
        c.set(3, 0.3, INSTANT)
        expect(c.valueAt(0.3)).toBe(3)
        c.set(7, 0.4, {
            kind: 'spring',
            spring: { response: 0, dampingFraction: 1 },
            delay: 0.1,
        })
        expect(c.valueAt(0.45)).toBe(3)
        expect(c.valueAt(0.5)).toBe(7)
    })

    it('rejects non-finite input', () => {
        const c = new SpringChannel(0)
        expect(() => c.set(Number.NaN, 0, INSTANT)).toThrow(RangeError)
        expect(() => c.jump(Number.POSITIVE_INFINITY)).toThrow(RangeError)
        expect(() => new SpringChannel(Number.NaN)).toThrow(RangeError)
    })
})

describe('SpringChannel folded delayed retarget', () => {
    it('a delayed leg from an explicit state carries on from it: value and velocity continuous at the event and at the turn', () => {
        const c = new SpringChannel(10)
        c.set(20, 0, spring(S))
        // A swell folded in at 0.1 s: the drawn state there replaces the channel's own.
        const folded = { value: 23.5, velocity: 40 }
        c.set(50, 0.1, spring(S, 0.05), folded)
        expect(c.valueAt(0.1)).toBeCloseTo(folded.value, 9)
        expect(c.velocityAt(0.1)).toBeCloseTo(folded.velocity, 6)
        // Through the delay it continues toward where it was going (20)...
        const before = c.stateAt(0.15 - 1e-6)
        const after = c.stateAt(0.15 + 1e-6)
        expect(after.value).toBeCloseTo(before.value, 4)
        expect(after.velocity).toBeCloseTo(before.velocity, 2)
        // ...then turns to its new target and lands there.
        expect(c.target).toBe(50)
        expect(c.valueAt(5)).toBeCloseTo(50, 6)
    })
})
