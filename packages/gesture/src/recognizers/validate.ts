import { invalidOptions } from '../errors'
import type { Clock } from '../types'
import type { RecognizerOptions } from './options'

const HANDLERS = [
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

/** Validates an injected clock. */
export function validateClock(clock: Clock | undefined): void {
    if (clock === undefined) return
    if (
        typeof clock?.now !== 'function' ||
        typeof clock.setTimeout !== 'function' ||
        typeof clock.clearTimeout !== 'function'
    )
        throw invalidOptions(
            'clock must provide now, setTimeout and clearTimeout.'
        )
}
