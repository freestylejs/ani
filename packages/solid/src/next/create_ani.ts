import {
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
import {
    type Accessor,
    createEffect,
    createRenderEffect,
    createSignal,
    type JSX,
    on,
    onCleanup,
    untrack,
} from 'solid-js'
import { toCssNames } from '../ani/bind_element'

/** What an element is given: `<div {...card.part('dim')} />`. */
export interface AniElement {
    /** Shows the value on the element. */
    readonly ref: (element: HTMLElement) => void
    /** How it looks as the element is made, on the server too. */
    readonly style: JSX.CSSProperties
}

export interface CreateAniOptions<G, P extends string = never>
    extends Options<G>,
        Shown<G, P> {
    /** Where it goes, as an accessor: moves whenever that says something else than before. */
    readonly to?: Accessor<Goal<G> | undefined> | Goal<G> | undefined
}

export interface CreateAniListOptions<G, P extends string = never>
    extends Options<G>,
        Shown<G, P> {
    /** Where its items go, as an accessor: they move whenever that says something else than before. */
    readonly to?:
        | Accessor<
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

/** The index of an item: `i` of `<For>` as it is, since a row may move. */
type Index = number | Accessor<number>

/** What the elements of a list are given, by the index of their item. */
export interface AniItems<P extends string = never> {
    ref(index: Index): (element: HTMLElement) => void
    style(index: Index): JSX.CSSProperties
    /** One of the elements of an item, by its name in `parts`. */
    part(name: P, index: Index): AniElement
}

/** Follows the component: `to`, and whatever its functions read. */
function follow(
    link: ComponentLink,
    { to, render, parts }: { to?: unknown } & Shown<any, any>
): void {
    const [counted, count] = createSignal(undefined, { equals: false })
    link.again = count
    // once the elements are there; never on a server
    createEffect(() => {
        counted()
        const asked = link.ask(typeof to === 'function' ? to() : to)
        untrack(() => link.go(asked))
    })
    if (render !== undefined || parts !== undefined) {
        const [moved, move] = createSignal(undefined, { equals: false })
        const changed = watchLooks(link, move)
        createEffect(
            on(
                () => {
                    moved()
                    return changed()
                },
                (now, before = now) => {
                    if (now !== before) link.redraw()
                }
            )
        )
    }
    onCleanup(() => link.dispose())
}

const now = (index: Index): number =>
    typeof index === 'function' ? untrack(index) : index

function elementOf(
    link: ComponentLink,
    index: Index,
    name?: string
): AniElement {
    const attach = (element: HTMLElement, at: number): void => {
        onCleanup(untrack(() => link.attach(element, at, name)))
    }
    return {
        ref(element) {
            if (typeof index === 'function')
                createRenderEffect(() => attach(element, index()))
            else attach(element, index)
        },
        // an element made again starts from where the value is by then
        get style() {
            return untrack(() => toCssNames(styleNow(link, now(index), name)))
        },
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
 * ```tsx
 * const card = createAni(closed, { to: () => (isOpen() ? open : closed) })
 * return <div ref={card.ref} style={card.style} />
 * ```
 *
 * It moves without rendering.
 */
export function createAni<const I extends Initial, P extends string = never>(
    initial: I,
    options: CreateAniOptions<ValuesOf<I>, P> = {}
): AniValue<ValuesOf<I>> & AniElement & { part(name: P): AniElement } {
    const made = value(initial, options as Options<ValuesOf<I>>)
    const link = new Link(made, options, true)
    follow(link, options)
    const own = elementOf(link, 0)
    styled(made, () => own.style)
    const bound = made as object as Given
    bound.ref = own.ref
    bound.part = (name) => elementOf(link, 0, name)
    return made as unknown as ReturnType<typeof createAni<I, P>>
}

/**
 * A list of this component: `ani.list`, disposed with it.
 *
 * ```tsx
 * const rows = createAniList(hidden, { to: () => ani.stagger(shown, 0.03) })
 * return <For each={items()}>{(item, i) => <li ref={rows.ref(i)} style={rows.style(i)} />}</For>
 * ```
 *
 * It has an item for each element; one that comes later goes where the others
 * went. `initial` may be a function of the index.
 */
export function createAniList<
    const I extends Initial,
    P extends string = never,
>(
    initial: I | ((index: number) => I),
    options: CreateAniListOptions<ValuesOf<I>, P> = {}
): AniList<ValuesOf<I>> & AniItems<P> {
    const made = list(initial, options as Options<ValuesOf<I>>)
    const link = new ListLink(made, options, true)
    follow(link, options)
    return Object.assign(made, {
        ref: (index: Index) => elementOf(link, index).ref,
        style: (index: Index) => elementOf(link, index).style,
        part: (name: string, index: Index) => elementOf(link, index, name),
    }) as unknown as AniList<ValuesOf<I>> & AniItems<P>
}
