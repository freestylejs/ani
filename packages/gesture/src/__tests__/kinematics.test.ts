import { describe, expect, it } from 'vitest'
import type { GestureRangeError } from '../errors'
import {
    DECELERATION_NORMAL,
    decayPosition,
    decayVelocity,
    project,
    snapTarget,
} from '../kinematics/decay'
import { finiteClamp, rubberBand } from '../kinematics/math'

/** Core's discrete per-millisecond sum: `decay(v, r) = (v / 1000) · r / (1 − r)` (D-G14). */
const coreDecay = (v: number, r: number): number => ((v / 1000) * r) / (1 - r)

function thrown(call: () => unknown): GestureRangeError {
    try {
        call()
    } catch (error) {
        return error as GestureRangeError
    }
    throw new Error('expected a throw')
}

describe('deceleration (G-6.2)', () => {
    const RATES = [DECELERATION_NORMAL, 0.99, 0.5]

    it('names UIScrollView normal rate', () => {
        expect(DECELERATION_NORMAL).toBe(0.998)
    })

    it('v(0) = v0 exactly: a release continues the finger speed with no step', () => {
        for (const r of RATES)
            for (const v0 of [-3000, -1, 0, 0.5, 1234.5])
                expect(decayVelocity(v0, r, 0)).toBe(v0)
    })

    it('v(t) = v0 r^t (hand-computed points)', () => {
        // 0.998^100 = exp(100 ln 0.998), ln 0.998 = -0.002002002...
        expect(decayVelocity(1000, 0.998, 100)).toBeCloseTo(
            1000 * Math.exp(100 * Math.log(0.998)),
            9
        )
        expect(decayVelocity(1000, 0.998, 100)).toBeCloseTo(818.57, 1)
        expect(decayVelocity(-800, 0.5, 3)).toBe(-100)
    })

    it('x(0) = x0; x(t) = x0 + v0 (r^t - 1) / (1000 ln r) (hand-computed points)', () => {
        for (const r of RATES) expect(decayPosition(7, 900, r, 0)).toBe(7)
        // r = 0.5, v0 = 1000 px/s, t = 1 ms: 1000 (0.5 - 1) / (1000 ln 0.5) = 0.5/ln 2
        expect(decayPosition(0, 1000, 0.5, 1)).toBeCloseTo(0.5 / Math.LN2, 12)
        expect(decayPosition(10, -1000, 0.5, 1)).toBeCloseTo(
            10 - 0.5 / Math.LN2,
            12
        )
    })

    it('the position is the integral of the velocity: dx/dt = v(t) / 1000 per ms', () => {
        for (const r of RATES)
            for (const t of [0, 1, 17, 250, 3000]) {
                const h = 1e-4
                const slope =
                    (decayPosition(0, 1500, r, t + h) -
                        decayPosition(0, 1500, r, t)) /
                    h
                // forward difference: the error is O(h · |v'|), far below 1e-3 here
                expect(slope).toBeCloseTo(decayVelocity(1500, r, t) / 1000, 2)
            }
    })

    it('x(inf) = x0 + project(v0)', () => {
        for (const r of RATES)
            for (const v0 of [-2400, 0, 90, 3000]) {
                const rest = decayPosition(5, v0, r, 1e9)
                expect(rest).toBeCloseTo(5 + project(v0, r), 9)
                expect(decayVelocity(v0, r, 1e9)).toBeCloseTo(0, 9)
            }
    })

    it('project(v, r) = -v / (1000 ln r)', () => {
        expect(project(0, 0.998)).toBeCloseTo(0, 12)
        expect(project(1000, 0.998)).toBeCloseTo(
            (-1 / (1000 * Math.log(0.998))) * 1000,
            9
        )
        expect(project(1000, 0.998)).toBeCloseTo(499.5, 0)
        expect(project(-1000, 0.99)).toBeCloseTo(-99.5, 0)
        // odd in the velocity
        expect(project(-640, 0.998)).toBeCloseTo(-project(640, 0.998), 12)
    })
})

