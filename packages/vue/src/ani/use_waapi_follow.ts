import {
    type Resolver,
    type WaapiFollower,
    type WaapiFollowOptions,
    type WaapiFollowTarget,
    waapiFollow,
} from '@freestylejs/ani-core'
import { createStyleSheet } from '@freestylejs/ani-core/adapter'
import {
    type ComputedRef,
    computed,
    getCurrentScope,
    onScopeDispose,
    type StyleValue,
} from 'vue'
import { createElementBinder, type ElementRef, withResolver } from './element'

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
    const binder = createElementBinder((target) =>
        follower.bind(target as WaapiFollowTarget, withResolver(resolver))
    )
    const style = computed(() => createStyleSheet(initial, resolver))

    if (getCurrentScope()) {
        onScopeDispose(() => {
            binder.dispose()
            follower.dispose()
        })
    }

    return { ref: binder.set, style, follower }
}
