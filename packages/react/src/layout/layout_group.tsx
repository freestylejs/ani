import { devKey, devWarn } from '@freestylejs/ani-core/adapter'
import type { LayoutGroupOptions, SnapReason } from '@freestylejs/ani-layout'
import {
    createElement,
    type ReactNode,
    useContext,
    useMemo,
    useRef,
} from 'react'
import { useIsoLayoutEffect } from '../ani/owned'
import {
    createLayoutScope,
    hasDOM,
    LayoutContext,
    type LayoutContextValue,
    type LayoutScope,
    mergeMotion,
} from './context'
import { DEV } from './env'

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

/** Read from the outermost group only; a change re-creates the scope. */
const SCOPE_OPTIONS = [
    'clock',
    'reducedMotion',
    'threshold',
    'maxNodes',
    'maxParticipants',
    'retain',
    'onSnap',
    'engine',
] as const

interface Owned {
    readonly scope: LayoutScope
    /** What it was created with, by {@link keyOf}. */
    key: readonly unknown[]
    disposing: boolean
}

/** The values that re-create the scope when one changes: `onSnap` is read when it is called. */
function keyOf(props: LayoutGroupProps): readonly unknown[] {
    return SCOPE_OPTIONS.map((name) => {
        if (name === 'onSnap') return null
        const value = props[name]
        // by value: an inline `{ maxDuration }` is a new object every render
        return name === 'reducedMotion' && typeof value === 'object'
            ? (value as { maxDuration: number }).maxDuration
            : value
    })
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
    const onSnap = useRef(props.onSnap)
    onSnap.current = props.onSnap
    const owned = useRef<Owned | null>(null)

    const options = (): LayoutGroupOptions => {
        const given: Record<string, unknown> = {}
        for (const name of SCOPE_OPTIONS)
            if (props[name] !== undefined) given[name] = props[name]
        given.onSnap = (element: HTMLElement, reason: SnapReason) =>
            onSnap.current?.(element, reason)
        return given
    }

    if (!parent && !owned.current) {
        owned.current = {
            scope: createLayoutScope(options()),
            key: keyOf(props),
            disposing: false,
        }
    }
    const scope = parent ? parent.scope : owned.current!.scope

    // render: the before-boxes (§4.1)
    if (hasDOM()) scope.touch()

    if (
        DEV &&
        parent &&
        SCOPE_OPTIONS.some((name) => props[name] !== undefined)
    ) {
        // the component's own ref object identifies this nested group
        warnNested(owned)
    }

    useIsoLayoutEffect(() => {
        const current = owned.current
        if (!parent && current) {
            const key = keyOf(props)
            if (!key.every((value, i) => Object.is(value, current.key[i]))) {
                current.key = key
                scope.recreate(options())
            }
        }
        scope.commit()
    })

    // the outermost group disposes its scope; a StrictMode re-run keeps it
    useIsoLayoutEffect(() => {
        const current = owned.current
        if (parent || !current) return
        current.disposing = false
        return () => {
            current.disposing = true
            queueMicrotask(() => {
                if (current.disposing) current.scope.dispose()
            })
        }
    }, [parent])

    const namespace =
        props.id === undefined
            ? parent?.namespace
            : parent?.namespace === undefined
              ? props.id
              : `${parent.namespace}/${props.id}`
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

/** `ANI_DEV_LAYOUT_NESTED_GROUP_OPTION`, once per nested group (ARCHITECTURE §7.5). */
function warnNested(group: object): void {
    devWarn(
        'ANI_DEV_LAYOUT_NESTED_GROUP_OPTION',
        DEV
            ? `A nested LayoutGroup joins its outermost group's scope: ${SCOPE_OPTIONS.join(', ')} are read from the outermost group only. Set them there.`
            : '',
        devKey(group, 'ANI_DEV_LAYOUT_NESTED_GROUP_OPTION')
    )
}
