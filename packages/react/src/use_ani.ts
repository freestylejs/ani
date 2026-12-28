import type {
    EachMotion,
    Engine,
    Goal,
    Options,
    Style,
} from '@freestylejs/ani-core'
import {
    type ComponentLink,
    type Draws,
    type Initial,
    Link,
    ListLink,
    type ListOn,
    type Shown,
    type Shows,
    type ValueOn,
    type ValuesOf,
} from '@freestylejs/ani-core/adapter'
import { list, value } from '@freestylejs/ani-core/ani'
import type { CSSProperties } from 'react'
import { useIsoInsertionEffect, useIsoLayoutEffect, useOwned } from './owned'

type ElementRef = (element: HTMLElement | null) => void

/** What an element is given: `<div {...card.part('dim')} />`. */
export interface AniElement {
    /** Shows the value on the element. */
    readonly ref: ElementRef
    /** How it starts, before the first frame and on the server. */
    readonly style: CSSProperties
}

export interface UseAniOptions<
    G,
    P extends string = never,
    E extends Engine | undefined = Engine | undefined,
> extends Options<G, E>,
        Shown<G, P> {
    /** Where it goes: moves whenever this says something else than before. */
    readonly to?: Goal<G> | undefined
}

export interface UseAniListOptions<
    G,
    P extends string = never,
    E extends Engine | undefined = Engine | undefined,
> extends Options<G, E>,
        Shown<G, P> {
    /** Where its items go: they move whenever this says something else than before. */
    readonly to?:
        | Goal<G>
        | EachMotion<G>
        | ((index: number, count: number) => Goal<G>)
        | undefined
    /** How many items. Without it, as many as elements have a `ref`. */
    readonly count?: number | undefined
}

/** What the elements of a list are given, by the index of their item. */
export interface AniItems {
    ref(index: number): ElementRef
    style(index: number): CSSProperties
}
/** What several elements of an item are given. */
export interface AniParts<P extends string> {
    /** One of the elements of an item, by its name in `parts`. */
    part(name: P, index: number): AniElement
}

/** What a value is given for its elements. */
type Given<T> = { -readonly [K in keyof T]: T[K] }

/** Shows an item on the element it is given, until it is given another or none. */
function refOf(link: ComponentLink, index?: number, name?: string): ElementRef {
    let leave: (() => void) | null = null
    return (element) => {
        leave?.()
        leave = element && link.attach(element, index, name)
    }
}

const elementOf = (
    link: ComponentLink,
    index?: number,
    name?: string
): AniElement => ({
    ref: refOf(link, index, name),
    style: link.style(index, name) as CSSProperties,
})

/** What `make` gives for each index, made once: React compares refs by identity. */
function perIndex<T>(make: (index: number) => T): (index: number) => T {
    const made: T[] = []
    return (index) => (made[index] ??= make(index))
}

/** What an effect of a render has to say something new of. */
interface SaidOfAny extends Shown<unknown, string> {
    readonly to?: unknown
    readonly transition?: unknown
}

/** `each`: every render has something to say, since elements came or went. */
function useLinked(
    make: () => ComponentLink,
    said: object,
    initial: unknown,
    each: boolean
): object {
    const slot = useOwned(make)
    const link = slot.value
    const { to, transition, render, parts }: SaidOfAny = said
    link.renders(said, initial)
    // before the elements of the commit have their refs, and after
    useIsoInsertionEffect(() => link.commits(said), [link, render, parts])
    // after the elements of the commit have their refs
    useIsoLayoutEffect(
        () => {
            if (!slot.disposed) link.say(said)
        },
        // the functions of a goal may answer something else each time
        each
            ? undefined
            : [slot, to, transition, render, parts, link.asks && said]
    )
    return link.core
}

/**
 * A value of this component: `ani.value`, made once and disposed with it.
 *
 * ```tsx
 * const card = useAni(closed, { to: isOpen ? open : closed, transition: soft })
 * return <div ref={card.ref} style={card.style} />
 * ```
 *
 * It moves without rendering. `to`, `transition`, `render` and `parts` follow
 * the component; the other options and `initial` are read once. `ref` is one
 * element's: several that show the value are its `parts`.
 */
export function useAni<
    const I extends Initial,
    P extends string = never,
    E extends Engine | undefined = undefined,
    R extends Style = never,
    S extends { readonly [K in P]?: Style } = { readonly [K in P]?: Style },
>(
    initial: I,
    options: UseAniOptions<ValuesOf<I>, P, E> & Draws<ValuesOf<I>, R, S> = {}
): ValueOn<E, ValuesOf<I>> &
    Shows<ValuesOf<I>, R, AniElement> & { part(name: P): AniElement } {
    return useLinked(
        () => {
            const made = value(initial, options as Options<ValuesOf<I>>)
            const link = new Link(made, options)
            let parts: Map<string, AniElement> | null = null
            const bound = made as object as Given<
                AniElement & { part(name: string): AniElement }
            >
            // one by one: an engine makes the object faster than by a copy
            bound.ref = refOf(link)
            bound.style = link.style() as CSSProperties
            bound.part = (name) => {
                parts ??= new Map()
                let part = parts.get(name)
                if (part === undefined) {
                    part = elementOf(link, 0, name)
                    parts.set(name, part)
                }
                return part
            }
            return link
        },
        options,
        initial,
        false
    ) as unknown as ReturnType<typeof useAni<I, P, E, R, S>>
}

/**
 * A list of this component: `ani.list`, made once and disposed with it.
 *
 * ```tsx
 * const rows = useAniList(hidden, { to: ani.stagger(shown, 0.03) })
 * return items.map((item, i) => <li key={item.id} ref={rows.ref(i)} style={rows.style(i)} />)
 * ```
 *
 * It has an item for each element; one that comes later goes where the others
 * went. `initial` may be a function of the index: each item is asked for once.
 */
export function useAniList<
    const I extends Initial,
    P extends string = never,
    E extends Engine | undefined = undefined,
    R extends Style = never,
    S extends { readonly [K in P]?: Style } = { readonly [K in P]?: Style },
>(
    initial: I | ((index: number) => I),
    options: UseAniListOptions<ValuesOf<I>, P, E> &
        Draws<ValuesOf<I>, R, S> = {}
): ListOn<E, ValuesOf<I>> & Shows<ValuesOf<I>, R, AniItems> & AniParts<P> {
    return useLinked(
        () => {
            const made = list(initial, options as Options<ValuesOf<I>>)
            const link = new ListLink(made, options)
            const parts = new Map<string, (index: number) => AniElement>()
            const bound = made as object as Given<AniItems & AniParts<string>>
            bound.ref = perIndex((index) => refOf(link, index))
            bound.style = (index) => link.style(index) as CSSProperties
            bound.part = (name, index) => {
                let part = parts.get(name)
                if (part === undefined) {
                    part = perIndex((i) => elementOf(link, i, name))
                    parts.set(name, part)
                }
                return part(index)
            }
            return link
        },
        options,
        initial,
        true
    ) as unknown as ReturnType<typeof useAniList<I, P, E, R, S>>
}
