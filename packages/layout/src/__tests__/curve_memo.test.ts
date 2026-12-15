import { TimingFunction, timing } from '@freestylejs/ani-core'
import { describe, expect, it, vi } from 'vitest'
import { curveOf } from '../motion'

/**
 * L1: the normalized curve answers repeated reads at one τ from a one-slot
 * memo. The reference below is the curve as it was before the memo (one
 * evaluation per read, the slope a central difference of two value reads);
 * every read of the memoized curve must be bit-identical to it, whatever the
 * order of reads.
 */
const SLOPE_STEP = 1e-6

function referenceCurve(fn: TimingFunction) {
    const context = { dt: 0, from: 0, to: 1, duration: 1 }
    const raw = (tau: number): number => fn.step(tau, context).value
    const r0 = raw(0)
    const r1 = raw(1)
    const value = (tau: number): number => {
        if (tau <= 0) return 0
        if (tau >= 1) return 1
        return raw(tau) - r0 * (1 - tau) + (1 - r1) * tau
    }
    const slope = (tau: number, slope0: number): number => {
        if (tau < 0 || tau > 1) return 0
        if (tau === 0) return slope0
        const lo = Math.max(0, tau - SLOPE_STEP)
        const hi = Math.min(1, tau + SLOPE_STEP)
        return (value(hi) - value(lo)) / (hi - lo)
    }
    return { value, slope }
}

/** A stateless timing that neither starts at 0 nor ends at 1 (the converged slope0 path). */
class Offset extends TimingFunction {
    step(time: number) {
        return {
            value: 0.1 + 0.85 * Math.sin((time * Math.PI) / 2),
            endOfAnimation: time >= 1,
        }
    }
}

/** A deterministic sequence in [0, 1). */
function lcg(seed: number) {
    let s = seed >>> 0
    return () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0
        return s / 2 ** 32
    }
}

const timings = (): [string, TimingFunction][] => [
    ['easeOut', timing.easeOut()],
    ['easeInOut', timing.easeInOut()],
    ['linear', timing.linear()],
    [
        'bezier',
        timing.bezier({ p2: { x: 0.2, y: 1.4 }, p3: { x: 0.4, y: -0.3 } }),
    ],
    ['offset', new Offset()],
]

describe('curve memo (L1)', () => {
    it.each(
        timings()
    )('%s: every read is bit-identical to an unmemoized evaluation, in any order', (_, fn) => {
        const curve = curveOf(fn)
        const ref = referenceCurve(fn)
        const next = lcg(0x5eed)
        const taus = [
            0,
            -0,
            1,
            -1e-9,
            1 + 1e-9,
            2,
            -3,
            SLOPE_STEP / 2,
            1 - SLOPE_STEP / 2,
            0.5,
        ]
        for (let i = 0; i < 4000; i++) {
            const r = next()
            // runs of the same τ (a frame's channels), revisits and fresh values
            taus.push(
                r < 0.3
                    ? taus[taus.length - 1]!
                    : r < 0.5
                      ? taus[Math.floor(r * taus.length)]!
                      : next()
            )
        }
        for (const tau of taus) {
            const which = next()
            // interleave value and slope reads, as a capture does
            if (which < 0.5)
                expect(Object.is(curve.value(tau), ref.value(tau))).toBe(true)
            else
                expect(
                    Object.is(curve.slope(tau), ref.slope(tau, curve.slope0))
                ).toBe(true)
            expect(Object.is(curve.value(tau), ref.value(tau))).toBe(true)
            expect(
                Object.is(curve.slope(tau), ref.slope(tau, curve.slope0))
            ).toBe(true)
        }
    })

    it('evaluates the timing once for repeated reads at one τ, and a slope read leaves the value memo hit', () => {
        const fn = timing.easeOut()
        const curve = curveOf(fn)
        const step = vi.spyOn(fn, 'step')
        curve.value(0.25)
        const once = step.mock.calls.length
        expect(once).toBe(1)
        // the four channels of a node and the next nodes of one commit
        for (let i = 0; i < 12; i++) curve.value(0.25)
        expect(step.mock.calls.length).toBe(once)
        // a capture's slopes at the frame's τ: one central difference, two evaluations
        for (let i = 0; i < 4; i++) curve.slope(0.25)
        expect(step.mock.calls.length).toBe(once + 2)
        curve.value(0.25)
        expect(step.mock.calls.length).toBe(once + 2)
        curve.value(0.5)
        expect(step.mock.calls.length).toBe(once + 3)
    })

    it('keeps one curve per timing instance', () => {
        const fn = timing.easeOut()
        expect(curveOf(fn)).toBe(curveOf(fn))
        expect(curveOf(timing.easeOut())).not.toBe(curveOf(fn))
    })
})