describe('the D-G14 bound between project and core decay (G-6.3)', () => {
    // With u = 1 - r: project = v / (1000 (u + u²/2 + u³/3 ...)) and
    // coreDecay = v (1 - u) / (1000 u), so their ratio is
    // 1 / ((1 + u/2 + u²/3 ...)(1 - u)) = 1 + u/2 + (5/12) u² + ...
    // The relative difference is therefore (1 - r)/2 plus a second-order term,
    // which the documented epsilon (1 - r)² covers (5/12 < 1).
    for (const r of [0.998, 0.99])
        it(`relative difference <= (1 - r)/2 for r = ${r}`, () => {
            const eps = (1 - r) ** 2
            for (const v of [-9000, -1200, -37, 15, 640, 2500, 12000]) {
                const core = coreDecay(v, r)
                const relative = Math.abs(project(v, r) - core) / Math.abs(core)
                expect(relative).toBeLessThanOrEqual((1 - r) / 2 + eps)
                // the bound is not vacuous: it is within a few percent of tight
                expect(relative).toBeGreaterThan(((1 - r) / 2) * 0.9)
            }
        })
})

describe('snapTarget (G-6.3)', () => {
    it('picks the point nearest to position + project(velocity)', () => {
        const points = [0, 100, 200, 300]
        expect(snapTarget(130, 0, points)).toBe(100)
        expect(snapTarget(160, 0, points)).toBe(200)
        // 600 px/s projects about 300 px at 0.998
        expect(snapTarget(0, 600, points)).toBe(300)
        expect(snapTarget(300, -600, points)).toBe(0)
        // a faster rate (0.99) projects ten times less
        expect(snapTarget(0, 600, points, 0.99)).toBe(100)
        expect(snapTarget(0, 600, points, 0.998)).toBe(300)
    })

    it('returns the only point, whatever the motion', () => {
        expect(snapTarget(5, 9999, [42])).toBe(42)
    })

    it('a tie breaks toward the velocity direction, in either point order', () => {
        // build an exact tie: points symmetric around the rest, equal distance
        // in floating point (the rest lies in the binade of 512..1024 so +-10 is exact)
        const toward = (velocity: number) => {
            const rest = 0 + project(velocity, DECELERATION_NORMAL)
            const lo = rest - 10
            const hi = rest + 10
            return { lo, hi, rest }
        }
        const up = toward(1400.7)
        expect(up.rest).toBeGreaterThan(512)
        expect(up.rest).toBeLessThan(1000)
        expect(snapTarget(0, 1400.7, [up.lo, up.hi])).toBe(up.hi)
        expect(snapTarget(0, 1400.7, [up.hi, up.lo])).toBe(up.hi)
        const down = toward(-1400.7)
        expect(snapTarget(0, -1400.7, [down.lo, down.hi])).toBe(down.lo)
        expect(snapTarget(0, -1400.7, [down.hi, down.lo])).toBe(down.lo)
    })

    it('at zero velocity a tie goes to the lower index, not the lower value', () => {
        expect(snapTarget(50, 0, [0, 100])).toBe(0)
        expect(snapTarget(50, 0, [100, 0])).toBe(100)
        expect(snapTarget(50, 0, [0, 100, 0])).toBe(0)
    })
})

describe('rubber band (G-6.4)', () => {
    it('is limit d / (limit + |d|): half the limit at d = limit, odd, bounded', () => {
        expect(rubberBand(0, 100)).toBe(0)
        expect(rubberBand(100, 100)).toBe(50)
        expect(rubberBand(300, 100)).toBe(75)
        expect(rubberBand(-300, 100)).toBe(-75)
        expect(Math.abs(rubberBand(1e12, 100))).toBeLessThan(100)
    })

    /** UIScrollView: `(1 - 1/(d·c/D + 1))·D` with c = 0.55 and dimension D. */
    const uiScrollView = (d: number, D: number, c = 0.55) =>
        (1 - 1 / ((d * c) / D + 1)) * D

    it('UIScrollView equals rubberBand(c·d, D): the 0.55 stretch applies to the distance', () => {
        // (1 - 1/(x + 1)) D with x = d c / D is D x / (x + 1) = D (c d) / (D + c d),
        // which is rubberBand(c d, D): a limit D reached by the stretched distance.
        for (const D of [320, 1024, 2388])
            for (const d of [0.5, 10, 100, 700, 5000])
                expect(uiScrollView(d, D)).toBeCloseTo(
                    rubberBand(0.55 * d, D),
                    9
                )
    })

    // ARCHITECTURE.md G-6.4: `(1 − 1/(d·c/D + 1))·D = c · rubberBand(d, D/c)`; the edge
    // slope is c (0.55), not 1.
    it('ARCH G-6.4: UIScrollView = c · rubberBand(d, D/c), edge slope c', () => {
        for (const D of [320, 1024])
            for (const d of [10, 100, 700])
                expect(uiScrollView(d, D)).toBeCloseTo(
                    0.55 * rubberBand(d, D / 0.55),
                    9
                )
        expect(uiScrollView(1e-6, 1024) / 1e-6).toBeCloseTo(0.55, 5)
    })

    it('the stated relation holds up to the factor c', () => {
        for (const D of [320, 1024])
            for (const d of [10, 100, 700])
                expect(uiScrollView(d, D)).toBeCloseTo(
                    0.55 * rubberBand(d, D / 0.55),
                    9
                )
    })
})

