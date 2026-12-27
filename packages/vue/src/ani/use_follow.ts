import {
    type Follower,
    type FollowOptions,
    follow,
    type Resolver,
} from '@freestylejs/ani-core'
import type { ComputedRef, StyleValue } from 'vue'
import { bindOwned, createInitialStyle, type ElementRef } from './element'

/**
 * Spring follower bound to an element: `<div :ref="ref" :style="style">`.
 *
 * The composable owns the follower and disposes it with its scope; outside a
 * scope the caller calls `follower.dispose()`.
 *
 * @param initial Initial value, rendered as the initial inline style.
 * @returns `ref` (function ref), `style` and the `follower`.
 */
export function useFollow<G extends Record<string, number>>(
    initial: G,
    options: FollowOptions & {
        resolver?: Resolver<Record<string, number>>
    } = {}
): {
    ref: (element: ElementRef) => void
    style: ComputedRef<StyleValue | undefined>
    follower: Follower<G>
} {
    const { resolver, ...followOptions } = options
    const follower = follow(initial, followOptions)
    const ref = bindOwned(follower, resolver)
    const style = createInitialStyle({ initialValue: initial, resolver })
    return { ref, style, follower }
}
