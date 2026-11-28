import { describe, expect, it } from 'vitest'

import { createClock } from '../clock'
import {
    assertConfigureOptions,
    assertCreateClockOptions,
    assertPositive,
    assertTimeScale,
    resolveReducedMotion,
    resolveVisibility,
} from '../options'

function expectAniError(
    action: () => unknown,
    Kind: typeof TypeError | typeof RangeError,
    message: string
): void {
    let error: unknown
    try {
        action()
    } catch (caught) {
        error = caught
    }
    expect(error).toBeInstanceOf(Kind)
    expect((error as { code?: string }).code).toBe('ANI_INVALID_OPTIONS')
    expect((error as Error).message).toBe(message)
}

describe('clock options', () => {
    it('validates positive timing values without coercion', () => {
        expect(assertPositive('lagThreshold', Infinity)).toBe(Infinity)
        expectAniError(
            () => assertPositive('lagThreshold', 0),
            RangeError,
            '[ANI_INVALID_OPTIONS] [Clock] lagThreshold must be a positive number (Infinity allowed), received 0.'
        )
        expectAniError(
            () => assertPositive('maxDeltaTime', '1'),
            TypeError,
            '[ANI_INVALID_OPTIONS] [Clock] maxDeltaTime must be a positive number (Infinity allowed), received 1.'
        )
    })

    it('validates timeScale as finite and non-negative', () => {
        expect(assertTimeScale(0)).toBe(0)
        expect(assertTimeScale(2)).toBe(2)
        expectAniError(
            () => assertTimeScale(Infinity),
            RangeError,
            '[ANI_INVALID_OPTIONS] [Clock] timeScale must be a finite number >= 0, received Infinity.'
        )
        expectAniError(
            () => assertTimeScale('1'),
            TypeError,
            '[ANI_INVALID_OPTIONS] [Clock] timeScale must be a finite number >= 0, received 1.'
        )
    })

    it('resolves visibility options and preserves the injected source', () => {
        const source = {
            hidden: false,
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
        }
        expect(resolveVisibility(undefined)).toBe(true)
        expect(resolveVisibility(false)).toBe(false)
        expect(resolveVisibility(source)).toBe(source)
        expectAniError(
            () => resolveVisibility('document'),
            TypeError,
            '[ANI_INVALID_OPTIONS] [Clock] visibility must be a boolean or an object with a boolean "hidden" and "addEventListener" / "removeEventListener" functions, received document.'
        )
    })

    it('resolves reduced-motion options and preserves the injected source', () => {
        const source = { matches: true }
        expect(resolveReducedMotion(undefined)).toBe('system')
        expect(resolveReducedMotion('system')).toBe('system')
        expect(resolveReducedMotion(false)).toBe(false)
        expect(resolveReducedMotion(source)).toBe(source)
        expectAniError(
            () => resolveReducedMotion('always'),
            TypeError,
            '[ANI_INVALID_OPTIONS] [Clock] reducedMotion must be \'system\', a boolean or an object with a boolean "matches", received always.'
        )
    })

    it('validates configure shape before allowed keys', () => {
        expectAniError(
            () => assertConfigureOptions(0.1),
            TypeError,
            '[ANI_INVALID_OPTIONS] [Clock] configure() takes { lagThreshold, maxDeltaTime }. Did you mean { maxDeltaTime: 0.1 }?'
        )
        expectAniError(
            () => assertConfigureOptions([]),
            TypeError,
            '[ANI_INVALID_OPTIONS] [Clock] configure() takes { lagThreshold, maxDeltaTime }, received an array.'
        )
        expectAniError(
            () =>
                assertConfigureOptions({
                    unknown: true,
                    lagThreshold: -1,
                }),
            TypeError,
            '[ANI_INVALID_OPTIONS] [Clock] configure() received unknown option "unknown". configure takes { lagThreshold, maxDeltaTime }.'
        )
        expect(() =>
            assertConfigureOptions({ lagThreshold: 0.2, maxDeltaTime: 1 })
        ).not.toThrow()
    })

    it('rejects arrays through the public createClock and configure APIs', () => {
        expectAniError(
            () =>
                createClock([] as unknown as Parameters<typeof createClock>[0]),
            TypeError,
            '[ANI_INVALID_OPTIONS] [createClock] Expected an options object, received an array.'
        )

        const clock = createClock()
        expectAniError(
            () =>
                clock.configure(
                    [] as unknown as Parameters<typeof clock.configure>[0]
                ),
            TypeError,
            '[ANI_INVALID_OPTIONS] [Clock] configure() takes { lagThreshold, maxDeltaTime }, received an array.'
        )
    })

    it('validates createClock shape before allowed keys', () => {
        expectAniError(
            () => assertCreateClockOptions(null),
            TypeError,
            '[ANI_INVALID_OPTIONS] [createClock] Expected an options object, received null.'
        )
        expectAniError(
            () => assertCreateClockOptions([]),
            TypeError,
            '[ANI_INVALID_OPTIONS] [createClock] Expected an options object, received an array.'
        )
        expectAniError(
            () => assertCreateClockOptions({ nope: true }),
            TypeError,
            '[ANI_INVALID_OPTIONS] [createClock] Unknown option "nope". Allowed options are "lagThreshold", "maxDeltaTime", "timeScale", "requestFrame", "cancelFrame", "now", "onError", "visibility", "reducedMotion".'
        )
        expect(() =>
            assertCreateClockOptions({ visibility: false })
        ).not.toThrow()
    })

    it.each([
        ['requestFrame', 7],
        ['requestFrame', {}],
        ['requestFrame', 'invalid'],
        ['requestFrame', null],
        ['cancelFrame', 7],
        ['cancelFrame', {}],
        ['cancelFrame', 'invalid'],
        ['cancelFrame', null],
        ['now', 7],
        ['now', {}],
        ['now', 'invalid'],
        ['now', null],
        ['onError', 7],
        ['onError', {}],
        ['onError', 'invalid'],
        ['onError', null],
    ] as const)('rejects a non-function %s callback synchronously', (name, value) => {
        expectAniError(
            () => createClock({ [name]: value } as never),
            TypeError,
            `[ANI_INVALID_OPTIONS] [createClock] ${name} must be a function when provided.`
        )
    })

    it('rejects an invalid frame source before subscribe can retain a subscriber', () => {
        let subscribeReached = false
        let size: number | undefined
        let error: unknown
        try {
            const clock = createClock({
                requestFrame: 7 as never,
                onError: () => undefined,
            })
            subscribeReached = true
            clock.subscribe({ update: () => undefined })
            size = clock.size
        } catch (caught) {
            error = caught
        }
        expect(subscribeReached).toBe(false)
        expect(size).toBeUndefined()
        expect(error).toBeInstanceOf(TypeError)
        expect((error as { code?: string }).code).toBe('ANI_INVALID_OPTIONS')
    })

    it('allows explicitly undefined callback options', () => {
        const clock = createClock({
            requestFrame: undefined,
            cancelFrame: undefined,
            now: undefined,
            onError: undefined,
        })
        expect(clock.size).toBe(0)
        clock.dispose()
    })
})
