import { describe, expect, it, vi } from 'vitest'
import { format } from '../../scope/track_math'

/**
 * L2: `format` rounds to six decimals with arithmetic and falls back to the
 * decimal string only at (near) ties and for large values. Its output must be
 * the string the decimal round trip writes, for every double.
 */
function reference(n: number): string {
    if (n === 0) return '0'
    if (Number.isInteger(n)) return String(n)
    return String(Number(n.toFixed(6)))
}

/** `ANI_PROPERTY_RUNS` scales the random cases (default 1). */
const SCALE = Math.max(1, Number(process.env.ANI_PROPERTY_RUNS) / 100 || 1)

const BITS = new Float64Array(1)
const WORDS = new Uint32Array(BITS.buffer)
const LOW = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1 ? 0 : 1

/** The double `steps` ulps away from a finite `x` (toward +∞ for steps > 0). */
function ulps(x: number, steps: number): number {
    BITS[0] = x
    let big = (BigInt(WORDS[1 - LOW]!) << 32n) | BigInt(WORDS[LOW]!)
    // doubles order like sign-magnitude integers
    big = x < 0 || Object.is(x, -0) ? big - BigInt(steps) : big + BigInt(steps)
    WORDS[1 - LOW] = Number((big >> 32n) & 0xffffffffn)
    WORDS[LOW] = Number(big & 0xffffffffn)
    return BITS[0]!
}

function lcg(seed: number) {
    let s = seed >>> 0
    return () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0
        return s / 2 ** 32
    }
}

function mismatches(values: Iterable<number>): number[] {
    const bad: number[] = []
    for (const n of values) if (format(n) !== reference(n)) bad.push(n)
    return bad
}

describe('format (L2)', () => {
    it('writes zero, integers and small fractions as the decimal round trip does', () => {
        for (const n of [
            0,
            -0,
            1,
            -1,
            2 ** 53,
            -(2 ** 60),
            1e21,
            0.5,
            -0.5,
            1e-7,
            -1e-7,
            4e-7,
            5e-7,
            -5e-7,
            6e-7,
            -6e-7,
            1 / 128,
            -1 / 128,
            0.1,
            1 / 3,
            -2 / 3,
            1e9 - 0.5,
            1e9 + 0.5,
            1e15 + 0.25,
            123456.7890125,
        ]) {
            expect(format(n)).toBe(reference(n))
        }
        // `toFixed` rounds a negative value under half a millionth to −0
        expect(format(-1e-9)).toBe('0')
    })

    it(`matches on random doubles of every magnitude (${Math.round(SCALE * 1_000_000)} cases)`, () => {
        const next = lcg(0xf0f0)
        const runs = Math.round(SCALE * 1_000_000)
        function* values() {
            for (let i = 0; i < runs; i++) {
                // exponents from 2⁻⁴⁰ to 2⁴⁰ around the fast path's limit
                const e = Math.floor(next() * 80) - 40
                const sign = next() < 0.5 ? -1 : 1
                yield sign * (1 + next()) * 2 ** e
            }
        }
        expect(mismatches(values())).toEqual([])
    })

    it('matches on full-precision doubles on both sides of the fast path limit', () => {
        // 52 random mantissa bits: past 1e9 the product n·10⁶ leaves the range
        // where its fraction decides the rounding, so the limit must hold there
        const next = lcg(0x1e9)
        const runs = Math.round(SCALE * 200_000)
        function* values() {
            for (let i = 0; i < runs; i++) {
                const mantissa = 1 + next() + next() * 2 ** -32
                const sign = next() < 0.5 ? -1 : 1
                yield sign * mantissa * 10 ** (7 + next() * 6)
            }
        }
        expect(mismatches(values())).toEqual([])
    })

    it('matches on every double within 64 ulps of a six-decimal tie', () => {
        const next = lcg(0x7135)
        const runs = Math.round(SCALE * 4000)
        function* values() {
            for (let i = 0; i < runs; i++) {
                // ties of px-sized and scale-sized values, and of the far range
                const magnitude = [1e3, 10, 1e6, 1e8][i % 4]!
                const k = Math.floor(next() * magnitude * 1e6)
                const tie = ((k + 0.5) / 1e6) * (next() < 0.5 ? -1 : 1)
                for (let s = -64; s <= 64; s++) yield ulps(tie, s)
            }
            // exact binary ties: an odd multiple of 2⁻⁷ is a half millionth exactly (1/128 = 7812.5e-6)
            for (let j = 1; j < 4096; j += 2) {
                yield j / 128
                yield -j / 128
                for (let s = -4; s <= 4; s++) yield ulps(j / 128, s)
            }
        }
        expect(mismatches(values())).toEqual([])
    })

    it('matches on frame-like values: px offsets, device-pixel fractions and scales near 1', () => {
        const next = lcg(0xd1)
        const runs = Math.round(SCALE * 300_000)
        function* values() {
            for (let i = 0; i < runs; i++) {
                const px =
                    Math.round((next() - 0.5) * 8000) +
                    Math.round(next() * 6) / 3
                yield px + (next() - 0.5) * 1e-3
                yield 1 + (next() - 0.5) * 2 ** -(next() * 40)
                yield (next() - 0.5) * 4
            }
        }
        expect(mismatches(values())).toEqual([])
    })

    it('decides almost every frame value without the decimal string', () => {
        const next = lcg(0xabc)
        const toFixed = vi.spyOn(Number.prototype, 'toFixed')
        try {
            for (let i = 0; i < 10_000; i++) format((next() - 0.5) * 4000)
            expect(toFixed.mock.calls.length).toBeLessThan(10)
        } finally {
            toFixed.mockRestore()
        }
    })
})
