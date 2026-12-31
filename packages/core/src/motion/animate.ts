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
import { type How, isHow } from './how'
import { isFields } from './node'
import type { Run, RunResult } from './run'
import { Value } from './value'

declare const __ANI_DEV__: boolean

/** The transform functions an element's value has from the start, in the order they are written. */
const TRANSFORMS: readonly [string, number, string][] = [
    ['translateX', 0, 'px'],
    ['translateY', 0, 'px'],
    ['translateZ', 0, 'px'],
    ['scale', 1, ''],
    ['scaleX', 1, ''],
    ['scaleY', 1, ''],
    ['rotate', 0, 'deg'],
    ['rotateX', 0, 'deg'],
    ['rotateY', 0, 'deg'],
    ['rotateZ', 0, 'deg'],
    ['skewX', 0, 'deg'],
    ['skewY', 0, 'deg'],
]
const TRANSFORM = new Map(
    TRANSFORMS.map(([name, at, unit]) => [name, { at, unit }])
)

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
export interface Animation extends PromiseLike<RunResult> {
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
    /** The way each key moved last: a value that grows takes it on with it. */
    readonly ways = new Map<string, How | undefined>()
    private unbind: (() => void) | null = null
    private drawn = ''
    readonly element: Target

    constructor(element: Target, keys: readonly string[], from: Starts) {
        this.element = element
        this.value = make(element, keys, from, null)
    }

    /** Draws every key it was asked to move, and none other. */
    draw(): void {
        const signature = [...this.touched].join()
        if (signature === this.drawn && this.unbind !== null) return
        this.drawn = signature
        this.unbind?.()
        this.unbind = this.value.bind(this.element, lookOf(this.touched))
    }

    /** It has every key of `keys`, else a value that has them takes its place, from where this one is. */
    grow(keys: readonly string[], from: Starts): void {
        const now = this.value.value as Record<string, number>
        if (keys.every((key) => key in now)) return
        const old = this.value
        const speeds = old.velocity as Record<string, number>
        const targets = old.target as Record<string, number>
        const moving = old.status === 'PLAYING'
        this.unbind?.()
        this.unbind = null
        old.stop()
        this.value = make(
            this.element,
            [...Object.keys(now), ...keys],
            from,
            now
        )
        if (!moving) return
        // what was on its way goes on to where it went, at the speed it had
        for (const key of Object.keys(now)) {
            if (speeds[key] === 0 && targets[key] === now[key]) continue
            this.value.to(
                { [key]: targets[key] },
                {
                    transition: this.ways.get(key) as Transition | undefined,
                    velocity: { [key]: speeds[key] },
                }
            )
        }
        old.dispose()
    }
}

type Starts = { readonly [key: string]: number } | undefined

/** The elements moved so far: an element that goes takes its value with it. */
const moved = new WeakMap<Element, Moved>()

/** The value of an element: every transform function, and the keys asked for. */
function make(
    element: Target,
    keys: readonly string[],
    from: Starts,
    now: Readonly<Record<string, number>> | null
): Value {
    const initial: Record<string, number> = {}
    for (const [name, at] of TRANSFORMS) initial[name] = now?.[name] ?? at
    for (const key of keys)
        if (!(key in initial))
            initial[key] = now?.[key] ?? startOf(element, key, from)
    return new Value(initial, 1, {} as CoreOptions, true)
}

/** Where a key the element was never asked to move starts. */
function startOf(element: Target, key: string, from: Starts): number {
    const given = from?.[key]
    if (typeof given === 'number') return given
    const transform = TRANSFORM.get(key)
    if (transform !== undefined) return transform.at
    // a style the element writes itself, or the page gives it; a transform's would be a matrix
    const inline = parseFloat(styleOf(element.style, key))
    if (Number.isFinite(inline)) return inline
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
    for (const key of touched) if (!TRANSFORM.has(key)) draws.push(key)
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
    target: unknown,
    goal: { readonly [key: string]: number },
    how?: Transition | AnimateOptions
): Animation {
    if (!isFields(goal))
        fail(
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? 'ani.animate(target, goal): goal takes numbers by key.'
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
    const runs: Run[] = []
    const elements = elementsOf(target)
    for (let i = 0; i < elements.length; i++) {
        const element = elements[i]!
        let one = moved.get(element)
        if (one === undefined)
            moved.set(element, (one = new Moved(element, keys, from)))
        else one.grow(keys, from)
        for (const key of keys) {
            one.touched.add(key)
            one.ways.set(key, transition as unknown as How | undefined)
        }
        one.draw()
        // where it says to start from, it starts from there
        if (from !== undefined) {
            const own: Record<string, number> = {}
            for (const key in from) if (key in goal) own[key] = from[key]!
            one.value.set(own)
        }
        const wait = delay + i * stagger
        const motion = wait > 0 ? delayed(wait, goal, transition) : goal
        runs.push(
            one.value.to(
                motion,
                wait > 0 ? undefined : transition
            ) as unknown as Run
        )
    }
    return group(runs, elements)
}

/** The goal after `wait` seconds. */
const delayed = (
    wait: number,
    goal: Readonly<Record<string, number>>,
    transition: Transition | undefined
): unknown => delay(wait, to(goal, transition))

/** The timelines of one call as one. */
function group(runs: readonly Run[], elements: readonly Target[]): Animation {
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
        stop() {
            for (const element of elements) moved.get(element)?.value.stop()
        },
    }
}
