import {
    existingScopes,
    type PresenceContextValue,
    PresenceList,
    type PresencePairs,
} from '@freestylejs/ani-binding'
import type { PresenceEntry, PresenceKey } from '@freestylejs/ani-layout'
import type { JSX } from '@solidjs/web'
import {
    type Accessor,
    createComponent,
    createMemo,
    createSignal,
    For,
    untrack,
    useContext,
} from 'solid-js'
import { follow } from '../reading'
import { beforeNext, LayoutContext, PresenceContext } from './context'

interface AnyPresenceProps<T> {
    /** Default false: first-render children do not enter. */
    readonly initial?: boolean | undefined
    readonly mode?: 'sync' | 'popLayout' | 'wait' | undefined
    /** The child of `item` has left. */
    readonly onExitComplete?: ((item: T) => void) | undefined
    /**
     * Value exposed to presence children via `usePresence().custom`.
     * This is data, not an exit-variant resolver.
     */
    readonly custom?: unknown
}

/** One child, there while `when` says something: as in `<Show>`. */
export interface PresenceShowProps<T> extends AnyPresenceProps<T> {
    readonly when: T | undefined | null | false
    readonly keyed?: false | undefined
    readonly children: JSX.Element | ((item: Accessor<T>) => JSX.Element)
}

/** Another value is another child: the one before leaves. */
export interface PresenceKeyedShowProps<T> extends AnyPresenceProps<T> {
    readonly when: T | undefined | null | false
    readonly keyed: true
    readonly children: JSX.Element | ((item: T) => JSX.Element)
}

/** A child an item: as in `<For>`. */
export interface PresenceForProps<T> extends AnyPresenceProps<T> {
    readonly each: readonly T[] | undefined | null | false
    readonly keyed?: true | undefined
    readonly children: (item: T, index: Accessor<number>) => JSX.Element
}

/** A child an item, by what `keyed` says of it: another item by the same key is the same child. */
export interface PresenceKeyedForProps<T> extends AnyPresenceProps<T> {
    readonly each: readonly T[] | undefined | null | false
    readonly keyed: (item: T) => string | number
    readonly children: (
        item: Accessor<T>,
        index: Accessor<number>
    ) => JSX.Element
}

export type AnimatePresenceProps<T> =
    | PresenceShowProps<T>
    | PresenceKeyedShowProps<T>
    | PresenceForProps<T>
    | PresenceKeyedForProps<T>

/** The key of the one child of `when`. */
const ONE = 'when'

const sameContext = (
    a: PresenceContextValue,
    b: PresenceContextValue
): boolean =>
    a.token === b.token &&
    a.present === b.present &&
    a.willEnter === b.willEnter &&
    a.popLayout === b.popLayout &&
    Object.is(a.custom, b.custom)

/**
 * Children that leave stay, as they were and alive, until they have left.
 *
 * ```tsx
 * <AnimatePresence when={isOpen()}><Card /></AnimatePresence>
 * <AnimatePresence each={items()}>{(item) => <Row item={item} />}</AnimatePresence>
 * ```
 *
 * It has no element of its own. In React it keeps the children it was given;
 * here a child ends with whoever makes it, so it makes them, as `<Show>` and
 * `<For>` do: `<AnimatePresence><Show>` would find them gone already.
 */
export function AnimatePresence<T>(props: PresenceShowProps<T>): JSX.Element
export function AnimatePresence<T>(
    props: PresenceKeyedShowProps<T>
): JSX.Element
export function AnimatePresence<T>(props: PresenceForProps<T>): JSX.Element
export function AnimatePresence<T>(props: PresenceKeyedForProps<T>): JSX.Element
export function AnimatePresence<T>(
    props: AnimatePresenceProps<T>
): JSX.Element {
    const layout = useContext(LayoutContext)
    const [left, leave] = createSignal(undefined, {
        equals: false,
        ownedWrite: true,
    })
    /** The items, and where each is, or was as it left. */
    const items = new Map<PresenceKey, T>()
    const places = new Map<PresenceKey, number>()
    /** Those the page shows: a change that waits for data is worked out from them again. */
    let current: readonly PresenceEntry<T>[] = []
    const list = new PresenceList<T>(
        (next) => {
            current = next
            leave(undefined)
        },
        (key, shown) => {
            const item = items.get(key) as T
            items.delete(key)
            places.delete(key)
            if (shown) untrack(() => props.onExitComplete)?.(item)
        }
    )

    const pairs = createMemo((): PresencePairs<T> => {
        if ('when' in props) {
            const { when } = props
            return when ? [[props.keyed ? (when as never) : ONE, when]] : []
        }
        const { keyed } = props
        const keyOf = typeof keyed === 'function' ? keyed : null
        return (props.each || []).map((item) => [
            keyOf ? keyOf(item) : (item as never),
            item,
        ])
    })
    const rendered = createMemo(() => {
        left()
        const now = pairs()
        now.forEach(([key, item], i) => {
            items.set(key, item)
            places.set(key, i)
        })
        const { mode, initial } = props
        // as React does: a render that changed the entries is rendered again
        let entries = current
        for (let i = 0; ; i++) {
            const next = list.render(entries, now, mode, initial)
            if (next.entries !== entries && i < 9) {
                entries = next.entries
                continue
            }
            return next
        }
    })

    follow(
        () => {
            const now = rendered()
            // the before-boxes of the scopes its children live in (§4.1)
            const touched = existingScopes(layout?.() ?? null, list.documents)
            const touch = () => {
                for (const scope of touched) scope.touch()
            }
            touch()
            beforeNext(touch)
            return { now, touched }
        },
        ({ now: { entries, waiting }, touched }) => {
            for (const scope of touched) scope.commit(true)
            current = entries
            list.entries = entries
            list.commit(entries)
            list.shown()
            if (!waiting) list.settled(entries)
        }
    )

    const child = (entry: Accessor<PresenceEntry<T>>): JSX.Element => {
        const item = (): T => entry().item
        const context = createMemo(
            () => {
                const now = entry()
                return list.contextOf(
                    now,
                    rendered().enters.get(now.key) ?? true,
                    props.mode === 'popLayout',
                    props.custom
                )
            },
            { equals: sameContext }
        )
        return createComponent(PresenceContext, {
            value: context,
            get children() {
                return untrack(() => {
                    const { children } = props
                    // as `<Show>` tells a function from an element that changes
                    if (typeof children !== 'function' || children.length === 0)
                        return children as JSX.Element
                    if ('when' in props)
                        return (
                            children as (item: T | Accessor<T>) => JSX.Element
                        )(props.keyed ? item() : item)
                    const { key } = entry()
                    const index = (): number => {
                        rendered()
                        return places.get(key) ?? 0
                    }
                    return typeof props.keyed === 'function'
                        ? (children as PresenceKeyedForProps<T>['children'])(
                              item,
                              index
                          )
                        : (children as PresenceForProps<T>['children'])(
                              item(),
                              index
                          )
                })
            },
        })
    }
    return createComponent(For, {
        get each() {
            return rendered().visible
        },
        keyed: (entry: PresenceEntry<T>) => entry.key,
        children: child,
    } as never)
}
