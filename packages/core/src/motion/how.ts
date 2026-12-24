import type { DampingRegime } from '~/physics/regime'
import { regimeOf } from '~/physics/regime'
import { MAX_DURATION, MIN_DURATION } from '~/physics/spring'
import { BezierTimingFunction } from '~/timing/bezier'
import { DURATION, fail, report, shown } from './fault'

declare const __ANI_DEV__: boolean

/** Progress in, eased progress out. */
export type Curve = (progress: number) => number

/** The CSS curves by name, four bezier numbers, or a function. */
export type Ease =
    | 'linear'
    | 'ease'
    | 'in'
    | 'out'
    | 'inOut'
    | readonly [x1: number, y1: number, x2: number, y2: number]
    | Curve

declare const HOW: unique symbol
/** A way of moving, from `ani.spring` or `ani.curve`. Name it once, use it anywhere. */
export interface Transition {
    readonly [HOW]: true
    readonly type: 'spring' | 'curve'
    /** The seconds a step that moves this way takes up. */
    readonly duration: number
}

/**
 * What a `Transition` is. Ways written alike are one object (`WAYS`), so
 * "moves the same way" is `===`, and everything the physics remembers by
 * spring is shared by every value that names the same one.
 */
export class How {
    readonly type: 'spring' | 'curve'
    readonly duration: number
    /** The damping regime of a spring, `null` for a curve. */
    readonly spring: DampingRegime | null
    /** A spring's bounce, or a curve's ease as written. */
    readonly shape: unknown
    /** The easing of a curve, `null` for a spring. */
    readonly ease: Curve | null
    /** What the browser calls the same curve, `null` where it has no name. */
    readonly css: string | null

    constructor(
        duration: number,
        spring: DampingRegime | null,
        shape: unknown,
        ease: Curve | null,
        css: string | null
    ) {
        this.type = spring === null ? 'curve' : 'spring'
        this.duration = duration
        this.spring = spring
        this.shape = shape
        this.ease = ease
        this.css = css
        Object.freeze(this)
    }
}

export const isHow = (value: unknown): value is How => value instanceof How

/** Seconds a definition may name: finite and >= 0. */
export function seconds(value: unknown, what: string): number {
    if (typeof value !== 'number')
        fail(
            'ANI_INVALID_NODE',
            __ANI_DEV__
                ? `${what} must be a number of seconds, received ${shown(value)}.`
                : ''
        )
    if (!(value >= 0 && value < Number.POSITIVE_INFINITY))
        fail(
            'ANI_INVALID_NODE',
            __ANI_DEV__
                ? `${what} must be finite and >= 0, received ${value}.`
                : '',
            RangeError
        )
    return value
}

/** Rejects a field that is none of the two `who` takes. */
function takes(options: object, a: string, b: string, who: string): void {
    for (const name in options)
        if (name !== a && name !== b)
            fail(
                'ANI_INVALID_NODE',
                __ANI_DEV__
                    ? `${who} takes \`${a}\` and \`${b}\`, received \`${name}\`.`
                    : ''
            )
}

/** Ways already made, by what they were written as. Bounded: a full table starts over. */
const WAYS = /*@__PURE__*/ new Map<string, How>()
const WAY_LIMIT = 256

function remember(key: string, how: How): How {
    if (WAYS.size >= WAY_LIMIT) WAYS.clear()
    WAYS.set(key, how)
    return how
}

const DEFAULT_DURATION = 0.5

/**
 * A spring. `duration` is how long it feels (it settles later), `bounce` from
 * -1 to 1 is how far it overshoots: 0 not at all.
 */
export function spring(
    options: { readonly duration?: number; readonly bounce?: number } = {}
): Transition {
    const duration = options.duration ?? DEFAULT_DURATION
    const bounce = options.bounce ?? 0
    takes(options, 'duration', 'bounce', 'spring()')
    const key = `${duration},${bounce}`
    if (typeof duration === 'number' && typeof bounce === 'number') {
        const known = WAYS.get(key)
        if (known !== undefined) return known as unknown as Transition
    }
    if (!(typeof bounce === 'number' && bounce > -1 && bounce < 1))
        fail(
            'ANI_INVALID_NODE',
            __ANI_DEV__
                ? `\`bounce\` must be a number between -1 and 1, received ${shown(bounce)}.`
                : '',
            RangeError
        )
    seconds(duration, DURATION)
    if (!(duration >= MIN_DURATION && duration <= MAX_DURATION))
        fail(
            'ANI_INVALID_NODE',
            __ANI_DEV__
                ? 'a spring needs a `duration` above 0: use ani.set(...) for a change that takes no time.'
                : '',
            RangeError
        )
    return remember(
        key,
        new How(duration, regimeOf(duration, bounce), bounce, null, null)
    ) as unknown as Transition
}

