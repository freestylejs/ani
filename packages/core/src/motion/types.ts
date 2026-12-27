import type { AnimationClockInterface } from '~/loop'
import type { Engine, ReducedMotion, Status } from './core'
import type { EachMotion, Motion } from './grammar'
import type { Transition } from './how'
import type { Style, Target } from './look'
import type { RunResult, TimelineStatus } from './run'
import type { AniText } from './shape'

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

/** What moves time on: `ani.clock`, a test's clock, or your own. */
export type Clock = AnimationClockInterface

export interface Options<G> {
    /** How it moves where a motion does not say. */
    readonly transition?: Transition | undefined
    /** `ani.browser`: the browser draws. Without it, every frame of the clock does. */
    readonly engine?: Engine | undefined
    /** What happens to a playing under `prefers-reduced-motion`. @default 'jump' */
    readonly reducedMotion?: ReducedMotion | undefined
    readonly tolerance?:
        | Tolerance
        | { readonly [K in keyof G]?: Tolerance }
        | undefined
    readonly clock?: Clock | undefined
}

/** One passage of a motion through a value, on a time of its own from 0. */
export interface Timeline {
    /** Seconds from its start. */
    readonly time: number
    /** Seconds until all of it has settled; `Infinity` for an endless one. Known before it plays. */
    readonly duration: number
    readonly status: TimelineStatus
    /** How this playing ended. Never rejects. */
    readonly finished: Promise<RunResult>
    /** Goes on from where it is held. New, ended or cut: starts from the state its keys have now. */
    play(): Timeline
    /** Holds the keys it moves; others go on. */
    pause(): Timeline
    /** Shows a time. A playing one plays on from there. */
    seek(seconds: number): Timeline
    /** Its time follows a progress from 0 to 1 in place of the clock, until `pause()` or `play()`. */
    scrub(progress: () => number): Timeline
    /** Is at its end, at once. */
    finish(): Timeline
}

interface Live<V> {
    readonly value: V
    readonly target: V
    readonly velocity: unknown
    readonly status: Status
    /** Everything stays where it is. */
    stop(): void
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

interface Movable<G> {
    /** Goes there from wherever it is, however fast it moves: `timeline(...).play()`. */
    to(goal: Goal<G>, how?: Transition | Leaving<Speed<G>>): Timeline
    /** The same motion, not playing yet. */
    timeline(motion: Goal<G>, how?: Transition | Leaving<Speed<G>>): Timeline
    /** Follows a progress from 0 to 1 in place of the clock; straight, where the motion names no way. */
    scrub(motion: Goal<G>, progress: () => number): Timeline
    /** Is there, at once and at rest. */
    set(value: { readonly [K in keyof G]?: G[K] }): void
}

/** A value that moves, from `ani.value`. */
export interface AniValue<G> extends Live<Readonly<G>>, Movable<G> {
    /** The speed of each key, per second. */
    readonly velocity: Required<Speed<G>>
    /** Draws on an element: as the function says, or each key as the style of its name. Returns what undoes it. */
    bind(target: Target, render?: (value: Readonly<G>) => Style): () => void
}

/** Values that move by one definition, from `ani.list`. */
export interface AniList<G> extends Live<readonly Readonly<G>[]> {
    readonly velocity: readonly Required<Speed<G>>[]
    readonly count: number
    to(
        goal: Each<Goal<G>> | EachMotion<G>,
        how?: Transition | Leaving<Each<Speed<G>>>
    ): Timeline
    timeline(
        motion: Each<Goal<G>> | EachMotion<G>,
        how?: Transition | Leaving<Each<Speed<G>>>
    ): Timeline
    scrub(
        motion: Each<Goal<G>> | EachMotion<G>,
        progress: () => number
    ): Timeline
    set(value: Each<{ readonly [K in keyof G]?: G[K] }>): void
    /** One item. */
    at(
        index: number
    ): Movable<G> & Pick<AniValue<G>, 'value' | 'velocity' | 'target'>
    resize(count: number): void
    /** Draws on elements in order; the list grows to them. */
    bind(
        targets: ArrayLike<Target>,
        render?: (value: Readonly<G>, index: number) => Style
    ): () => void
    bindAt(
        index: number,
        target: Target,
        render?: (value: Readonly<G>, index: number) => Style
    ): () => void
}

/** Draws an element from the values. */
export type Draw<V> = (value: Readonly<V>, index: number) => Style

/** What a component says of a value beside its options. */
export interface Shown<V, P extends string = never> {
    /** Draws the element; without it, each key is the style of its name. */
    readonly render?: Draw<V> | undefined
    /** Draws several elements, each by its name. */
    readonly parts?: { readonly [K in P]?: Draw<V> | undefined } | undefined
}
