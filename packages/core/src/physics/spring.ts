/**
 * The physical spring of perceptual duration and bounce (Apple's model: mass
 * 1, stiffness `(2π/D)²`). Pure closed forms: stateless, no clock, no DOM.
 */
import { numericError } from '../error/numeric'
import {
    type DampingRegime,
    QUERY,
    QUERY_POSITION,
    QUERY_SPEED,
    QUERY_V0,
    QUERY_X0,
    regimeOf,
    SETTLE_POSITION,
    SETTLE_SPEED,
} from './regime'

declare const __ANI_DEV__: boolean

export interface SpringOptions {
    /** Perceptual duration in seconds, finite and > 0. */
    readonly duration: number
    /**
     * Bounce, finite and strictly inside (-1, 1). `0` is critically damped,
     * positive values overshoot, negative values are overdamped.
     * @default 0
     */
    readonly bounce?: number | undefined
}

/** When a spring counts as settled: position (px) and speed (px/s). */
export interface SettleTolerance {
    /** @default 0.1 */
    readonly position?: number | undefined
    /** @default 1 */
    readonly speed?: number | undefined
}

export interface Spring {
    readonly duration: number
    readonly bounce: number
    /** Undamped angular frequency `2π/D`. */
    readonly omega: number
    /** Damping ratio: `1 − b` for `b ≥ 0`, `1/(1 + b)` for `b < 0`. */
    readonly zeta: number
    /**
     * Displacement from the target at time `t` (s), from the initial
     * displacement `x0` and velocity `v0`. `at(0) = x0`, `velocity(0) = v0`.
     */
    at(t: number, x0: number, v0: number): number
    /** Time derivative of `at`. */
    velocity(t: number, x0: number, v0: number): number
    /**
     * First time after which the displacement stays within
     * `tolerance.position` and the speed within `tolerance.speed` (defaults
     * 0.1 and 1): the last exit from both on the readings `at` and
     * `velocity`, to the ulp and up to their rounding (C-3.2), in bounded
     * work. `Infinity` beyond 1e4 seconds.
     */
    settleTime(x0: number, v0: number, tolerance?: SettleTolerance): number
}

function invalid(message: string, ...subjects: readonly unknown[]): Error {
    return numericError(
        'ANI_INVALID_CONFIG',
        __ANI_DEV__ ? `[ani] ${message}` : '',
        ...subjects
    )
}

/** The error of a reading or a query given a number that is not finite. */
function notFinite(t: number, x0: number, v0: number): Error {
    if (!Number.isFinite(t))
        return invalid(
            __ANI_DEV__
                ? `spring time must be a finite number of seconds, received ${String(t)}.`
                : '',
            t
        )
    if (!Number.isFinite(x0))
        return invalid(
            __ANI_DEV__
                ? `spring initial displacement x0 must be finite, received ${String(x0)}.`
                : '',
            x0
        )
    return invalid(
        __ANI_DEV__
            ? `spring initial velocity v0 must be finite, received ${String(v0)}.`
            : '',
        v0
    )
}

/** Whether all three are finite. */
function finite(t: number, x0: number, v0: number): boolean {
    return Number.isFinite(t) && Number.isFinite(x0) && Number.isFinite(v0)
}

/**
 * The range of a spring's duration (C-3.1): about 5e-20 s to 6e11 years. In
 * it, every power of `ω = 2π/duration` a reading or a settle query forms is a
 * normal double, so a reading is finite and a settle query is exact.
 */
// 2^-64 and 2^64, as literals: a consumer's bundler keeps an unused
// module-scope expression but drops an unused literal (C-1.4).
export const MIN_DURATION = 5.421010862427522e-20
export const MAX_DURATION = 1.8446744073709552e19

function assertTolerance(value: number): void {
    if (!(value > 0 && value < Infinity))
        throw invalid(
            __ANI_DEV__ ? 'settle tolerances must be finite numbers > 0.' : '',
            value
        )
}

export class PhysicalSpring implements Spring {
    public readonly duration: number
    public readonly bounce: number
    public readonly omega: number
    public readonly zeta: number
    /** @internal */
    readonly regime: DampingRegime

    public constructor(duration: number, bounce: number) {
        this.duration = duration
        this.bounce = bounce
        this.omega = (2 * Math.PI) / duration
        this.zeta = bounce >= 0 ? 1 - bounce : 1 / (1 + bounce)
        this.regime = regimeOf(duration, bounce)
    }

    public at(t: number, x0: number, v0: number): number {
        if (!finite(t, x0, v0)) throw notFinite(t, x0, v0)
        return t <= 0 ? x0 : this.regime.position(t, x0, v0)
    }

    public velocity(t: number, x0: number, v0: number): number {
        if (!finite(t, x0, v0)) throw notFinite(t, x0, v0)
        return t <= 0 ? v0 : this.regime.velocity(t, x0, v0)
    }

    public settleTime(
        x0: number,
        v0: number,
        tolerance?: SettleTolerance
    ): number {
        if (!finite(0, x0, v0)) throw notFinite(0, x0, v0)
        // the tolerances go straight from their fields to the query: a
        // default merged into a read would make the compiler box both
        QUERY[QUERY_X0] = x0
        QUERY[QUERY_V0] = v0
        QUERY[QUERY_POSITION] = SETTLE_POSITION
        QUERY[QUERY_SPEED] = SETTLE_SPEED
        if (tolerance !== undefined) {
            const position = tolerance.position
            if (position !== undefined) {
                assertTolerance(position)
                QUERY[QUERY_POSITION] = position
            }
            const speed = tolerance.speed
            if (speed !== undefined) {
                assertTolerance(speed)
                QUERY[QUERY_SPEED] = speed
            }
        }
        return this.regime.settleTime()
    }
}

