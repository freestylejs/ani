import {
    hasDOM,
    type LayoutContextValue,
    mergeMotion,
    namespaceOf,
    OwnedScope,
    warnNested,
} from '@freestylejs/ani-binding'
import type { LayoutGroupOptions, LayoutOptions } from '@freestylejs/ani-layout'
import { sameLayoutMotion } from '@freestylejs/ani-layout/adapter'
import type { JSX } from '@solidjs/web'
import {
    createComponent,
    createMemo,
    createRenderEffect,
    getOwner,
    onCleanup,
    untrack,
    useContext,
} from 'solid-js'
import { follow } from '../reading'
import { beforeNext, LayoutContext, ownScope } from './context'
import { moving } from './moving'

/** Every option may also be `undefined` (the default), as props are. */
type LayoutGroupOptionProps = {
    readonly [K in Exclude<keyof LayoutGroupOptions, 'engine'>]?:
        | LayoutGroupOptions[K]
        | undefined
}

export interface LayoutGroupProps
    extends LayoutGroupOptionProps,
        Pick<LayoutOptions, 'transition' | 'delay'> {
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
    /**
     * What moves elements inside when it changes: `on={[items(), isOpen()]}`.
     * A group in React sees its owner render; here nothing renders, so it is
     * told. Elements that come and go are seen without it, and so are the
     * children of `AnimatePresence`.
     */
    readonly on?: unknown
    readonly children?: JSX.Element
}

const sameContext = (a: LayoutContextValue, b: LayoutContextValue): boolean =>
    a.namespace === b.namespace &&
    a.presenceClock === b.presenceClock &&
    sameLayoutMotion(a.motion, b.motion)

/**
 * Elements inside move to where layout puts them. `transition` and `delay`
 * are what they all go by, where one does not say.
 *
 * It has no element of its own. The outermost group owns the scope; nested
 * groups join it, namespace `layoutId`s with `id` and supply `transition`.
 */
export function LayoutGroup(props: LayoutGroupProps): JSX.Element {
    const parent = useContext(LayoutContext)
    const scopeProps = () => {
        const { clock, reducedMotion, threshold, maxNodes } = props
        const { maxParticipants, retain, onSnap, engine } = props
        return {
            clock,
            reducedMotion,
            threshold,
            maxNodes,
            maxParticipants,
            retain,
            onSnap,
            engine,
        }
    }
    const first = untrack(scopeProps)
    const owned = parent === null ? new OwnedScope(first) : null
    const scope = owned?.scope ?? untrack(parent!).scope

    const context = createMemo(
        (): LayoutContextValue => {
            const around = parent?.() ?? null
            return {
                scope,
                namespace: namespaceOf(around, props.id),
                motion: mergeMotion(around?.motion, moving(props)),
                presenceClock: around ? around.presenceClock : props.clock,
            }
        },
        { equals: sameContext }
    )

    /** The before-boxes (§4.1), as something that may move elements is read. */
    const look = (): void => {
        if (!hasDOM()) return
        scope.touch()
        beforeNext(() => scope.touch())
    }
    follow(
        () => {
            context()
            const said = scopeProps()
            owned?.render(said)
            if (parent) warnNested(props, said)
            look()
            return said
        },
        (said) => {
            owned?.commit(said)
            scope.commit(true)
        }
    )
    // on its own: it may wait for data, and the options do not
    follow(
        () => {
            void props.on
            look()
        },
        () => scope.commit(true)
    )
    if (owned) {
        ownScope(scope, getOwner())
        onCleanup(owned.hold())
    }

    const view = createComponent(LayoutContext, {
        value: context,
        get children() {
            return props.children
        },
    })
    // Whoever shows them lets go of them first as the page goes: read here too,
    // they end with the group, and none has the page looked at once more.
    if (owned && typeof view === 'function')
        createRenderEffect(view as () => unknown, () => undefined)
    return view
}
