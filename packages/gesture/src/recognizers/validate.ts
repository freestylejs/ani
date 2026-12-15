import { invalidOptions } from '../errors'
import type { Timers } from '../types'
import type { RecognizerOptions } from './options'

/** The handler options of every recognizer: each accepts any function. */
export const HANDLERS = [
    'onPress',
    'onBegin',
    'onChange',
    'onEnd',
    'onCancel',
    'onFail',
    'shouldReceive',
] as const

/** The checks every recognizer's options share (G-6.5). */
export function validateCommon<E>(options: RecognizerOptions<E>): void {
    if (options.enabled !== undefined && typeof options.enabled !== 'boolean')
        throw invalidOptions('enabled must be a boolean.')
    if (options.touchAction !== undefined && options.touchAction !== false)
        throw invalidOptions('touchAction accepts only false.')
    if (
        options.promote !== undefined &&
        (typeof options.promote !== 'string' || options.promote.trim() === '')
    )
        throw invalidOptions('promote must be a non-empty will-change value.')
    for (const key of ['simultaneousWith', 'requireFailureOf'] as const) {
        const list = options[key]
        if (list !== undefined && !Array.isArray(list))
            throw invalidOptions(`${key} must be an array of recognizers.`)
    }
    for (const key of HANDLERS) {
        const handler = (options as Record<string, unknown>)[key]
        if (handler !== undefined && typeof handler !== 'function')
            throw invalidOptions(`${key} must be a function.`)
    }
}

/** Validates injected timers. */
export function validateTimers(timers: Timers | undefined): void {
    if (timers === undefined) return
    if (
        typeof timers?.now !== 'function' ||
        typeof timers.setTimeout !== 'function' ||
        typeof timers.clearTimeout !== 'function'
    )
        throw invalidOptions(
            'timers must provide now, setTimeout and clearTimeout.'
        )
}
