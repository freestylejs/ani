/**
 * The settle time is solved per damping regime in closed form (C-3.2): the
 * last peak above a tolerance is located exactly, then one monotone crossing
 * is solved by safeguarded Newton, a walk of single ulps and bisection. These
 * tests pin: the readings against a reference spring written here apart from
 * the solver (its own closed forms, series and modes); the settle time against
 * a dense-sampling search on that reference; its one-ulp exactness on the
 * settled side over the whole valid domain (heavy overdamping and
 * near-undamped ringing included), and that it stays settled; the exact 10⁴ s
 * cap at its boundary in every regime; continuity across regimes; bounded
 * work and exact answers at extreme magnitudes; that what is told of a time
 * without solving the settle time is what the settle time says; the duration
 * range; the
 * shared spring authority and its validation parity (C-3.4, C-4.6); and that
 * a query allocates no object (C-4.5).
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { channel } from '~/engine/channel'
import {
    CriticalRegime,
    MAX_SETTLE,
    OverdampedRegime,
    QUERY,
    QUERY_POSITION,
    QUERY_SPEED,
    QUERY_V0,
    QUERY_X0,
    regimeOf,
    UnderdampedRegime,
} from '~/physics/regime'
import { SpringRegistry, sharedSpring, springOf } from '~/physics/registry'
import {
    MAX_DURATION,
    MIN_DURATION,
    type Spring,
    spring,
} from '~/physics/spring'
import { AllocationProbe } from '../support/allocation_probe'

const RUNS = Number(process.env.ANI_PROPERTY_RUNS ?? 100)

/**
 * The most evaluations one settle query may make, from the solver's own
 * bounds, per exit: the underdamped exit's three peaks about the closed form,
 * 96 strides back and 96 halvings to the last peak that exceeds, and the zero
 * after it with 96 strides on (more than a nonoscillating exit's two piece
 * checks and 79 doublings of the outward widening); then one first guess, 64
 * Newton steps, 64 strides and 128 bisections. Two exits; then, where the
 * curve is noise and the later exit is outside the other tolerance again, a
 * check of both at it, 96 strides on and 128 halvings, each of both.
 */
const WORK_BOUND =
    2 * (3 + 96 + 96 + 1 + 96 + 1 + 64 + 64 + 128) + 2 * (1 + 96 + 128)

/**
 * The work of a query on an interface's springs and tolerances: at most, and
 * on average. Newton converges more slowly where an exit grazes its tolerance;
 * over 800,000 such queries the worst took 50 evaluations and 1 in 40,000
 * took more than 40.
 */
const UI_WORK_MOST = 64
const UI_WORK_MEAN = 24

