import { type AniErrorCode, createAniError } from '~/error'

declare const __ANI_DEV__: boolean

type Kind = new (message?: string, options?: ErrorOptions) => Error

/** Throws a coded error. Callers pass `__ANI_DEV__ ? text : ''`, so production carries no text. */
export function fail(
    code: AniErrorCode,
    message: string,
    kind: Kind = TypeError
): never {
    throw createAniError(kind, code, message)
}

/**
 * Tells an error of the application's own function as an uncaught one, in a
 * microtask: the motion, and everyone else's functions, go on.
 */
export function report(error: unknown): void {
    queueMicrotask(() => {
        throw error
    })
}

/** How a value reads in an error message (development only). */
export function shown(value: unknown): string {
    return typeof value === 'object'
        ? JSON.stringify(value)
        : typeof value === 'string'
          ? `"${value}"`
          : String(value)
}

/** What an error message calls what it is about. Production carries none of it. */
export const MOTION = __ANI_DEV__ ? 'the motion' : ''
export const TARGET = __ANI_DEV__ ? 'the target' : ''
export const VELOCITY = __ANI_DEV__ ? '`velocity`' : ''
export const SET = __ANI_DEV__ ? 'set()' : ''
export const OFFSET = __ANI_DEV__ ? 'the offset of stagger()' : ''
export const DURATION = __ANI_DEV__ ? '`duration`' : ''
