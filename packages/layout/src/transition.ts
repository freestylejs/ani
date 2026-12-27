/**
 * How an application says a layout movement: `transition`, a way of moving, and
 * `delay`. The engine goes on reading `motion`, which says the same.
 */

import type { Transition } from '@freestylejs/ani-core'
import { layoutWay } from '@freestylejs/ani-core/adapter'
import { DEV } from './env'
import { invalidOptions, type LayoutMotion } from './motion'

/** What takes the place of `motion`. */
export interface Moving {
    /** `ani.spring(...)` or `ani.curve(...)`. Default: a curve that eases out, 0.35 seconds. */
    readonly transition?: Transition | undefined
    /** Seconds a box at rest waits before it moves. Default: 0. */
    readonly delay?: number | undefined
}

/** Options with `transition` and `delay`, as the engine reads them. */
export function motioned<T extends object>(
    options: T & Moving
): Omit<T, 'transition' | 'delay'> & { readonly motion?: LayoutMotion } {
    if ('motion' in options)
        throw invalidOptions(
            'type',
            DEV
                ? '`motion` is `transition: ani.spring(...)` or `ani.curve(...)` here, and `delay`.'
                : ''
        )
    const { transition, delay, ...rest } = options
    if (transition === undefined && delay === undefined) return rest
    return {
        ...rest,
        motion: {
            ...(transition !== undefined && layoutWay(transition)),
            ...(delay !== undefined && { delay }),
        },
    }
}
