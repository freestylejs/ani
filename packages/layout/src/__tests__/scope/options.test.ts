import { defaultClock } from '@freestylejs/ani-core'
import { describe, expect, it } from 'vitest'
import { validateGroupOptions, validateWaapiOptions } from '../../scope/options'

function expectInvalid(
    run: () => void,
    Kind: typeof TypeError | typeof RangeError,
    detail: string
): void {
    let error: unknown
    try {
        run()
    } catch (caught) {
        error = caught
    }
    expect(error).toBeInstanceOf(Kind)
    expect(error).toMatchObject({
        code: 'ANI_INVALID_OPTIONS',
        message: `[ANI_INVALID_OPTIONS] [ani-layout] ${detail}`,
    })
}

describe('scope/options validateGroupOptions', () => {
    it('accepts the absent/default and a fully valid option object', () => {
        expect(validateGroupOptions(undefined)).toBeUndefined()
        expect(
            validateGroupOptions({
                clock: defaultClock,
                motion: { duration: 0.2 },
                reducedMotion: { maxDuration: 0.1 },
                threshold: 0,
                maxNodes: 0,
                maxParticipants: 0,
                retain: 0,
                onSnap: () => undefined,
                engine: 'raf',
            })
        ).toBeUndefined()
    })

    it('delegates motion and reduced-motion validation with exact messages', () => {
        expect(
            validateGroupOptions({
                engine: 'waapi',
                motion: { type: 'spring' },
            })
        ).toBeUndefined()
        expectInvalid(
            () => validateGroupOptions({ reducedMotion: { maxDuration: 0 } }),
            RangeError,
            "reducedMotion must be 'jump', 'ignore' or { maxDuration: number > 0 }, received [object Object]."
        )
    })

    it('preserves numeric error classes and exact messages', () => {
        expectInvalid(
            () => validateGroupOptions({ threshold: -1 }),
            RangeError,
            'threshold must be a finite number of px >= 0, received -1.'
        )
        expectInvalid(
            () => validateGroupOptions({ maxNodes: 0.5 }),
            RangeError,
            'maxNodes must be an integer >= 0, received 0.5.'
        )
        expectInvalid(
            () => validateGroupOptions({ maxParticipants: 1.5 }),
            RangeError,
            'maxParticipants must be an integer >= 0, received 1.5.'
        )
        expectInvalid(
            () => validateGroupOptions({ retain: Number.NaN }),
            RangeError,
            'retain must be a number of seconds >= 0, received NaN.'
        )
    })
})

describe('scope/options validateWaapiOptions', () => {
    it('accepts a position participant with a timing or spring motion', () => {
        expect(
            validateWaapiOptions({
                layout: 'position',
                motion: { duration: 0.2 },
            })
        ).toBeUndefined()
        expect(
            validateWaapiOptions({
                layout: 'position',
                motion: { type: 'spring' },
            })
        ).toBeUndefined()
    })

    it.each([
        [undefined, 'layout: true'],
        [{ layout: true }, 'layout: true'],
        [
            {
                layout: 'position',
                layoutAnchor: { x: 0.5, y: 0.5 },
                motion: { type: 'spring' },
            },
            'layoutAnchor',
        ],
        [
            {
                layout: 'position',
                layoutId: 'shared',
                motion: { type: 'spring' },
            },
            'layoutId',
        ],
        [
            { layout: 'position', radius: true, motion: { type: 'spring' } },
            'radius',
        ],
    ] as const)('rejects %s with the exact WAAPI message', (options, what) => {
        expectInvalid(
            () => validateWaapiOptions(options),
            TypeError,
            `the 'waapi' engine animates layout: 'position' participants only; ${what} needs the 'raf' engine.`
        )
    })
})
