import type { GestureErrorCode } from './types'

/** A `RangeError` carrying the package's stable error code (§8). */
export interface GestureRangeError extends RangeError {
    readonly code: GestureErrorCode
}

function coded(code: GestureErrorCode, message: string): GestureRangeError {
    const error = new RangeError(message) as RangeError & {
        code: GestureErrorCode
    }
    error.code = code
    return error
}

/** An option, an argument or a bound outside its domain (G-6.5). */
export function invalidOptions(message: string): GestureRangeError {
    return coded('ANI_GESTURE_INVALID_OPTIONS', message)
}

/** A `requireFailureOf` cycle (G-5.3). */
export function relationCycle(): GestureRangeError {
    return coded(
        'ANI_GESTURE_RELATION_CYCLE',
        'requireFailureOf forms a cycle: a recognizer would wait for itself.'
    )
}

/** Throws `invalidOptions` unless `value` is a finite number. */
export function assertFinite(
    value: unknown,
    name: string
): asserts value is number {
    if (typeof value !== 'number' || !Number.isFinite(value))
        throw invalidOptions(`${name} must be a finite number.`)
}

/** The longest duration option (seconds, G-1.5): a larger value is a millisecond mistake. */
const MAX_DURATION = 30

/**
 * Throws `invalidOptions` unless `value` is a finite duration in seconds,
 * greater than 0 and at most 30 (G-1.5, G-6.5). A finite value above it
 * reads as milliseconds and fails loudly.
 */
export function assertDuration(
    value: unknown,
    name: string
): asserts value is number {
    assertAtLeast(value, 0, name, true)
    if (value > MAX_DURATION)
        throw invalidOptions(`${name} is above 30: durations are in seconds.`)
}

/** Throws `invalidOptions` unless `value` is a finite number ≥ `min` (and > `min` when `strict`). */
export function assertAtLeast(
    value: unknown,
    min: number,
    name: string,
    strict = false
): asserts value is number {
    assertFinite(value, name)
    if (strict ? value <= min : value < min)
        throw invalidOptions(
            `${name} must be ${strict ? 'greater than' : 'at least'} ${min}.`
        )
}
