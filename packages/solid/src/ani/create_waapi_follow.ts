import {
    type Resolver,
    type WaapiFollower,
    type WaapiFollowOptions,
    waapiFollow,
} from '@freestylejs/ani-core'
import type { Accessor, JSX } from 'solid-js'
import { bindTo, createInitialStyle } from './bind_element'
import { createTimeline } from './create_timeline'

/**
 * A native spring follower, played on the document timeline. The primitive owns the follower and disposes it with its owner. Use as
 * `<div ref={ref} style={style()}>`.
 *
 * @param initial - Initial value; `style()` is its inline style.
 * @param options - WaapiFollower options plus an optional `resolver`.
 * @returns `{ ref, style, follower }`
 */
export function createWaapiFollow<G extends Record<string, number>>(
    initial: G,
    options: WaapiFollowOptions & {
        resolver?: Resolver<Record<string, number>>
    } = {}
): {
    ref: (element: HTMLElement) => void
    style: Accessor<JSX.CSSProperties | undefined>
    follower: WaapiFollower<G>
} {
    const { resolver, ...followOptions } = options
    const follower = createTimeline(() => waapiFollow(initial, followOptions))
    const style = createInitialStyle(initial, resolver)

    return {
        ref: bindTo(follower, resolver),
        style: () => style,
        follower,
    }
}
