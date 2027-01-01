import { describe, expect, it } from 'vitest'
import { AniError } from '../../error'
import type { Codec } from '../codec'
import { lengthIn, record, template } from '../index'

function caughtBy(run: () => unknown): unknown {
    try {
        run()
    } catch (error) {
        return error
    }
    return undefined
}

function expectMismatch(run: () => unknown): void {
    const error = caughtBy(run)
    expect(error).toBeInstanceOf(AniError)
    expect((error as AniError).code).toBe('ANI_CODEC_MISMATCH')
}

describe('record codec', () => {
    const xy = record({ x: lengthIn('px'), y: lengthIn('px') })

    it('encodes and decodes a complete record', () => {
        expect(xy.encode({ x: '1px', y: '2px' })).toEqual([1, 2])
        expect(xy.decode([1, 2])).toEqual({ x: '1px', y: '2px' })
    })

    it('ignores an extra key', () => {
        expect(xy.encode({ x: '1px', y: '2px', z: '3px' } as never)).toEqual([
            1, 2,
        ])
    })

    it('rejects the wrong decoded length', () => {
        expectMismatch(() => xy.decode([1]))
        expectMismatch(() => xy.decode([1, 2, 3]))
    })

    it('rejects non-finite vector members before calling member decoders', () => {
        const passthrough: Codec<unknown> = {
            size: 1,
            encode: () => [0],
            decode: (values) => values[0],
        }
        const codec = record({ value: passthrough })
        expectMismatch(() => codec.decode([Number.POSITIVE_INFINITY]))
    })

    it('defines decoded __proto__ as an own data property in schema order', () => {
        const codecs = Object.create(null) as Record<string, Codec<unknown>>
        Object.defineProperty(codecs, 'before', {
            enumerable: true,
            value: lengthIn('px') as unknown as Codec<unknown>,
        })
        Object.defineProperty(codecs, '__proto__', {
            enumerable: true,
            value: {
                size: 1,
                encode: () => [0],
                decode: () => ({ polluted: true }),
            } satisfies Codec<unknown>,
        })
        Object.defineProperty(codecs, 'after', {
            enumerable: true,
            value: lengthIn('px') as unknown as Codec<unknown>,
        })

        const codec = record(codecs)
        const decoded = codec.decode([1, 0, 2]) as Record<string, unknown>
        expect(Object.getPrototypeOf(decoded)).toBe(Object.prototype)
        expect(Object.keys(decoded)).toEqual(['before', '__proto__', 'after'])
        expect(Object.hasOwn(decoded, '__proto__')).toBe(true)
        expect(decoded['__proto__']).toEqual({ polluted: true })
        expect(Object.getOwnPropertyDescriptor(decoded, '__proto__')).toEqual({
            value: { polluted: true },
            enumerable: true,
            writable: true,
            configurable: true,
        })
        expect(codec.encode(decoded)).toEqual([1, 0, 2])
    })
})

describe('template codec', () => {
    const translate = template`translate(${'px'}, ${'px'})`

    it('encodes and decodes the matching string', () => {
        expect(translate.encode('translate(10px, 20px)')).toEqual([10, 20])
        expect(translate.decode([10, 20])).toBe('translate(10px, 20px)')
    })

    it('rejects non-matching values', () => {
        expectMismatch(() => translate.encode('translate(10px)'))
    })

    it('rejects the wrong decoded length', () => {
        expectMismatch(() => translate.decode([10]))
        expectMismatch(() => translate.decode([10, 20, 30]))
    })

    it('rejects numeric exponent overflow while encoding', () => {
        expectMismatch(() => lengthIn('px').encode('1e999px'))
        expectMismatch(() => translate.encode('translate(1e999px, 2px)'))
    })

    it('formats every finite value without overflowing', () => {
        expect(lengthIn('px').decode([1e308])).toBe('1e+308px')
        expect(lengthIn('px').decode([-1e308])).toBe('-1e+308px')
        expect(lengthIn('px').decode([Number.MAX_VALUE])).toBe(
            `${Number.MAX_VALUE}px`
        )
        expect(translate.decode([Number.MAX_VALUE, 0])).toBe(
            `translate(${Number.MAX_VALUE}px, 0px)`
        )
    })

    it('rejects non-finite decoded members', () => {
        for (const value of [
            Number.NaN,
            Number.POSITIVE_INFINITY,
            Number.NEGATIVE_INFINITY,
        ]) {
            expectMismatch(() => lengthIn('px').decode([value]))
            expectMismatch(() => translate.decode([value, 0]))
            expectMismatch(() => translate.decode([0, value]))
        }
        expectMismatch(() => lengthIn('px').decode([undefined as never]))
        expectMismatch(() => lengthIn('px').decode(new Array<number>(1)))
    })

    it('preserves four-decimal formatting and normalizes negative zero', () => {
        expect(lengthIn('px').decode([1.23456])).toBe('1.2346px')
        expect(lengthIn('px').decode([-0])).toBe('0px')
        expect(translate.decode([1.23456, -0])).toBe('translate(1.2346px, 0px)')
    })
})
