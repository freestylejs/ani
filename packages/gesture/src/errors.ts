import type { GestureErrorCode } from './types'

/** A `RangeError` carrying the package's stable error code (§8). */
export interface GestureRangeError extends RangeError {
    readonly code: GestureErrorCode
}

function coded(code: GestureErrorCode, message: string): GestureRangeError {
    return Object.assign(new RangeError(message), { code })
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

/** Throws `invalidOptions` unless `value` is finite. */
export function assertFinite(value: number, name: string): void {
    if (!Number.isFinite(value))
        throw invalidOptions(`${name} must be a finite number.`)
}

/** Throws `invalidOptions` unless `value` is finite and ≥ `min` (> `min` when `strict`). */
export function assertAtLeast(
    value: number,
    min: number,
    name: string,
    strict = false
): void {
    assertFinite(value, name)
    if (strict ? value <= min : value < min)
        throw invalidOptions(
            `${name} must be ${strict ? 'greater than' : 'at least'} ${min}.`
        )
}

/** Throws `invalidOptions` unless `value` is a whole number ≥ 1. */
export function assertCount(value: number, name: string): void {
    assertAtLeast(value, 1, name)
    if (!Number.isInteger(value))
        throw invalidOptions(`${name} must be an integer.`)
}

/** The longest duration option (seconds, G-1.5): a larger value is a millisecond mistake. */
const MAX_DURATION = 30

/** Throws `invalidOptions` unless `value` is in (0, 30], in seconds (G-1.5, G-6.5). */
export function assertDuration(value: number, name: string): void {
    assertAtLeast(value, 0, name, true)
    if (value > MAX_DURATION)
        throw invalidOptions(`${name} is above 30: durations are in seconds.`)
}
