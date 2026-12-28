import type {
    EachMotion,
    Engine,
    Goal,
    Options,
    Style,
} from '@freestylejs/ani-core'
import {
    type Asked,
    askItems,
    behind,
    type ComponentLink,
    createAniError,
    type Draws,
    type Initial,
    Link,
    ListLink,
    type ListOn,
    type Shown,
    type Shows,
    styleNow,
    type ValueOn,
    type ValuesOf,
    watchLooks,
} from '@freestylejs/ani-core/adapter'
import { list, value } from '@freestylejs/ani-core/ani'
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
    onSettled,
    runWithOwner,
    untrack,
} from 'solid-js'
import { toCssNames } from './css'
import { DEV } from './env'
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

/** The index of an item: `i` of `<For>` as it is, since a row may move. */
export type ItemIndex = number | Accessor<number>

/** What the elements of a list are given, by the index of their item. */
export interface AniItems {
    ref(index: ItemIndex): ElementRef
    style(index: ItemIndex): JSX.CSSProperties
}
/** What several elements of an item are given. */
export interface AniParts<P extends string> {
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
    // many components go to one goal
    if (goal === stayed) return true
    if (Object.getPrototypeOf(goal) !== Object.prototype || $PROXY in goal)
        return false
    for (const key in goal) {
        const { get, value } = Object.getOwnPropertyDescriptor(goal, key) ?? {}
        // a getter may answer something else, and an array be a store's
        if (get !== undefined || typeof value === 'object') return false
    }
    stayed = goal
    return true
}
/** The last goal that stays. */
let stayed: object | null = null

/** The options that are read once, as the value is made. */
const ONCE = ['engine', 'clock', 'tolerance', 'reducedMotion'] as const

/** Only them, of options of which others wait for data. */
function onceOf<O extends object>(options: Said<O>): O {
    const given: Record<string, unknown> = {}
    for (const name of ONCE)
        given[name] = (options as Record<string, unknown>)[name]
    return given as O
}

/** The value was made while its options waited for data. */
function late(options: object): void {
    const name = ONCE.find((one) => one in options)
    if (name !== undefined)
        throw createAniError(
            TypeError,
            'ANI_INVALID_OPTIONS',
            DEV
                ? `\`${name}\` is read as the component is made, and these options waited for data then. Read the data in \`to\` alone: \`{ ${name}, get to() { return ... } }\`.`
                : ''
        )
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
    /** What the options threw before there was a value. */
    let thrown: unknown
    let early = false
    createEffect(
        () => {
            again?.[0]()
            let now: O
            try {
                now = read(options)
                link ??= untrack(() => make(now))
            } catch (error) {
                thrown = error
                throw error
            }
            const own = link
            if (early) {
                early = false
                late(now)
            }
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
                // items that go are drawn as this says, once more
                if (each) link!.commits(said)
                link!.say(said, goes)
                if (look === drawn) return
                drawn = look
                link!.redraw()
            })
    )
    if (link === null) {
        if (!(thrown instanceof NotReadyError)) throw thrown
        // they wait for data, and the component does not: they are said once it is there
        early = typeof options === 'function'
        link = untrack(() => make(early ? ({} as O) : onceOf(options)))
    }
    const made = link as ComponentLink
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
        // a `ref` that was read elsewhere, and is given an element here: it goes with what
        // made it, which can be watched only once the page has changed
        if (maker !== null && maker !== owner)
            runWithOwner(null, () =>
                onSettled(() =>
                    whenGone(maker, () => {
                        if (shown === element) left()
                    })
                )
            )
    }
}

const freshStyle = (
    link: ComponentLink,
    at: number,
    name?: string
): JSX.CSSProperties => untrack(() => toCssNames(styleNow(link, at, name)))

interface Styled {
    readonly link: ComponentLink
    readonly at: number
    readonly name: string | undefined
    readonly style: JSX.CSSProperties
    readonly next: Styled | undefined
}
const STYLED = /*@__PURE__*/ new WeakMap<Owner, Styled>()

/**
 * An element made again starts from where the value is by then. One that is
 * there is said the same each time: the engine writes it, and a change that
 * waited for data would write where the value was.
 */
function styleOf(
    link: ComponentLink,
    index: ItemIndex,
    name?: string
): JSX.CSSProperties {
    const at = typeof index === 'function' ? untrack(index) : index
    const reader = getOwner()
    const known = reader === null ? undefined : STYLED.get(reader)
    for (let one = known; one !== undefined; one = one.next)
        if (one.link === link && one.at === at && one.name === name)
            return one.style
    const style = freshStyle(link, at, name)
    if (reader !== null)
        STYLED.set(reader, { link, at, name, style, next: known })
    return style
}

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
const READER = /*@__PURE__*/ Symbol()
const SEEN = /*@__PURE__*/ Symbol()
interface Linked {
    [LINK]: ComponentLink
    /** Who read the style last, and what it was given: a value has one element of its own. */
    [READER]: Owner | null
    [SEEN]: JSX.CSSProperties
}
/** One getter for every value: with one each, no two would be alike to the engine that runs them. */
const STYLE = {
    get(this: Linked): JSX.CSSProperties {
        const reader = getOwner()
        if (reader === null || reader !== this[READER]) {
            this[SEEN] = freshStyle(this[LINK], 0)
            this[READER] = reader
        }
        return this[SEEN]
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
export function useAni<
    const I extends Initial,
    P extends string = never,
    E extends Engine | undefined = undefined,
    R extends Style = never,
    S extends { readonly [K in P]?: Style } = { readonly [K in P]?: Style },
>(
    initial: I,
    options: Said<
        UseAniOptions<ValuesOf<I>, P, E> & Draws<ValuesOf<I>, R, S>
    > = {}
): ValueOn<E, ValuesOf<I>> &
    Shows<ValuesOf<I>, R, AniElement> & { part(name: P): AniElement } {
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
    made[READER] = null
    made.ref = refOf(link, home, 0)
    Object.defineProperty(made, 'style', STYLE)
    made.part = (name) => elementOf(link, home, 0, name)
    return made as unknown as ReturnType<typeof useAni<I, P, E, R, S>>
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
export function useAniList<
    const I extends Initial,
    P extends string = never,
    E extends Engine | undefined = undefined,
    R extends Style = never,
    S extends { readonly [K in P]?: Style } = { readonly [K in P]?: Style },
>(
    initial: I | ((index: number) => I),
    options: Said<
        UseAniListOptions<ValuesOf<I>, P, E> & Draws<ValuesOf<I>, R, S>
    > = {}
): ListOn<E, ValuesOf<I>> & Shows<ValuesOf<I>, R, AniItems> & AniParts<P> {
    const { link, moved } = useLinked(
        options,
        (now) =>
            new ListLink(list(initial, now as Options<ValuesOf<I>>), now, true),
        true
    )
    const home = getOwner()
    const made = link.core as {
        -readonly [K in keyof (AniItems & AniParts<string>)]: (AniItems &
            AniParts<string>)[K]
    }
    made.ref = (index) => refOf(link, home, index, undefined, moved)
    made.style = (index) => styleOf(link, index)
    made.part = (name, index) => elementOf(link, home, index, name, moved)
    return made as unknown as ReturnType<typeof useAniList<I, P, E, R, S>>
}
