/**
 * `ani.animate(element, goal, how)`: a motion put straight on elements, the
 * way Motion's `animate` is written. Each element is given one value of its
 * own, kept as long as the element is, so a second call goes on from where
 * the first one left it, at the speed it has. Its keys are styles and
 * transform functions; those the element was never asked to move are not
 * written. It names no engine, so the browser draws what it moves by itself.
 */

import type { CoreOptions } from './core'
import { type AniStyle, lookWith, textWith } from './css'
import { fail, shown } from './fault'
import { delay, to } from './grammar'
import type { Transition } from './how'
import { isHow } from './how'
import { isFields } from './node'
import type { Run, RunResult } from './run'
import type { CustomName, StyleName } from './styles'
import { Value } from './value'

declare const __ANI_DEV__: boolean

/** The transform functions an element's value has from the start, in the order they are written. */
const TRANSFORMS: readonly [string, number, string][] = [
    ['translate', 0, 'px'],
    ['translateX', 0, 'px'],
    ['translateY', 0, 'px'],
    ['translateZ', 0, 'px'],
    ['scale', 1, ''],
    ['scaleX', 1, ''],
    ['scaleY', 1, ''],
    ['scaleZ', 1, ''],
    ['rotate', 0, 'deg'],
    ['rotateX', 0, 'deg'],
    ['rotateY', 0, 'deg'],
    ['rotateZ', 0, 'deg'],
    ['skew', 0, 'deg'],
    ['skewX', 0, 'deg'],
    ['skewY', 0, 'deg'],
]
let transforms: Map<string, { at: number; unit: string }> | null = null
/** Made at the first call, so that importing the module keeps nothing. */
const transformOf = (key: string) =>
    (transforms ??= new Map(
        TRANSFORMS.map(([name, at, unit]) => [name, { at, unit }])
    )).get(key)

/** The transform functions `ani.animate` writes into one transform. */
type TransformKey =
    | 'translate'
    | 'translateX'
    | 'translateY'
    | 'translateZ'
    | 'scale'
    | 'scaleX'
    | 'scaleY'
    | 'scaleZ'
    | 'rotate'
    | 'rotateX'
    | 'rotateY'
    | 'rotateZ'
    | 'skew'
    | 'skewX'
    | 'skewY'

/** Where `ani.animate` moves an element: transform functions and styles, by name, as numbers. */
export type AnimateGoal = {
    readonly [K in TransformKey | StyleName | CustomName]?: number
}

/** What `ani.animate` moves: an element, a list of them, or a selector. */
export type AnimateTarget = Element | ArrayLike<Element> | string

/** What `ani.animate` takes beside the goal. */
export interface AnimateOptions {
    readonly transition?: Transition | undefined
    /** Seconds before it starts. */
    readonly delay?: number | undefined
    /** Seconds between one element of a list and the next. */
    readonly stagger?: number | undefined
    /** Where keys start that the element was never asked to move: by default its inline style, its own style for what is not a transform, else nothing moved. */
    readonly from?: { readonly [key: string]: number } | undefined
}

/** What `ani.animate` gives back: it can be awaited, and stopped. */
export interface AniAnimation extends PromiseLike<RunResult> {
    readonly finished: Promise<RunResult>
    /** Stops every element where it is. */
    stop(): void
}

type Target = Element & { readonly style: CSSStyleDeclaration }

/** One element, and the value that moves it. */
class Moved {
    value: Value
    /** The keys it was asked to move, in the order they came. */
    readonly touched = new Set<string>()
    private unbind: (() => void) | null = null
    private drawn = ''
    readonly element: Target

    constructor(element: Target, keys: readonly string[], from: Starts) {
        this.element = element
        this.value = make(element, keys, from)
    }

    /** Draws every key it was asked to move, and none other. */
    draw(): void {
        const signature = [...this.touched].join()
        if (signature === this.drawn && this.unbind !== null) return
        this.drawn = signature
        this.unbind?.()
        this.unbind = this.value.bind(this.element, lookOf(this.touched))
    }

    /** It has every key of `keys`, else its value takes them on: what moves goes on as it did. */
    grow(keys: readonly string[], from: Starts): void {
        const now = this.value.value as Record<string, number>
        let more: Record<string, number> | null = null
        for (const key of keys)
            if (!(key in now))
                (more ??= {})[key] = startOf(this.element, key, from)
        if (more === null) return
        this.unbind?.()
        this.unbind = null
        this.value.extend(more as never)
    }
}

type Starts = { readonly [key: string]: number } | undefined

/** The elements moved so far: an element that goes takes its value with it. */
const moved = new WeakMap<Element, Moved>()

/** The value of an element: every transform function, and the keys asked for. */
function make(element: Target, keys: readonly string[], from: Starts): Value {
    const initial: Record<string, number> = {}
    for (const key of keys) initial[key] = startOf(element, key, from)
    return new Value(initial, 1, {} as CoreOptions, true)
}

