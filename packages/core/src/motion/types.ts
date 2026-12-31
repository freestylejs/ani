import type { AnimationClockInterface } from '~/loop'
import type { ClockEngine } from './auto'
import type { Engine, ReducedMotion, Status } from './core'
import type { AniStyle } from './css'
import type { EachMotion, Motion } from './grammar'
import type { FollowTransition, Transition } from './how'
import type { Target } from './look'
import type { Layout, NumberBuffer } from './reads'
import type { RunResult, TimelineStatus } from './run'
import type { AniText } from './shape'
import type { Drawable, OnlyStyles, Style } from './styles'

/** What a value starts from: numbers, arrays of them, `ani.color(...)` and `ani.length(...)`. */
export type Initial = {
    readonly [key: string]: number | readonly number[] | AniText
}
type Numbers<T extends readonly number[]> = { readonly [I in keyof T]: number }
/** The values of a value that starts from `I`, as they are read and written. */
export type ValuesOf<I> = {
    [K in keyof I]: I[K] extends AniText
        ? string
        : I[K] extends number
          ? number
          : I[K] extends readonly number[]
            ? Numbers<I[K]>
            : I[K]
}

/** Where a value of `G` can go: some of its keys, each a value or a motion, or a motion. */
export type Goal<G> =
    | { readonly [K in keyof G]?: G[K] | Motion<G[K]> }
    | Motion<G>
type Speed<G> = {
    readonly [K in keyof G]?: G[K] extends number ? number : readonly number[]
}
/** `V` for every item, or a function of the item. */
type Each<V> = V | ((index: number, count: number) => V)

/** How a `to` leaves. `velocity` takes the place of the speed it has: a finger's, when it lets go. */
export interface Leaving<V> {
    readonly transition?: Transition | undefined
    readonly velocity?: V | undefined
}

/** When a spring counts as settled, in a key's units (default 0.001 each). */
export interface Tolerance {
    readonly position?: number
    readonly speed?: number
}

/** What draws: an engine, or `undefined` where nobody says. It decides whether a value can be scrubbed. */
export type On = Engine | undefined

export interface Options<G, E extends On = On> {
    /** How it moves where a motion does not say. */
    readonly transition?: Transition | undefined
    /**
     * What draws it: `ani.browser`, or `ani.frames` for every frame of the
     * clock. Without one, the browser draws each motion of elements that is
     * only transforms, opacities and filters, where nothing asks for its
     * frames, and the clock draws the rest.
     */
    readonly engine?: E | undefined
    /** What happens to a playing under `prefers-reduced-motion`. @default 'jump' */
    readonly reducedMotion?: ReducedMotion | undefined
    readonly tolerance?:
        | Tolerance
        | { readonly [K in keyof G]?: Tolerance }
        | undefined
    /** What moves time on: `ani.clock`, a test's clock, or your own. */
    readonly clock?: AnimationClockInterface | undefined
}

/** One passage of a motion through a value, on a time of its own from 0. */
export interface Playback {
    /** Seconds from its start. */
    readonly time: number
    /** Seconds until all of it has settled; `Infinity` for an endless one. Known before it plays. */
    readonly duration: number
    readonly status: TimelineStatus
    /** How this playing ended. Never rejects. */
    readonly finished: Promise<RunResult>
    /** Goes on from where it is held. New, ended or cut: starts from the state its keys have now. */
    play(): this
    /** Holds the keys it moves; others go on. */
    pause(): this
    /** Shows a time. A playing one plays on from there. */
    seek(seconds: number): this
    /** Is at its end, at once. */
    finish(): this
}

/** A passage the clock draws: an input can move its time. */
export interface Timeline extends Playback {
    /** Its time follows a progress from 0 to 1 in place of the clock, until `pause()` or `play()`. */
    scrub(progress: () => number): this
}

interface Live<V> {
    readonly value: V
    readonly target: V
    readonly velocity: unknown
    readonly status: Status
    /** Everything stays where it is. */
    stop(): void
    /** Resolves once nothing moves it: at once, when nothing does. */
    settled(): Promise<void>
    /** Draws once more (what a render function reads elsewhere changed). */
    redraw(): void
    onUpdate(
        listener: (frame: {
            readonly value: V
            readonly status: Status
        }) => void
    ): () => void
    dispose(): void
    readonly disposed: boolean
}

interface Movable<G, T> {
    /** Goes there from wherever it is, however fast it moves: `timeline(...).play()`. */
    to(goal: Goal<G>, how?: Transition | Leaving<Speed<G>>): T
    /** The same motion, not playing yet. */
    timeline(motion: Goal<G>, how?: Transition | Leaving<Speed<G>>): T
    /** Is there, at once and at rest. */
    set(value: { readonly [K in keyof G]?: G[K] }): void
    /**
     * Goes after `goal` from where it is, at the speed it has, and makes no
     * timeline: each call while it is on its way aims it anew in place. For a
     * pointer, a drag, or anything told where to be again and again. A spring
     * (the value's own by default) or `ani.instant`, which keeps up exactly
     * and hands the speed of the hand to what comes next.
     */
    follow(
        goal: { readonly [K in keyof G]?: G[K] },
        how?: FollowTransition
    ): void
}
interface Scrubbable<G> {
    /** Follows a progress from 0 to 1 in place of the clock; straight, where the motion names no way. */
    scrub(motion: Goal<G>, progress: () => number): Timeline
}

/** The keys of `G` that are one number. */
type NumberKey<G> = Extract<
    { [K in keyof G]: G[K] extends number ? K : never }[keyof G],
    string
>

