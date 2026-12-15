/**
 * Layout options: types, validation, defaults, timing curves and the
 * reduced-motion clamp. Pure: no DOM, no clock.
 */
import {
    BezierTimingFunction,
    LinearTimingFunction,
    type ReducedMotionPolicy,
    type TimingFunction,
    timing,
} from '@freestylejs/ani-core'
import { createAniError } from '@freestylejs/ani-core/adapter'
import { DEV } from './env'

/**
 * A layout motion layer: a timing curve or a physical spring (§5.1). A layer
 * without `type` (and without `timing`) inherits the kind of the layers
 * around it; `timing` or `type: 'timing'` selects the curve, `type: 'spring'`
 * the spring. `duration` never switches the kind.
 */
export type LayoutMotion = LayoutTimingMotion | LayoutSpringMotion

export interface LayoutTimingMotion {
    readonly type?: 'timing' | undefined
    /** Seconds, >= 0 (0 jumps). Default: 0.35. */
    readonly duration?: number | undefined
    /** Seconds, for a node at rest when the change happens. Default: 0. */
    readonly delay?: number | undefined
    /** A stateless core timing function. Default: `timing.easeOut()`. */
    readonly timing?: TimingFunction | undefined
    readonly bounce?: never
}

export interface LayoutSpringMotion {
    readonly type: 'spring'
    /** Perceptual duration in seconds, > 0. Default: 0.55. */
    readonly duration?: number | undefined
    /** Seconds, for a node at rest when the change happens. Default: 0. */
    readonly delay?: number | undefined
    /** Strictly inside (-1, 1); 0 is critically damped. Default: 0. */
    readonly bounce?: number | undefined
    readonly timing?: never
}

/** `true` animates position and size; `'position'` pins the size; `'size'` pins the position. */
export type LayoutMode = true | 'position' | 'size'

/** A point of the box as fractions of its size, 0–1. */
export interface LayoutAnchor {
    readonly x: number
    readonly y: number
}

export interface LayoutOptions {
    /** Default: `true`. */
    readonly layout?: LayoutMode
    /** Shared identity within the scope. */
    readonly layoutId?: string
    /** Keeps this point of the box on the same point of the parent participant. */
    readonly layoutAnchor?: LayoutAnchor
    /** Crossfade with an exiting node of the same `layoutId`. Default: `true`. */
    readonly layoutCrossfade?: boolean
    /** When given and unchanged since the previous flush, the node is not animated. */
    readonly layoutDependency?: unknown
    /** Semantic identity (§4.7); a change resets the participant to a fresh baseline. */
    readonly layoutKey?: unknown
    /**
     * Keep the corners' on-screen radius under scale, and blend it across a
     * `layoutId` handoff. Default: `true` with a `layoutId`, else `false`.
     */
    readonly radius?: boolean
    /**
     * Hint the compositor (`will-change: translate, scale`) while layout
     * moves the node, so its layer exists before the first moving frame and
     * is given back when the node rests. Ignored when the element has its
     * own inline `will-change`, and by the `'waapi'` engine, whose
     * animations the browser promotes itself. Default: `false`.
     */
    readonly promote?: boolean
    readonly motion?: LayoutMotion
}

/** A timing curve normalized to `e(0) = 0`, `e(1) = 1`. */
export interface Curve {
    value(tau: number): number
    slope(tau: number): number
    readonly slope0: number
}

/** A resolved timing motion: defaults applied, the curve normalized. */
export interface TimingMotion {
    readonly kind: 'timing'
    readonly duration: number
    readonly delay: number
    /** The timing function, compared by value (§5.7). */
    readonly timing: TimingFunction
    readonly curve: Curve
}

/** A resolved spring motion: defaults applied. */
export interface SpringMotion {
    readonly kind: 'spring'
    /** Perceptual duration, seconds. */
    readonly duration: number
    readonly delay: number
    readonly bounce: number
    /**
     * Reduced motion `{ maxDuration }` in force: the track's delay plus
     * settle time must fit (§9.4), searched at plan time.
     */
    readonly maxDuration: number | null
}

export type Motion = TimingMotion | SpringMotion

const DEFAULT_DURATION = 0.35
const DEFAULT_SPRING_DURATION = 0.55
const SLOPE_STEP = 1e-6

export function invalidOptions(kind: 'type' | 'range', message: string): Error {
    return createAniError(
        kind === 'type' ? TypeError : RangeError,
        'ANI_INVALID_OPTIONS',
        DEV ? `[ani-layout] ${message}` : ''
    )
}

