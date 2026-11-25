import { DEV } from '../env'
import {
    assertKeys,
    invalidNumber,
    invalidOptions,
    type LayoutMotion,
    type LayoutOptions,
    resolveMotion,
    validateMotion,
    validateMotionLayers,
    validateReducedMotion,
} from '../motion'

interface Clock {
    readonly subscribe: unknown
    readonly unsubscribe: unknown
}

const GROUP_KEYS = [
    'clock',
    'motion',
    'reducedMotion',
    'threshold',
    'maxNodes',
    'maxParticipants',
    'retain',
    'onSnap',
    'engine',
] as const

function validateGroupOptions(options: unknown): void {
    if (options === undefined) return
    if (typeof options !== 'object' || options === null) {
        throw invalidOptions(
            'type',
            DEV
                ? `layout group options must be an object, received ${String(options)}.`
                : ''
        )
    }
    const value = options as Record<string, unknown>
    assertKeys(value, GROUP_KEYS, 'layout group options')
    const clock = value.clock as Partial<Clock> | undefined
    if (
        clock !== undefined &&
        (typeof clock !== 'object' ||
            clock === null ||
            typeof clock.subscribe !== 'function' ||
            typeof clock.unsubscribe !== 'function')
    ) {
        throw invalidOptions('type', DEV ? 'clock must be an Ani clock.' : '')
    }
    validateMotion(value.motion)
    validateMotionLayers([value.motion as LayoutMotion | undefined])
    if (
        value.engine === 'waapi' &&
        resolveMotion([value.motion as LayoutMotion | undefined]).kind ===
            'spring'
    ) {
        throw invalidOptions(
            'type',
            DEV
                ? "the 'waapi' engine realizes timing curves only; a spring motion needs the 'raf' engine."
                : ''
        )
    }
    validateReducedMotion(value.reducedMotion)
    const threshold = value.threshold
    if (
        threshold !== undefined &&
        (typeof threshold !== 'number' ||
            !Number.isFinite(threshold) ||
            threshold < 0)
    ) {
        throw invalidNumber(
            DEV
                ? `threshold must be a finite number of px >= 0, received ${String(threshold)}.`
                : '',
            threshold
        )
    }
    const maxNodes = value.maxNodes
    if (
        maxNodes !== undefined &&
        (typeof maxNodes !== 'number' ||
            !Number.isInteger(maxNodes) ||
            maxNodes < 0)
    ) {
        throw invalidNumber(
            DEV
                ? `maxNodes must be an integer >= 0, received ${String(maxNodes)}.`
                : '',
            maxNodes
        )
    }
    const maxParticipants = value.maxParticipants
    if (
        maxParticipants !== undefined &&
        (typeof maxParticipants !== 'number' ||
            !Number.isInteger(maxParticipants) ||
            maxParticipants < 0)
    ) {
        throw invalidNumber(
            DEV
                ? `maxParticipants must be an integer >= 0, received ${String(maxParticipants)}.`
                : '',
            maxParticipants
        )
    }
    const retain = value.retain
    if (
        retain !== undefined &&
        (typeof retain !== 'number' || Number.isNaN(retain) || retain < 0)
    ) {
        throw invalidNumber(
            DEV
                ? `retain must be a number of seconds >= 0, received ${String(retain)}.`
                : '',
            retain
        )
    }
    if (value.onSnap !== undefined && typeof value.onSnap !== 'function') {
        throw invalidOptions('type', DEV ? 'onSnap must be a function.' : '')
    }
    const engine = value.engine
    if (engine !== undefined && engine !== 'raf' && engine !== 'waapi') {
        throw invalidOptions(
            'type',
            DEV
                ? `engine must be 'raf' or 'waapi', received ${String(engine)}.`
                : ''
        )
    }
}

/**
 * The WAAPI engine animates top-level `'position'` participants only (§10);
 * anything else throws when it is registered, never degrades.
 */
function validateWaapiOptions(
    options: LayoutOptions | undefined,
    group: LayoutMotion | undefined
): void {
    const reject = (what: string) =>
        invalidOptions(
            'type',
            DEV
                ? `the 'waapi' engine animates layout: 'position' participants only; ${what} needs the 'raf' engine.`
                : ''
        )
    if (options?.layout !== 'position')
        throw reject(`layout: ${JSON.stringify(options?.layout ?? true)}`)
    if (options.layoutAnchor !== undefined) throw reject('layoutAnchor')
    if (options.layoutId !== undefined) throw reject('layoutId')
    if (options.radius) throw reject('radius')
    if (resolveMotion([group, options.motion]).kind === 'spring')
        throw reject('a spring motion')
}

export { validateGroupOptions, validateWaapiOptions }
