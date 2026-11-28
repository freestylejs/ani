import { describe, expect, it } from 'vitest'
import { AniError } from '../error'
import { color, colorIn, length, record, template } from './index'

function mismatchCode(run: () => unknown): string | undefined {
    try {
        run()
    } catch (error) {
        return error instanceof AniError ? error.code : 'other'
    }
    return undefined
}

describe('values codecs', () => {
    it('srgb-linear round trips white and prints a color() function', () => {
        const linear = colorIn('srgb-linear')
        const encoded = linear.encode('#fff')
        expect(encoded[0]).toBeCloseTo(1, 6)
        expect(linear.decode(encoded)).toBe('color(srgb-linear 1 1 1 / 1)')
    })

    it('accepts named colors case-insensitively and hsl hue units', () => {
        expect(color.encode(' RebeccaPurple ')).toEqual(color.encode('#663399'))
        const reference = color.encode('hsl(180 100% 50%)')
        for (const form of [
            'hsl(0.5turn 100% 50%)',
            'hsla(180deg, 100%, 50%, 1)',
        ]) {
            const encoded = color.encode(form)
            encoded.forEach((value, index) => {
                expect(value).toBeCloseTo(reference[index] ?? 0, 6)
            })
        }
    })

    it('rejects a wrong-sized vector and unknown units', () => {
        expect(mismatchCode(() => length('px').decode([1, 2]))).toBe(
            'ANI_CODEC_MISMATCH'
        )
        expect(mismatchCode(() => length('pt' as never))).toBe(
            'ANI_CODEC_MISMATCH'
        )
        expect(mismatchCode(() => template`a(${'px'})`.decode([1, 2]))).toBe(
            'ANI_CODEC_MISMATCH'
        )
    })

    it('rejects non-finite color decode members before channel clamping', () => {
        for (const value of [
            Number.NaN,
            Number.POSITIVE_INFINITY,
            Number.NEGATIVE_INFINITY,
        ]) {
            expect(
                mismatchCode(() => colorIn('srgb').decode([value, 0, 0, 1]))
            ).toBe('ANI_CODEC_MISMATCH')
            expect(
                mismatchCode(() => colorIn('oklab').decode([0, value, 0, 1]))
            ).toBe('ANI_CODEC_MISMATCH')
        }
    })

    it('supports unitless template slots and nested records', () => {
        const matrix = template`scale(${''}, ${''})`
        expect(matrix.encode('scale(1.5, 2)')).toEqual([1.5, 2])
        expect(matrix.decode([1.5, 2])).toBe('scale(1.5, 2)')

        const style = record({ w: length('px'), t: matrix })
        expect(style.size).toBe(3)
        expect(style.decode([4, 1, 2])).toEqual({
            w: '4px',
            t: 'scale(1, 2)',
        })
    })
})

/**
 * Independent reference for the OKLab -> sRGB direction: Björn Ottosson's
 * published `oklab_to_linear_srgb` (https://bottosson.github.io/posts/oklab/,
 * "Converting from linear sRGB to Oklab"; the inverse M2 and M1 matrices are
 * his, not the codec's CSS Color 4 XYZ route) and the sRGB transfer function
 * of IEC 61966-2-1 (CSS Color 4 §10.2).
 */
function ottossonLinearSrgb(L: number, a: number, b: number): number[] {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
    return [
        4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
        -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
        -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ]
}
const encodeSrgb = (linear: number): number =>
    linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055

// Both routes use 10-digit matrices that agree to ~1e-9 per entry; 1e-6 per
// channel leaves room for the differing evaluation order.
const MATRIX_TOLERANCE = 1e-6