function generator(seed: number): () => number {
    let state = seed >>> 0
    return () => {
        state = (state + 0x6d2b79f5) >>> 0
        let t = state
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

/** Log-uniform in [lo, hi]. */
function logUniform(next: () => number, lo: number, hi: number): number {
    return Math.exp(Math.log(lo) + next() * (Math.log(hi) - Math.log(lo)))
}

const sign = (next: () => number): number => (next() < 0.5 ? -1 : 1)

const BOUNCES = [
    0, 0.15, 0.3, 0.6, 0.9, 0.99, -0.2, -0.5, -0.9, -0.99, 1e-12, -1e-12, 1e-6,
    -1e-6,
] as const

interface Case {
    readonly duration: number
    readonly bounce: number
    readonly x0: number
    readonly v0: number
    readonly position: number
    readonly speed: number
}

type Domain = 'ui' | 'wide' | 'heavy' | 'ringing'

/**
 * Cases of one domain. `ui`: the springs and tolerances of interfaces.
 * `wide`: durations 1 ms to 50 s, magnitudes 1e-6 to 1e9, tolerances 1e-9 to
 * 1e3, bounce anywhere. `heavy`: bounce −(1 − 10⁻³ … 10⁻¹⁵), where the slow
 * mode is far slower than the fast one. `ringing`: bounce 1 − 10⁻² … 10⁻¹³.
 */
function cases(seed: number, count: number, domain: Domain): Case[] {
    const next = generator(seed)
    const pick = <T>(values: readonly T[]): T =>
        values[Math.floor(next() * values.length)]!
    const out: Case[] = []
    for (let i = 0; i < count; i++) {
        let c: Case
        if (domain === 'ui') {
            c = {
                duration: pick([0.05, 0.2, 0.35, 0.5, 1, 3]) * (0.5 + next()),
                bounce: next() < 0.6 ? pick(BOUNCES) : next() * 1.98 - 0.99,
                x0: (next() - 0.5) * pick([0, 1, 20, 600, 2e4]),
                v0: (next() - 0.5) * pick([0, 1, 400, 1e4]),
                position: pick([0.1, 0.01, 1e-3, 1e-6]),
                speed: pick([1, 0.5, 1e-3, 1e-6]),
            }
        } else if (domain === 'wide') {
            const u = next()
            const bounce =
                u < 0.15
                    ? 0
                    : u < 0.3
                      ? sign(next) * logUniform(next, 1e-14, 1e-3)
                      : u < 0.4
                        ? sign(next) * (1 - logUniform(next, 1e-9, 1e-2))
                        : next() * 1.98 - 0.99
            c = {
                duration: logUniform(next, 1e-3, 50),
                bounce,
                x0: next() < 0.1 ? 0 : sign(next) * logUniform(next, 1e-6, 1e8),
                v0: next() < 0.1 ? 0 : sign(next) * logUniform(next, 1e-6, 1e9),
                position: logUniform(next, 1e-9, 1e3),
                speed: logUniform(next, 1e-9, 1e3),
            }
        } else if (domain === 'heavy') {
            c = {
                duration: logUniform(next, 1e-2, 20),
                bounce: -(1 - logUniform(next, 1e-15, 1e-3)),
                x0: next() < 0.3 ? 0 : sign(next) * logUniform(next, 1e-3, 1e5),
                v0:
                    next() < 0.3
                        ? 100
                        : sign(next) * logUniform(next, 1e-3, 1e6),
                position: logUniform(next, 1e-6, 1),
                speed: logUniform(next, 1e-6, 10),
            }
        } else {
            c = {
                duration: logUniform(next, 1e-4, 10),
                bounce: 1 - logUniform(next, 1e-13, 1e-2),
                x0: sign(next) * logUniform(next, 1e-3, 1e4),
                v0: next() < 0.5 ? 0 : sign(next) * logUniform(next, 1e-3, 1e5),
                position: logUniform(next, 1e-6, 1),
                speed: logUniform(next, 1e-6, 10),
            }
        }
        out.push(c)
    }
    return out
}

function outside(s: Spring, c: Case, t: number): boolean {
    return (
        Math.abs(s.at(t, c.x0, c.v0)) > c.position ||
        Math.abs(s.velocity(t, c.x0, c.v0)) > c.speed
    )
}

/** The double `k` steps from a finite `x > 0`. */
function step(x: number, k: number): number {
    const view = new Float64Array([x])
    const bits = new BigInt64Array(view.buffer)
    bits[0] = bits[0]! + BigInt(k)
    return view[0]!
}

/**
 * A spring written apart from the solver, from the textbook solutions of
 * `x″ + 2ζω x′ + ω² x = 0`: underdamped `e^(−αt)(P cos βt + Q sin βt / β)`,
 * critical `e^(−αt)(P + Q·t)`, overdamped near critical as the same with
 * `cosh`/`sinh` series, and past `γt = 1e-4` as two modes
 * `A·e^(−λ1·t) + B·e^(−λ2·t)`. Each reading comes with its envelope (the sum
 * of its terms' magnitudes), the scale its rounding is judged against.
 */
class ReferenceSpring {
    readonly omega: number
    readonly alpha: number
    /** `β` underdamped, `γ` overdamped, 0 critical. */
    readonly rate: number
    readonly period: number
    private readonly bounce: number
    /** The envelope of the last reading. */
    envelope = 0

    constructor(duration: number, bounce: number) {
        this.bounce = bounce
        this.omega = (2 * Math.PI) / duration
        this.period = duration
        const zeta = bounce >= 0 ? 1 - bounce : 1 / (1 + bounce)
        this.alpha = zeta * this.omega
        this.rate =
            bounce > 0
                ? this.omega * Math.sqrt(bounce * (2 - bounce))
                : bounce < 0
                  ? (this.omega * Math.sqrt(-bounce * (2 + bounce))) /
                    (1 + bounce)
                  : 0
    }

    /** The displacement at `t > 0`. */
    at(t: number, x0: number, v0: number): number {
        return this.response(t, x0, v0 + this.alpha * x0, v0, 1)
    }

    /** The velocity at `t > 0`. */
    velocity(t: number, x0: number, v0: number): number {
        const w2 = this.omega * this.omega
        return this.response(t, v0, -(w2 * x0 + this.alpha * v0), x0, 0)
    }

    /**
     * `e^(−αt)(p·cos + q·sin/β)` and its kin. `x0`, `position` select the
     * mode amplitudes of the displacement (1) or of the velocity (0).
     */
    private response(
        t: number,
        p: number,
        q: number,
        other: number,
        position: 0 | 1
    ): number {
        const e = Math.exp(-this.alpha * t)
        const r = this.rate
        if (this.bounce > 0) {
            const c = Math.cos(r * t)
            const sn = Math.sin(r * t) / r
            this.envelope = e * (Math.abs(p * c) + Math.abs(q * sn))
            return e * (p * c + q * sn)
        }
        if (this.bounce === 0 || r * t < 1e-4) {
            const g = r * t
            const ch = 1 + (g * g) / 2 + (g * g * g * g) / 24
            const sh = t * (1 + (g * g) / 6 + (g * g * g * g) / 120)
            this.envelope = e * (Math.abs(p * ch) + Math.abs(q * sh))
            return e * (p * ch + q * sh)
        }
        // two modes: λ1 = ω/(ζ + s) free of the cancellation of α − γ
        const lambda1 = (this.omega * this.omega) / (this.alpha + r)
        const lambda2 = this.alpha + r
        // the displacement x0, v0 has A = (v0 + λ2·x0)/(2γ); the velocity's
        // slow amplitude is −λ1 times it
        const x0 = position === 1 ? p : other
        const v0 = position === 1 ? q - this.alpha * p : p
        let a = (v0 + lambda2 * x0) / (2 * r)
        if (position === 0) a = -lambda1 * a
        const b = p - a
        const slow = a * Math.exp(-lambda1 * t)
        const fast = b * Math.exp(-lambda2 * t)
        this.envelope = Math.abs(slow) + Math.abs(fast)
        return slow + fast
    }

    /**
     * The times after `from` (the next `count`) of the peaks of the
     * displacement and of the velocity of an underdamped spring: where a late
     * exit can be.
     */
    peaks(x0: number, v0: number, from: number, count: number): number[] {
        const beta = this.rate
        const delta = Math.atan2(this.alpha, beta)
        const out: number[] = []
        const w2 = this.omega * this.omega
        for (const [p, q] of [
            [x0, (v0 + this.alpha * x0) / beta],
            [v0, -(w2 * x0 + this.alpha * v0) / beta],
        ] as const) {
            const phi = Math.atan2(q, p)
            const first = Math.ceil((beta * from - phi + delta) / Math.PI)
            for (let n = first; n < first + count; n++) {
                const t = (phi - delta + n * Math.PI) / beta
                if (t > from) out.push(t)
            }
        }
        return out
    }
}

function referenceOutside(r: ReferenceSpring, c: Case, t: number): boolean {
    return (
        Math.abs(r.at(t, c.x0, c.v0)) > c.position ||
        Math.abs(r.velocity(t, c.x0, c.v0)) > c.speed
    )
}

/**
 * After a settle time `t`, the motion stays inside: sampled on a log grid to
 * 10⁴ s and, ringing, at every closed-form peak of the next hundred periods
 * (where a late exit would be).
 */
function staysInside(s: Spring, c: Case, t: number): boolean {
    for (let k = 1; k <= 120; k++) {
        const at = t * (MAX_SETTLE / t) ** (k / 120)
        if (outside(s, c, at)) return false
    }
    if (c.bounce > 0) {
        const r = new ReferenceSpring(c.duration, c.bounce)
        for (const peak of r.peaks(c.x0, c.v0, t, 100))
            if (outside(s, c, peak)) return false
    }
    return true
}

/**
 * A settle time beyond the cap shows past it: outside at 10⁴ s, or, ringing,
 * outside at a peak of the displacement or the velocity within two periods
 * after it (a last exit past 10⁴ s ends a stretch outside, whose highest
 * point is at 10⁴ s or at such a peak).
 */
function outsidePastCap(s: Spring, c: Case): boolean {
    if (outside(s, c, MAX_SETTLE)) return true
    if (!(c.bounce > 0)) return false
    const r = new ReferenceSpring(c.duration, c.bounce)
    const end = MAX_SETTLE + (4 * Math.PI) / r.rate
    return r
        .peaks(c.x0, c.v0, MAX_SETTLE, 3)
        .some((t) => t <= end && outside(s, c, t))
}

/**
 * The settle time of the reference spring, found apart from the solver: the
 * last sample outside the tolerances on a grid fine against both the decay
 * and the oscillation, then bisection between it and the next sample.
 */
function referenceSettle(c: Case, horizon: number): number {
    const r = new ReferenceSpring(c.duration, c.bounce)
    const steps = 40_000
    const h = horizon / steps
    let last = -1
    for (let i = 0; i <= steps; i++)
        if (
            i === 0
                ? Math.abs(c.x0) > c.position || Math.abs(c.v0) > c.speed
                : referenceOutside(r, c, i * h)
        )
            last = i
    if (last < 0) return 0
    if (last === steps) return Number.POSITIVE_INFINITY
    let lo = last * h
    let hi = lo + h
    for (let i = 0; i < 200 && hi - lo > 1e-15 * hi; i++) {
        const mid = (lo + hi) / 2
        if (referenceOutside(r, c, mid)) lo = mid
        else hi = mid
    }
    return hi
}

/** Counts evaluations of every regime while `run` executes. */
function evaluations(run: () => void): number {
    let count = 0
    const spies = [UnderdampedRegime, CriticalRegime, OverdampedRegime].map(
        (Regime) => {
            const prototype = Regime.prototype as unknown as {
                evaluate: () => void
            }
            const original = prototype.evaluate
            return vi.spyOn(prototype, 'evaluate').mockImplementation(function (
                this: unknown
            ) {
                count += 1
                original.call(this)
            })
        }
    )
    try {
        run()
    } finally {
        for (const spy of spies) spy.mockRestore()
    }
    return count
}

afterEach(() => {
    vi.restoreAllMocks()
})

describe('settle time per damping regime (C-3.2)', () => {
    it('R1: agrees with a dense-sampling search on the reference spring within 1e-9 s relative', () => {
        let compared = 0
        for (const c of cases(0x5e7701, 4 * RUNS, 'ui')) {
            const s = spring(c)
            const t = s.settleTime(c.x0, c.v0, c)
            if (!(t <= 60)) continue
            // a grid that resolves both the settle time and the oscillation
            const horizon = Math.max(t * 1.5, c.duration) + c.duration
            const expected = referenceSettle(c, horizon)
            expect(Math.abs(t - expected)).toBeLessThanOrEqual(
                1e-9 * Math.max(1, expected)
            )
            compared += 1
        }
        expect(compared).toBeGreaterThan(2 * RUNS)
    })

    for (const [domain, seed, count] of [
        ['ui', 0x5e7702, 30 * RUNS],
        ['wide', 0x5e7703, 20 * RUNS],
        ['heavy', 0x5e7704, 20 * RUNS],
        ['ringing', 0x5e7705, 10 * RUNS],
    ] as const) {
        it(`R2 (${domain}): is exact to one ulp on the settled side and stays settled`, () => {
            let finite = 0
            for (const c of cases(seed, count, domain)) {
                const s = spring(c)
                const t = s.settleTime(c.x0, c.v0, c)
                if (t === Number.POSITIVE_INFINITY) {
                    // never settles within the cap: it shows past 10⁴ s
                    expect(outsidePastCap(s, c)).toBe(true)
                    continue
                }
                expect(t).toBeGreaterThanOrEqual(0)
                expect(t).toBeLessThanOrEqual(MAX_SETTLE)
                if (t === 0) {
                    expect(outside(s, c, 0)).toBe(false)
                    continue
                }
                expect(outside(s, c, t)).toBe(false)
                expect(outside(s, c, step(t, -1))).toBe(true)
                expect(staysInside(s, c, t)).toBe(true)
                finite += 1
            }
            expect(finite).toBeGreaterThan(count / 10)
        })
    }

    it('R3: is continuous across the regime boundaries (bounce ±1e-12 against 0)', () => {
        const D = 0.5
        for (const [x0, v0] of [
            [300, 0],
            [-40, 900],
            [1, -2000],
            [0, 50],
        ] as const) {
            const tolerance = { position: 1e-3, speed: 1e-3 }
            const critical = spring({ duration: D, bounce: 0 }).settleTime(
                x0,
                v0,
                tolerance
            )
            for (const bounce of [1e-12, -1e-12]) {
                const near = spring({ duration: D, bounce }).settleTime(
                    x0,
                    v0,
                    tolerance
                )
                expect(Math.abs(near - critical)).toBeLessThan(1e-9)
            }
        }
    })

    it('R4: is Infinity exactly when the last exit is beyond 10^4 s, at the boundary', () => {
        for (const [duration, bounce] of [
            [10, -0.99],
            [10, -0.9],
        ] as const) {
            const s = spring({ duration, bounce })
            // bisect the displacement whose settle time crosses the cap
            let lo = 1
            let hi = 1e300
            for (let i = 0; i < 4000; i++) {
                const mid = i < 2000 ? Math.sqrt(lo * hi) : lo + (hi - lo) / 2
                if (!(mid > lo && mid < hi)) {
                    if (i < 2000) continue
                    break
                }
                if (s.settleTime(mid, 0) === Number.POSITIVE_INFINITY) hi = mid
                else lo = mid
            }
            expect(step(lo, 1)).toBe(hi)
            const t = s.settleTime(lo, 0)
            expect(t).toBeLessThanOrEqual(MAX_SETTLE)
            expect(t).toBeGreaterThan(MAX_SETTLE * (1 - 1e-9))
            // one displacement ulp on, the exit is past the cap
            const c = {
                duration,
                bounce,
                x0: hi,
                v0: 0,
                position: 0.1,
                speed: 1,
            }
            expect(outside(s, c, MAX_SETTLE)).toBe(true)
        }
        // underdamped: the last peak above the tolerance is the boundary.
        // From x0 below, the evaluated peak at 10000.00125 s is within 0.1
        // and the exit is before the cap; one x0 ulp on, that peak is
        // 0.10000000000000002 and the exit is past it.
        const ringing = spring({ duration: 5, bounce: 0.9995 })
        const below = 53.549207609880085
        expect(ringing.settleTime(below, 0)).toBe(9997.545841533816)
        expect(ringing.settleTime(step(below, 1), 0)).toBe(
            Number.POSITIVE_INFINITY
        )
        const past = {
            duration: 5,
            bounce: 0.9995,
            x0: step(below, 1),
            v0: 0,
            position: 0.1,
            speed: 1,
        }
        expect(outsidePastCap(ringing, past)).toBe(true)
        expect(outsidePastCap(ringing, { ...past, x0: below })).toBe(false)
        // a peak known in closed form to lie past the cap decides the query
        // before any evaluation of the curve
        for (const x0 of [below * 1.1, below * 2, 1e6, 1e100, 1e300]) {
            let t = 0
            const work = evaluations(() => {
                t = ringing.settleTime(x0, 0)
            })
            expect(t).toBe(Number.POSITIVE_INFINITY)
            expect(work).toBe(0)
        }
    })

    it('R6: makes bounded work on any finite input, and a channel retarget returns', () => {
        const extremes: Case[] = []
        const next = generator(0x5e7706)
        const bounces = [
            1 - 2 ** -53,
            1 - 1e-13,
            1 - 1e-12,
            -(1 - 1e-12),
            -(1 - 2 ** -52),
            0,
            0.3,
            -0.4,
        ]
        for (let i = 0; i < 20 * RUNS; i++) {
            extremes.push({
                duration: logUniform(next, 1e-13, 1e4),
                bounce: bounces[i % bounces.length]!,
                x0:
                    next() < 0.1
                        ? 0
                        : sign(next) * logUniform(next, 1e-300, 1e300),
                v0:
                    next() < 0.1
                        ? 1
                        : sign(next) * logUniform(next, 1e-300, 1e300),
                position: logUniform(next, 1e-300, 1e300),
                speed: logUniform(next, 1e-300, 1e300),
            })
        }
        let most = 0
        for (const c of extremes) {
            const s = spring(c)
            let t = Number.NaN
            const count = evaluations(() => {
                t = s.settleTime(c.x0, c.v0, c)
            })
            most = Math.max(most, count)
            expect(t >= 0).toBe(true)
            if (t > 0 && t < Number.POSITIVE_INFINITY) {
                // exact wherever the readings themselves are finite
                const at = s.at(t, c.x0, c.v0)
                const before = step(t, -1)
                if (
                    Number.isFinite(at) &&
                    Number.isFinite(s.at(before, c.x0, c.v0)) &&
                    Number.isFinite(s.velocity(t, c.x0, c.v0)) &&
                    Number.isFinite(s.velocity(before, c.x0, c.v0))
                ) {
                    expect(outside(s, c, t), JSON.stringify({ ...c, t })).toBe(
                        false
                    )
                    expect(
                        outside(s, c, before),
                        JSON.stringify({ ...c, t })
                    ).toBe(true)
                }
            }
        }
        expect(most).toBeLessThanOrEqual(WORK_BOUND)
        // magnitudes whose intermediates would overflow: rescaled exactly.
        // Each value is the settled end of the one-ulp bracket on the readings.
        // Against a 60-digit evaluation of the exact response, the first is
        // that bracket too (speed ratio 0.99999999999977 there, 1.0000000000002
        // one ulp before); the second is within 3e-13 of its tolerance, the
        // rounding an e^(−713) decay carries from its exponent.
        expect(
            spring({ duration: 0.001, bounce: 0.5 }).settleTime(1e306, 0)
        ).toBe(0.22682165051217212)
        expect(
            spring({ duration: 1, bounce: 0.3 }).settleTime(1e300, 0, {
                position: 1e-10,
                speed: 1,
            })
        ).toBe(162.1627884078197)
        // the regression: a near-undamped spring launched from a channel
        const c = channel(0)
        c.retarget(100, 0, {
            kind: 'spring',
            spring: { duration: 0.5, bounce: 0.9999999999999999 },
        })
        expect(c.settlesAt).toBe(Number.POSITIVE_INFINITY)
    })

    it('R8: readings agree with the reference spring within 1e-10 of their envelope, in every regime', () => {
        const bounces = [
            0.3,
            0.9,
            0,
            ...[4, 6, 8, 10, 12, 14].flatMap((k) => [10 ** -k, -(10 ** -k)]),
            ...[3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((k) => -(1 - 10 ** -k)),
        ]
        const states = [
            [1, 0],
            [0, 1],
            [1, -50],
            [-3, 40],
            [250, 9000],
        ] as const
        let compared = 0
        for (const D of [0.6113562608040071, 0.05, 3]) {
            for (const bounce of bounces) {
                const s = spring({ duration: D, bounce })
                const r = new ReferenceSpring(D, bounce)
                const times: number[] = []
                for (let k = 0; k <= 60; k++)
                    times.push(1e-4 * D * 5e5 ** (k / 60))
                if (bounce < 0) {
                    // either side of where the overdamped evaluation changes form
                    const switchAt = 1 / (2 * r.rate)
                    times.push(switchAt * (1 - 1e-3), switchAt * (1 + 1e-3))
                }
                for (const t of times) {
                    for (const [x0, v0] of states) {
                        const tolerance = 1e-10 * (1 + r.alpha * t)
                        const x = r.at(t, x0, v0)
                        expect(
                            Math.abs(s.at(t, x0, v0) - x),
                            `at D ${D} b ${bounce} t ${t} (${x0}, ${v0})`
                        ).toBeLessThanOrEqual(tolerance * r.envelope)
                        const v = r.velocity(t, x0, v0)
                        expect(
                            Math.abs(s.velocity(t, x0, v0) - v),
                            `velocity D ${D} b ${bounce} t ${t} (${x0}, ${v0})`
                        ).toBeLessThanOrEqual(tolerance * r.envelope)
                        compared += 2
                    }
                }
            }
        }
        expect(compared).toBeGreaterThan(10_000)
    })

    it('R9: a duration is in [2^-64, 2^64] s, and at both ends readings are finite and settle times exact', () => {
        // the literals are exactly the powers of two they stand for
        expect(MIN_DURATION).toBe(2 ** -64)
        expect(MAX_DURATION).toBe(2 ** 64)
        for (const duration of [
            MIN_DURATION / 2,
            MAX_DURATION * 2,
            0,
            -1,
            Number.POSITIVE_INFINITY,
            Number.NaN,
        ]) {
            expect(() => spring({ duration })).toThrow(RangeError)
        }
        for (const duration of [MIN_DURATION, MAX_DURATION]) {
            for (const bounce of [0.3, 0, -0.4]) {
                const s = spring({ duration, bounce })
                for (const [x0, v0] of [
                    [1, 0],
                    [1e100, -1e100],
                    [0, 1e-300],
                ] as const) {
                    for (const t of [
                        duration * 1e-3,
                        duration,
                        duration * 30,
                    ]) {
                        expect(Number.isFinite(s.at(t, x0, v0))).toBe(true)
                        expect(Number.isFinite(s.velocity(t, x0, v0))).toBe(
                            true
                        )
                    }
                    const t = s.settleTime(x0, v0)
                    expect(Number.isNaN(t)).toBe(false)
                    if (t > 0 && t < Number.POSITIVE_INFINITY) {
                        const c = {
                            duration,
                            bounce,
                            x0,
                            v0,
                            position: 0.1,
                            speed: 1,
                        }
                        expect(outside(s, c, t)).toBe(false)
                        expect(outside(s, c, step(t, -1))).toBe(true)
                    }
                }
            }
        }
    })

    it('R10: where one more peak exceeds the tolerance, the exit is after it, to the ulp of the displacement', () => {
        const position = 1e-3
        let boundaries = 0
        for (const bounce of [0.15, 0.3, 0.6, 0.9]) {
            const duration = 0.5
            const s = spring({ duration, bounce })
            const quarter =
                Math.PI / (2 * new ReferenceSpring(duration, bounce).rate)
            const settle = (x0: number) =>
                s.settleTime(x0, 0, { position, speed: 1e300 })
            const grid = Array.from(
                { length: 121 },
                (_, k) => 10 ** (-2 + k / 30)
            )
            for (let k = 0; k + 1 < grid.length; k++) {
                let lo = grid[k]!
                let hi = grid[k + 1]!
                if (!(settle(hi) - settle(lo) > quarter)) continue
                // the displacements on either side of the boundary, adjacent
                while (step(lo, 1) < hi) {
                    const mid = lo + (hi - lo) / 2
                    if (settle(mid) - settle(lo) > quarter) hi = mid
                    else lo = mid
                }
                boundaries += 1
                for (let j = -24; j <= 24; j++) {
                    const c: Case = {
                        duration,
                        bounce,
                        x0: step(lo, j),
                        v0: 0,
                        position,
                        speed: 1e300,
                    }
                    const t = settle(c.x0)
                    expect(outside(s, c, t), JSON.stringify({ ...c, t })).toBe(
                        false
                    )
                    expect(outside(s, c, step(t, -1))).toBe(true)
                    expect(
                        staysInside(s, c, t),
                        JSON.stringify({ ...c, t })
                    ).toBe(true)
                }
            }
        }
        expect(boundaries).toBeGreaterThan(8)
    })

    it('R11: a critical or overdamped exit is on the right one of its three pieces', () => {
        let compared = 0
        let undershoots = 0
        for (const bounce of [0, -0.5, -0.9]) {
            const duration = 1
            const r = new ReferenceSpring(duration, bounce)
            for (const [x0, v0] of [
                [1, -40],
                [1, -12],
                [-2, 30],
                [1, 3],
                [1, -400],
                [-1, 300],
            ] as const) {
                // the undershoot after the displacement's zero, on the reference
                let bump = 0
                let crossed = false
                for (let i = 1; i <= 20_000; i++) {
                    const f = r.at((i * duration) / 1000, x0, v0)
                    if (Math.sign(f) !== Math.sign(x0)) crossed = true
                    if (crossed) bump = Math.max(bump, Math.abs(f))
                }
                if (bump > 0) undershoots += 1
                const positions =
                    bump > 0
                        ? [2 * bump, 1.01 * bump, 0.99 * bump, 0.5 * bump]
                        : [0.5, 1e-3]
                for (const position of positions) {
                    const c: Case = {
                        duration,
                        bounce,
                        x0,
                        v0,
                        position,
                        speed: 1e300,
                    }
                    const s = spring(c)
                    const t = s.settleTime(x0, v0, c)
                    const expected = referenceSettle(c, 200)
                    expect(
                        Math.abs(t - expected),
                        JSON.stringify({ ...c, t, expected })
                    ).toBeLessThanOrEqual(1e-9 * Math.max(1, expected))
                    expect(outside(s, c, t)).toBe(false)
                    if (t > 0) expect(outside(s, c, step(t, -1))).toBe(true)
                    compared += 1
                }
            }
        }
        // each response with an undershoot is tried on all three pieces
        expect(undershoots).toBe(10)
        expect(compared).toBe(36 + 2 * undershoots)
    })

    it('R12: a query on an interface spring makes at most 64 evaluations, 24 on average', () => {
        let total = 0
        let most = 0
        const all = cases(0x5e770c, 40 * RUNS, 'ui')
        for (const c of all) {
            const s = spring(c)
            const work = evaluations(() => s.settleTime(c.x0, c.v0, c))
            total += work
            most = Math.max(most, work)
        }
        expect(most).toBeLessThanOrEqual(UI_WORK_MOST)
        expect(total / all.length).toBeLessThanOrEqual(UI_WORK_MEAN)
    })

    it('R15: settledAt tells of a time what the settle time says, or nothing, and mostly tells', () => {
        const next = generator(0x5e771d)
        let told = 0
        let asked = 0
        for (const domain of ['ui', 'wide', 'heavy', 'ringing'] as const)
            for (const c of cases(0x5e771e, 40 * RUNS, domain)) {
                const regime = regimeOf(c.duration, c.bounce)
                const end = spring(c).settleTime(c.x0, c.v0, c)
                const last = Number.isFinite(end) ? end : MAX_SETTLE
                const times = [
                    last * next(),
                    last * (1 + 0.2 * (next() - 0.5)),
                    // too near to be told, or told right
                    last + 1e-6 * (next() - 0.5),
                    last + 1e-9,
                    last - 1e-9,
                    last,
                ]
                for (const [i, t] of times.entries()) {
                    // where the engine asks: within its tolerance of place
                    const x = Math.abs(regime.position(t, c.x0, c.v0))
                    if (!(t > 0 && x < c.position)) continue
                    QUERY[QUERY_X0] = c.x0
                    QUERY[QUERY_V0] = c.v0
                    QUERY[QUERY_POSITION] = c.position
                    QUERY[QUERY_SPEED] = c.speed
                    const settled = regime.settledAt(t)
                    if (domain === 'ui' && c.bounce > 0.1 && i < 2) {
                        asked++
                        if (settled !== null) told++
                    }
                    if (settled === null) continue
                    expect(settled, JSON.stringify({ ...c, t, end })).toBe(
                        t >= end - 1e-9
                    )
                }
            }
        expect(told / asked).toBeGreaterThan(0.8)
    })

    it('R13: where one ulp of time moves the phase a sizeable angle, the result is settled on both tolerances', () => {
        // tiny durations and ringing that decays over seconds: β·ulp(t) is
        // near a radian, so the readings are noise near a crossing, and the
        // later exit may have the other quantity outside again there (each
        // known case below is, without the check of both)
        const known: Case[] = [
            {
                duration: 6.6028279289263765e-15,
                bounce: 0.9999999999999998,
                x0: -0.20297575280223845,
                v0: 0,
                position: 0.0004663624436467584,
                speed: 379575069445.4389,
            },
            {
                duration: 1.8017569728886846e-12,
                bounce: 0.9999999999999968,
                x0: 785.8671507150387,
                v0: 0,
                position: 0.0000023057843675313448,
                speed: 5899573.023662556,
            },
            {
                duration: 3.402512734096807e-15,
                bounce: 0.9999999999999996,
                x0: 140.37064314834086,
                v0: 0,
                position: 0.000046577811049914,
                speed: 82253584959.01625,
            },
            // the later exit has the speed outside again for seconds: the
            // walk on from it reaches the cap, which is inside
            {
                duration: 5.3722400017240594e-14,
                bounce: 0.9999999999999998,
                x0: -0.5189355994894185,
                v0: 0,
                position: 0.001978313464690594,
                speed: 129333073797.69345,
            },
        ]
        const next = generator(0x5e770d)
        const noisy: Case[] = []
        for (let i = 0; i < 20 * RUNS; i++) {
            const duration = logUniform(next, MIN_DURATION, 1e-6)
            const omega = (2 * Math.PI) / duration
            // a decay that ends the motion between 10 ms and 5000 s
            const settles = logUniform(next, 1e-2, 5e3)
            const bounce =
                next() < 0.3
                    ? next() * 0.999
                    : Math.min(
                          1 - 2 ** -52,
                          1 - logUniform(next, 3, 60) / (omega * settles)
                      )
            const position = logUniform(next, 1e-6, 1)
            noisy.push({
                duration,
                bounce,
                x0: sign(next) * logUniform(next, 1e-3, 1e5),
                v0:
                    next() < 0.5
                        ? 0
                        : sign(next) * logUniform(next, 1e-3, 1e5) * omega,
                position,
                speed: position * omega * logUniform(next, 0.1, 10),
            })
        }
        let finite = 0
        for (const c of [...known, ...noisy]) {
            const s = spring(c)
            let t = Number.NaN
            const work = evaluations(() => {
                t = s.settleTime(c.x0, c.v0, c)
            })
            expect(work).toBeLessThanOrEqual(WORK_BOUND)
            expect(t >= 0, JSON.stringify(c)).toBe(true)
            if (t === 0) {
                expect(outside(s, c, 0)).toBe(false)
                continue
            }
            if (t === Number.POSITIVE_INFINITY) {
                // whatever the phase, a reading is within its envelope: at
                // the cap one of them must still reach its tolerance
                const r = new ReferenceSpring(c.duration, c.bounce)
                const decay = Math.exp(-r.alpha * MAX_SETTLE) * (1 + 1e-9)
                const w2 = r.omega * r.omega
                const x =
                    Math.hypot(c.x0, (c.v0 + r.alpha * c.x0) / r.rate) * decay
                const v =
                    Math.hypot(c.v0, (w2 * c.x0 + r.alpha * c.v0) / r.rate) *
                    decay
                expect(x > c.position || v > c.speed, JSON.stringify(c)).toBe(
                    true
                )
                continue
            }
            expect(outside(s, c, t), JSON.stringify({ ...c, t })).toBe(false)
            expect(
                outside(s, c, step(t, -1)),
                JSON.stringify({ ...c, t })
            ).toBe(true)
            finite += 1
        }
        expect(finite).toBeGreaterThan(10 * RUNS)
    })

    it('R14: a reading decayed past e^(−745) keeps its bits wherever its value is a normal double', () => {
        // the reference reaches t in two steps, each with a decay that is a
        // normal double: the state at t/2, then the response from it to t
        let compared = 0
        for (const bounce of [0.9, 0.3, 0, -0.4, -0.9]) {
            const duration = 1
            const s = spring({ duration, bounce })
            const r = new ReferenceSpring(duration, bounce)
            const slow =
                bounce >= 0 ? r.alpha : (r.omega * r.omega) / (r.alpha + r.rate)
            for (const [x0, v0] of [
                [1e300, 0],
                [-1e300, 1e300],
                [0, 1e295],
            ] as const) {
                // decays of e^(−720) (a subnormal double), e^(−800) and
                // e^(−1300) (0 as one double), where the value is still normal
                for (const exponent of [720, 800, 1300]) {
                    const t = exponent / slow
                    const half = t / 2
                    const x1 = r.at(half, x0, v0)
                    const v1 = r.velocity(half, x0, v0)
                    for (const quantity of ['at', 'velocity'] as const) {
                        const expected = r[quantity](t - half, x1, v1)
                        const scale = r.envelope
                        if (!(scale > 1e-290)) continue
                        expect(
                            Math.abs(s[quantity](t, x0, v0) - expected),
                            `${quantity} b ${bounce} (${x0}, ${v0}) at e^(−${exponent})`
                        ).toBeLessThanOrEqual(1e-9 * scale)
                        compared += 1
                    }
                }
            }
        }
        expect(compared).toBeGreaterThan(60)
    })

    it('R7: a heavily overdamped displacement never grows after its slow-mode peak', () => {
        for (let k = 3; k <= 12; k++) {
            const s = spring({
                duration: 0.6113562608040071,
                bounce: -(1 - 10 ** -k),
            })
            for (const [x0, v0] of [
                [-0.0045, 0],
                [1, -50],
                [0, 300],
            ] as const) {
                let previous = Number.POSITIVE_INFINITY
                for (let i = 0; i <= 40; i++) {
                    const t = 1e-2 * 1e6 ** (i / 40)
                    const value = Math.abs(s.at(t, x0, v0))
                    expect(value).toBeLessThanOrEqual(previous * (1 + 1e-12))
                    previous = value
                }
            }
        }
    })
})

describe('settle queries allocate no object (C-4.5)', () => {
    /**
     * Bytes per query below which it allocates no object. A query boxes one
     * number, its result, when the call is not inlined: 15.5 B per query
     * measured, in each regime, alone or after all three ran (Node 24). The
     * smallest object kept per query adds at least 16 B; the control below
     * measures 63.5 B and more. A tolerance merged with its default before it
     * reaches the query (the former code) measured 47.5 B, and fails too.
     */
    const NO_OBJECT = 28
    const probe = new AllocationProbe()
    const tolerance = { position: 1e-3, speed: 1e-3 }
    const x0Of = (i: number) => (i % 7) * 30 - 90
    const v0Of = (i: number) => (i % 5) * 400 - 800
    const springs = [0, 0.3, -0.4].map((bounce) =>
        spring({ duration: 0.5, bounce })
    )

    beforeAll(() => {
        // the state an app is in: every regime, every query and reading has
        // run, with and without tolerances, whatever this file ran before
        for (const s of springs) {
            for (let i = 0; i < 30_000; i++) {
                s.settleTime(
                    x0Of(i),
                    v0Of(i),
                    i % 2 === 0 ? tolerance : undefined
                )
                s.at(i * 1e-4, x0Of(i), v0Of(i))
                s.velocity(i * 1e-4, x0Of(i), v0Of(i))
            }
        }
    })

    for (const [k, bounce] of [0, 0.3, -0.4].entries()) {
        it(`R5: bounce ${bounce}`, async () => {
            const s = springs[k]!
            expect(
                await probe.bytesPerCall((i) =>
                    s.settleTime(x0Of(i), v0Of(i), tolerance)
                )
            ).toBeLessThan(NO_OBJECT)
        })

        it(`R5 control: bounce ${bounce}, the smallest object kept per query fails the bound`, async () => {
            const s = springs[k]!
            const kept: { last: { at: number } | null } = { last: null }
            expect(
                await probe.bytesPerCall((i) => {
                    const result = {
                        at: s.settleTime(x0Of(i), v0Of(i), tolerance),
                    }
                    kept.last = result
                    return result.at
                })
            ).toBeGreaterThan(NO_OBJECT)
        })
    }
})

describe('damping regimes', () => {
    it('G1: each regime starts at (x0, v0) and its velocity is the derivative of its position', () => {
        const omega = (2 * Math.PI) / 0.5
        const omega2 = omega * omega
        const regimes = [
            new UnderdampedRegime(
                0.7 * omega,
                omega2,
                omega2 * (0.49 - 1),
                0.5
            ),
            new CriticalRegime(omega, 0.5),
            new OverdampedRegime(1.6 * omega, omega2, omega2 * (2.56 - 1), 0.5),
        ]
        for (const regime of regimes) {
            for (const [x0, v0] of [
                [1, 0],
                [0, 1],
                [-3, 40],
            ] as const) {
                expect(regime.position(1e-300, x0, v0)).toBeCloseTo(x0, 12)
                expect(regime.velocity(1e-300, x0, v0)).toBeCloseTo(v0, 12)
                for (const t of [0.01, 0.13, 0.4, 1.7]) {
                    const h = 1e-6
                    const slope =
                        (regime.position(t + h, x0, v0) -
                            regime.position(t - h, x0, v0)) /
                        (2 * h)
                    expect(slope).toBeCloseTo(regime.velocity(t, x0, v0), 5)
                    const acceleration =
                        (regime.velocity(t + h, x0, v0) -
                            regime.velocity(t - h, x0, v0)) /
                        (2 * h)
                    // d″ + 2ζω d′ + ω² d = 0
                    expect(
                        acceleration +
                            2 * regime.alpha * regime.velocity(t, x0, v0) +
                            omega2 * regime.position(t, x0, v0)
                    ).toBeCloseTo(0, 3)
                }
            }
        }
    })

    it('G2: the slowest decay of an overdamped regime is α − γ without cancellation', () => {
        const omega = (2 * Math.PI) / 10
        const omega2 = omega * omega
        const zeta = 1 / (1 - 0.999999)
        const regime = new OverdampedRegime(
            zeta * omega,
            omega2,
            omega2 * (zeta * zeta - 1),
            10
        )
        // α − γ → ω/(2ζ) for large ζ
        expect(regime.slowRate / (omega / (2 * zeta))).toBeCloseTo(1, 9)
    })
})

describe('shared springs (C-3.4)', () => {
    it('K1: one instance per numeric pair; an omitted or −0 bounce is the pair of 0', () => {
        const registry = new SpringRegistry(8)
        const negative = registry.get(0.5, -0)
        expect(Object.is(negative.bounce, 0)).toBe(true)
        expect(registry.get(0.5, 0)).toBe(negative)
        expect(registry.get(0.5)).toBe(negative)
        expect(registry.count).toBe(1)
        expect(sharedSpring(0.5, 0.2)).not.toBe(sharedSpring(0.5, 0))
        expect(sharedSpring(0.5)).toBe(sharedSpring(0.5, 0))
    })

    it('K2: an invalid pair throws as spring() does and is never stored', () => {
        const registry = new SpringRegistry(8)
        const failure = (run: () => unknown) => {
            try {
                run()
            } catch (error) {
                const e = error as Error & { code?: string }
                return `${e.constructor.name}:${e.code}`
            }
            return 'accepted'
        }
        for (const [duration, bounce] of [
            [Number.NaN, 0],
            [0.5, 1],
            [-1, 0],
            [0, 0],
            [Number.POSITIVE_INFINITY, 0],
        ] as const) {
            const expected = failure(() => spring({ duration, bounce }))
            expect(expected).not.toBe('accepted')
            expect(failure(() => registry.get(duration, bounce))).toBe(expected)
        }
        expect(registry.count).toBe(0)
    })

    it('K3: is bounded, and a working set within its capacity is never rebuilt', () => {
        const registry = new SpringRegistry(4)
        const durations = [0.1, 0.2, 0.3]
        const working = durations.map((d) => registry.get(d, 0))
        // a stream of distinct pairs passes through
        for (let i = 0; i < 100; i++) {
            registry.get(1 + i, 0)
            durations.forEach((d, k) => {
                expect(registry.get(d, 0)).toBe(working[k])
            })
            expect(registry.count).toBeLessThanOrEqual(4)
        }
        // what was not used for a full generation is rebuilt, never held
        const gone = registry.get(1, 0)
        expect(gone).not.toBe(undefined)
        for (let i = 0; i < 8; i++) registry.get(500 + i, 0)
        expect(registry.get(1, 0)).not.toBe(gone)
    })

    it('K4: a plain pair is the shared instance, wherever it is named', () => {
        expect(springOf({ duration: 0.5 })).toBe(sharedSpring(0.5))
    })
})
