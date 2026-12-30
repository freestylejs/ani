import { dampingGap, sharedSpring } from '@freestylejs/ani-core/adapter'
import { describe, expect, it, vi } from 'vitest'
import { resolveMotion } from '../motion'
import { envelopeBound, SettleQueries, settleBound } from '../settle'
import { channelsOf, createTrack, type Track } from '../solve'

/**
 * A spring plan skips a settle query whose envelope bound cannot raise the
 * latest settle it already has. The bound must hold for every regime, and a
 * plan's settle must be exactly the latest of all its queries, as before.
 */
function lcg(seed: number) {
    let s = seed >>> 0
    return () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0
        return s / 2 ** 32
    }
}

// the ends of each regime included: bounce at 0 to within the smallest
// doubles (a phase the closed form cannot carry) and at −1 to within 1e−8
// (modes 1e16 apart in scale)
const BOUNCES = [
    -0.99999999, -0.999999, -0.99997, -0.9997, -0.95, -0.6, -0.3, -1e-3, -1e-9,
    -1e-15, 0, 5e-324, 1e-300, 1e-200, 1e-60, 1e-30, 1e-20, 1e-15, 1e-9, 1e-3,
    0.2, 0.5, 0.9,
]

describe('settle bound', () => {
    it('is never below the exact settle time, in every regime', () => {
        const next = lcg(0xb0d)
        for (const bounce of BOUNCES) {
            for (const duration of [0.05, 0.35, 0.55, 2]) {
                const s = sharedSpring(duration, bounce)
                for (let i = 0; i < 1500; i++) {
                    const scale = 10 ** (next() * 8 - 3)
                    const x0 = (next() - 0.5) * scale
                    const v0 = next() < 0.3 ? 0 : (next() - 0.5) * scale * 20
                    const exact = s.settleTime(x0, v0)
                    expect(settleBound(s, x0, v0)).toBeGreaterThanOrEqual(exact)
                }
                expect(settleBound(s, 0, 0)).toBe(0)
                // extreme states: an overflowing envelope bounds nothing
                for (const [x0, v0] of [
                    [1e300, -1e300],
                    [-1e200, 0],
                    [5e-324, 0],
                    [0, 1e-300],
                    [1e-3, 1e6],
                ] as const) {
                    expect(settleBound(s, x0, v0)).toBeGreaterThanOrEqual(
                        s.settleTime(x0, v0)
                    )
                }
            }
        }
    })

    it('holds on both sides of every jump of the settle time (a peak at the tolerance)', () => {
        // Scaling a state moves its response's peaks through the tolerance;
        // at each such scale the exact settle jumps by a half period. The
        // bound must hold to the ulp on both sides of the jump.
        const next = lcg(0x1ab)
        let jumps = 0
        for (let i = 0; i < 80; i++) {
            const pick = next()
            const bounce =
                pick < 0.15
                    ? 0
                    : pick < 0.3
                      ? -(10 ** (-next() * 12))
                      : pick < 0.45
                        ? 10 ** (-next() * 12)
                        : next() * 1.9 - 0.95
            const s = sharedSpring(0.05 + next() * 2, bounce)
            const x0 = next() - 0.5
            const v0 = next() < 0.3 ? 0 : (next() - 0.5) * 40
            const gap = 0.3 / s.omega
            let lastScale = 1e-3
            let last = s.settleTime(lastScale * x0, lastScale * v0)
            for (let k = 1; k <= 300; k++) {
                const scale = 1e-3 * 1.04 ** k
                const t = s.settleTime(scale * x0, scale * v0)
                if (t - last > gap) {
                    jumps += 1
                    let lo = lastScale
                    let hi = scale
                    for (let j = 0; j < 80; j++) {
                        const m = (lo + hi) / 2
                        if (m === lo || m === hi) break
                        if (s.settleTime(m * x0, m * v0) - last > gap) hi = m
                        else lo = m
                    }
                    for (let m = lo, u = 0; u < 12; u++) {
                        expect(
                            settleBound(s, m * x0, m * v0)
                        ).toBeGreaterThanOrEqual(s.settleTime(m * x0, m * v0))
                        m = m * (1 + 2 ** -52) + Number.MIN_VALUE
                    }
                }
                last = t
                lastScale = scale
            }
        }
        expect(jumps).toBeGreaterThan(200)
    })

    it('holds for states whose readings would overflow (a short spring, a huge state)', () => {
        // ω²·x0 past the double range: the closed form's arithmetic cannot
        // bound such a state, so it is not bounded and always asked
        for (const duration of [2 ** -40, 1e-6, 1e-4]) {
            for (const bounce of [0.2, 0, -0.3, 1e-6, -1e-6]) {
                const s = sharedSpring(duration, bounce)
                for (const x0 of [1e271, 5e275, 1e290, -1e300]) {
                    for (const v0 of [0, 1, -1e300, 1e250]) {
                        const exact = s.settleTime(x0, v0)
                        expect(settleBound(s, x0, v0)).toBeGreaterThanOrEqual(
                            exact
                        )
                        expect(envelopeBound(s, x0, v0)).toBeGreaterThanOrEqual(
                            exact
                        )
                        const queries = new SettleQueries()
                        queries.add(x0, v0)
                        queries.add(x0 * 0.999, v0)
                        const latest = Math.max(
                            exact,
                            s.settleTime(x0 * 0.999, v0)
                        )
                        expect(Object.is(queries.latest(s), latest)).toBe(true)
                    }
                }
            }
        }
    })

    it('is within a hundred-thousandth of the exact settle on a moderate spring', () => {
        const next = lcg(0x7e57)
        for (const bounce of [-0.6, -0.3, 0, 0.2, 0.5]) {
            const s = sharedSpring(0.45, bounce)
            for (let i = 0; i < 200; i++) {
                const x0 = (next() - 0.5) * 2000
                const v0 = next() < 0.5 ? 0 : (next() - 0.5) * 8000
                const exact = s.settleTime(x0, v0)
                if (exact === 0) continue
                expect(settleBound(s, x0, v0)).toBeLessThanOrEqual(
                    exact * (1 + 1e-5)
                )
            }
        }
    })

    it('holds on a stiff overdamped spring for states riding its fast mode', () => {
        // bounce at −1 to within 1e−3.5 to 1e−5: the fast mode decays up to
        // 1e10 times faster than the slow one, and a state near it (v0 close
        // to −λ2·x0) leaves only a sliver of slow mode, the bound's hardest case
        const next = lcg(0x5f1)
        for (let i = 0; i < 60; i++) {
            const bounce = -(1 - 10 ** -(3.5 + next() * 1.5))
            const duration = 0.05 + next() * 3
            const s = sharedSpring(duration, bounce)
            const omega2 = s.omega * s.omega
            const fast =
                s.zeta * s.omega + Math.sqrt(dampingGap(bounce, omega2))
            for (let j = 0; j < 400; j++) {
                const x0 = (next() - 0.5) * 10 ** (next() * 6 - 3)
                const v0 =
                    -fast * x0 * (1 + (next() - 0.5) * 10 ** -(next() * 9))
                const exact = s.settleTime(x0, v0)
                expect(settleBound(s, x0, v0)).toBeGreaterThanOrEqual(exact)
                expect(envelopeBound(s, x0, v0)).toBeGreaterThanOrEqual(exact)
            }
        }
    })

    it('ranks by an envelope that is never below the exact settle either', () => {
        const next = lcg(0xe4e)
        for (const bounce of BOUNCES) {
            const s = sharedSpring(0.35, bounce)
            for (let i = 0; i < 500; i++) {
                const scale = 10 ** (next() * 8 - 3)
                const x0 = (next() - 0.5) * scale
                const v0 = next() < 0.3 ? 0 : (next() - 0.5) * scale * 20
                expect(envelopeBound(s, x0, v0)).toBeGreaterThanOrEqual(
                    s.settleTime(x0, v0)
                )
            }
        }
    })

    it('is tight enough to skip a dominated query of a moderate spring', () => {
        const s = sharedSpring(0.4, 0.2)
        const t = s.settleTime(300, 0)
        expect(settleBound(s, 12, 0)).toBeLessThanOrEqual(t)
    })
})