/**
 * A rejected numeric option, by the rule errors.mdx states for every ani
 * error (the same rule as core's internal `numericError`): a `TypeError` when
 * any subject is not a number (a numeric string such as `'1'` included), a
 * `RangeError` when every subject is a number out of range. Code
 * `ANI_INVALID_OPTIONS`.
 */
export function invalidNumber(
    message: string,
    ...subjects: readonly unknown[]
): Error {
    return invalidOptions(
        subjects.some((subject) => typeof subject !== 'number')
            ? 'type'
            : 'range',
        message
    )
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false
    }
    const proto = Object.getPrototypeOf(value)
    return proto === Object.prototype || proto === null
}

export function assertKeys(
    value: Record<string, unknown>,
    allowed: readonly string[],
    label: string
): void {
    for (const key of Object.keys(value)) {
        if (!allowed.includes(key)) {
            throw invalidOptions(
                'type',
                DEV
                    ? `${label} has an unknown option "${key}"; allowed: ${allowed.join(', ')}.`
                    : ''
            )
        }
    }
}

function assertSeconds(value: unknown, name: string): void {
    if (
        value !== undefined &&
        (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
    ) {
        throw invalidNumber(
            DEV
                ? `motion.${name} must be a finite number of seconds >= 0, received ${String(value)}.`
                : '',
            value
        )
    }
}

const MOTION_KEYS = ['type', 'duration', 'delay', 'timing', 'bounce'] as const

/** One motion layer, on its own (§5.1); the merged result is checked by `validateMotionLayers`. */
export function validateMotion(value: unknown, label = 'motion'): void {
    if (value === undefined) return
    if (!isPlainObject(value)) {
        throw invalidOptions(
            'type',
            DEV ? `${label} must be an object, received ${String(value)}.` : ''
        )
    }
    assertKeys(value, MOTION_KEYS, label)
    const type = value.type
    if (type !== undefined && type !== 'timing' && type !== 'spring') {
        throw invalidOptions(
            'type',
            DEV
                ? `${label}.type must be 'timing' or 'spring', received ${String(type)}.`
                : ''
        )
    }
    assertSeconds(value.duration, 'duration')
    if (type === 'spring' && value.duration === 0) {
        throw invalidOptions(
            'range',
            DEV
                ? 'a spring motion needs a duration > 0 seconds; a timing motion jumps with duration 0.'
                : ''
        )
    }
    assertSeconds(value.delay, 'delay')
    if (value.bounce !== undefined) {
        if (type !== 'spring') {
            throw invalidOptions(
                'type',
                DEV
                    ? `${label}.bounce needs type: 'spring'; a timing motion has no bounce.`
                    : ''
            )
        }
        const b = value.bounce
        if (typeof b !== 'number' || !Number.isFinite(b) || b <= -1 || b >= 1) {
            throw invalidNumber(
                DEV
                    ? `${label}.bounce must be a finite number strictly inside (-1, 1), received ${String(b)}.`
                    : '',
                b
            )
        }
    }
    const fn = value.timing
    if (fn === undefined) return
    if (type === 'spring') {
        throw invalidOptions(
            'type',
            DEV
                ? `${label}.timing cannot be combined with type: 'spring'; a spring is set by duration and bounce.`
                : ''
        )
    }
    if (
        typeof fn !== 'object' ||
        fn === null ||
        typeof (fn as { step?: unknown }).step !== 'function'
    ) {
        throw invalidOptions(
            'type',
            DEV
                ? `${label}.timing must be a core timing function, received ${String(fn)}.`
                : ''
        )
    }
    if ((fn as TimingFunction).stateful === true) {
        throw invalidOptions(
            'type',
            DEV
                ? `${label}.timing must be stateless; a stateful timing such as timing.spring cannot be evaluated at an arbitrary time. Use type: 'spring' with the same { duration, bounce }.`
                : ''
        )
    }
    if (!Number.isFinite(curveOf(fn as TimingFunction).slope0)) {
        throw invalidOptions(
            'range',
            DEV
                ? `${label}.timing must start with a finite slope so a moving node keeps its velocity; a bezier with x1 = 0 and y1 ≠ 0 starts vertically.`
                : ''
        )
    }
}

/**
 * The merged motion of validated layers (§5.1): a spring needs a duration
 * > 0 once every layer is applied. Both engines accept either motion kind.
 */
export function validateMotionLayers(
    layers: readonly (LayoutMotion | undefined)[]
): void {
    const merged = mergeMotion(layers)
    if (merged.type === 'spring' && merged.duration === 0) {
        throw invalidOptions(
            'range',
            DEV
                ? 'a spring motion needs a duration > 0 seconds; a timing motion jumps with duration 0.'
                : ''
        )
    }
}

const OPTION_KEYS = [
    'layout',
    'layoutId',
    'layoutAnchor',
    'layoutCrossfade',
    'layoutDependency',
    'layoutKey',
    'radius',
    'promote',
    'motion',
] as const

export function validateLayoutOptions(value: unknown): void {
    if (value === undefined) return
    if (!isPlainObject(value)) {
        throw invalidOptions(
            'type',
            DEV
                ? `layout options must be an object, received ${String(value)}.`
                : ''
        )
    }
    assertKeys(value, OPTION_KEYS, 'layout options')
    const mode = value.layout
    if (
        mode !== undefined &&
        mode !== true &&
        mode !== 'position' &&
        mode !== 'size'
    ) {
        throw invalidOptions(
            'type',
            DEV
                ? `layout must be true, 'position' or 'size', received ${String(mode)}.`
                : ''
        )
    }
    const id = value.layoutId
    if (id !== undefined && (typeof id !== 'string' || id.length === 0)) {
        throw invalidOptions(
            'type',
            DEV
                ? `layoutId must be a non-empty string, received ${String(id)}.`
                : ''
        )
    }
    const anchor = value.layoutAnchor
    if (anchor !== undefined) {
        if (!isPlainObject(anchor)) {
            throw invalidOptions(
                'type',
                DEV
                    ? `layoutAnchor must be an object { x, y }, received ${String(anchor)}.`
                    : ''
            )
        }
        assertKeys(anchor, ['x', 'y'], 'layoutAnchor')
        for (const axis of ['x', 'y'] as const) {
            const n = anchor[axis]
            if (typeof n !== 'number' || !(n >= 0 && n <= 1)) {
                throw invalidNumber(
                    DEV
                        ? `layoutAnchor.${axis} must be a number from 0 to 1, received ${String(n)}.`
                        : '',
                    n
                )
            }
        }
    }
    for (const flag of ['layoutCrossfade', 'radius', 'promote'] as const) {
        const v = value[flag]
        if (v !== undefined && typeof v !== 'boolean') {
            throw invalidOptions(
                'type',
                DEV ? `${flag} must be a boolean, received ${String(v)}.` : ''
            )
        }
    }
    validateMotion(value.motion)
}

export function validateReducedMotion(
    policy: unknown,
    allowZero = false
): ReducedMotionPolicy {
    if (policy === undefined || policy === 'jump') return 'jump'
    if (policy === 'ignore') return 'ignore'
    const message = DEV
        ? `reducedMotion must be 'jump', 'ignore' or { maxDuration: number ${allowZero ? '>=' : '>'} 0 }, received ${String(policy)}.`
        : ''
    if (isPlainObject(policy)) {
        assertKeys(policy, ['maxDuration'], 'reducedMotion')
        const max = policy.maxDuration
        if (
            typeof max === 'number' &&
            Number.isFinite(max) &&
            (max > 0 || (allowZero && max === 0))
        ) {
            return { maxDuration: max }
        }
        // a wrong-typed (or missing) maxDuration is a TypeError, an
        // out-of-range number a RangeError
        throw invalidNumber(message, max)
    }
    throw invalidOptions('type', message)
}

/**
 * `dy/dx` of a cubic bezier at x = 0. With `p2.x = 0` the first derivatives
 * vanish and the ratio of the second ones (or of the third) is the limit.
 */
function bezierSlope0(fn: BezierTimingFunction): number {
    const { p2, p3 } = fn.opt
    if (p2.x > 0) return p2.y / p2.x
    if (p2.y !== 0) return Number.POSITIVE_INFINITY
    if (p3.x > 0) return p3.y / p3.x
    return p3.y === 0 ? 1 : Number.POSITIVE_INFINITY
}

/** Exact `raw′(0)` for core timings; `null` for a custom timing. */
function rawSlope0(fn: TimingFunction): number | null {
    if (fn instanceof LinearTimingFunction) return 1
    if (fn instanceof BezierTimingFunction) return bezierSlope0(fn)
    return null
}

/**
 * `e′(0)` of a custom timing from forward differences; `Infinity` when they
 * do not converge (a vertical start).
 */
function convergedSlope0(value: (tau: number) => number): number {
    const secant = (h: number) => (value(h) - value(0)) / h
    const coarse = secant(1e-5)
    const fine = secant(1e-6)
    if (!Number.isFinite(fine)) return Number.POSITIVE_INFINITY
    return Math.abs(fine - coarse) <= 1e-2 * Math.max(1, Math.abs(fine))
        ? fine
        : Number.POSITIVE_INFINITY
}

const curves = new WeakMap<TimingFunction, Curve>()

/** Structural equality of plain data, independent of key order. */
function sameData(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) return true
    if (
        typeof a !== 'object' ||
        typeof b !== 'object' ||
        a === null ||
        b === null ||
        Array.isArray(a) !== Array.isArray(b)
    ) {
        return false
    }
    const ak = Object.keys(a)
    const bk = Object.keys(b)
    if (ak.length !== bk.length) return false
    for (const key of ak) {
        if (!Object.hasOwn(b, key)) return false
        if (
            !sameData(
                (a as Record<string, unknown>)[key],
                (b as Record<string, unknown>)[key]
            )
        ) {
            return false
        }
    }
    return true
}

