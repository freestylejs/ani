/**
 * The settle time is solved per damping regime in closed form (C-3.2): the
 * last peak above a tolerance is located exactly, then one monotone crossing
 * is solved by safeguarded Newton and a walk of single ulps. These tests pin
 * the answer against an independent reference (dense sampling + bisection,
 * sharing no code with the solver); its one-ulp exactness on the settled side
 * over the whole valid domain, heavy overdamping and near-undamped ringing
 * included; that it stays settled afterwards; the exact 10⁴ s cap at its
 * boundary; continuity across regimes; bounded work on any input; the
 * shared spring registry and its validation parity (C-3.4, C-4.6); and that
 * a query allocates no object (C-4.5).
 */
import { getHeapSpaceStatistics, setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { channel } from '~/engine/channel'
import {
    CriticalRegime,
    MAX_SETTLE,
    OverdampedRegime,
    UnderdampedRegime,
} from '~/physics/regime'
import { SpringRegistry, sharedSpring, springOf } from '~/physics/registry'
import { type Spring, spring } from '~/physics/spring'

const RUNS = Number(process.env.ANI_PROPERTY_RUNS ?? 100)

/**
 * The most evaluations one settle query may make, from the solver's own
 * bounds: per exit, two peaks either way or two piece checks, the outward
 * widening (≤ 64 doublings), 64 Newton steps, 8 ulp steps and 128
 * bisections; two exits. Typical queries make 10 to 40.
 */
const WORK_BOUND = 2 * (4 + 64 + 1 + 64 + 8 + 128)

/** A deterministic generator (mulberry32). */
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

/** The decay rate of a spring's slowest mode, computed apart from the solver. */
function slowestDecay(c: Case): number {
    const omega = (2 * Math.PI) / c.duration
    const zeta = c.bounce >= 0 ? 1 - c.bounce : 1 / (1 + c.bounce)
    if (zeta <= 1) return zeta * omega
    return omega / (zeta + Math.sqrt((zeta - 1) * (zeta + 1)))
}

/**
 * After a settle time `t`, the motion stays inside: sampled on a log grid to
 * 10⁴ s and, for a ringing spring, at every closed-form peak of the next
 * hundred periods (where a late exit would be).
 */
function staysInside(s: Spring, c: Case, t: number): boolean {
    const horizon = MAX_SETTLE
    for (let k = 1; k <= 120; k++) {
        const at = t * (horizon / t) ** (k / 120)
        if (outside(s, c, at)) return false
    }
    if (c.bounce > 0) {
        const omega = (2 * Math.PI) / c.duration
        const zeta = 1 - c.bounce
        const beta = omega * Math.sqrt(c.bounce * (2 - c.bounce))
        const delta = Math.atan2(zeta * omega, beta)
        const b = c.v0 + zeta * omega * c.x0
        const phi = Math.atan2(b / beta, c.x0)
        const first = Math.ceil((beta * t - phi + delta) / Math.PI)
        for (let n = first; n < first + 200; n++) {
            const peak = (phi - delta + n * Math.PI) / beta
            if (peak > t && outside(s, c, peak)) return false
        }
    }
    return true
}

/**
 * An independent reference: the last sample outside the tolerances on a grid
 * fine against both the decay and the oscillation, then bisection between it
 * and the next sample. It shares no code with the solver.
 */
function reference(s: Spring, c: Case, horizon: number): number {
    const steps = 40_000
    const h = horizon / steps
    let last = -1
    for (let i = 0; i <= steps; i++) if (outside(s, c, i * h)) last = i
    if (last < 0) return 0
    if (last === steps) return Number.POSITIVE_INFINITY
    let lo = last * h
    let hi = lo + h
    for (let i = 0; i < 200 && hi - lo > 1e-15 * hi; i++) {
        const mid = (lo + hi) / 2
        if (outside(s, c, mid)) lo = mid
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
    it('R1: agrees with an independent dense-sampling reference within 1e-9 s relative', () => {
        let compared = 0
        for (const c of cases(0x5e7701, 4 * RUNS, 'ui')) {
            const s = spring(c)
            const t = s.settleTime(c.x0, c.v0, c)
            if (!(t <= 60)) continue
            // a grid that resolves both the settle time and the oscillation
            const horizon = Math.max(t * 1.5, c.duration) + c.duration
            const expected = reference(s, c, horizon)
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
                    // never settles within the cap: still outside at 10⁴ s
                    // or, ringing, at a peak just before it
                    expect(
                        outside(s, c, MAX_SETTLE) ||
                            c.bounce > 0 ||
                            Math.log(
                                Math.max(Math.abs(c.x0), Math.abs(c.v0)) /
                                    Math.min(c.position, c.speed)
                            ) /
                                slowestDecay(c) >
                                MAX_SETTLE / 2
                    ).toBe(true)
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
        // underdamped: decay α = ζω tiny when bounce → 1
        const ringing = spring({ duration: 10, bounce: 0.99999 })
        expect(ringing.settleTime(1e9, 0)).toBe(Number.POSITIVE_INFINITY)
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
        }
        expect(most).toBeLessThanOrEqual(WORK_BOUND)
        // the regression: a near-undamped spring launched from a channel
        const c = channel(0)
        c.retarget(100, 0, {
            kind: 'spring',
            spring: { duration: 0.5, bounce: 0.9999999999999999 },
        })
        expect(c.settlesAt).toBe(Number.POSITIVE_INFINITY)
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
    setFlagsFromString('--expose_gc')
    const gc = runInNewContext('gc') as () => void
    const WINDOW = 2000
    /**
     * Bytes per query below which it allocates no object. What remains is the
     * numbers V8 boxes at call boundaries it does not inline (about 20 to 65
     * per query once optimized); an object kept per query (as the former
     * solver's arrays, closures and sort, 150 to 900 bytes) fails it, and so
     * does the control below.
     */
    const NO_OBJECT = 80

    const young = () => {
        let bytes = 0
        for (const space of getHeapSpaceStatistics())
            if (
                space.space_name === 'new_space' ||
                space.space_name === 'new_large_object_space'
            )
                bytes += space.space_used_size
        return bytes
    }

    /** Young-generation bytes per query, least of several warm-then-measure cycles. */
    async function bytesPerQuery(
        query: (i: number) => number
    ): Promise<number> {
        const sink = new Float64Array(1)
        const run = (n: number) => {
            for (let i = 0; i < n; i++) sink[0] = sink[0]! + query(i)
        }
        const measure = (n: number) => {
            let least = Number.POSITIVE_INFINITY
            for (let r = 0; r < 6; r++) {
                gc()
                const before = young()
                run(n)
                least = Math.min(least, young() - before)
            }
            return least
        }
        let least = Number.POSITIVE_INFINITY
        for (let cycle = 0; cycle < 6 && least >= NO_OBJECT; cycle++) {
            for (let round = 0; round < 5; round++) {
                run(20_000)
                await new Promise((resolve) => setTimeout(resolve, 20))
            }
            const empty = measure(0)
            least = Math.min(least, (measure(WINDOW) - empty) / WINDOW)
        }
        return least
    }

    const tolerance = { position: 1e-3, speed: 1e-3 }
    const x0Of = (i: number) => (i % 7) * 30 - 90
    const v0Of = (i: number) => (i % 5) * 400 - 800

    for (const bounce of [0, 0.3, -0.4]) {
        it(`R5: bounce ${bounce}`, async () => {
            const s = spring({ duration: 0.5, bounce })
            expect(
                await bytesPerQuery((i) =>
                    s.settleTime(x0Of(i), v0Of(i), tolerance)
                )
            ).toBeLessThan(NO_OBJECT)
        })
    }

    it('R5 control: a result object kept per query fails the bound', async () => {
        const s = spring({ duration: 0.5, bounce: 0.3 })
        const kept: { last: { at: number; from: number } | null } = {
            last: null,
        }
        expect(
            await bytesPerQuery((i) => {
                const result = {
                    at: s.settleTime(x0Of(i), v0Of(i), tolerance),
                    from: i,
                }
                kept.last = result
                return result.at
            })
        ).toBeGreaterThan(NO_OBJECT)
    })
})

describe('damping regimes', () => {
    it('G1: each regime starts at (x0, v0) and its velocity is the derivative of its position', () => {
        const omega = (2 * Math.PI) / 0.5
        const omega2 = omega * omega
        const regimes = [
            new UnderdampedRegime(0.7 * omega, omega2, omega2 * (0.49 - 1)),
            new CriticalRegime(omega),
            new OverdampedRegime(1.6 * omega, omega2, omega2 * (2.56 - 1)),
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
            omega2 * (zeta * zeta - 1)
        )
        // α − γ → ω/(2ζ) for large ζ
        expect(regime.decay / (omega / (2 * zeta))).toBeCloseTo(1, 9)
    })
})

describe('shared springs (C-3.4)', () => {
    it('K1: one instance per numeric pair; an omitted, null or −0 bounce is the pair of 0', () => {
        const registry = new SpringRegistry(8)
        const negative = registry.get(0.5, -0)
        expect(Object.is(negative.bounce, 0)).toBe(true)
        expect(registry.get(0.5, 0)).toBe(negative)
        expect(registry.get(0.5)).toBe(negative)
        expect(registry.get(0.5, null)).toBe(negative)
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
            ['0.5', 0],
            [0.5, '0.2'],
        ] as unknown as [number, number][]) {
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

    it('K4: a channel accepts and rejects a spring as springOf does, before and after its pair is shared', () => {
        const shapes: unknown[] = [
            { duration: 0.5, zeta: 0.3 },
            { duration: 0.5, omega: 3 },
            { duration: 0.5, at: 1 },
            { duration: 0.5, velocity: () => 0 },
            { duration: 0.5, settleTime: 3 },
            { duration: 0.5, m: 1 },
            { duration: '0.5' },
            { duration: 0.5, bounce: '0.2' },
            null,
            0.5,
        ]
        const outcome = (run: () => unknown) => {
            try {
                run()
                return 'accepted'
            } catch (error) {
                const e = error as Error & { code?: string }
                return `${e.constructor.name}:${e.code}`
            }
        }
        for (const warm of [false, true]) {
            if (warm) sharedSpring(0.5, 0)
            for (const shape of shapes) {
                const expected = outcome(() =>
                    springOf(shape as Spring, 'channel')
                )
                expect(expected).not.toBe('accepted')
                expect(
                    outcome(() =>
                        channel(0).retarget(1, 0, {
                            kind: 'spring',
                            spring: shape as Spring,
                        })
                    )
                ).toBe(expected)
            }
        }
        // a plain pair is the shared instance, wherever it is named
        expect(springOf({ duration: 0.5 }, 'channel')).toBe(sharedSpring(0.5))
    })
})
