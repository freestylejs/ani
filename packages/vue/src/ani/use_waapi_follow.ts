import {
    type Resolver,
    type WaapiFollower,
    type WaapiFollowOptions,
    waapiFollow,
} from '@freestylejs/ani-core'
import type { ComputedRef, StyleValue } from 'vue'
import { bindOwned, createInitialStyle, type ElementRef } from './element'

/**
 * Native follower bound to an element: `<div :ref="ref" :style="style">`.
 *
 * The composable owns the follower and disposes it with its scope; outside a
 * scope the caller calls `follower.dispose()`.
 *
 * @param initial Initial value, rendered as the initial inline style.
 * @returns `ref` (function ref), `style` and the `follower`.
 */
export function useWaapiFollow<G extends Record<string, number>>(
    initial: G,
    options: WaapiFollowOptions & {
        resolver?: Resolver<Record<string, number>>
    } = {}
): {
    ref: (element: ElementRef) => void
    style: ComputedRef<StyleValue | undefined>
    follower: WaapiFollower<G>
} {
    const { resolver, ...followOptions } = options
    const follower = waapiFollow(initial, followOptions)
    // a Vue ref resolves to an element (a component to its root element),
    // which is what a native animation targets
    const ref = bindOwned(follower, resolver)
    const style = createInitialStyle({ initialValue: initial, resolver })
    return { ref, style, follower }
}