/**
 * Timings compared by value: the same class with equal `opt`, whatever its
 * key order, or, for a timing without `opt` (linear), equal own fields (a
 * timing written inline is a new object on every call).
 */
function sameTiming(a: unknown, b: unknown): boolean {
    if (a === b) return true
    if (
        typeof a !== 'object' ||
        typeof b !== 'object' ||
        a === null ||
        b === null ||
        a.constructor !== b.constructor
    ) {
        return false
    }
    return 'opt' in a || 'opt' in b
        ? 'opt' in a && 'opt' in b && sameData(a.opt, b.opt)
        : sameData(a, b)
}

let defaultTiming: TimingFunction | null = null

/**
 * The kind-level merge of motion layers, outermost first (§5.1), as one
 * layer with its kind explicit: a layer naming a kind (`type`, or `timing`
 * for the curve) switches to it, dropping the previous kind's `duration`,
 * `timing` and `bounce`; a layer without one inherits the kind; `delay`
 * merges on its own. The root kind is the timing curve. Fields stay absent
 * where no layer gave them (defaults are applied by `resolveMotion`).
 */
export function mergeMotion(
    layers: readonly (LayoutMotion | undefined)[]
): LayoutMotion {
    let kind: 'timing' | 'spring' = 'timing'
    let duration: number | undefined
    let delay: number | undefined
    let fn: TimingFunction | undefined
    let bounce: number | undefined
    for (const layer of layers) {
        if (!layer) continue
        const named =
            layer.type ?? (layer.timing === undefined ? undefined : 'timing')
        if (named !== undefined && named !== kind) {
            kind = named
            duration = undefined
            fn = undefined
            bounce = undefined
        }
        if (layer.duration !== undefined) duration = layer.duration
        if (layer.delay !== undefined) delay = layer.delay
        if (layer.timing !== undefined) fn = layer.timing
        if (layer.bounce !== undefined) bounce = layer.bounce
    }
    if (kind === 'spring') {
        return {
            type: 'spring',
            ...(duration !== undefined && { duration }),
            ...(delay !== undefined && { delay }),
            ...(bounce !== undefined && { bounce }),
        }
    }
    return {
        type: 'timing',
        ...(duration !== undefined && { duration }),
        ...(delay !== undefined && { delay }),
        ...(fn !== undefined && { timing: fn }),
    }
}

