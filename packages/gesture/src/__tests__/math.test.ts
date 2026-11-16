import { describe, expect, it } from 'vitest'
import { finiteClamp, rubberBand } from '../kinematics/math'

describe('gesture math', () => {
    it('clamps finite values and rejects a corrupt external range', () => {
        expect(finiteClamp(0.4, 0, 1)).toBe(0.4)
        expect(finiteClamp(-2, 0, 1)).toBe(0)
        expect(finiteClamp(2, 0, 1)).toBe(1)
        expect(finiteClamp(3, 3, 3)).toBe(3)
        for (const value of [Number.NaN, Infinity, -Infinity]) {
            expect(() => finiteClamp(value, 0, 1)).toThrow(RangeError)
            expect(() => finiteClamp(0, value, 1)).toThrow(RangeError)
            expect(() => finiteClamp(0, 0, value)).toThrow(RangeError)
        }
        expect(() => finiteClamp(0, 1, 0)).toThrow(RangeError)
    })

    it('rubber band is odd, continuous, monotone and bounded, never a linear runaway', () => {
        expect(rubberBand(0, 20)).toBe(0)
        expect(rubberBand(20, 20)).toBe(10)
        let previous = 0
        for (const d of [0.001, 1, 5, 20, 100, 1e6]) {
            const x = rubberBand(d, 20)
            expect(x).toBeGreaterThan(previous)
            expect(x).toBeLessThan(20)
            expect(rubberBand(-d, 20)).toBe(-x)
            previous = x
        }
        // slope 1 at the edge: the first pixel past it is nearly one-to-one
        expect(rubberBand(1e-6, 20) / 1e-6).toBeCloseTo(1, 5)
    })

    it('rubber band rejects a non-finite distance and a non-positive limit', () => {
        for (const bad of [Number.NaN, Infinity]) {
            expect(() => rubberBand(bad, 20)).toThrow(RangeError)
            expect(() => rubberBand(1, bad)).toThrow(RangeError)
        }
        expect(() => rubberBand(1, 0)).toThrow(RangeError)
        expect(() => rubberBand(1, -5)).toThrow(RangeError)
    })
})
