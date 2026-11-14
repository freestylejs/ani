import { describe, expect, it } from 'vitest'
import { isAniError } from './ani_error'
import { numericError } from './numeric'

describe('numericError (API.md "Errors": a wrong type is a TypeError, a value out of range a RangeError)', () => {
    it.each([
        ['a string', '1'],
        ['undefined', undefined],
        ['null', null],
        ['an object', {}],
        ['a bigint', 1n],
    ])('a subject that is %s is a wrong type', (_, value) => {
        const error = numericError('ANI_INVALID_CONFIG', 'bad', value)
        expect(error).toBeInstanceOf(TypeError)
        expect(isAniError(error)).toBe(true)
        expect(error.code).toBe('ANI_INVALID_CONFIG')
    })

    it.each([
        ['NaN', Number.NaN],
        ['Infinity', Infinity],
        ['-Infinity', -Infinity],
        ['a negative number', -1],
    ])('a number subject (%s) is out of range', (_, value) => {
        const error = numericError('ANI_INVALID_NODE', 'bad', value)
        expect(error).toBeInstanceOf(RangeError)
        expect(isAniError(error)).toBe(true)
        expect(error.code).toBe('ANI_INVALID_NODE')
    })

    it('several subjects: one that is not a number makes it a wrong type', () => {
        expect(
            numericError('ANI_INVALID_NODE', 'bad', 1, -1, 2)
        ).toBeInstanceOf(RangeError)
        expect(
            numericError('ANI_INVALID_NODE', 'bad', 1, '2', Number.NaN)
        ).toBeInstanceOf(TypeError)
    })
})
