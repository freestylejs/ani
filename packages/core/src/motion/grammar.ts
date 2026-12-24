/**
 * How definitions are written: where to, how and in what order. Every motion
 * takes motions and is a motion, and what a piece means never depends on what
 * stands before it or on who plays it.
 */
import { fail, OFFSET, TARGET } from './fault'
import { type How, isHow, seconds, type Transition } from './how'
import { alone, assertReachable, Node, owned, pose, stepOf } from './node'
import { deal, node, read } from './read'

declare const __ANI_DEV__: boolean

declare const MOVES: unique symbol
declare const EACH: unique symbol

/** A motion of `V`: a number, a text, or an object of them. It fits every value that has at least `V`. */
export interface Motion<V> {
    readonly [MOVES]: (value: V) => void
}

/** A motion for the items of a list: `ani.stagger(motion, seconds)`, and whatever holds one. */
export interface EachMotion<V> {
    readonly [EACH]: (value: V) => void
}

// `any` is the one type every motion fits: a motion takes its value contravariantly
type AnyMotion = Motion<any>
type AnyEach = EachMotion<any>

type Leaf = number | string | readonly number[]
/** What stands where a motion is expected: values to go to, or a motion. */
export type Step = Leaf | object
/** What each key of the values in a step may be; `object` alone, so a state declared as an interface is one too. */
type Fits<S, Field = Leaf | AnyMotion> = S extends Leaf | AnyMotion | AnyEach
    ? unknown
    : S extends readonly unknown[] | ((...given: never[]) => unknown)
      ? never
      : { readonly [K in keyof S]: Field }
type AllFit<C extends readonly unknown[]> = {
    readonly [I in keyof C]: Fits<C[I]>
}

type Wide<L> = L extends number
    ? number
    : L extends string
      ? string
      : readonly number[]

/** The values a step moves. */
export type Moves<S> =
    S extends Motion<infer V>
        ? V
        : S extends EachMotion<infer V>
          ? V
          : S extends Leaf
            ? Wide<S>
            : { [K in keyof S]: S[K] extends Motion<infer V> ? V : Wide<S[K]> }

/** A stagger over a list anywhere inside makes the whole a motion for a list. */
type Whole<S, V> = [Extract<S, AnyEach>] extends [never]
    ? Motion<V>
    : EachMotion<V>
type Result<S> = Whole<S, Moves<S>>
type All<C extends readonly unknown[]> = {
    [I in keyof C]: (value: Moves<C[I]>) => void
}[number] extends (value: infer V) => void
    ? V
    : never

function stepsOf(values: unknown, who: string): Node[] {
    if (!Array.isArray(values))
        fail(
            'ANI_INVALID_NODE',
            __ANI_DEV__ ? `${who} takes an array of motions.` : ''
        )
    return values.map((value, i) => stepOf(value, `${who} [${i}]`))
}

/** Goes there. Around a motion: the way of every step in it that names none. */
export function to<const T extends Step>(
    target: T & Fits<T>,
    how?: Transition
): Result<T> {
    if (how !== undefined && !isHow(how))
        fail(
            'ANI_INVALID_NODE',
            __ANI_DEV__
                ? 'the second argument of to() is ani.spring(...) or ani.curve(...).'
                : ''
        )
    const way = how as unknown as How | undefined
    return (target instanceof Node
        ? node('to', target, way)
        : pose(owned(target, TARGET, true), way)) as unknown as Result<T>
}

/** Is there, at once. */
export function set<const T extends Step>(
    value: T & Fits<T, Leaf>
): Motion<Moves<T>> {
    return node('set', owned(value, 'the value', false)) as unknown as Motion<
        Moves<T>
    >
}

/** Waits; with a motion, waits and then plays it. */
export function delay(wait: number): Motion<unknown>
export function delay<const S extends Step>(
    wait: number,
    motion: S & Fits<S>
): Result<S>
export function delay(wait: number, motion?: unknown): unknown {
    const rest = node('delay', null, undefined, seconds(wait, 'delay()'))
    return motion === undefined
        ? rest
        : node('sequence', [rest, stepOf(motion, 'delay()')])
}

/** One after another. */
export function sequence<const C extends readonly Step[]>(
    motions: C & AllFit<C>
): Whole<C[number], All<C>> {
    const steps = stepsOf(motions, 'sequence()')
    assertReachable(steps)
    return node('sequence', steps) as unknown as Whole<C[number], All<C>>
}

/** All at once. */
export function parallel<const C extends readonly Step[]>(
    motions: C & AllFit<C>
): Whole<C[number], All<C>> {
    return node('parallel', stepsOf(motions, 'parallel()')) as unknown as Whole<
        C[number],
        All<C>
    >
}

/** Seconds between neighbours, or the start of each one by its index. */
export type Offset = number | ((index: number, count: number) => number)

/** Each a little after the one before: some motions, or one motion over the items of a list. */
export function stagger<const C extends readonly Step[]>(
    motions: C & AllFit<C>,
    offset: Offset
): Whole<C[number], All<C>>
export function stagger<const S extends object>(
    motion: (index: number, count: number) => S & Fits<S>,
    offset: Offset
): EachMotion<Moves<S>>
export function stagger<const S extends object>(
    motion: S & Fits<S>,
    offset: Offset
): EachMotion<Moves<S>>
export function stagger(motions: unknown, offset: Offset): unknown {
    if (typeof offset !== 'function') seconds(offset, OFFSET)
    if (Array.isArray(motions))
        return node('stagger', stepsOf(motions, 'stagger()'), undefined, offset)
    const body =
        typeof motions === 'function'
            ? motions
            : alone(stepOf(motions, 'stagger()'))
    return new Node('each', body, undefined, offset, read, deal)
}

/** Plays `motion` `times` times in all; without a number, for ever. */
export function loop<const S extends Step>(
    motion: S & Fits<S>,
    times: number = Number.POSITIVE_INFINITY
): Result<S> {
    if (
        !(
            times >= 0 &&
            (Number.isInteger(times) || times === Number.POSITIVE_INFINITY)
        )
    )
        fail(
            'ANI_INVALID_NODE',
            __ANI_DEV__ ? '`times` must be a whole number >= 0.' : '',
            RangeError
        )
    return node(
        'loop',
        stepOf(motion, 'loop()'),
        undefined,
        times
    ) as unknown as Result<S>
}
