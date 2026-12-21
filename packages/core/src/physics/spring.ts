/**
 * The physical spring of perceptual duration and bounce (Apple's model: mass
 * 1, stiffness `(2π/D)²`). Pure closed forms: stateless, no clock, no DOM.
 */
import { createAniError } from '../error'
import { numericError } from '../error/numeric'
import { getterOf, guardEpoch } from '../utils/array'
import {
    CriticalRegime,
    type DampingRegime,
    dampingGap,
    OverdampedRegime,
    QUERY,
    QUERY_POSITION,
    QUERY_SPEED,
    QUERY_V0,
    QUERY_X0,
    SETTLE_POSITION,
    SETTLE_SPEED,
    UnderdampedRegime,
    wordsOf,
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

const hasOwn = Object.hasOwn
const prototypeOf = Object.getPrototypeOf
/**
 * Whether `o` (an ordinary object) holds `value` as its own data property
 * `key`, looked at without running user code: an accessor there, whatever
 * its getter would return, counts as a change (reading it runs the getter,
 * which `o[key]` would run where base did).
 */
function holds(o: object, key: string, value: unknown): boolean {
    return (
        hasOwn(o, key) &&
        getterOf(o, key) === undefined &&
        (o as Record<string, unknown>)[key] === value
    )
}

/**
 * What the lazy settle certificate reads of a `PhysicalSpring`, by instance,
 * copied at construction: the public fields are writable at runtime and the
 * solver never reads them, so a certificate must not either. Held apart from
 * the instance so it has the fields it had; `CORES.get` of a Proxy runs no
 * trap and finds nothing.
 */
interface SpringCore {
    readonly omega: number
    readonly zeta: number
    readonly regime: DampingRegime
}
const CORES = /*@__PURE__*/ new WeakMap<object, SpringCore>()

/** The core of a spring this module built, `undefined` for anything else. */
function coreOf(s: unknown): SpringCore | undefined {
    return typeof s === 'object' && s !== null ? CORES.get(s) : undefined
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
        const g2 = dampingGap(bounce, omega2)
        this.regime =
            g2 < 0
                ? new UnderdampedRegime(alpha, omega2, g2, duration)
                : g2 === 0
                  ? new CriticalRegime(alpha, duration)
                  : new OverdampedRegime(alpha, omega2, g2, duration)
        CORES.set(this, {
            omega: this.omega,
            zeta: this.zeta,
            regime: this.regime,
        })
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

const ORIGINAL_SETTLE = /*@__PURE__*/ ownMethod('settleTime')
const ORIGINAL_AT = /*@__PURE__*/ ownMethod('at')

/** `PhysicalSpring.prototype[key]` as the class defined it (read at load). */
function ownMethod(key: 'at' | 'settleTime'): unknown {
    return PhysicalSpring.prototype[key]
}

/**
 * Whether `s.settleTime(...)` would run this module's own solver on the
 * regime built at construction: the exact prototype, no own override, the
 * prototype's own method and the original regime, each a data property (no
 * getter runs, and no trap: `s` is no Proxy, its prototype an ordinary
 * object).
 */
function untouched(s: PhysicalSpring, core: SpringCore): boolean {
    return settlesOwn(s) && holds(s, 'regime', core.regime)
}

/**
 * Whether `s.at(...)` would run this module's own `at` on the regime built
 * at construction (looked at as above).
 */
function evaluatesPurely(s: PhysicalSpring, core: SpringCore): boolean {
    return (
        prototypeOf(s) === PhysicalSpring.prototype &&
        !hasOwn(s, 'at') &&
        holds(PhysicalSpring.prototype, 'at', ORIGINAL_AT) &&
        holds(s, 'regime', core.regime)
    )
}

/**
 * Whether `s.settleTime(...)` runs this module's `settleTime` (on whatever
 * regime `s` holds): a branded spring of the exact prototype, without an
 * own `settleTime`, whose prototype holds the original as a data property.
 * Its arguments then reach no user code. Runs no user code itself.
 */
function settlesOwn(s: PhysicalSpring): boolean {
    return (
        prototypeOf(s) === PhysicalSpring.prototype &&
        !hasOwn(s, 'settleTime') &&
        holds(PhysicalSpring.prototype, 'settleTime', ORIGINAL_SETTLE)
    )
}

// 2^20: the largest term magnitude per tolerance a certificate accepts
const CERT_TERMS = 1048576
// 1 - 1e-6: absorbs the bound's own rounding
const CERT_SHRINK = 0.999999
// 2^-960: below it an absolute ulp (2^-1074) is no longer far below the
// margin, and the energy bound may underflow to 0 (L = Infinity)
const CERT_FLOOR = 1.0261342003245941e-289

/**
 * The query of a certificate, `[x0, v0, P, V]`, and the bound `L` the last
 * `certify` that returned `true` found, at `CERT_L` (read before any other
 * certify runs): a scratch, so no double is boxed on the way into or out of
 * a call.
 */
export const CERT = /*@__PURE__*/ new Float64Array(5)
export const CERT_L = 4

/**
 * Finds a time `L > 0` such that `settleTime(x0, v0, { position: P, speed:
 * V })` of a spring of private `omega`/`zeta` is certainly `> L`, into
 * `CERT[CERT_L]`; `false` is no certificate. With the energy `E = v0² + ω²x0²` non-increasing,
 * `|x'| <= M` and `|x''| <= (2ζ+1)ωM` for `M = |v0| + ω|x0| >= √E`: on
 * `[0, L]` the true `|x|` stays `>= 2P` (or `|x'| >= 2V`) while the evaluated
 * reading's error is far below `P` (`V`), so the solver, whose every finite
 * exit is a time it evaluated as inside, cannot return a time in `[0, L]`.
 */
function certify(w: number, z: number): boolean {
    const x0 = CERT[0]!
    const v0 = CERT[1]!
    const P = CERT[2]!
    const V = CERT[3]!
    if (!(w >= 9.5367431640625e-7 && w <= 1048576 && z <= 1048576)) return false
    if (z > 1 && z < 1.0000000001) return false
    const ax = Math.abs(x0)
    const av = Math.abs(v0)
    if (!(ax <= 1.2676506002282294e30 && av <= 1.2676506002282294e30))
        return false
    const M = av + w * ax
    // subnormal state: the bound's own arithmetic may underflow
    if (!(M >= CERT_FLOOR)) return false
    const terms = (ax + av / w) * (2 + z)
    let L = 0
    if (ax > 2 * P && P >= CERT_FLOOR && terms <= CERT_TERMS * P)
        L = ((ax - 2 * P) / M) * CERT_SHRINK
    if (av > 2 * V && V >= CERT_FLOOR && terms * w <= CERT_TERMS * V) {
        const Lv = ((av - 2 * V) / ((2 * z + 1) * w * M)) * CERT_SHRINK
        if (Lv > L) L = Lv
    }
    if (!(L > 0)) return false
    CERT[CERT_L] = L
    return true
}

/**
 * A certified lower bound `L` on the settle time of a `physics.spring`
 * (0: none, and always 0 for any other spring), from its private state. For
 * finite `x0`, `v0` and tolerances `P`, `V` > 0.
 */
export function settleLowerBound(
    s: Spring,
    x0: number,
    v0: number,
    P: number,
    V: number
): number {
    CERT[0] = x0
    CERT[1] = v0
    CERT[2] = P
    CERT[3] = V
    const core = coreOf(s)
    return core !== undefined && certify(core.omega, core.zeta)
        ? CERT[CERT_L]!
        : 0
}

/**
 * Whether a channel may defer the settle time of the query in `CERT`
 * (C-3.2, lazily): `true`, with its certified bound `L` in `CERT[CERT_L]`,
 * when `s.settleTime(x0, v0, { position: P, speed: V })` would run this
 * module's solver on the spring's construction regime, so that
 * `solveSettle` later returns exactly what that call returns now; else the
 * caller calls `settleTime` as usual.
 */
export function deferrableSettle(s: Spring): boolean {
    const core = coreOf(s)
    if (core === undefined || !certify(core.omega, core.zeta)) return false
    // the untouched check reads `s.regime`, which user code may have made
    // an accessor that drives another channel (a certificate of its own):
    // the bound is put back once it has returned
    const L = CERT[CERT_L]!
    const epoch = guardEpoch()
    let clean: boolean
    if (epoch !== -1 && epoch === untouchedEpoch && s === untouchedSpring) {
        clean = untouchedKept
    } else {
        clean = untouched(s as PhysicalSpring, core)
        if (epoch !== -1) {
            untouchedEpoch = epoch
            untouchedSpring = s
            untouchedKept = clean
        }
    }
    if (!clean) return false
    CERT[CERT_L] = L
    return true
}

/**
 * Whether `s.at(...)` runs no user code: a branded spring whose `at` is this
 * module's, on the regime built at construction. Its value is then a pure
 * function of the arguments, so a value computed earlier can stand for a
 * call with the same arguments.
 */
export function pureAt(s: Spring): boolean {
    const epoch = guardEpoch()
    if (epoch !== -1 && epoch === pureEpoch && s === pureSpring) return pureKept
    const core = coreOf(s)
    const pure =
        core !== undefined && evaluatesPurely(s as PhysicalSpring, core)
    if (epoch !== -1) {
        pureEpoch = epoch
        pureSpring = s
        pureKept = pure
    }
    return pure
}

// `pureAt`'s answer kept for one guard window
let pureEpoch = -1
let pureSpring: unknown = null
let pureKept = false
// `untouched`'s answer kept for one guard window
let untouchedEpoch = -1
let untouchedSpring: unknown = null
let untouchedKept = false

const ORIGINAL_VELOCITY = /*@__PURE__*/ ownMethodVelocity()

function ownMethodVelocity(): unknown {
    return PhysicalSpring.prototype.velocity
}

/**
 * Whether a channel command with `s` runs no user code in what it reads of
 * the spring: a branded spring of the exact prototype, without own `at`,
 * `velocity` or `settleTime`, whose prototype holds this module's three as
 * data properties, on its construction regime (each looked at without
 * running a getter). `springOf` reads the three methods, a leg evaluates
 * `at` and `velocity` and solves with `settleTime`: all of it this
 * module's code on private state.
 */
export function pristineSpring(s: Spring): boolean {
    const epoch = guardEpoch()
    if (epoch !== -1 && epoch === pristineEpoch && s === pristineOf)
        return pristineKept
    const pristine = pristineNow(s)
    if (epoch !== -1) {
        pristineEpoch = epoch
        pristineOf = s
        pristineKept = pristine
    }
    return pristine
}

// `pristineSpring`'s answer kept for one guard window
let pristineEpoch = -1
let pristineOf: unknown = null
let pristineKept = false

function pristineNow(s: Spring): boolean {
    const core = coreOf(s)
    if (core === undefined) return false
    const p = PhysicalSpring.prototype
    return (
        prototypeOf(s) === p &&
        !hasOwn(s, 'at') &&
        !hasOwn(s, 'velocity') &&
        !hasOwn(s, 'settleTime') &&
        holds(p, 'at', ORIGINAL_AT) &&
        holds(p, 'velocity', ORIGINAL_VELOCITY) &&
        holds(p, 'settleTime', ORIGINAL_SETTLE) &&
        holds(s, 'regime', core.regime)
    )
}

/**
 * Times past the elapsed `dt` a bound is extended to, tried in order: a
 * reading there that is clearly outside a tolerance proves the settle time
 * later still.
 */
const EXTEND_FIRST = 2
const EXTEND_SECOND = 1.25

/**
 * A certified bound on the settle time of a spring `deferrableSettle`
 * certified, past the elapsed time `dt`: `c > dt` such that the readings at
 * `c` (`at` and `velocity`, evaluated exactly as the solver evaluates them,
 * on the spring's construction regime) are outside twice a tolerance, or -1.
 *
 * Why `c` is below the settle time `S`: `S` is the settled end of the last
 * exit on these readings, and after it every reading is inside both
 * tolerances but within a few ulps of a level crossing, where a reading is
 * near the tolerance, not twice it (C-3.2). The certified springs and states
 * (`certify`) keep their phase steps far from the noise regime and their
 * coefficients unscaled, so the readings here are the solver's. Runs no
 * user code: the regime is the private one built at construction.
 */
export function extendSettleBound(
    s: Spring,
    dt: number,
    x0: number,
    v0: number,
    P: number,
    V: number
): number {
    const regime = CORES.get(s)!.regime
    // a pure function of the regime and the six numbers: legs launched
    // together on one spring toward one offset ask it in the same frame
    const memo = (EXTENDED ??= new Float64Array(EXTENDED_SLOTS * EXTENDED_ROW))
    const at = extendedSlot(dt, x0, v0, P, V) * EXTENDED_ROW
    if (
        memo[at] === regime.id &&
        sameBits(memo[at + 1]!, dt) &&
        sameBits(memo[at + 2]!, x0) &&
        sameBits(memo[at + 3]!, v0) &&
        memo[at + 4] === P &&
        memo[at + 5] === V
    )
        return memo[at + 6]!
    let c = EXTEND_FIRST * dt
    if (!clearlyMoving(regime, c, x0, v0, P, V)) {
        c = EXTEND_SECOND * dt
        if (!clearlyMoving(regime, c, x0, v0, P, V)) c = -1
    }
    memo[at] = regime.id
    memo[at + 1] = dt
    memo[at + 2] = x0
    memo[at + 3] = v0
    memo[at + 4] = P
    memo[at + 5] = V
    memo[at + 6] = c
    return c
}

/*
 * `extendSettleBound`'s answers by regime and its six numbers: a
 * direct-mapped table (rows: regime id, the five numbers, the answer) made
 * on first use, matched bit for bit.
 */
const EXTENDED_SLOTS = 256
const EXTENDED_ROW = 7
let EXTENDED: Float64Array | null = null
const EXT_KEY = /*@__PURE__*/ new Float64Array(5)
const EXT_WORDS = /*@__PURE__*/ wordsOf(EXT_KEY)

function extendedSlot(
    dt: number,
    x0: number,
    v0: number,
    P: number,
    V: number
): number {
    EXT_KEY[0] = dt
    EXT_KEY[1] = x0
    EXT_KEY[2] = v0
    EXT_KEY[3] = P
    EXT_KEY[4] = V
    let h = 0x811c9dc5
    for (let i = 0; i < 10; i++) {
        h = Math.imul(h ^ EXT_WORDS[i]!, 0x01000193)
        h ^= h >>> 15
    }
    return (h >>> 0) & (EXTENDED_SLOTS - 1)
}

/** Whether a reading at `t > 0` is outside twice a tolerance (NaN is not). */
function clearlyMoving(
    regime: DampingRegime,
    t: number,
    x0: number,
    v0: number,
    P: number,
    V: number
): boolean {
    if (!(t > 0)) return false
    if (Math.abs(regime.position(t, x0, v0)) >= 2 * P) return true
    return Math.abs(regime.velocity(t, x0, v0)) >= 2 * V
}

/** The deferred settle time of a spring `deferrableSettle` certified. */
export function solveSettle(
    s: Spring,
    x0: number,
    v0: number,
    P: number,
    V: number
): number {
    QUERY[QUERY_X0] = x0
    QUERY[QUERY_V0] = v0
    QUERY[QUERY_POSITION] = P
    QUERY[QUERY_SPEED] = V
    return CORES.get(s)!.regime.settleTime()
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

/**
 * `Object.is` for two finite numbers or two of anything else, inlined: a
 * call of the builtin boxes its double arguments.
 */
function sameBits(a: number, b: number): boolean {
    return a === b && (a !== 0 || 1 / a === 1 / b)
}
