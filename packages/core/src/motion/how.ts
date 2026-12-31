import type { DampingRegime } from '~/physics/regime'
import {
    QUERY,
    QUERY_POSITION,
    QUERY_SPEED,
    QUERY_V0,
    QUERY_X0,
    regimeOf,
} from '~/physics/regime'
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
    /**
     * Where a motion this way from `from` to `to`, leaving at `velocity` a
     * second (a spring's; a curve leaves at rest), is `t` seconds in: the
     * same numbers a value computes, with nothing stored and nothing made.
     * Past `endsAt`, a value reads `to`.
     */
    at(t: number, from: number, to: number, velocity?: number): number
    /** Its speed a second at `t`. */
    velocityAt(t: number, from: number, to: number, velocity?: number): number
    /**
     * When it ends: a curve after `duration`; a spring once it stays within
     * `tolerance` (default 0.001 of place and of speed), as a value decides.
     * `Infinity` for a spring that never does in 1e4 seconds.
     */
    endsAt(
        from: number,
        to: number,
        velocity?: number,
        tolerance?: { readonly position?: number; readonly speed?: number }
    ): number
}

/** A spring: `ani.spring`. `follow` takes one. */
export interface SpringTransition extends Transition {
    readonly type: 'spring'
}

declare const INSTANT_WAY: unique symbol
/** `ani.instant`: no time at all. `follow` takes it to keep up with a hand. */
export interface InstantTransition extends Transition {
    readonly [INSTANT_WAY]: true
}

/** What `follow` moves by: a spring or `ani.instant`, never a curve. */
export type FollowTransition = SpringTransition | InstantTransition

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

    at(t: number, from: number, to: number, velocity = 0): number {
        const { spring } = this
        if (spring === null) {
            if (t >= this.duration) return to
            return (
                from + (to - from) * this.ease!(t > 0 ? t / this.duration : 0)
            )
        }
        if (t === Number.POSITIVE_INFINITY) return to
        const x0 = from - to
        return t > 0 ? to + spring.position(t, x0, velocity) : from
    }

    velocityAt(t: number, from: number, to: number, velocity = 0): number {
        const { spring } = this
        if (spring !== null)
            return t > 0 ? spring.velocity(t, from - to, velocity) : velocity
        const { duration } = this
        if (t >= duration || duration === 0) return 0
        // as a value measures a curve's speed
        const a = Math.max(0, t - 1e-5)
        const b = Math.min(duration, t + 1e-5)
        const ease = this.ease!
        return (
            ((to - from) * (ease(b / duration) - ease(a / duration))) / (b - a)
        )
    }

    endsAt(
        from: number,
        to: number,
        velocity = 0,
        tolerance?: { readonly position?: number; readonly speed?: number }
    ): number {
        const { spring } = this
        if (spring === null) return this.duration
        QUERY[QUERY_X0] = from - to
        QUERY[QUERY_V0] = velocity
        QUERY[QUERY_POSITION] = tolerance?.position ?? 1e-3
        QUERY[QUERY_SPEED] = tolerance?.speed ?? 1e-3
        return spring.settleTime()
    }
}

export const isHow = (value: unknown): value is How => value instanceof How

/** Seconds a definition may name: finite and >= 0. */
export function seconds(value: number, what: string): number {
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
): SpringTransition {
    const duration = options.duration ?? DEFAULT_DURATION
    const bounce = options.bounce ?? 0
    const key = `${duration},${bounce}`
    const known = WAYS.get(key)
    if (known !== undefined) return known as unknown as SpringTransition
    if (!(bounce > -1 && bounce < 1))
        fail(
            'ANI_INVALID_NODE',
            __ANI_DEV__
                ? `\`bounce\` must be a number between -1 and 1, received ${bounce}.`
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
    ) as unknown as SpringTransition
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

const straight: Curve = (progress) => progress

type Bezier = readonly [number, number, number, number]
/** Each name's control points and what CSS calls it. `linear` needs none. */
const NAMED: { readonly [name: string]: readonly [Bezier, string] } = {
    ease: [[0.25, 0.1, 0.25, 1], 'ease'],
    in: [[0.42, 0, 1, 1], 'ease-in'],
    out: [[0, 0, 0.58, 1], 'ease-out'],
    inOut: [[0.42, 0, 0.58, 1], 'ease-in-out'],
}

/** The control points of an ease as written, `null` for the straight one. */
export const pointsOf = (ease: unknown): Bezier | null =>
    Array.isArray(ease)
        ? (ease as unknown as Bezier)
        : (NAMED[ease as string]?.[0] ?? null)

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
    const duration = seconds(options.duration ?? DEFAULT_DURATION, DURATION)
    const ease = options.ease ?? 'ease'
    if (typeof ease === 'function')
        return new How(
            duration,
            null,
            ease,
            guarded(ease),
            null
        ) as unknown as Transition
    const key = `~${duration},${ease}`
    const known = WAYS.get(key)
    if (known !== undefined) return known as unknown as Transition
    const points = pointsOf(ease)
    return remember(
        key,
        new How(
            duration,
            null,
            ease,
            points === null ? straight : bezier(points),
            typeof ease === 'string'
                ? (NAMED[ease]?.[1] ?? ease)
                : `cubic-bezier(${ease.join()})`
        )
    ) as unknown as Transition
}

/** How a step moves when nothing says. */
export const DEFAULT = /*@__PURE__*/ spring() as unknown as How
/**
 * No time at all: `follow` puts the value where it is told, as a hand moves
 * it, and keeps the speed of the hand for what comes next.
 */
export const INSTANT = /*@__PURE__*/ new How(
    0,
    null,
    'instant',
    straight,
    'linear'
)
/** `ani.instant`: the way `follow` keeps up with a hand exactly. */
export const instant = INSTANT as unknown as InstantTransition
/** Straight: how `scrub` follows a step that names no way of moving. */
export const STRAIGHT = /*@__PURE__*/ new How(
    1,
    null,
    'linear',
    straight,
    'linear'
)
