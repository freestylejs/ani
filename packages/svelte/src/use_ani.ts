import type {
    EachMotion,
    Engine,
    Goal,
    Options,
    Style,
    Transition,
} from '@freestylejs/ani-core'
import {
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

/** A store, and what asks it again. */
type Asking<T> = readonly [said: stores.Readable<T>, again: () => void]

/**
 * A function that reads the component's state, as a store that also asks it
 * again when it is told to. It is handed what `given` says. Svelte 4 reads the
 * state once.
 */
function storeOf<T>(
    read: (given: any) => T,
    given = readableOf(undefined)
): Asking<T> {
    const asked = stores.writable({})
    const again = () => asked.set({})
    // an object of its own each time: a store passes on what is new
    const both = stores.derived([asked, given], ([, now]) => ({ now }))
    const { toStore, fromStore } = stores as Partial<typeof stores>
    if (toStore === undefined)
        return [stores.derived(both, ({ now }) => read(now)), again]
    const told = fromStore!(both)
    return [toStore(() => read(told.current.now)), again]
}

interface SaidOfAny extends Shown<any, any> {
    readonly to?: unknown
    readonly transition?: unknown
    readonly count?: unknown
}

/** What a getter says now; a store was asked before. */
const read = (said: unknown): unknown =>
    typeof said === 'function' ? said() : said

/** The options, with what the way and the number of items are now. */
const sayingNow = (options: object, transition: unknown, count: unknown) => ({
    ...options,
    transition: read(transition),
    count: read(count),
})

/** The options as they are at first: what a value starts from. */
const atFirst = (options: SaidOfAny) => {
    const now = (said: unknown) => stores.get(readableOf(said))
    return sayingNow(options, now(options.transition), now(options.count))
}

/** Says what the component says, which was asked before. */
type Now = () => void
type Failed = { readonly error: unknown }

/**
 * What the component says, once its page is as it says: an effect may run
 * before the elements of what it reads are gone, and ask for one too many.
 */
function asksOf(
    link: ComponentLink,
    ask: (given: readonly unknown[]) => Now,
    given: stores.Readable<readonly unknown[]>,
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
    const [said, again] = storeOf(tried, given)
    link.again = again
    stops.push(
        said.subscribe((now) => {
            if (typeof now === 'function') {
                failed = false
                now()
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
function follow(link: ComponentLink, options: SaidOfAny, each: boolean): void {
    const ask = ([to, transition, count]: readonly unknown[]): Now => {
        const said = { ...sayingNow(options, transition, count), to: read(to) }
        const goes = each ? askItems(link, said) : link.ask(said.to)
        return () => link.say(said, goes)
    }
    // once the elements are there; never on a server
    onMount(() => {
        const stops: (() => void)[] = []
        const all = [options.to, options.transition, options.count]
        const given = stores.derived(all.map(readableOf), (now) => now)
        if (all.some((one) => typeof one === 'function'))
            asksOf(link, ask, given, stops)
        else
            stops.push(
                given.subscribe((now) => {
                    const go = () => ask(now)()
                    link.again = go
                    go()
                })
            )
        if (options.render !== undefined || options.parts !== undefined) {
            const [looks, again]: Asking<number> = storeOf(
                watchLooks(link, () => again())
            )
            let before = 0
            stops.push(
                looks.subscribe((now) => {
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
