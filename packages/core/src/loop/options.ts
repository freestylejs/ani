// Pure clock option validation; depends only on clock types and core error helpers.
import { createAniError } from '../error/ani_error'
import { numericError } from '../error/numeric'
import type {
    ClockTimingOptions,
    CreateClockOptions,
    ReducedMotionSource,
    VisibilitySource,
} from './types'

declare const __ANI_DEV__: boolean

const CONFIGURE_ALLOWED_KEYS = {
    lagThreshold: true,
    maxDeltaTime: true,
} satisfies Record<keyof ClockTimingOptions, true>

const CREATE_CLOCK_ALLOWED_KEYS = {
    lagThreshold: true,
    maxDeltaTime: true,
    timeScale: true,
    requestFrame: true,
    cancelFrame: true,
    now: true,
    onError: true,
    visibility: true,
    reducedMotion: true,
} satisfies Record<keyof CreateClockOptions, true>

function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false
    }
    const proto = Object.getPrototypeOf(value)
    return proto === Object.prototype || proto === null
}

export function assertPositive(name: string, value: unknown): number {
    if (typeof value !== 'number' || Number.isNaN(value) || value <= 0) {
        throw numericError(
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? `[Clock] ${name} must be a positive number (Infinity allowed), received ${value}.`
                : '',
            value
        )
    }
    return value
}

export function assertTimeScale(value: unknown): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
        throw numericError(
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? `[Clock] timeScale must be a finite number >= 0, received ${String(value)}.`
                : '',
            value
        )
    }
    return value
}

function isVisibilitySource(value: unknown): value is VisibilitySource {
    if (typeof value !== 'object' || value === null) return false
    const source = value as VisibilitySource
    return (
        typeof source.hidden === 'boolean' &&
        typeof source.addEventListener === 'function' &&
        typeof source.removeEventListener === 'function'
    )
}

// Validates the option eagerly; `undefined` keeps the default (`true`).
export function resolveVisibility(value: unknown): boolean | VisibilitySource {
    if (value === undefined) return true
    if (typeof value === 'boolean') return value
    if (isVisibilitySource(value)) return value
    throw createAniError(
        TypeError,
        'ANI_INVALID_OPTIONS',
        __ANI_DEV__
            ? `[Clock] visibility must be a boolean or an object with a boolean "hidden" and "addEventListener" / "removeEventListener" functions, received ${String(value)}.`
            : ''
    )
}

function isReducedMotionSource(value: unknown): value is ReducedMotionSource {
    return (
        typeof value === 'object' &&
        value !== null &&
        typeof (value as ReducedMotionSource).matches === 'boolean'
    )
}

// Validates the option eagerly; `undefined` keeps the default (`'system'`).
export function resolveReducedMotion(
    value: unknown
): 'system' | boolean | ReducedMotionSource {
    if (value === undefined || value === 'system') return 'system'
    if (typeof value === 'boolean') return value
    if (isReducedMotionSource(value)) return value
    throw createAniError(
        TypeError,
        'ANI_INVALID_OPTIONS',
        __ANI_DEV__
            ? `[Clock] reducedMotion must be 'system', a boolean or an object with a boolean "matches", received ${String(value)}.`
            : ''
    )
}

export function assertConfigureOptions(
    timing: unknown
): asserts timing is ClockTimingOptions {
    if (!isPlainObject(timing)) {
        if (typeof timing === 'number') {
            throw createAniError(
                TypeError,
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `[Clock] configure() takes { lagThreshold, maxDeltaTime }. Did you mean { maxDeltaTime: ${timing} }?`
                    : ''
            )
        }
        throw createAniError(
            TypeError,
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? `[Clock] configure() takes { lagThreshold, maxDeltaTime }, received ${
                      Array.isArray(timing)
                          ? 'an array'
                          : timing === null
                            ? 'null'
                            : typeof timing
                  }.`
                : ''
        )
    }
    for (const key of Object.keys(timing)) {
        if (!Object.hasOwn(CONFIGURE_ALLOWED_KEYS, key)) {
            throw createAniError(
                TypeError,
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `[Clock] configure() received unknown option "${key}". configure takes { lagThreshold, maxDeltaTime }.`
                    : ''
            )
        }
    }
}

export function assertCreateClockOptions(
    options: unknown
): asserts options is CreateClockOptions {
    if (!isPlainObject(options)) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? `[createClock] Expected an options object, received ${
                      Array.isArray(options)
                          ? 'an array'
                          : options === null
                            ? 'null'
                            : typeof options
                  }.`
                : ''
        )
    }
    for (const key of Object.keys(options)) {
        if (!Object.hasOwn(CREATE_CLOCK_ALLOWED_KEYS, key)) {
            throw createAniError(
                TypeError,
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `[createClock] Unknown option "${key}". Allowed options are ${Object.keys(
                          CREATE_CLOCK_ALLOWED_KEYS
                      )
                          .map((k) => `"${k}"`)
                          .join(', ')}.`
                    : ''
            )
        }
    }
    for (const key of [
        'requestFrame',
        'cancelFrame',
        'now',
        'onError',
    ] as const) {
        const callback = options[key]
        if (callback !== undefined && typeof callback !== 'function') {
            throw createAniError(
                TypeError,
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `[createClock] ${key} must be a function when provided.`
                    : ''
            )
        }
    }
}
