import {
    type Asked,
    askItems,
    behind,
    type ComponentLink,
    type Initial,
    Link,
    ListLink,
    type Shown,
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
import type { JSX } from '@solidjs/web'
import {
    type Accessor,
    createEffect,
    createRenderEffect,
    createSignal,
    getOwner,
    NotReadyError,
    onCleanup,
    untrack,
} from 'solid-js'
import { toCssNames } from './css'
import { read, type Said, whenGone } from './reading'

/** Shows a value on the element it is given. */
export type ElementRef = (element: HTMLElement) => void

/** What an element is given: `<div {...card.part('dim')} />`. */
export interface AniElement {
    /** Shows the value on the element. */
    readonly ref: ElementRef
    /** How it looks as the element is made, on the server too. */
    readonly style: JSX.CSSProperties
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

/** The index of an item: `i` of `<For>` as it is, since a row may move. */
export type ItemIndex = number | Accessor<number>

/** What the elements of a list are given, by the index of their item. */
export interface AniItems<P extends string = never> {
    ref(index: ItemIndex): ElementRef
    style(index: ItemIndex): JSX.CSSProperties
    /** One of the elements of an item, by its name in `parts`. */
    part(name: P, index: ItemIndex): AniElement
}

/** What a component says of a value each time what it reads has changed. */
interface SaidOfAny extends Shown<unknown, string> {
    readonly to?: unknown
    readonly transition?: unknown
    readonly count?: number | undefined
}

/**
 * Says what the options say, now and whenever they say something else.
 *
 * `each`: functions may be asked for each item. What they read is watched as
 * it changes, but an item is asked for only once the page has changed: by
 * then the elements that come are there, and those that go are not. Whoever
 * gives a list an element, or takes one, calls what comes back.
 */
function follow(
    link: ComponentLink,
    options: Said<object>,
    each: boolean
): () => void {
    const [asked, ask] = createSignal(undefined, {
        equals: false,
        ownedWrite: true,
    })
    link.again = () => ask(undefined)
    let looks: ReturnType<typeof watchLooks> | null = null
    let drawn = 0
    /** The page is as the items are. */
    let ready = !each
    let failed = false
    createEffect(
        () => {
            asked()
            const { to, transition, render, parts, count }: SaidOfAny =
                read(options)
            const said = { to, transition, render, parts, count }
            if (!ready) return { said, goes: null, look: drawn }
            let goes: Asked
            try {
                goes = each ? askItems(link, said) : link.ask(to)
                failed = false
            } catch (error) {
                // the page changed again before it was asked for: once more after that
                if (!each || failed || error instanceof NotReadyError)
                    throw error
                failed = true
                return { said, goes: null, look: drawn }
            }
            if (render !== undefined || parts !== undefined)
                looks ??= watchLooks(link, link.again)
            return { said, goes, look: looks?.(said) ?? drawn }
        },
        ({ said, goes, look }) =>
            // the engine calls what the component gave it, and watches nothing
            untrack(() => {
                ready = !each || goes === null
                if (goes === null) {
                    ask(undefined)
                    return
                }
                link.say(said, goes)
                if (look === drawn) return
                drawn = look
                link.redraw()
            })
    )
    onCleanup(() => link.dispose())
    if (!each) return ignore
    const [came, come] = createSignal(undefined, {
        equals: false,
        ownedWrite: true,
    })
    createEffect(
        came,
        () => {
            if (!behind(link)) return
            ready = true
            ask(undefined)
        },
        { defer: true }
    )
    return () => come(undefined)
}

const ignore = (): void => undefined

/**
 * Shows an item on the element it is given, until what made the element ends.
 * Compiled JSX reads a `ref` where the element is made, so that is who asks.
 */
function refOf(
    link: ComponentLink,
    index: ItemIndex,
    name?: string,
    moved = ignore
): ElementRef {
    const owner = getOwner()
    let shown: HTMLElement | null = null
    let leave: (() => void) | null = null
    const show = (at: number): void => {
        if (shown === null) return
        leave?.()
        leave = link.attach(shown, at, name)
        moved()
    }
    const left = (): void => {
        if (leave === null) return
        leave()
        leave = null
        moved()
    }
    if (owner !== null) onCleanup(left)
    // a row that moves shows another item
    if (typeof index === 'function' && owner !== null)
        createRenderEffect(index, show)
    return (element) => {
        shown = element
        show(typeof index === 'function' ? untrack(index) : index)
        const maker = getOwner()
        // a `ref` that was read elsewhere, and is given an element here
        if (maker !== null && maker !== owner)
            queueMicrotask(() =>
                whenGone(maker, () => {
                    if (shown === element) left()
                })
            )
    }
}

/** An element made again starts from where the value is by then. */
const styleOf = (
    link: ComponentLink,
    index: ItemIndex,
    name?: string
): JSX.CSSProperties =>
    untrack(() =>
        toCssNames(
            styleNow(link, typeof index === 'function' ? index() : index, name)
        )
    )

const elementOf = (
    link: ComponentLink,
    index: ItemIndex,
    name: string,
    moved?: () => void
): AniElement => ({
    ref: refOf(link, index, name, moved),
    get style() {
        return styleOf(link, index, name)
    },
})

const LINK = /*@__PURE__*/ Symbol()
interface Linked {
    [LINK]: ComponentLink
}
/** One getter for every value: with one each, no two would be alike to the engine that runs them. */
const REF = {
    get(this: Linked): ElementRef {
        return refOf(this[LINK], 0)
    },
}
const STYLE = {
    get(this: Linked): JSX.CSSProperties {
        return styleOf(this[LINK], 0)
    },
}

/**
 * A value of this component: `ani.value`, made once and disposed with it.
 *
 * ```tsx
 * const card = useAni(closed, () => ({ to: isOpen() ? open : closed, transition: soft }))
 * return <div ref={card.ref} style={card.style} />
 * ```
 *
 * It moves without rendering. `to`, `transition`, `render` and `parts` follow
 * what they read; the other options and `initial` are read once. `ref` is one
 * element's: several that show the value are its `parts`.
 */
export function useAni<const I extends Initial, P extends string = never>(
    initial: I,
    options: Said<UseAniOptions<ValuesOf<I>, P>> = {}
): AniValue<ValuesOf<I>> & AniElement & { part(name: P): AniElement } {
    const said = untrack(() => read(options))
    const made = value(initial, said as Options<ValuesOf<I>>)
    const link = new Link(made, said, true)
    follow(link, options, false)
    const bound = made as object as Linked & {
        part(name: string): AniElement
    }
    // one by one: an engine makes the object faster than by a copy
    bound[LINK] = link
    Object.defineProperty(made, 'ref', REF)
    Object.defineProperty(made, 'style', STYLE)
    bound.part = (name) => elementOf(link, 0, name)
    return made as unknown as ReturnType<typeof useAni<I, P>>
}

/**
 * A list of this component: `ani.list`, made once and disposed with it.
 *
 * ```tsx
 * const rows = useAniList(hidden, { to: ani.stagger(shown, 0.03) })
 * return <For each={items()}>{(item, i) => <li ref={rows.ref(i)} style={rows.style(i)} />}</For>
 * ```
 *
 * It has an item for each element; one that comes later goes where the others
 * went. `initial` may be a function of the index: each item is asked for once.
 */
export function useAniList<const I extends Initial, P extends string = never>(
    initial: I | ((index: number) => I),
    options: Said<UseAniListOptions<ValuesOf<I>, P>> = {}
): AniList<ValuesOf<I>> & AniItems<P> {
    const said = untrack(() => read(options))
    const made = list(initial, said as Options<ValuesOf<I>>)
    const link = new ListLink(made, said, true)
    const moved = follow(link, options, true)
    const bound = made as object as {
        -readonly [K in keyof AniItems<string>]: AniItems<string>[K]
    }
    bound.ref = (index) => refOf(link, index, undefined, moved)
    bound.style = (index) => styleOf(link, index)
    bound.part = (name, index) => elementOf(link, index, name, moved)
    return made as unknown as AniList<ValuesOf<I>> & AniItems<P>
}
