import { DEV } from '../env'
import {
    invalidOptions,
    type LayoutOptions,
    validateMotion,
    validateReducedMotion,
} from '../motion'
import type { LayoutGroupOptions } from '../types'

/** `value` is `>= 0` and what `is` asks for, or it was not given. */
function assertAmount(
    value: number | undefined,
    is: (value: number) => boolean,
    message: string
): void {
    if (value !== undefined && !(is(value) && value >= 0)) {
        throw invalidOptions(
            'range',
            DEV ? `${message}, received ${value}.` : ''
        )
    }
}

export function validateGroupOptions(options: LayoutGroupOptions = {}): void {
    validateMotion(options.motion)
    validateReducedMotion(options.reducedMotion)
    assertAmount(
        options.threshold,
        Number.isFinite,
        DEV ? 'threshold must be a finite number of px >= 0' : ''
    )
    assertAmount(
        options.maxNodes,
        Number.isInteger,
        DEV ? 'maxNodes must be an integer >= 0' : ''
    )
    assertAmount(
        options.maxParticipants,
        Number.isInteger,
        DEV ? 'maxParticipants must be an integer >= 0' : ''
    )
    // `Infinity` keeps a removed lead's box for good
    assertAmount(
        options.retain,
        () => true,
        DEV ? 'retain must be a number of seconds >= 0' : ''
    )
}

/**
 * The WAAPI engine animates top-level `'position'` participants only (§10);
 * anything else throws when it is registered, never degrades.
 */
export function validateWaapiOptions(options: LayoutOptions = {}): void {
    const { layout = true, layoutAnchor, layoutId, radius } = options
    const what =
        layout === 'position'
            ? layoutAnchor === undefined
                ? layoutId === undefined
                    ? radius
                        ? 'radius'
                        : null
                    : 'layoutId'
                : 'layoutAnchor'
            : `layout: ${JSON.stringify(layout)}`
    if (what === null) return
    throw invalidOptions(
        'type',
        DEV
            ? `the 'waapi' engine animates layout: 'position' participants only; ${what} needs the 'raf' engine.`
            : ''
    )
}
