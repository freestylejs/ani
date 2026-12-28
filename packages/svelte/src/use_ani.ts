import type {
    EachMotion,
    Engine,
    Goal,
    Options,
    Style,
    Transition,
} from '@freestylejs/ani-core'
import {
    type Asked,
    askItems,
    type ComponentLink,
    type Draws,
    type Initial,
    Link,
    ListLink,
    type ListOn,
    type Shown,
    type Shows,
    styled,
    styleNow,
    type ValueOn,
    type ValuesOf,
    watchLooks,
} from '@freestylejs/ani-core/adapter'
import { list, value } from '@freestylejs/ani-core/ani'
import { onDestroy, onMount, tick } from 'svelte'
import type { Action } from 'svelte/action'
import * as stores from 'svelte/store'
import { isReadable, toDeclarations } from './shared'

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

interface Following {
    /** How it moves where a motion does not say, as a getter or a store too: what moves next goes by what it says then. */
    readonly transition?: Said<Transition | undefined> | Transition | undefined
}
export interface UseAniOptions<
    G,
    P extends string = never,
    E extends Engine | undefined = Engine | undefined,
> extends Omit<Options<G, E>, keyof Following>,
        Following,
        Shown<G, P> {
    /** Where it goes: moves whenever this says something else than before. Svelte 4 takes a store. */
    readonly to?: Said<Goal<G> | undefined> | Goal<G> | undefined
}

export interface UseAniListOptions<
    G,
    P extends string = never,
    E extends Engine | undefined = Engine | undefined,
> extends Omit<Options<G, E>, keyof Following>,
        Following,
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
    /** How many items, as a getter or a store too. Without it, as many as elements have a `ref`. */
    readonly count?: Said<number | undefined> | number | undefined
}

/** What the elements of a list are given, by the index of their item. */
export type AniItems = AniPart
/** What several elements of each item are given. */
export interface AniParts<P extends string> {
    /** One of the elements of each item, by its name in `parts`. */
    part(name: P): AniPart
}

const readableOf = (given: unknown): stores.Readable<unknown> =>
    isReadable(given) ? given : stores.readable(given)

/**
 * A function that reads the component's state, as a store that also asks it
 * again when it is told to. `given`: stores it is handed what they say of, and
 * anything else as it is. Svelte 4 reads the state once.
 */
function storeOf<T>(
    read: (given: readonly unknown[]) => T,
    given: readonly unknown[] = []
): {
    readonly said: stores.Readable<T>
    readonly again: () => void
} {
    const asked = stores.writable({})
    const again = () => asked.set({})
    const { toStore, fromStore } = stores as Partial<typeof stores>
    if (toStore === undefined || fromStore === undefined)
        return {
            said: stores.derived(
                [asked, ...given.map(readableOf)],
                ([, ...now]) => read(now)
            ),
            again,
        }
    const turn = fromStore(asked)
    const told = given.map((one) =>
        isReadable(one) ? fromStore(one) : { current: one }
    )
    const said = toStore(() => {
        void turn.current
        return read(told.map((one) => one.current))
    })
    return { said, again }
}

interface SaidOfAny extends Shown<any, any> {
    readonly to?: unknown
    readonly transition?: unknown
    readonly count?: unknown
}

/** What a getter says now; a store was asked before. */
const read = (said: unknown): unknown =>
    typeof said === 'function' ? said() : said

/** The options as they are at first: what a value starts from. */
const atFirst = <O extends SaidOfAny>(options: O) => {
    const now = (said: unknown): unknown =>
        isReadable(said) ? stores.get(said) : read(said)
    return {
        ...options,
        transition: now(options.transition),
        count: now(options.count),
    }
}

/** What the component says, and where that goes. */
interface Now {
    readonly said: object
    readonly goes: Asked
}
type Failed = { readonly error: unknown }

/**
 * What the component says, once its page is as it says: an effect may run
 * before the elements of what it reads are gone, and ask for one too many.
 */
function asksOf(
    link: ComponentLink,
    ask: (given: readonly unknown[]) => Now,
    given: readonly unknown[],
    stops: (() => void)[]
): void {
    let failed = false
    const tried = (now: readonly unknown[]): Now | Failed => {
        try {
            return ask(now)
        } catch (error) {
            return { error }
        }
    }
    const { said, again } = storeOf(tried, given)
    link.again = again
    stops.push(
        said.subscribe((now) => {
            if (!('error' in now)) {
                failed = false
                link.say(now.said, now.goes)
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

/** Follows the component: `to`, `transition` and `count`, and whatever its functions read. `each`: a list. */
function follow(
    link: ComponentLink,
    { to, transition, count, render, parts }: SaidOfAny,
    each: boolean
): void {
    const ask = (now: readonly unknown[]): Now => {
        const said = {
            to: read(now[0]),
            transition: read(now[1]),
            count: read(now[2]),
            render,
            parts,
        }
        return { said, goes: each ? askItems(link, said) : link.ask(said.to) }
    }
    // once the elements are there; never on a server
    onMount(() => {
        const stops: (() => void)[] = []
        const given = [to, transition, count]
        if (given.some((one) => typeof one === 'function'))
            asksOf(link, ask, given, stops)
        else {
            const all = stores.derived(given.map(readableOf), (now) => now)
            stops.push(
                all.subscribe((now) => {
                    const go = () => {
                        const { said, goes } = ask(now)
                        link.say(said, goes)
                    }
                    link.again = go
                    go()
                })
            )
        }
        if (render !== undefined || parts !== undefined) {
            let look = (): void => undefined
            const changed = watchLooks(link, () => look())
            const { said, again } = storeOf(() => changed())
            look = again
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
 * It moves without rendering. `to`, `transition`, `render` and `parts` follow
 * the state they read; the other options and `initial` are read once.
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
    const first = atFirst(options)
    const made = value(initial, first as Options<ValuesOf<I>>)
    const link = new Link(made, first, true)
    follow(link, options, false)
    const own = elementOf(link)
    styled(made, () => own.style)
    const bound = made as object as Given
    bound.ref = own.ref
    bound.part = byName((name) => elementOf(link, name))
    return made as unknown as ReturnType<typeof useAni<I, P, E, R, S>>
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
    const first = atFirst(options)
    const made = list(initial, first as Options<ValuesOf<I>>)
    const link = new ListLink(made, first, true)
    follow(link, options, true)
    return Object.assign(made, partOf(link), {
        part: byName((name) => partOf(link, name)),
    }) as unknown as ReturnType<typeof useAniList<I, P, E, R, S>>
}
