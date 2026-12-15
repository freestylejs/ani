/**
 * The physical spring of perceptual duration and bounce (Apple's model: mass
 * 1, stiffness `(2π/D)²`). Pure closed forms: stateless, no clock, no DOM.
 */
import { createAniError } from '../error'
import { numericError } from '../error/numeric'
import {
    CriticalRegime,
    type DampingRegime,
    OverdampedRegime,
    QUERY,
    QUERY_POSITION,
    QUERY_SPEED,
    QUERY_V0,
    QUERY_X0,
    SETTLE_POSITION,
    SETTLE_SPEED,
    UnderdampedRegime,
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

/** A rejected input: `TypeError` for a wrong type, `RangeError` for a bad number (`numericError`). */
export function invalid(
    message: string,
    ...subjects: readonly unknown[]
): Error {
    return numericError(
        'ANI_INVALID_CONFIG',
        __ANI_DEV__ ? `[ani] ${message}` : '',
        ...subjects
    )
}

function assertInitialState(x0: number, v0: number): void {
    if (typeof x0 !== 'number' || !Number.isFinite(x0)) {
        throw invalid(
            __ANI_DEV__
                ? `spring initial displacement x0 must be finite, received ${String(x0)}.`
                : '',
            x0
        )
    }
    if (typeof v0 !== 'number' || !Number.isFinite(v0)) {
        throw invalid(
            __ANI_DEV__
                ? `spring initial velocity v0 must be finite, received ${String(v0)}.`
                : '',
            v0
        )
    }
}

function assertEvalArgs(t: number, x0: number, v0: number): void {
    if (typeof t !== 'number' || !Number.isFinite(t)) {
        throw invalid(
            __ANI_DEV__
                ? `spring time must be a finite number of seconds, received ${String(t)}.`
                : '',
            t
        )
    }
    assertInitialState(x0, v0)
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

/** A settle tolerance: a finite number > 0. */
function isTolerance(value: unknown): boolean {
    return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function invalidTolerance(tolerance: SettleTolerance): Error {
    return invalid(
        __ANI_DEV__ ? 'settle tolerances must be finite numbers > 0.' : '',
        tolerance.position ?? SETTLE_POSITION,
        tolerance.speed ?? SETTLE_SPEED
    )
}

class PhysicalSpring implements Spring {
    public readonly duration: number
    public readonly bounce: number
    public readonly omega: number
    public readonly zeta: number
    private readonly regime: DampingRegime

    public constructor(duration: number, bounce: number) {
        this.duration = duration
        this.bounce = bounce
        this.omega = (2 * Math.PI) / duration
        this.zeta = bounce >= 0 ? 1 - bounce : 1 / (1 + bounce)
        const alpha = this.zeta * this.omega
        const omega2 = this.omega * this.omega
        // ζ² − 1 factored so it keeps its bits as ζ → 1
        const g2 =
            bounce >= 0
                ? -omega2 * bounce * (2 - bounce)
                : (-omega2 * bounce * (2 + bounce)) /
                  ((1 + bounce) * (1 + bounce))
        this.regime =
            g2 < 0
                ? new UnderdampedRegime(alpha, omega2, g2, duration)
                : g2 === 0
                  ? new CriticalRegime(alpha, duration)
                  : new OverdampedRegime(alpha, omega2, g2, duration)
    }

    public at(t: number, x0: number, v0: number): number {
        assertEvalArgs(t, x0, v0)
        return t <= 0 ? x0 : this.regime.position(t, x0, v0)
    }

    public velocity(t: number, x0: number, v0: number): number {
        assertEvalArgs(t, x0, v0)
        return t <= 0 ? v0 : this.regime.velocity(t, x0, v0)
    }

    public settleTime(
        x0: number,
        v0: number,
        tolerance?: SettleTolerance
    ): number {
        assertInitialState(x0, v0)
        if (
            tolerance !== undefined &&
            (typeof tolerance !== 'object' || tolerance === null)
        ) {
            // a container that is not an object is a wrong type, whatever it is
            throw createAniError(
                TypeError,
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[ani] settle tolerance must be an object, received ${String(tolerance)}.`
                    : ''
            )
        }
        // the tolerances go straight from their fields to the query: a
        // default merged into a read would make the compiler box both
        QUERY[QUERY_X0] = x0
        QUERY[QUERY_V0] = v0
        QUERY[QUERY_POSITION] = SETTLE_POSITION
        QUERY[QUERY_SPEED] = SETTLE_SPEED
        if (tolerance !== undefined) {
            const position = tolerance.position
            if (position !== undefined && position !== null) {
                if (!isTolerance(position)) throw invalidTolerance(tolerance)
                QUERY[QUERY_POSITION] = position
            }
            const speed = tolerance.speed
            if (speed !== undefined && speed !== null) {
                if (!isTolerance(speed)) throw invalidTolerance(tolerance)
                QUERY[QUERY_SPEED] = speed
            }
        }
        return this.regime.settleTime()
    }
}

/**
 * A physical spring of perceptual `duration` and `bounce`. Throws
 * `ANI_INVALID_CONFIG` for a non-finite or out-of-range parameter.
 */
export function spring(options: SpringOptions): Spring {
    if (typeof options !== 'object' || options === null) {
        // a container that is not an object is a wrong type, whatever it is
        throw createAniError(
            TypeError,
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? `[ani] spring options must be an object, received ${String(options)}.`
                : ''
        )
    }
    const duration = options.duration
    const bounce = options.bounce ?? 0
    if (
        typeof duration !== 'number' ||
        !(duration >= MIN_DURATION) ||
        !(duration <= MAX_DURATION)
    ) {
        throw invalid(
            __ANI_DEV__
                ? `spring duration must be a number of seconds in [2^-64, 2^64], received ${String(duration)}.`
                : '',
            duration
        )
    }
    if (
        typeof bounce !== 'number' ||
        !Number.isFinite(bounce) ||
        bounce <= -1 ||
        bounce >= 1
    ) {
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
    if (
        typeof s !== 'object' ||
        s === null ||
        typeof s.settleTime !== 'function'
    ) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? `[ani] settleTime requires a Spring from physics.spring(), received ${String(s)}.`
                : ''
        )
    }
    return s.settleTime(x0, v0, tolerance)
}

/**
 * Perceptual progress `p(t) = min(1, s(t)/s(D))`, with the critically damped
 * step response `s(t) = 1 − (1 + ωt)e^(−ωt)`, `ω = 2π/D`. Monotone, exactly 1
 * at `t = D`, independent of bounce.
 */
export function perceptual(t: number, duration: number): number {
    if (typeof t !== 'number' || !Number.isFinite(t)) {
        throw invalid(
            __ANI_DEV__
                ? `perceptual time must be a finite number of seconds, received ${String(t)}.`
                : '',
            t
        )
    }
    if (
        typeof duration !== 'number' ||
        !Number.isFinite(duration) ||
        duration <= 0
    ) {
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
