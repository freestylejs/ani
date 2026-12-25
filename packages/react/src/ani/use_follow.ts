import {
    type Follower,
    type FollowOptions,
    follow,
} from '@freestylejs/ani-core'
import type { CSSProperties } from 'react'
import { type ElementRef, type StyleResolver, useFollowerOf } from './bind_ref'

/**
 * Spring follower hook: the element chases `follower.set(target)` without
 * rendering per frame.
 *
 * `initial` and the follower's options are read on the first render only;
 * the `resolver` is read when an element attaches and is fixed for that
 * binding. The hook owns
 * the follower and disposes it on unmount; `follower` is stable.
 *
 * @param initial - Initial value; its keys are fixed for the follower's life.
 * @param options - Spring constants, clock and an optional style `resolver`.
 */
export function useFollow<G extends Record<string, number>>(
    initial: G,
    options: FollowOptions & { resolver?: StyleResolver | undefined } = {}
): {
    ref: ElementRef
    style: CSSProperties | undefined
    follower: Follower<G>
} {
    return useFollowerOf<G, FollowOptions, Follower<G>>(
        follow,
        initial,
        options
    )
}
