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
    it('accepts the absent/default and a fully valid structural option object', () => {
        expect(validateGroupOptions(undefined)).toBeUndefined()
        expect(
            validateGroupOptions({
                clock: {
                    subscribe: () => undefined,
                    unsubscribe: () => undefined,
                },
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

    it('rejects a non-object and an unknown key with the exact base messages', () => {
        expectInvalid(
            () => validateGroupOptions(null),
            TypeError,
            'layout group options must be an object, received null.'
        )
        expectInvalid(
            () => validateGroupOptions({ unknown: true }),
            TypeError,
            'layout group options has an unknown option "unknown"; allowed: clock, motion, reducedMotion, threshold, maxNodes, maxParticipants, retain, onSnap, engine.'
        )
    })

    it('validates the structural clock before construction', () => {
        expectInvalid(
            () => validateGroupOptions({ clock: {} }),
            TypeError,
            'clock must be an Ani clock.'
        )
        expectInvalid(
            () =>
                validateGroupOptions({
                    clock: { subscribe: () => undefined, unsubscribe: 1 },
                }),
            TypeError,
            'clock must be an Ani clock.'
        )
    })

    it('delegates motion and reduced-motion validation with exact messages', () => {
        expectInvalid(
            () => validateGroupOptions({ motion: 1 }),
            TypeError,
            'motion must be an object, received 1.'
        )
        expectInvalid(
            () =>
                validateGroupOptions({
                    engine: 'waapi',
                    motion: { type: 'spring' },
                }),
            TypeError,
            "the 'waapi' engine realizes timing curves only; a spring motion needs the 'raf' engine."
        )
        expectInvalid(
            () => validateGroupOptions({ reducedMotion: 'skip' }),
            TypeError,
            "reducedMotion must be 'jump', 'ignore' or { maxDuration: number > 0 }, received skip."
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
            () => validateGroupOptions({ maxParticipants: '1' }),
            TypeError,
            'maxParticipants must be an integer >= 0, received 1.'
        )
        expectInvalid(
            () => validateGroupOptions({ retain: Number.NaN }),
            RangeError,
            'retain must be a number of seconds >= 0, received NaN.'
        )
    })

    it('validates callback and engine options exactly', () => {
        expectInvalid(
            () => validateGroupOptions({ onSnap: true }),
            TypeError,
            'onSnap must be a function.'
        )
        expectInvalid(
            () => validateGroupOptions({ engine: 'css' }),
            TypeError,
            "engine must be 'raf' or 'waapi', received css."
        )
    })
})

describe('scope/options validateWaapiOptions', () => {
    it('accepts a position participant with a timing motion', () => {
        expect(
            validateWaapiOptions(
                { layout: 'position', motion: { duration: 0.2 } },
                undefined
            )
        ).toBeUndefined()
    })

    it.each([
        [undefined, undefined, 'layout: true'],
        [{ layout: true }, undefined, 'layout: true'],
        [
            { layout: 'position', layoutAnchor: { x: 0.5, y: 0.5 } },
            undefined,
            'layoutAnchor',
        ],
        [{ layout: 'position', layoutId: 'shared' }, undefined, 'layoutId'],
        [{ layout: 'position', radius: true }, undefined, 'radius'],
        [
            { layout: 'position', motion: { type: 'spring' } },
            undefined,
            'a spring motion',
        ],
    ] as const)('rejects %s with the exact WAAPI message', (options, group, what) => {
        expectInvalid(
            () => validateWaapiOptions(options, group),
            TypeError,
            `the 'waapi' engine animates layout: 'position' participants only; ${what} needs the 'raf' engine.`
        )
    })
})