describe('OKLab / OKLCH input in the sRGB spaces (API.md "Value codecs": `colorIn(space)` accepts `oklab()` and `oklch()` in `srgb` and `srgb-linear`)', () => {
    const samples: readonly [string, number, number, number][] = [
        ['oklab(0.5 0.1 -0.05)', 0.5, 0.1, -0.05],
        ['oklab(0.8 -0.05 0.1)', 0.8, -0.05, 0.1],
        ['oklab(0.3 0.02 0.02)', 0.3, 0.02, 0.02],
        // oklch: a = C·cos(h), b = C·sin(h) (CSS Color 4 §9.4)
        [
            'oklch(0.7 0.1 30)',
            0.7,
            0.1 * Math.cos(Math.PI / 6),
            0.1 * Math.sin(Math.PI / 6),
        ],
        [
            'oklch(60% 0.12 200deg)',
            0.6,
            0.12 * Math.cos((200 * Math.PI) / 180),
            0.12 * Math.sin((200 * Math.PI) / 180),
        ],
    ]

    it.each(
        samples
    )('%s in srgb-linear matches the published Ottosson inverse', (input, L, a, b) => {
        const encoded = colorIn('srgb-linear').encode(input)
        const reference = ottossonLinearSrgb(L, a, b)
        for (let i = 0; i < 3; i++) {
            expect(Math.abs(encoded[i]! - reference[i]!)).toBeLessThan(
                MATRIX_TOLERANCE
            )
        }
        expect(encoded[3]).toBe(1)
    })

    it.each(
        samples
    )('%s in srgb matches the reference plus the sRGB transfer', (input, L, a, b) => {
        const encoded = colorIn('srgb').encode(input)
        const reference = ottossonLinearSrgb(L, a, b).map(encodeSrgb)
        for (let i = 0; i < 3; i++) {
            expect(Math.abs(encoded[i]! - reference[i]!)).toBeLessThan(
                MATRIX_TOLERANCE
            )
        }
    })

    it('lands on the published anchors: white, black and CSS red', () => {
        const srgb = colorIn('srgb')
        const close = (actual: number[], expected: number[], tol: number) =>
            expected.forEach((value, i) =>
                expect(Math.abs(actual[i]! - value)).toBeLessThan(tol)
            )
        close(srgb.encode('oklab(1 0 0)'), [1, 1, 1, 1], 1e-6)
        close(srgb.encode('oklab(0 0 0)'), [0, 0, 0, 1], 1e-9)
        // CSS Color 4 §9 example: sRGB red is oklch(62.8% 0.2577 29.23deg);
        // four published digits leave ~1e-3 of rounding in each channel.
        close(srgb.encode('oklch(62.8% 0.2577 29.23deg)'), [1, 0, 0, 1], 2e-3)
        // and the codec's own sRGB -> OKLab direction agrees with it
        close(color.encode('red'), [0.628, 0.2249, 0.1258, 1], 1e-3)
    })

    it('keeps the alpha and decodes to rgb() in the srgb space', () => {
        const srgb = colorIn('srgb')
        const encoded = srgb.encode('oklab(1 0 0 / 0.25)')
        expect(encoded[3]).toBe(0.25)
        expect(srgb.decode(encoded)).toBe('rgb(255 255 255 / 0.25)')
    })
})

describe('#rgba hex (API.md "Value codecs": `color` accepts hex)', () => {
    it('reads the fourth digit as alpha, each digit doubled', () => {
        const encoded = colorIn('srgb').encode('#f008')
        expect(encoded.slice(0, 3)).toEqual([1, 0, 0])
        expect(encoded[3]).toBeCloseTo(0x88 / 255, 12)
        expect(colorIn('srgb').encode('#F008')).toEqual(encoded)
        expect(colorIn('srgb').encode('#ff000088')).toEqual(encoded)
    })
})

// API.md errors table: "`ANI_CODEC_MISMATCH` | A value codec can not parse or
// encode its input."
describe('encode() of a non-string (ANI_CODEC_MISMATCH)', () => {
    it.each([
        ['color', () => color.encode(3 as never)],
        ['colorIn(srgb)', () => colorIn('srgb').encode(null as never)],
        ['length', () => length('px').encode(3 as never)],
    ])('%s rejects it', (_, run) => {
        expect(mismatchCode(run)).toBe('ANI_CODEC_MISMATCH')
    })
})
