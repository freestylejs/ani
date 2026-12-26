import {
    type ComponentLink,
    type Initial,
    Link,
    ListLink,
    type Shown,
    type ValuesOf,
} from '@freestylejs/ani-core/adapter'
import { list, value } from '@freestylejs/ani-core/ani'
import type {
    AniList,
    AniValue,
    EachMotion,
    Goal,
    Options,
} from '@freestylejs/ani-core/next'
import type { CSSProperties } from 'react'
import type { ElementRef } from '../ani/bind_ref'
import {
    useIsoInsertionEffect,
    useIsoLayoutEffect,
    useOwned,
} from '../ani/owned'

/** What an element is given: `<div {...card.part('dim')} />`. */
export interface AniElement {
    /** Shows the value on the element. */
    readonly ref: ElementRef
    /** How it starts, before the first frame and on the server. */
    readonly style: CSSProperties
}

export interface UseAniOptions<G, P extends string = never>
    extends Options<G>,
        Shown<G, P> {
    /** Where it goes: moves whenever this says something else than before. */
    readonly to?: Goal<G> | undefined
}

export interface UseAniListOptions<G, P extends string = never>
    extends Options<G>,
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
export interface AniItems<P extends string = never> {
    ref(index: number): ElementRef
    style(index: number): CSSProperties
    /** One of the elements of an item, by its name in `parts`. */
    part(name: P, index: number): AniElement
}

/** A value and what its elements are given: one object as long as the value lives. */
interface Made<T> {
    readonly link: ComponentLink
    readonly bound: T
    dispose(): void
}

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

function useLinked<T>(make: () => Made<T>, said: object, initial: unknown): T {
    const { value: made, slot } = useOwned(make)
    const { link } = made
    link.renders(said, initial)
    // before the elements of the commit have their refs, and after
    useIsoInsertionEffect(() => link.commits(said))
    // after the elements of the commit have their refs
    useIsoLayoutEffect(() => {
        if (!slot.disposed) link.say(said)
    })
    return made.bound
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
export function useAni<const I extends Initial, P extends string = never>(
    initial: I,
    options: UseAniOptions<ValuesOf<I>, P> = {}
): AniValue<ValuesOf<I>> & AniElement & { part(name: P): AniElement } {
    return useLinked(
        () => {
            const made = value(initial, options as Options<ValuesOf<I>>)
            const link = new Link(made, options)
            let parts: Map<string, AniElement> | null = null
            const bound = Object.assign(made, elementOf(link), {
                part(name: string) {
                    parts ??= new Map()
                    let part = parts.get(name)
                    if (part === undefined) {
                        part = elementOf(link, 0, name)
                        parts.set(name, part)
                    }
                    return part
                },
            })
            return { link, bound, dispose: () => link.dispose() }
        },
        options,
        initial
    ) as unknown as ReturnType<typeof useAni<I, P>>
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
export function useAniList<const I extends Initial, P extends string = never>(
    initial: I | ((index: number) => I),
    options: UseAniListOptions<ValuesOf<I>, P> = {}
): AniList<ValuesOf<I>> & AniItems<P> {
    return useLinked(
        () => {
            const made = list(initial, options as Options<ValuesOf<I>>)
            const link = new ListLink(made, options)
            const parts = new Map<string, (index: number) => AniElement>()
            const bound = Object.assign(made, {
                ref: perIndex((index) => refOf(link, index)),
                style: (index: number) => link.style(index),
                part(name: string, index: number) {
                    let part = parts.get(name)
                    if (part === undefined) {
                        part = perIndex((i) => elementOf(link, i, name))
                        parts.set(name, part)
                    }
                    return part(index)
                },
            })
            return { link, bound, dispose: () => link.dispose() }
        },
        options,
        initial
    ) as unknown as AniList<ValuesOf<I>> & AniItems<P>
}
