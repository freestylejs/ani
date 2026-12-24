import {
    type ComponentLink,
    type Initial,
    Link,
    ListLink,
    optionsOf,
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
import {
    getCurrentInstance,
    getCurrentScope,
    markRaw,
    onMounted,
    onScopeDispose,
    type Ref,
    type StyleValue,
    shallowRef,
    toRaw,
    unref,
    watch,
} from 'vue'
import {
    type ElementRef,
    resolveTarget,
    type StyleTarget,
} from '../ani/element'

/** What an element is given: `<div v-bind="card.part('dim')" />`. */
export interface AniElement {
    /** Shows the value on the element. */
    readonly ref: (element: ElementRef) => void
    /** How it looks as the component renders, on the server too. */
    readonly style: StyleValue
}

/** Something the component says. A function is always a getter of it. */
export type Said<T> = (() => T) | Readonly<Ref<T>>

export interface UseAniOptions<G, P extends string = never>
    extends Options<G>,
        Shown<G, P> {
    /** Where it goes, as a getter or a ref: moves whenever that says something else than before. */
    readonly to?: Said<Goal<G> | undefined> | Goal<G> | undefined
}

export interface UseAniListOptions<G, P extends string = never>
    extends Options<G>,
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
    /** How many items. Without it, as many as elements have a `ref`. */
    readonly count?: number | undefined
}

/** What the elements of a list are given, by the index of their item. */
export interface AniItems<P extends string = never> {
    ref(index: number): (element: ElementRef) => void
    style(index: number): StyleValue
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

/** Follows the component: `to`, and whatever its functions read. */
function follow(link: ComponentLink, options: { to?: unknown }): void {
    const { to, ...rest } = options
    const { render, parts } = rest as Shown<unknown, string>
    const counted = shallowRef(0)
    link.again = () => counted.value++
    const asked = () => {
        void counted.value
        return link.ask(
            definition(typeof to === 'function' ? to() : unref(to as never))
        )
    }
    const stops: (() => void)[] = []
    const start = (): void => {
        stops.push(
            // it has nothing to say when a getter of the application threw
            watch(asked, (now) => now && link.go(now), {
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
    if (getCurrentScope())
        onScopeDispose(() => {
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

/**
 * A value of this component: `ani.value`, disposed with it.
 *
 * ```vue
 * const card = useAni(closed, { to: () => (props.open ? open : closed) })
 * <div :ref="card.ref" :style="card.style" />
 * ```
 *
 * It moves without rendering. `ref` is one element's: several that show the
 * value are its `parts`. Outside a component or a scope, call its
 * `dispose()`.
 */
export function useAni<const I extends Initial, P extends string = never>(
    initial: I,
    options: UseAniOptions<ValuesOf<I>, P> = {}
): AniValue<ValuesOf<I>> & AniElement & { part(name: P): AniElement } {
    const made = value(initial, optionsOf(options) as Options<ValuesOf<I>>)
    const link = new Link(made, options, true)
    const refAt = refsOf(link)
    follow(link, options)
    Object.defineProperty(made, 'style', {
        // Vue writes the style again with every patch: it is what it is by then
        get: () => styleNow(link),
    })
    return markRaw(
        Object.assign(made, {
            ref: refAt(),
            part: (name: string) => ({
                ref: refAt(0, name),
                style: styleNow(link, 0, name),
            }),
        })
    ) as unknown as ReturnType<typeof useAni<I, P>>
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
export function useAniList<const I extends Initial, P extends string = never>(
    initial: I | ((index: number) => I),
    options: UseAniListOptions<ValuesOf<I>, P> = {}
): AniList<ValuesOf<I>> & AniItems<P> {
    const made = list(initial, optionsOf(options) as Options<ValuesOf<I>>)
    const link = new ListLink(made, options, true)
    const refAt = refsOf(link)
    follow(link, options)
    return markRaw(
        Object.assign(made, {
            ref: (index: number) => refAt(index),
            style: (index: number) => styleNow(link, index),
            part: (name: string, index: number) => ({
                ref: refAt(index, name),
                style: styleNow(link, index, name),
            }),
        })
    ) as unknown as AniList<ValuesOf<I>> & AniItems<P>
}
