import {
    type WaapiFollower,
    type WaapiFollowOptions,
    waapiFollow,
} from '@freestylejs/ani-core'
import type { CSSProperties } from 'react'
import { type ElementRef, type StyleResolver, useFollowerOf } from './bind_ref'

/**
 * Native follower hook: `useFollow`'s shape on the document timeline (core
 * ARCHITECTURE §11). `follower.jump()` writes inline while a finger holds the
 * element; `follower.set(target, { velocity })` releases it to the browser's
 * animation engine.
 *
 * `initial` and the follower's options are read on the first render only;
 * the `resolver` is read when an element attaches and is fixed for that
 * binding. The follower is
 * created inertly in render (server-safe: the server render only emits the
 * initial `style`), bound in the ref callback and disposed on unmount;
 * `follower` is stable, also under StrictMode's replay.
 *
 * @param initial - Initial value; its keys are fixed for the follower's life.
 * @param options - Spring constants, reduced-motion policy, `retarget` mode
 * and an optional style `resolver` (it must resolve to `transform` and/or
 * `opacity`; none under `retarget: 'compose'`).
 */
export function useWaapiFollow<G extends Record<string, number>>(
    initial: G,
    options: WaapiFollowOptions & { resolver?: StyleResolver | undefined } = {}
): {
    ref: ElementRef
    style: CSSProperties | undefined
    follower: WaapiFollower<G>
} {
    return useFollowerOf<G, WaapiFollowOptions, WaapiFollower<G>>(
        waapiFollow,
        initial,
        options
    )
}