/** Where a key the element was never asked to move starts. */
function startOf(element: Target, key: string, from: Starts): number {
    const given = from?.[key]
    if (typeof given === 'number') return given
    const transform = transformOf(key)
    if (transform !== undefined) return transform.at
    // a style the element writes itself, or the page gives it; a transform's would be a matrix
    const written = styleOf(element.style, key)
    const inline = parseFloat(written)
    // 50% is not 50px: such a one is read as the page works it out
    if (Number.isFinite(inline) && /^-?[\d.e+-]+(px)?$/.test(written.trim()))
        return inline
    if (typeof getComputedStyle === 'function') {
        const own = parseFloat(styleOf(getComputedStyle(element), key))
        if (Number.isFinite(own)) return own
    }
    return key === 'opacity' ? 1 : 0
}

const styleOf = (style: CSSStyleDeclaration, key: string): string =>
    key.startsWith('--')
        ? style.getPropertyValue(key)
        : String((style as unknown as Record<string, unknown>)[key] ?? '')

/** How an element is drawn: the transform functions it was asked to move, in order, and each other key as its style. */
const looks = new Map<string, AniStyle>()
function lookOf(touched: ReadonlySet<string>): AniStyle {
    const signature = [...touched].sort().join()
    const known = looks.get(signature)
    if (known !== undefined) return known
    const strings: string[] = ['']
    const keys: string[] = []
    const draws: string[] = []
    for (const [name, , unit] of TRANSFORMS) {
        if (!touched.has(name)) continue
        strings[strings.length - 1] += `${keys.length > 0 ? ' ' : ''}${name}(`
        keys.push(name)
        strings.push(`${unit})`)
    }
    for (const key of touched)
        if (transformOf(key) === undefined) draws.push(key)
    const look = lookWith(
        keys.length > 0 ? { transform: textWith(strings, keys) } : {},
        draws
    )
    looks.set(signature, look)
    return look
}

/** The elements a target names. */
function elementsOf(target: unknown): Target[] {
    if (typeof target === 'string') {
        if (typeof document !== 'object') return []
        return Array.from(document.querySelectorAll(target)) as Target[]
    }
    if (isElement(target)) return [target as Target]
    if (target !== null && typeof target === 'object' && 'length' in target)
        return Array.from(target as ArrayLike<Target>)
    fail(
        'ANI_INVALID_OPTIONS',
        __ANI_DEV__
            ? `ani.animate takes an element, a list of them or a selector, received ${shown(target)}.`
            : ''
    )
}

const isElement = (target: unknown): boolean =>
    target !== null &&
    typeof target === 'object' &&
    'style' in target &&
    typeof (target as { style: unknown }).style === 'object'

/** Moves elements to `goal`: from where they are, at the speed they have. */
export function animate(
    target: AnimateTarget,
    goal: AnimateGoal,
    how?: Transition | AnimateOptions
): AniAnimation {
    if (!isFields(goal))
        fail(
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? 'ani.animate(target, goal): goal takes numbers by key.'
                : ''
        )
    // a key named as Motion names it: the style it would write does not exist
    for (const key of ['x', 'y', 'z'])
        if (key in goal)
            fail(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `ani.animate: \`${key}\` is no style; write \`translate${key.toUpperCase()}\`.`
                    : ''
            )
    const options: AnimateOptions =
        how === undefined
            ? {}
            : isHow(how)
              ? { transition: how as unknown as Transition }
              : (how as AnimateOptions)
    const { transition, delay = 0, stagger = 0, from } = options
    const keys = Object.keys(goal)
    const elements = elementsOf(target)
    // every element is read before any is written: a read after a write makes the page work its styles out again
    const ones: Moved[] = []
    for (const element of elements) {
        let one = moved.get(element)
        if (one === undefined)
            moved.set(element, (one = new Moved(element, keys, from)))
        else one.grow(keys, from)
        ones.push(one)
    }
    const runs: Run[] = []
    for (let i = 0; i < ones.length; i++) {
        const one = ones[i]!
        for (const key of keys) one.touched.add(key)
        one.draw()
        // where it says to start from, it starts from there
        if (from !== undefined) {
            const own: Record<string, number> = {}
            for (const key in from) if (key in goal) own[key] = from[key]!
            one.value.set(own)
        }
        const wait = delay + i * stagger
        const motion =
            wait > 0
                ? delayed(
                      wait,
                      goal as Readonly<Record<string, number>>,
                      transition
                  )
                : goal
        runs.push(
            one.value.to(
                motion,
                wait > 0 ? undefined : transition
            ) as unknown as Run
        )
    }
    return group(runs, ones)
}

/** The goal after `wait` seconds. */
const delayed = (
    wait: number,
    goal: Readonly<Record<string, number>>,
    transition: Transition | undefined
): unknown => delay(wait, to(goal, transition))

/** The timelines of one call as one. */
function group(runs: readonly Run[], ones: readonly Moved[]): AniAnimation {
    let finished: Promise<RunResult> | null = null
    const all = (): Promise<RunResult> =>
        (finished ??=
            runs.length === 1
                ? runs[0]!.finished
                : Promise.all(runs.map((run) => run.finished)).then(
                      (results) =>
                          results.every((r) => r === 'ended')
                              ? 'ended'
                              : results.find((r) => r !== 'ended')!
                  ))
    return {
        get finished() {
            return all()
        },
        then(resolve, reject) {
            return all().then(resolve, reject)
        },
        /** What this call moves stops; what other calls move goes on. */
        stop() {
            for (let i = 0; i < runs.length; i++)
                ones[i]!.value.stopRun(runs[i]!)
        },
    }
}
