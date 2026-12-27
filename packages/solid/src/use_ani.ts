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
    $PROXY,
    type Accessor,
    createEffect,
    createRenderEffect,
    createSignal,
    getOwner,
    NotReadyError,
    type Owner,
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

const ignore = (): void => undefined

/**
 * Whether `goal` is there to stay as it is: no store, which changes in place,
 * and nothing that may answer one. It need not be copied, nor compared with
 * itself.
 */
function stays(goal: unknown): boolean {
    if (typeof goal !== 'object' || goal === null) return goal === undefined
    if (Object.getPrototypeOf(goal) !== Object.prototype || $PROXY in goal)
        return false
    for (const key in goal)
        if (typeof (goal as Record<string, unknown>)[key] === 'object')
            return false
    return true
}

/** Something to say of a change that no signal says. */
const pulse = () => createSignal(undefined, { equals: false, ownedWrite: true })

/**
 * Makes what `make` does of the options, and says what they say, now and
 * whenever they say something else. The options are asked for once a change.
 *
 * `each`: functions may be asked for each item. What they read is watched as
 * it changes, but an item is asked for only once the page has changed: by
 * then the elements that come are there, and those that go are not. Whoever
 * gives a list an element, or takes one, calls `moved`.
 */
function useLinked<O extends object>(
    options: Said<O>,
    make: (now: O) => ComponentLink,
    each: boolean
): { readonly link: ComponentLink; readonly moved: () => void } {
    let link: ComponentLink | null = null
    /** Asks once more, where that is of any use. */
    let again = each ? pulse() : null
    let looks: ReturnType<typeof watchLooks> | null = null
    let drawn = 0
    /** The page is as the items are. */
    let ready = !each
    let failed = false
    createEffect(
        () => {
            again?.[0]()
            const now = read(options)
            const own = (link ??= untrack(() => make(now)))
            const { to, transition, render, parts, count }: SaidOfAny = now
            const said = { to, transition, render, parts, count }
            if (!ready) return { said, goes: null, look: drawn }
            own.live = !stays(to)
            let goes: Asked
            try {
                goes = each ? askItems(own, said) : own.ask(to)
                failed = false
            } catch (error) {
                // the page changed again before it was asked for: once more after that
                if (!each || failed || error instanceof NotReadyError)
                    throw error
                failed = true
                return { said, goes: null, look: drawn }
            }
            if (
                looks === null &&
                (render !== undefined || parts !== undefined)
            ) {
                if (again === null) {
                    again = pulse()
                    again[0]()
                }
                const [, ask] = again
                looks = watchLooks(own, () => ask(undefined))
            }
            return { said, goes, look: looks?.(said) ?? drawn }
        },
        ({ said, goes, look }) =>
            // the engine calls what the component gave it, and watches nothing
            untrack(() => {
                ready = !each || goes === null
                if (goes === null) {
                    again![1](undefined)
                    return
                }
                link!.say(said, goes)
                if (look === drawn) return
                drawn = look
                link!.redraw()
            })
    )
    // what the options throw, or wait for, is the component's to throw
    const made = (link ??= untrack(() => make(read(options))))
    onCleanup(() => made.dispose())
    if (!each) return { link: made, moved: ignore }

    const [, ask] = again!
    made.again = () => ask(undefined)
    const [came, come] = pulse()
    createEffect(
        came,
        () => {
            if (!behind(made)) return
            ready = true
            ask(undefined)
        },
        { defer: true }
    )
    return { link: made, moved: () => come(undefined) }
}

/**
 * Shows an item on the element it is given, until what made the element ends.
 * `home` is the component's: its value lets go of every element as it ends.
 */
function refOf(
    link: ComponentLink,
    home: Owner | null,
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
    if (owner !== null) {
        if (owner !== home) onCleanup(left)
        // a row that moves shows another item
        if (typeof index === 'function') createRenderEffect(index, show)
    }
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
    home: Owner | null,
    index: ItemIndex,
    name: string,
    moved?: () => void
): AniElement => ({
    ref: refOf(link, home, index, name, moved),
    get style() {
        return styleOf(link, index, name)
    },
})

const LINK = /*@__PURE__*/ Symbol()
interface Linked {
    [LINK]: ComponentLink
}
/** One getter for every value: with one each, no two would be alike to the engine that runs them. */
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
    const { link } = useLinked(
        options,
        (now) =>
            new Link(value(initial, now as Options<ValuesOf<I>>), now, true),
        false
    )
    const home = getOwner()
    const made = link.core as Linked & {
        ref: ElementRef
        part(name: string): AniElement
    }
    // one by one: an engine makes the object faster than by a copy
    made[LINK] = link
    made.ref = refOf(link, home, 0)
    Object.defineProperty(made, 'style', STYLE)
    made.part = (name) => elementOf(link, home, 0, name)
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
    const { link, moved } = useLinked(
        options,
        (now) =>
            new ListLink(list(initial, now as Options<ValuesOf<I>>), now, true),
        true
    )
    const home = getOwner()
    const made = link.core as {
        -readonly [K in keyof AniItems<string>]: AniItems<string>[K]
    }
    made.ref = (index) => refOf(link, home, index, undefined, moved)
    made.style = (index) => styleOf(link, index)
    made.part = (name, index) => elementOf(link, home, index, name, moved)
    return made as unknown as AniList<ValuesOf<I>> & AniItems<P>
}
