import { describe, expect, it } from 'vitest'
import { quantize } from '../create_sheet'
import { decimal } from '../decimal'

/** A fixed walk over the numbers: the same ones each run. */
function* numbers(count: number): Generator<number> {
    let seed = 0x2f6e2b1
    const next = (): number => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return seed / 2 ** 32
    }
    for (let i = 0; i < count; i++)
        yield (next() < 0.5 ? -1 : 1) * 10 ** (next() * 14 - 7) * next()
}

describe('decimal', () => {
    it('says what String says of every grid a style is rounded to', () => {
        for (const steps of [1e3, 1e4, 1e5, 1e6])
            for (const n of numbers(50_000)) {
                const near = quantize(n, steps)
                if (decimal(near) !== String(near))
                    expect(decimal(near)).toBe(String(near))
            }
    })

    it.each([
        0,
        -0,
        1,
        -1,
        0.5,
        -0.5,
        1e-6,
        -1e-6,
        0.000101,
        10.01,
        10.1,
        0.1 + 0.9,
        999999.999999,
        -999999.999999,
        1e6,
        1000000.5,
        2 ** 31,
        -(2 ** 31) - 1,
        1e21,
        1.5e300,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
    ])('says what String says of %d', (n) => {
        expect(decimal(n)).toBe(String(n))
    })
})
