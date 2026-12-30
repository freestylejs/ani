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
import {
    getCurrentInstance,
    markRaw,
    onMounted,
    type Ref,
    type StyleValue,
    shallowRef,
    toRaw,
    unref,
    watch,
} from 'vue'
import {
    type ElementRef,
    onDispose,
    resolveTarget,
    type StyleTarget,
} from './element'

/** What an element is given: `<div v-bind="card.part('dim')" />`. */
export interface AniElement {
    /** Shows the value on the element. */
    readonly ref: (element: ElementRef) => void
    /** How it looks as the component renders, on the server too. */
    readonly style: StyleValue
}

/** Something the component says. A function is always a getter of it. */
export type Said<T> = (() => T) | Readonly<Ref<T>>

interface Following {
    /** How it moves where a motion does not say, as a getter or a ref too: what moves next goes by what it says then. */
    readonly transition?: Said<Transition | undefined> | Transition | undefined
}
export interface UseAniOptions<
    G,
    P extends string = never,
    E extends Engine | undefined = Engine | undefined,
> extends Omit<Options<G, E>, keyof Following>,
        Following,
        Shown<G, P> {
    /** Where it goes, as a getter or a ref: moves whenever that says something else than before. */
    readonly to?: Said<Goal<G> | undefined> | Goal<G> | undefined
}

export interface UseAniListOptions<
    G,
    P extends string = never,
    E extends Engine | undefined = Engine | undefined,
> extends Omit<Options<G, E>, keyof Following>,
        Following,
        Shown<G, P> {
    /** Where its items go, as a getter or a ref: they move whenever that says something else than before. */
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
    /** How many items, as a getter or a ref too. Without it, as many as elements have a `ref`. */
    readonly count?: Said<number | undefined> | number | undefined
}

/** What the elements of a list are given, by the index of their item. */
export interface AniItems {
    ref(index: number): (element: ElementRef) => void
    style(index: number): StyleValue
}
/** What several elements of an item are given. */
export interface AniParts<P extends string> {
    /** One of the elements of an item, by its name in `parts`. */
    part(name: P, index: number): AniElement
}

/** A motion as it is, without the proxy a `ref` puts around it; values stay watched. */
function definition(said: unknown): unknown {
    const raw = toRaw(said)
    return isPlain(raw) ? said : raw
}
const isPlain = (value: unknown): boolean =>
    typeof value === 'object' &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype

/** What a getter or a ref says now. */
const read = (said: unknown): unknown =>
    typeof said === 'function' ? said() : unref(said)

interface SaidOfAny extends Shown<any, any> {
    readonly to?: unknown
    readonly transition?: unknown
    readonly count?: unknown
}

/** The options as they are at first: what a value starts from. */
const atFirst = <O extends SaidOfAny>(options: O) => ({
    ...options,
    transition: toRaw(read(options.transition)),
    count: read(options.count),
})

/** Follows the component: `to`, `transition` and `count`, and whatever its functions read. `each`: a list. */
function follow(
    link: ComponentLink,
    { to, transition, count, render, parts }: SaidOfAny,
    each: boolean
): void {
    const counted = shallowRef(0)
    link.again = () => counted.value++
    const asked = () => {
        void counted.value
        const said = {
            to: definition(read(to)),
            transition: toRaw(read(transition)),
            count: read(count),
            render,
            parts,
        }
        return { said, goes: each ? askItems(link, said) : link.ask(said.to) }
    }
    const stops: (() => void)[] = []
    const start = (): void => {
        stops.push(
            // it has nothing to say when a getter of the application threw
            watch(asked, (now) => now && link.say(now.said, now.goes), {
                immediate: true,
                flush: 'post',
            })
        )
        if (render === undefined && parts === undefined) return
        const moved = shallowRef(0)
        const changed = watchLooks(link, () => moved.value++)
        stops.push(
            watch(
                () => {
                    void moved.value
                    return changed()
                },
                () => link.redraw(),
                { flush: 'post' }
            )
        )
    }
    // once the elements are there; never on a server
    if (getCurrentInstance()) onMounted(start)
    else start()
    onDispose(() => {
        for (const stop of stops) stop()
        link.dispose()
    })
}

/**
 * The refs of a value's elements. Vue calls a function ref on every patch, and
 * a keyed element that moved gets the function of its new place without the
 * old one being told: an element is known by itself, and let go by the
 * function that was given it last.
 */
function refsOf(link: ComponentLink) {
    const shown = new Map<
        StyleTarget,
        {
            readonly index: number
            readonly name: string | undefined
            by: object
            readonly undo: () => void
        }
    >()
    return (index = 0, name?: string) => {
        let mine: StyleTarget | null = null
        const by = {}
        return (element: ElementRef): void => {
            const target = resolveTarget(element)
            if (target === null) {
                const known = mine === null ? undefined : shown.get(mine)
                if (known?.by === by) {
                    known.undo()
                    shown.delete(mine!)
                }
                mine = null
                return
            }
            mine = target
            const known = shown.get(target)
            if (known?.index === index && known.name === name) {
                known.by = by
                return
            }
            known?.undo()
            shown.set(target, {
                index,
                name,
                by,
                undo: link.attach(target, index, name),
            })
        }
    }
}

/** What an element of `parts` is given. It may be kept: its style is asked for at every patch. */
const elementOf = (
    link: ComponentLink,
    refAt: ReturnType<typeof refsOf>,
    index: number,
    name: string
): AniElement => ({
    ref: refAt(index, name),
    get style() {
        return styleNow(link, index, name) as StyleValue
    },
    set style(_) {
        // Vue normalizes the props of `v-bind` in place: nothing to keep
    },
})

/** What a value is given, one by one: an engine makes the object faster than by a copy. */
interface Given {
    ref: AniElement['ref']
    part: (name: string) => AniElement
}

/**
 * A value of this component: `ani.value`, disposed with it.
 *
 * ```vue
 * const card = useAni(closed, { to: () => (props.open ? open : closed) })
 * <div :ref="card.ref" :style="card.style" />
 * ```
 *
 * It moves without rendering. `to`, `transition`, `render` and `parts` follow
 * the state they read; the other options and `initial` are read once. `ref` is
 * one element's: several that show the value are its `parts`. Outside a component or a scope, call its
 * `dispose()`.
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
    const refAt = refsOf(link)
    follow(link, options, false)
    // Vue writes the style again with every patch: it is what it is by then
    styled(made, () => styleNow(link))
    const bound = made as object as Given
    bound.ref = refAt()
    bound.part = (name) => elementOf(link, refAt, 0, name)
    return markRaw(made) as unknown as ReturnType<typeof useAni<I, P, E, R, S>>
}

/**
 * A list of this component: `ani.list`, disposed with it.
 *
 * ```vue
 * const rows = useAniList(hidden, { to: () => ani.stagger(shown, 0.03) })
 * <li v-for="(item, i) in items" :key="item.id" :ref="rows.ref(i)" :style="rows.style(i)" />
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
    const refAt = refsOf(link)
    follow(link, options, true)
    return markRaw(
        Object.assign(made, {
            ref: (index: number) => refAt(index),
            style: (index: number) => styleNow(link, index),
            part: (name: string, index: number) =>
                elementOf(link, refAt, index, name),
        })
    ) as unknown as ReturnType<typeof useAniList<I, P, E, R, S>>
}