/** Reads with no object made: for a canvas, a shader, a worker. */
interface Readable {
    /**
     * Every number, item after item, as `layout` says, written at `offset`
     * of `out` (a `Float32Array`, a `Float64Array` or an array): colors in
     * sRGB 0..1 then alpha. `'velocity'`: speeds a second. Returns the
     * offset after the last number.
     */
    readInto(
        out: NumberBuffer,
        offset?: number,
        what?: 'value' | 'velocity'
    ): number
    /** How one item's numbers sit in what `readInto` writes. */
    readonly layout: Layout
}

/** A value the browser draws, from `ani.value` with `engine: ani.browser`. No input can scrub it. */
export interface AniBrowserValue<G, T = Playback>
    extends Live<Readonly<G>>,
        Movable<G, T>,
        Readable {
    /** One key that is one number, as it is now: nothing is made to read it. */
    get(key: NumberKey<G>): number
    /** The speed of each key, per second. */
    readonly velocity: Required<Speed<G>>
    /** Draws on an element as the function says. Returns what undoes it. */
    bind<S extends Style>(
        target: Target,
        render: ((value: Readonly<G>) => S & OnlyStyles<S>) | undefined
    ): () => void
    /** Draws on an element, each key as the style of its name. Returns what undoes it. */
    bind(this: Drawable<G, unknown>, target: Target): () => void
    /** Draws it as `ani.style` says: the keys no text names are written as the styles of their names. */
    bind(target: Target, look: AniStyle<Extract<keyof G, string>>): () => void
}

/** A value that moves, from `ani.value`. */
export interface AniValue<G>
    extends AniBrowserValue<G, Timeline>,
        Scrubbable<G> {}

type Rows<G> = readonly Readonly<G>[]
/** What draws an item, held against the names of CSS one by one: `S` is what it returns. */
type Drawer<V, S> = (value: Readonly<V>, index: number) => S & OnlyStyles<S>
type Drawers<V, S> = {
    readonly [K in keyof S]: Drawer<V, S[K]> | undefined
}

/** Values the browser draws, from `ani.list` with `engine: ani.browser`. No input can scrub them. */
export interface AniBrowserList<G, T = Playback>
    extends Live<Rows<G>>,
        Readable {
    /** One key that is one number of one item, as it is now: nothing is made to read it. */
    get(index: number, key: NumberKey<G>): number
    readonly velocity: readonly Required<Speed<G>>[]
    readonly count: number
    to(
        goal: Each<Goal<G>> | EachMotion<G>,
        how?: Transition | Leaving<Each<Speed<G>>>
    ): T
    timeline(
        motion: Each<Goal<G>> | EachMotion<G>,
        how?: Transition | Leaving<Each<Speed<G>>>
    ): T
    set(value: Each<{ readonly [K in keyof G]?: G[K] }>): void
    /** One item. */
    at(
        index: number
    ): Movable<G, T> &
        Pick<AniValue<G>, 'value' | 'velocity' | 'target' | 'get'>
    resize(count: number): void
    /** Draws on elements in order, as the function says; the list grows to them. */
    bind<S extends Style>(
        targets: ArrayLike<Target>,
        render: Drawer<G, S> | undefined
    ): () => void
    /** Draws on elements in order, each key as the style of its name; the list grows to them. */
    bind(this: Drawable<G, unknown>, targets: ArrayLike<Target>): () => void
    bind(
        targets: ArrayLike<Target>,
        look: AniStyle<Extract<keyof G, string>>
    ): () => void
    bindAt<S extends Style>(
        index: number,
        target: Target,
        render: Drawer<G, S> | undefined
    ): () => void
    bindAt(
        this: Drawable<G, unknown>,
        index: number,
        target: Target
    ): () => void
    bindAt(
        index: number,
        target: Target,
        look: AniStyle<Extract<keyof G, string>>
    ): () => void
}

/** Values that move by one definition, from `ani.list`. */
export interface AniList<G> extends AniBrowserList<G, Timeline> {
    scrub(
        motion: Each<Goal<G>> | EachMotion<G>,
        progress: () => number
    ): Timeline
    /** One item. */
    at(
        index: number
    ): Movable<G, Timeline> &
        Scrubbable<G> &
        Pick<AniValue<G>, 'value' | 'velocity' | 'target' | 'get'>
}

/** The value an engine draws: one the browser does has no `scrub`. */
export type ValueOn<E, G> = [E] extends [ClockEngine | undefined]
    ? AniValue<G>
    : AniBrowserValue<G>
/** The list an engine draws: one the browser does has no `scrub`. */
export type ListOn<E, G> = [E] extends [ClockEngine | undefined]
    ? AniList<G>
    : AniBrowserList<G>

/** Draws an element from the values. */
export type Draw<V> = (value: Readonly<V>, index: number) => Style

/** What a component says of a value beside its options. */
export interface Shown<V, P extends string = never> {
    /** Draws the element; without it, each key is the style of its name. */
    readonly render?: Draw<V> | undefined
    /** Draws several elements, each by its name. */
    readonly parts?: { readonly [K in P]?: Draw<V> | undefined } | undefined
}

/** What a component draws: `R` is what `render` returns, `S` what each of `parts` does. */
export interface Draws<V, R, S> {
    readonly render?: Drawer<V, R> | undefined
    readonly parts?: Drawers<V, S> | undefined
}

/**
 * What an element that shows a value is given (`T`). Without a `render` each
 * key is a style, so a value with keys that are none has nothing to give one.
 */
export type Shows<G, R, T> = [R] extends [never]
    ? { readonly [K in keyof T]: Drawable<G, T[K]> }
    : T