/** A plan's settle as the latest of every query, with none skipped. */
function referenceSettle(track: Track): number {
    if (track.law.kind !== 'spring') throw new Error('spring track expected')
    const s = track.law.spring
    const fx = track.fx
    const fy = track.fy
    const b = track.b
    const a = track.a
    const v = track.seed
    let t = 0
    for (let i = 0; i < 4; i++)
        t = Math.max(t, s.settleTime(b[i]! - a[i]!, v[i]!))
    const sb = { x: b[0] - fx * b[2], y: b[1] - fy * b[3], w: b[2], h: b[3] }
    const eb = { x: a[0] - fx * a[2], y: a[1] - fy * a[3], w: a[2], h: a[3] }
    const edges = [
        [sb.x - eb.x, v[0] - fx * v[2]],
        [sb.x + sb.w - (eb.x + eb.w), v[0] + (1 - fx) * v[2]],
        [sb.y - eb.y, v[1] - fy * v[3]],
        [sb.y + sb.h - (eb.y + eb.h), v[1] + (1 - fy) * v[3]],
    ] as const
    for (const [x0, v0] of edges) {
        if (x0 === 0 && v0 === 0) continue
        t = Math.max(t, s.settleTime(x0, v0))
    }
    return t
}

describe('spring plan settle with skipped queries', () => {
    it('is bit-identical to the latest of every query, across regimes, sizes and velocities', () => {
        const next = lcg(0x5e771e)
        let skipped = 0
        for (const bounce of BOUNCES) {
            const motion = resolveMotion([
                { type: 'spring', duration: 0.45, bounce },
            ])
            for (let i = 0; i < 300; i++) {
                const w = 10 + next() * 300
                const h = 10 + next() * 300
                const b = { x: next() * 1000, y: next() * 1000, w, h }
                const resize = next() < 0.6
                const a = {
                    x: next() * 1000,
                    y: next() * 1000,
                    w: resize ? 10 + next() * 300 : w,
                    h: resize ? 10 + next() * 300 : h,
                }
                const fx = next() < 0.5 ? 0.5 : next()
                const fy = next() < 0.5 ? 0.5 : next()
                const velocity =
                    next() < 0.5
                        ? null
                        : {
                              x: (next() - 0.5) * 4000,
                              y: (next() - 0.5) * 4000,
                              w: (next() - 0.5) * 800,
                              h: (next() - 0.5) * 800,
                          }
                const spring = sharedSpring(motion.duration, bounce)
                const calls = vi.spyOn(spring, 'settleTime')
                const track = createTrack(
                    b,
                    a,
                    velocity,
                    fx,
                    fy,
                    true,
                    motion,
                    null
                )
                calls.mockRestore()
                if (typeof track === 'string') continue
                expect(track.law.kind).toBe('spring')
                if (track.law.kind !== 'spring') continue
                expect(
                    Object.is(track.law.settle, referenceSettle(track))
                ).toBe(true)
                skipped += 8 - calls.mock.calls.length
                expect(channelsOf(b, fx, fy)).toEqual(track.b)
            }
        }
        // the skip is exercised, not vacuous
        expect(skipped).toBeGreaterThan(1000)
    })
})