describe('finiteClamp', () => {
    it('clamps and passes a value inside through', () => {
        expect(finiteClamp(5, 0, 10)).toBe(5)
        expect(finiteClamp(-5, 0, 10)).toBe(0)
        expect(finiteClamp(15, 0, 10)).toBe(10)
    })
})

describe('validation (G-6.5): every RangeError carries ANI_GESTURE_INVALID_OPTIONS', () => {
    const calls: [string, () => unknown][] = [
        ['project NaN velocity', () => project(Number.NaN, 0.998)],
        ['project Infinity velocity', () => project(Infinity, 0.998)],
        [
            'project string velocity',
            () => project('1' as unknown as number, 0.998),
        ],
        ['project rate 0', () => project(1, 0)],
        ['project rate 1', () => project(1, 1)],
        ['project rate > 1', () => project(1, 1.5)],
        ['project negative rate', () => project(1, -0.5)],
        ['project NaN rate', () => project(1, Number.NaN)],
        ['decayPosition NaN x0', () => decayPosition(Number.NaN, 1, 0.998, 1)],
        [
            'decayPosition Infinity v0',
            () => decayPosition(0, Infinity, 0.998, 1),
        ],
        ['decayPosition NaN ms', () => decayPosition(0, 1, 0.998, Number.NaN)],
        ['decayPosition negative ms', () => decayPosition(0, 1, 0.998, -1)],
        ['decayPosition rate 1', () => decayPosition(0, 1, 1, 1)],
        ['decayVelocity NaN v0', () => decayVelocity(Number.NaN, 0.998, 1)],
        ['decayVelocity negative ms', () => decayVelocity(1, 0.998, -1)],
        ['decayVelocity rate 0', () => decayVelocity(1, 0, 1)],
        ['snapTarget NaN position', () => snapTarget(Number.NaN, 0, [0])],
        ['snapTarget NaN velocity', () => snapTarget(0, Number.NaN, [0])],
        ['snapTarget no points', () => snapTarget(0, 0, [])],
        ['snapTarget NaN point', () => snapTarget(0, 0, [0, Number.NaN])],
        ['snapTarget bad rate', () => snapTarget(0, 1, [0, 1], 1)],
        ['finiteClamp NaN value', () => finiteClamp(Number.NaN, 0, 1)],
        ['finiteClamp Infinity min', () => finiteClamp(0, -Infinity, 1)],
        ['finiteClamp NaN max', () => finiteClamp(0, 0, Number.NaN)],
        ['finiteClamp min > max', () => finiteClamp(0, 2, 1)],
        ['rubberBand NaN distance', () => rubberBand(Number.NaN, 10)],
        ['rubberBand Infinity distance', () => rubberBand(Infinity, 10)],
        ['rubberBand zero limit', () => rubberBand(1, 0)],
        ['rubberBand negative limit', () => rubberBand(1, -1)],
        ['rubberBand NaN limit', () => rubberBand(1, Number.NaN)],
    ]
    it.each(calls)('%s', (_name, call) => {
        const error = thrown(call)
        expect(error).toBeInstanceOf(RangeError)
        expect(error.code).toBe('ANI_GESTURE_INVALID_OPTIONS')
    })
})