/** Whether layout owns the corners: `radius`, defaulting on for a shared `layoutId`. */
export function ownsRadius(options: LayoutOptions): boolean {
    return options.radius ?? options.layoutId !== undefined
}

/**
 * Whether two option sets draw the same track under the group's motion:
 * mode, anchor, effective motion and radius. A change of any of them
 * retargets a running track (§5.5); equal effective options keep it (§3.3
 * invariant 5), so `{}` and `{ motion: { delay: 0 } }` are the same track.
 * `layoutId`, `layoutCrossfade` and `layoutDependency` act at the flush and
 * never restart a track, except where a `layoutId` turns the radius default
 * on or off.
 */
export function sameTrackOptions(
    a: LayoutOptions,
    b: LayoutOptions,
    group?: LayoutMotion
): boolean {
    return (
        (a.layout ?? true) === (b.layout ?? true) &&
        a.layoutAnchor?.x === b.layoutAnchor?.x &&
        a.layoutAnchor?.y === b.layoutAnchor?.y &&
        ownsRadius(a) === ownsRadius(b) &&
        sameMotion(
            resolveMotion([group, a.motion]),
            resolveMotion([group, b.motion])
        )
    )
}

/**
 * Whether two motion layers draw the same track (§5.7): compared by their
 * effective value under the default root, a timing by its class and
 * parameters in any key order.
 */