describe('settle questions per plan', () => {
    it('a shuffle with a size change asks at most 1.5 exact settles per node', () => {
        // The layout flush's worst common case (§5.3): every node moves and
        // resizes. Each plan has up to eight states; the ranked, bounded
        // questions ask about one of them.
        const next = lcg(0x5afe)
        for (const bounce of [-0.3, 0, 0.3]) {
            const motion = resolveMotion([
                { type: 'spring', duration: 0.4, bounce },
            ])
            const spring = sharedSpring(motion.duration, bounce)
            const calls = vi.spyOn(spring, 'settleTime')
            const N = 300
            for (let i = 0; i < N; i++) {
                const at = (j: number) => ({
                    x: (j % 50) * 40,
                    y: Math.floor(j / 50) * 40,
                })
                const from = at(i)
                const to = at(Math.floor(next() * N))
                const k = 0.6 + next() * 0.8
                const track = createTrack(
                    { x: from.x + next(), y: from.y + next(), w: 32, h: 32 },
                    { x: to.x, y: to.y, w: 32 * k, h: 32 * k },
                    null,
                    0.5,
                    0.5,
                    true,
                    motion,
                    null
                )
                expect(typeof track).not.toBe('string')
            }
            expect(calls.mock.calls.length).toBeLessThanOrEqual(1.5 * N)
            calls.mockRestore()
        }
    })

    it('is the latest of states let go at rest, whose size alone ranks them', () => {
        const next = lcg(0x5e771e)
        const queries = new SettleQueries()
        for (const bounce of [-0.95, -0.6, -1e-6, 0, 1e-6, 0.2, 0.9, 0.9999]) {
            for (const duration of [0.01, 0.4, 5]) {
                const s = sharedSpring(duration, bounce)
                for (let i = 0; i < 300; i++) {
                    queries.clear()
                    const size = 10 ** (next() * 8 - 3)
                    let latest = 0
                    for (let n = 1 + Math.floor(next() * 10); n > 0; n--) {
                        // ties, near ties, others, and some that move
                        const part = [1, -1, 1 - next() * 3e-6, next()]
                        const x0 = size * part[Math.floor(next() * 4)]!
                        const v0 = next() < 0.1 ? size * (next() - 0.5) : 0
                        queries.add(x0, v0)
                        latest = Math.max(latest, s.settleTime(x0, v0))
                    }
                    expect(Object.is(queries.latest(s), latest)).toBe(true)
                }
            }
        }
    })

    it('throws past ten states, the most a plan has', () => {
        const queries = new SettleQueries()
        for (let i = 0; i < 10; i++) queries.add(i + 1, 0)
        expect(() => queries.add(11, 0)).toThrow(RangeError)
        queries.clear()
        queries.add(300, 0)
        const s = sharedSpring(0.4, 0)
        expect(Object.is(queries.latest(s), s.settleTime(300, 0))).toBe(true)
    })
})
