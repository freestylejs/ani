import {
    hasDOM,
    type LayoutContextValue,
    mergeMotion,
    namespaceOf,
    OwnedScope,
    warnNested,
} from '@freestylejs/ani-binding'
import type { LayoutGroupOptions } from '@freestylejs/ani-layout'
import {
    createElement,
    type ReactNode,
    useContext,
    useMemo,
    useRef,
} from 'react'
import { useIsoLayoutEffect } from '../ani/owned'
import { LayoutContext } from './context'

/** Every option may also be passed as `undefined` (the default), as React props are. */
type LayoutGroupOptionProps = {
    readonly [K in Exclude<keyof LayoutGroupOptions, 'engine'>]?:
        | LayoutGroupOptions[K]
        | undefined
}

export type LayoutGroupProps = LayoutGroupOptionProps & {
    /**
     * Default: `'raf'`.
     *
     * `'waapi'` runs flat compositor `translate` animations. Every
     * participant must set `layout: 'position'` and must not set
     * `layoutAnchor`, `layoutId` or `radius: true`; nesting throws from
     * `add` / `set`, while nesting introduced later snaps as
     * `'unsupported'`; without CSS `linear()` easing, moves snap as
     * `'unsupported'`.
     *
     * Unlike `'raf'`, a retarget carries no velocity; tracks use the document
     * timeline, so the Ani clock's time scale does not apply (reduced motion
     * still does); a jank retarget can step back by missed compositor frames;
     * no inline style is written.
     */
    readonly engine?: LayoutGroupOptions['engine'] | undefined
    /** Namespaces the `layoutId`s of this group's participants. */
    readonly id?: string | undefined
    readonly children?: ReactNode
}

/**
 * DOM-less layout scope. The outermost group owns the scope; nested groups
 * join it, namespace `layoutId`s with `id` and supply `motion` defaults.
 * Rendering the group captures; its commit flushes.
 */
export function LayoutGroup(props: LayoutGroupProps): ReactNode {
    const parent = useContext(LayoutContext)
    const presenceClock = parent ? parent.presenceClock : props.clock
    const motion = mergeMotion(parent?.motion, props.motion)
    const owned = useRef<OwnedScope | null>(null)
    if (!parent) {
        owned.current ??= new OwnedScope(props)
        owned.current.render(props)
    }
    const scope = parent ? parent.scope : owned.current!.scope

    // render: the before-boxes (§4.1)
    if (hasDOM()) scope.touch()

    // the component's own ref object identifies this nested group
    if (parent) warnNested(owned, props)

    useIsoLayoutEffect(() => {
        if (!parent) owned.current?.commit(props)
        scope.commit()
    })

    // the outermost group disposes its scope; a StrictMode re-run keeps it
    useIsoLayoutEffect(
        () => (parent ? undefined : owned.current?.hold()),
        [parent]
    )

    const namespace = namespaceOf(parent, props.id)
    const value = useMemo<LayoutContextValue>(
        () => ({ scope, namespace, motion, presenceClock }),
        // `motion` by value: an inline object is new every render
        [
            scope,
            namespace,
            presenceClock,
            motion?.type,
            motion?.duration,
            motion?.delay,
            motion?.timing,
            motion?.bounce,
        ]
    )
    return createElement(LayoutContext.Provider, { value }, props.children)
}
