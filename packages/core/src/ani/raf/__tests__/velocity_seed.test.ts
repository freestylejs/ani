import { describe, expect, it } from 'vitest'

import { readVelocitySeed } from '../velocity_seed'

function thrown(run: () => void): Error & { code?: string } {
    try {
        run()
    } catch (error) {
        return error as Error & { code?: string }
    }
    throw new Error('expected call to throw')
}

describe('readVelocitySeed', () => {
    it('reads positional seeds and fills missing positions with zero', () => {
        const velocity = [3]
        velocity.length = 3

        expect(readVelocitySeed(velocity, null, 3, 'Timeline')).toEqual([
            3, 0, 0,
        ])
    })

    it('reads partial record seeds in the supplied key order', () => {
        expect(
            readVelocitySeed({ y: -2 }, ['x', 'y', 'z'], 3, 'Group')
        ).toEqual([0, -2, 0])
    })

    it.each([
        'Timeline',
        'Group',
    ] as const)('reports the exact %s primitive-shape error', (label) => {
        const error = thrown(() => readVelocitySeed('bad', ['x'], 1, label))

        expect(error).toBeInstanceOf(TypeError)
        expect(error.code).toBe('ANI_INVALID_CONFIG')
        expect(error.message).toBe(
            `[ANI_INVALID_CONFIG] [${label}] \`velocity\` must be an array or record shaped like \`from\`.`
        )
    })

    it.each([
        'Timeline',
        'Group',
    ] as const)('rejects a record seed for an array-shaped %s run', (label) => {
        const error = thrown(() => readVelocitySeed({ 0: 1 }, null, 1, label))

        expect(error).toBeInstanceOf(TypeError)
        expect(error.message).toBe(
            `[ANI_INVALID_CONFIG] [${label}] \`velocity\` must be an array when \`from\` is an array.`
        )
    })

    it.each([
        'Timeline',
        'Group',
    ] as const)('rejects an array seed for a record-shaped %s run', (label) => {
        const error = thrown(() => readVelocitySeed([1], ['x'], 1, label))

        expect(error).toBeInstanceOf(TypeError)
        expect(error.message).toBe(
            `[ANI_INVALID_CONFIG] [${label}] \`velocity\` must be a record when \`from\` is a record.`
        )
    })

    it('preserves numeric error class, code and indexed/keyed text', () => {
        const arrayError = thrown(() =>
            readVelocitySeed([Number.NaN], null, 1, 'Timeline')
        )
        expect(arrayError).toBeInstanceOf(RangeError)
        expect(arrayError.code).toBe('ANI_INVALID_CONFIG')
        expect(arrayError.message).toBe(
            '[ANI_INVALID_CONFIG] [Timeline] `velocity` [0] must be a finite number, received NaN.'
        )

        const recordError = thrown(() =>
            readVelocitySeed({ x: 'bad' }, ['x'], 1, 'Group')
        )
        expect(recordError).toBeInstanceOf(TypeError)
        expect(recordError.code).toBe('ANI_INVALID_CONFIG')
        expect(recordError.message).toBe(
            '[ANI_INVALID_CONFIG] [Group] `velocity` "x" must be a finite number, received bad.'
        )
    })
})
