import {
    type Asked,
    type ComponentLink,
    type Initial,
    Link,
    ListLink,
    type Shown,
    styled,
    styleNow,
    type ValuesOf,
    watchLooks,
} from '@freestylejs/ani-core/adapter'
import { list, value } from '@freestylejs/ani-core/ani'
import type {
    AniList,
    AniValue,
    EachMotion,
    Goal,
    Options,
} from '@freestylejs/ani-core/next'
import { onDestroy, onMount, tick } from 'svelte'
import type { Action } from 'svelte/action'
import * as stores from 'svelte/store'
import { isReadable, toDeclarations } from '../ani/shared'

/** Something the component says: a getter that reads its state, or a store. A function is always a getter. */
export type Said<T> = (() => T) | stores.Readable<T>

/** What an element is given: `<div use:card.ref style={card.style} />`. */
export interface AniElement {
    /** Shows the value on the element. */
    readonly ref: Action<HTMLElement>
    /** How it looks as the component writes it, on the server too. */
    readonly style: string
}

/** What one of the elements of each item is given: `<b use:dot.ref={i} style={dot.style(i)} />`. */
export interface AniPart {
    readonly ref: Action<HTMLElement, number>
    style(index: number): string
}

export interface UseAniOptions<G, P extends string = never>
    extends Options<G>,
        Shown<G, P> {
    /** Where it goes: moves whenever this says something else than before. Svelte 4 takes a store. */
    readonly to?: Said<Goal<G> | undefined> | Goal<G> | undefined
}

export interface UseAniListOptions<G, P extends string = never>
    extends Options<G>,
        Shown<G, P> {
    /** Where its items go: they move whenever this says something else than before. Svelte 4 takes a store. */
    readonly to?:
        | Said<
              | Goal<G>
              | EachMotion<G>
              | ((index: number, count: number) => Goal<G>)
              | undefined
          >
        | Goal<G>
        | EachMotion<G>
        | undefined
    /** How many items. Without it, as many as elements have a `ref`. */
    readonly count?: number | undefined
}

/** What the elements of a list are given, by the index of their item. */
export interface AniItems<P extends string = never> extends AniPart {
    /** One of the elements of each item, by its name in `parts`. */
    part(name: P): AniPart
}

/**
 * A function that reads the component's state, as a store that also asks it
 * again when it is told to. Svelte 4 reads the state once.
 */
function storeOf<T>(read: () => T): {
    readonly said: stores.Readable<T>
    readonly again: () => void
} {
    const asked = stores.writable({})
    const again = () => asked.set({})
    const { toStore, fromStore } = stores as Partial<typeof stores>
    if (toStore === undefined || fromStore === undefined)
        return { said: stores.derived(asked, read), again }
    const turn = fromStore(asked)
    const said = toStore(() => {
        void turn.current
        return read()
    })
    return { said, again }
}

type Failed = { readonly error: unknown }

/**
 * What the component says, once its page is as it says: an effect may run
 * before the elements of what it reads are gone, and ask for one too many.
 */
function asksOf(
    link: ComponentLink,
    to: () => unknown,
    stops: (() => void)[]
): void {
    let failed = false
    const { said, again } = storeOf((): Asked | Failed => {
        try {
            return link.ask(to())
        } catch (error) {
            return { error }
        }
    })
    link.again = again
    stops.push(
        said.subscribe((now) => {
            if (!('error' in now)) {
                failed = false
                link.go(now)
            } else if (failed)
                queueMicrotask(() => {
                    throw now.error
                })
            else {
                failed = true
                void tick().then(again)
            }
        })
    )
}

/** Follows the component: `to`, and whatever its functions read. */
function follow(
    link: ComponentLink,
    { to, render, parts }: { to?: unknown } & Shown<any, any>
): void {
    // once the elements are there; never on a server
    onMount(() => {
        const stops: (() => void)[] = []
        if (typeof to === 'function') asksOf(link, to as () => unknown, stops)
        else {
            const goal = isReadable(to) ? to : stores.readable(to)
            stops.push(
                goal.subscribe((now) => {
                    const go = () => link.go(link.ask(now))
                    link.again = go
                    go()
                })
            )
        }
        if (render !== undefined || parts !== undefined) {
            let ask = (): void => undefined
            const changed = watchLooks(link, () => ask())
            const { said, again } = storeOf(changed)
            ask = again
            let before = 0
            stops.push(
                said.subscribe((now) => {
                    if (now !== before) link.redraw()
                    before = now
                })
            )
        }
        return () => {
            for (const stop of stops) stop()
        }
    })
    onDestroy(() => link.dispose())
}

const elementOf = (link: ComponentLink, name?: string): AniElement => ({
    ref: (node) => ({ destroy: link.attach(node, 0, name) }),
    // Svelte writes the whole attribute when any of it changes: it is what it is by then
    get style() {
        return toDeclarations(styleNow(link, 0, name))
    },
})

const partOf = (link: ComponentLink, name?: string): AniPart => ({
    ref(node, first) {
        let index = first
        let undo = link.attach(node, index, name)
        return {
            update(next) {
                if (next === index) return
                index = next
                undo()
                undo = link.attach(node, index, name)
            },
            destroy: () => undo(),
        }
    },
    style: (index) => toDeclarations(styleNow(link, index, name)),
})

function byName<T>(make: (name: string) => T): (name: string) => T {
    const made = new Map<string, T>()
    return (name) => {
        const known = made.get(name) ?? make(name)
        made.set(name, known)
        return known
    }
}

/** What a value is given, one by one: an engine makes the object faster than by a copy. */
interface Given {
    ref: AniElement['ref']
    part: (name: string) => AniElement
}

/**
 * A value of this component: `ani.value`, disposed with it.
 *
 * ```svelte
 * const card = useAni(closed, { to: () => (isOpen ? open : closed) })
 * <div use:card.ref style={card.style}></div>
 * ```
 *
 * It moves without rendering.
 */
export function useAni<const I extends Initial, P extends string = never>(
    initial: I,
    options: UseAniOptions<ValuesOf<I>, P> = {}
): AniValue<ValuesOf<I>> & AniElement & { part(name: P): AniElement } {
    const made = value(initial, options as Options<ValuesOf<I>>)
    const link = new Link(made, options, true)
    follow(link, options)
    const own = elementOf(link)
    styled(made, () => own.style)
    const bound = made as object as Given
    bound.ref = own.ref
    bound.part = byName((name) => elementOf(link, name))
    return made as unknown as ReturnType<typeof useAni<I, P>>
}

/**
 * A list of this component: `ani.list`, disposed with it.
 *
 * ```svelte
 * const rows = useAniList(hidden, { to: () => ani.stagger(shown, 0.03) })
 * {#each items as item, i (item.id)}<li use:rows.ref={i} style={rows.style(i)}></li>{/each}
 * ```
 *
 * It has an item for each element; one that comes later goes where the others
 * went. `initial` may be a function of the index.
 */
export function useAniList<const I extends Initial, P extends string = never>(
    initial: I | ((index: number) => I),
    options: UseAniListOptions<ValuesOf<I>, P> = {}
): AniList<ValuesOf<I>> & AniItems<P> {
    const made = list(initial, options as Options<ValuesOf<I>>)
    const link = new ListLink(made, options, true)
    follow(link, options)
    return Object.assign(made, partOf(link), {
        part: byName((name) => partOf(link, name)),
    }) as unknown as AniList<ValuesOf<I>> & AniItems<P>
}