/**
 * Keys and items that move together ask for the same progress: it is worked
 * out once. (The last answer is kept, so this is exact.)
 */
function once(ease: Curve): Curve {
    let asked = Number.NaN
    let answer = 0
    return (progress) => {
        if (progress !== asked) {
            answer = ease(progress)
            asked = progress
        }
        return answer
    }
}

type Bezier = readonly [number, number, number, number]
/** Each name's control points and what CSS calls it. `linear` needs none. */
const NAMED: { readonly [name: string]: readonly [Bezier, string] } = {
    ease: [[0.25, 0.1, 0.25, 1], 'ease'],
    in: [[0.42, 0, 1, 1], 'ease-in'],
    out: [[0, 0, 0.58, 1], 'ease-out'],
    inOut: [[0.42, 0, 0.58, 1], 'ease-in-out'],
}

const isBezier = (value: unknown): value is Bezier =>
    Array.isArray(value) && value.length === 4

/** The control points of an ease as written, `null` for the straight one. */
export const pointsOf = (ease: unknown): Bezier | null =>
    isBezier(ease) ? ease : (NAMED[ease as string]?.[0] ?? null)

function bezier(points: Bezier): Curve {
    const curve = new BezierTimingFunction({
        p2: { x: points[0], y: points[1] },
        p3: { x: points[2], y: points[3] },
    })
    return once((progress) => curve.ease(progress))
}

/** An application's own curve: an error in it is told, and the step goes straight there. */
const OWN = /*@__PURE__*/ new WeakMap<Curve, Curve>()
function guarded(ease: Curve): Curve {
    let known = OWN.get(ease)
    if (known === undefined) {
        known = once((progress) => {
            try {
                const at = ease(progress)
                if (Number.isFinite(at)) return at
                fail(
                    'ANI_INVALID_NODE',
                    __ANI_DEV__
                        ? `an \`ease\` gives finite numbers, received ${shown(at)} for ${progress}.`
                        : '',
                    RangeError
                )
            } catch (error) {
                report(error)
                return progress
            }
        })
        OWN.set(ease, known)
    }
    return known
}

/** A curve: arrives after exactly `duration` seconds. */
export function curve(
    options: { readonly duration?: number; readonly ease?: Ease } = {}
): Transition {
    takes(options, 'duration', 'ease', 'curve()')
    const duration = seconds(options.duration ?? DEFAULT_DURATION, DURATION)
    const ease: unknown = options.ease ?? 'ease'
    if (typeof ease === 'function')
        return new How(
            duration,
            null,
            ease,
            guarded(ease as Curve),
            null
        ) as unknown as Transition
    const key = `~${duration},${typeof ease === 'string' || isBezier(ease) ? String(ease) : ''}`
    const known = WAYS.get(key)
    if (known !== undefined) return known as unknown as Transition
    let made: How | undefined
    if (ease === 'linear')
        made = new How(duration, null, ease, (progress) => progress, 'linear')
    else if (isBezier(ease))
        made = new How(
            duration,
            null,
            ease,
            bezier(ease),
            `cubic-bezier(${ease.join()})`
        )
    else if (typeof ease === 'string' && Object.hasOwn(NAMED, ease)) {
        const [points, css] = NAMED[ease]!
        made = new How(duration, null, ease, bezier(points), css)
    }
    if (made === undefined)
        fail(
            'ANI_INVALID_NODE',
            __ANI_DEV__
                ? `\`ease\` takes 'linear', 'ease', 'in', 'out', 'inOut', four bezier numbers or a function, received ${shown(ease)}.`
                : ''
        )
    return remember(key, made) as unknown as Transition
}

/** How a step moves when nothing says. */
export const DEFAULT = /*@__PURE__*/ spring() as unknown as How
/** Straight: how `scrub` follows a step that names no way of moving. */
export const STRAIGHT = /*@__PURE__*/ straight()

function straight(): How {
    return new How(1, null, 'linear', (progress) => progress, 'linear')
}