export function sameLayoutMotion(
    a: LayoutMotion | undefined,
    b: LayoutMotion | undefined
): boolean {
    return a === b || sameMotion(resolveMotion([a]), resolveMotion([b]))
}

/** Effective motions compared by value (a timing by its class and parameters). */
export function sameMotion(a: Motion, b: Motion): boolean {
    if (a.kind !== b.kind || a.duration !== b.duration || a.delay !== b.delay)
        return false
    if (a.kind === 'spring') return a.bounce === (b as SpringMotion).bounce
    return sameTiming(a.timing, (b as TimingMotion).timing)
}

/**
 * A stateless timing normalized to run exactly 0 → 1, with one-slot memos.
 * Every channel of a node, and every node a commit started together, reads
 * the curve at the same τ in a frame (and its slope at the same τ in a
 * capture), so the last τ answers most reads. A memo only returns what the
 * evaluation it skips would return: results are bit-identical.
 */
class NormalizedCurve implements Curve {
    readonly #fn: TimingFunction
    readonly #context = { dt: 0, from: 0, to: 1, duration: 1 }
    readonly #r0: number
    readonly #r1: number
    #valueTau = Number.NaN
    #value = 0
    #slopeTau = Number.NaN
    #slope = 0
    readonly slope0: number

    constructor(fn: TimingFunction) {
        this.#fn = fn
        this.#r0 = this.#raw(0)
        this.#r1 = this.#raw(1)
        const exact = rawSlope0(fn)
        this.slope0 =
            exact === null
                ? convergedSlope0((tau) => this.#evaluate(tau))
                : exact + this.#r0 + (1 - this.#r1)
    }

    #raw(tau: number): number {
        return this.#fn.step(tau, this.#context).value
    }

    #evaluate(tau: number): number {
        if (tau <= 0) return 0
        if (tau >= 1) return 1
        return this.#raw(tau) - this.#r0 * (1 - tau) + (1 - this.#r1) * tau
    }

    value(tau: number): number {
        // NaN never matches, so the first read evaluates
        if (tau !== this.#valueTau) {
            this.#value = this.#evaluate(tau)
            this.#valueTau = tau
        }
        return this.#value
    }

    slope(tau: number): number {
        if (tau < 0 || tau > 1) return 0
        if (tau === 0) return this.slope0
        if (tau !== this.#slopeTau) {
            // the central difference evaluates around τ without touching the
            // value memo, which the frame's reads at τ itself still hit
            const lo = Math.max(0, tau - SLOPE_STEP)
            const hi = Math.min(1, tau + SLOPE_STEP)
            this.#slope = (this.#evaluate(hi) - this.#evaluate(lo)) / (hi - lo)
            this.#slopeTau = tau
        }
        return this.#slope
    }
}

/** The normalized curve of a stateless timing (cached per instance). */
export function curveOf(fn: TimingFunction): Curve {
    const cached = curves.get(fn)
    if (cached) return cached
    const curve = new NormalizedCurve(fn)
    curves.set(fn, curve)
    return curve
}

/**
 * The effective motion of validated layers (§5.1): the kind-level merge with
 * defaults (timing: ease-out, 0.35 s; spring: 0.55 s, bounce 0; delay 0).
 */
export function resolveMotion(
    layers: readonly (LayoutMotion | undefined)[]
): Motion {
    const merged = mergeMotion(layers)
    const delay = merged.delay ?? 0
    if (merged.type === 'spring') {
        return {
            kind: 'spring',
            duration: merged.duration ?? DEFAULT_SPRING_DURATION,
            delay,
            bounce: merged.bounce ?? 0,
            maxDuration: null,
        }
    }
    defaultTiming ??= timing.easeOut()
    const fn = merged.timing ?? defaultTiming
    return {
        kind: 'timing',
        duration: merged.duration ?? DEFAULT_DURATION,
        delay,
        timing: fn,
        curve: curveOf(fn),
    }
}

/**
 * Reduced motion `{ maxDuration }` (§9.4). Timing: delay and duration scaled
 * down to fit; shorter runs untouched. Spring: the bound is applied per track
 * at plan time, where the displacement and velocity are known.
 */
export function clampMotion(motion: Motion, maxDuration: number): Motion {
    if (motion.kind === 'spring') return { ...motion, maxDuration }
    const total = motion.delay + motion.duration
    if (total <= maxDuration) return motion
    const factor = maxDuration / total
    return {
        kind: 'timing',
        duration: motion.duration * factor,
        delay: motion.delay * factor,
        timing: motion.timing,
        curve: motion.curve,
    }
}