/** Whether `s` is a spring of this module (a user's own `Spring` is called as it is given). */
export function ownSpring(s: Spring): s is PhysicalSpring {
    return s instanceof PhysicalSpring
}

/*
 * A settle time put off (C-3.2, lazily). A reading outside twice a tolerance
 * proves the settle time later, as long as the readings are far more exact
 * than the tolerance: the bounds below keep their rounding under a hundredth
 * of it, for the solver as for the reading. Outside them the settle time is
 * solved at once.
 */
/** 2^28: the largest term of a reading, per tolerance. */
const LARGEST_TERM = 268435456
/** The furthest phase (`ω·t`, radians): past it one ulp of time may turn it visibly. */
const LARGEST_PHASE = 4096
/** 2^-960: a tolerance below it is near the subnormal numbers. */
const LEAST_TOLERANCE = 1.0261342003245941e-289
/** 2^-48: sixteen ulps of a time, relative to it. */
const TIME_NOISE = 3.552713678800501e-15

/**
 * Whether the settle time of a leg from `x0` and `v0` at `start` may be put
 * off until `stillMoving` stops proving that it lies ahead.
 */
export function defersSettle(
    s: Spring,
    x0: number,
    v0: number,
    position: number,
    speed: number,
    start: number
): boolean {
    if (!ownSpring(s)) return false
    const w = s.omega
    const z = s.zeta
    const term = (Math.abs(x0) + Math.abs(v0) / w) * (2 + z)
    return (
        w >= 9.5367431640625e-7 &&
        w <= 1048576 &&
        z <= 1024 &&
        // near-critical modes nearly cancel
        !(z > 1 && z < 1.0000000001) &&
        term <= 1.2676506002282294e30 &&
        position >= LEAST_TOLERANCE &&
        speed >= LEAST_TOLERANCE &&
        term <= LARGEST_TERM * position &&
        term * w <= LARGEST_TERM * speed &&
        stillMoving(s, start, start, x0, v0, position, speed)
    )
}

/**
 * Whether the readings at `time` prove that a leg `defersSettle` put off is
 * not settled then: one of them is outside twice its tolerance, and too far
 * out for the leg to settle before the next double after `time` (its energy
 * only falls, which bounds how fast a reading moves). `false` proves nothing.
 */
export function stillMoving(
    s: PhysicalSpring,
    time: number,
    start: number,
    x0: number,
    v0: number,
    position: number,
    speed: number
): boolean {
    const w = s.omega
    const t = time - start
    if (!(t * w <= LARGEST_PHASE)) return false
    const reach =
        (Math.abs(v0) + w * Math.abs(x0)) *
        (Math.abs(time) + Math.abs(start)) *
        TIME_NOISE
    const x = Math.abs(t > 0 ? s.regime.position(t, x0, v0) : x0)
    if (x >= 2 * position && x >= reach) return true
    const v = Math.abs(t > 0 ? s.regime.velocity(t, x0, v0) : v0)
    return v >= 2 * speed && v >= (2 * s.zeta + 1) * w * reach
}

/**
 * A physical spring of perceptual `duration` and `bounce`. Throws
 * `ANI_INVALID_CONFIG` for a non-finite or out-of-range parameter.
 */
export function spring(options: SpringOptions): Spring {
    const duration = options.duration
    const bounce = options.bounce ?? 0
    if (!(duration >= MIN_DURATION && duration <= MAX_DURATION)) {
        throw invalid(
            __ANI_DEV__
                ? `spring duration must be a number of seconds in [2^-64, 2^64], received ${String(duration)}.`
                : '',
            duration
        )
    }
    if (!(bounce > -1 && bounce < 1)) {
        throw invalid(
            __ANI_DEV__
                ? `spring bounce must be a finite number strictly inside (-1, 1), received ${String(bounce)}.`
                : '',
            bounce
        )
    }
    return new PhysicalSpring(duration, bounce)
}

/** `settleTime` of a spring, as a free function. */
export function settleTime(
    s: Spring,
    x0: number,
    v0: number,
    tolerance?: SettleTolerance
): number {
    return s.settleTime(x0, v0, tolerance)
}

/**
 * Perceptual progress `p(t) = min(1, s(t)/s(D))`, with the critically damped
 * step response `s(t) = 1 − (1 + ωt)e^(−ωt)`, `ω = 2π/D`. Monotone, exactly 1
 * at `t = D`, independent of bounce.
 */
export function perceptual(t: number, duration: number): number {
    if (!Number.isFinite(t)) {
        throw invalid(
            __ANI_DEV__
                ? `perceptual time must be a finite number of seconds, received ${String(t)}.`
                : '',
            t
        )
    }
    if (!Number.isFinite(duration) || duration <= 0) {
        throw invalid(
            __ANI_DEV__
                ? `perceptual duration must be a finite number of seconds > 0, received ${String(duration)}.`
                : '',
            duration
        )
    }
    if (t <= 0) return 0
    if (t >= duration) return 1
    const u = (2 * Math.PI * t) / duration
    const s = 1 - (1 + u) * Math.exp(-u)
    return Math.min(1, s / PERCEPTUAL_END)
}

/**
 * `s(D) = 1 − (1 + 2π)e^(−2π)`, as the double nearest it: a literal is the
 * same on every engine (`Math.exp` may differ in the last bit) and a
 * consumer's bundler drops it when unused (C-1.4).
 */
const PERCEPTUAL_END = 0.986399068534425
