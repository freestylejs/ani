import { type AniErrorCode, createAniError } from './ani_error'

/**
 * The error for rejected numeric input, by the errors contract (docs/reference/errors.mdx
 * "Errors", errors.mdx): a wrong type is a `TypeError`, a value out of range a
 * `RangeError`.
 *
 * `subjects` are the values the check rejected. Any subject that is not a
 * number (a string, `undefined`, an object, ...) makes it a wrong type; when
 * every subject is a number, the fault is its value (NaN, an infinity, or a
 * number outside the allowed range), so it is out of range.
 *
 * Internal: core sources call it; it is not part of the public API.
 */
export function numericError(
    code: AniErrorCode,
    message: string,
    ...subjects: readonly unknown[]
): (TypeError | RangeError) & { code: AniErrorCode; docs: string } {
    const Kind = subjects.every((value) => typeof value === 'number')
        ? RangeError
        : TypeError
    return createAniError(Kind, code, message)
}
