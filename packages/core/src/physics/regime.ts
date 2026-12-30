/**
 * The three damping regimes of `d″ + 2ζω d′ + ω² d = 0` (C-3.2). A regime owns
 * the evaluation of a response and the exact last exit of a response from a
 * tolerance. One regime is chosen per spring at construction, so a reading or
 * a settle query never branches on the regime again.
 *
 * A response is given by its value `a = f(0)` and slope `a′ = f′(0)`. In the
 * basis `u(0) = 1, u′(0) = −α` and `w(0) = 0, w′(0) = 1` (`α = ζω`) it is
 * `f = a·u + c·w` with `c = a′ + α·a`, and its slope is `f′ = a′·u + c′·w`
 * with `c′ = −ω²·a − α·a′` (from `u′ = −α·u + g2·w`, `w′ = u − α·w`,
 * `g2 = ω²(ζ² − 1)`, through the identity `g2 − α² = −ω²`, which keeps both
 * free of cancellation). A spring's displacement is the response `(x0, v0)`;
 * its velocity is the response `(v0, −ω²·x0 − 2α·v0)`.
 *
 * A query works in one module scratch of doubles: a number written to a typed
 * array is never boxed, where one computed and then passed to or returned from
 * a call that is not inlined may be (C-4.5). So no method or helper here takes
 * or returns a computed double: inputs pass through as the caller gave them,
 * intermediates through the scratch, and a reading or a query boxes at most
 * its one result.
 */

/** Settle times beyond this many seconds are `Infinity` (C-3.2). */
export const MAX_SETTLE = 1e4
/** The default position tolerance of a settle query (C-3.2), px. */
export const SETTLE_POSITION = 0.1
/** The default speed tolerance of a settle query (C-3.2), px/s. */
export const SETTLE_SPEED = 1

/**
 * `ω²·(ζ² − 1)` of a spring of `bounce` and `ω²` (C-3.1): its sign is the
 * damping regime (negative underdamped, 0 critical, positive overdamped), and
 * its square root is `β` or `γ`. Factored so it keeps its bits as `ζ → 1`.
 * The one formula for the regime: a spring reads it, and so does every bound
 * of its settle time.
 */
export function dampingGap(bounce: number, omega2: number): number {
    return bounce >= 0
        ? -omega2 * bounce * (2 - bounce)
        : (-omega2 * bounce * (2 + bounce)) / ((1 + bounce) * (1 + bounce))
}

/**
 * The inputs of one settle query, written by its caller right before
 * `DampingRegime.settleTime()`: displacement, velocity, position tolerance and
 * speed tolerance. A double read from an object's field and passed to a call
 * is boxed; one written here is not.
 */
export const QUERY = /*@__PURE__*/ new Float64Array(4)
export const QUERY_X0 = 0
export const QUERY_V0 = 1
export const QUERY_POSITION = 2
export const QUERY_SPEED = 3

/*
 * Settle times already solved, by regime and query: a direct-mapped table of
 * SETTLED_SLOTS rows (regime id, x0, v0, position, speed, result), made on
 * first use; id 0 is no regime, so a fresh row matches nothing. Elements
 * launched together on one spring, toward one offset (a list, a group, a
 * follower's keys that share a change), ask the same query in the same
 * frame; the first one solves it.
 */
const SETTLED_SLOTS = 512
const SETTLED_ROW = 6
let SETTLED: Float64Array | null = null
const KEY = /*@__PURE__*/ new Float64Array(4)
const KEY_WORDS = /*@__PURE__*/ wordsOf(KEY)
/** The last regime id handed out (`DampingRegime.id`). */
let regimes = 0

/** The table row of a query: a hash of its 256 bits. */
function settledSlot(
    x0: number,
    v0: number,
    position: number,
    speed: number
): number {
    KEY[0] = x0
    KEY[1] = v0
    KEY[2] = position
    KEY[3] = speed
    let h = 0x811c9dc5
    for (let i = 0; i < 8; i++) {
        h = Math.imul(h ^ KEY_WORDS[i]!, 0x01000193)
        h ^= h >>> 15
    }
    return (h >>> 0) & (SETTLED_SLOTS - 1)
}

/** Below this `|βt|` the underdamped `sin(βt)/β` is its two-term series (exact to 1e-13). */
export const SERIES = 1e-3

/**
 * How far off an exit `settledAt` tells without solving it: in seconds (a
 * caller may take instants this close as one), and as a part of a tolerance,
 * far above what rounding moves a reading or a crest by.
 */
const INSTANT = 4e-9
const CLEAR = 1e-7
/** Past this phase one ulp of time is no small angle: only the search tells. */
const STEADY = 1e4

/**
 * Where a peak's height is this far from the tolerance, in peaks, and it is
 * among the first so many, no rounding moves it over: the closed form alone
 * tells which peak is the last above it, and the evaluated curve is not asked.
 */
const PLAIN = 1e-5
const PLAINLY = 1000

/** Newton steps on the crossing; it closes in a few (the ulp walk and bisection finish it). */
const NEWTON_STEPS = 64
/**
 * Strides from the Newton root toward the crossing, of 1, 2, 4, … ulps: near
 * its tolerance a curve may stay level for some ulps of time (the value moves
 * by less than its own ulp), so the root can stand a few to some dozens of
 * ulps off the step; the strides reach it in a handful and bisection closes it.
 */
const GALLOP_STEPS = 64
/** Bisection halvings: enough to close any bracket of doubles. */
const BISECTION_STEPS = 128
/** What `exitPlainly` reads the curve for, and how often at most. */
const GUESS = 0
const NEWTON = 1
const STRIDE = 2
const HALVE = 3
const PLAIN_STEPS = 60
/** How far the evaluated last peak may stand after its closed form (rounding moves it by one). */
const PEAK_STEPS = 2
/**
 * Bounds the two walks of the evaluated curve that may leave the closed form
 * behind: back over peaks to one that exceeds (n, n − 1, n − 2, n − 4, … then
 * halving back to the last of them), and on over zeros to one that is inside
 * (one, two, four, … half periods). Rounding alone never needs them past the
 * first try. They run on where `e^(−αt)` underflows before the closed form's
 * peak (the evaluated curve is 0 from there on), or where one ulp of time
 * moves the phase by a sizeable angle (it is noise near the crossing). There
 * are fewer than 2⁸⁰ peaks before the cap, so each doubling ends within 96.
 */
const WALK_STEPS = 96
/**
 * How fast the strides of the walk on from a noisy settle time grow: from one
 * ulp to the cap within WALK_STEPS, whatever the time (2¹² · 96 > 2¹¹⁰⁰).
 */
const STRIDE_GROWTH = 4096
/**
 * The highest order (`⌊log₂⌋`) a loaded response's coefficients may have: an
 * evaluation multiplies them by a time below 2¹⁵ (searches end near the 10⁴ s
 * cap) and adds two terms, so below 2¹⁰⁰⁷ every intermediate stays finite. A
 * response past it is scaled down to it by an exact power of two; any other
 * is searched as given.
 */
const TOP_ORDER = 1006
/** The order `exponent` reads for a finite double at most; above it, a non-finite one. */
const MAX_ORDER = 1023
/** The part of a tolerance an envelope must fall below to be inside for good. */
const ENCLOSED = 0.999999
/**
 * Past this exponent `e^(−r)` is taken as `e^(−r/2)` twice, which stays a
 * normal double where `e^(−r)` would be subnormal (losing bits) or 0: a reading
 * whose value is a normal double is then exact to a few ulps whatever its
 * decay, instead of carrying a subnormal factor's rounding.
 */
export const EXP_SPLIT = 700

// Slots of the module scratch.
/** The response: value, slope and basis coefficients (see the module comment). */
const A = 0
const DA = 1
const C = 2
const DC = 3
/** Overdamped: the amplitude of the slow mode `e^(−λ1·t)` in the response. */
const SLOW = 4
/** The tolerance of the exit in progress. */
const EPS = 5
/** The time `evaluate` reads, and the value and slope it writes there. */
const T = 6
const F = 7
const SLOPE = 8
/** The exit found, and the bracket of the crossing that holds it. */
const OUT = 9
const LO = 10
const HI = 11
/** Non-oscillating: the zeros after 0 of `f` and of `f′` (`NaN` when absent). */
const Z1 = 12
const Z2 = 13
/** The response being loaded: displacement and velocity at 0, as searched (scaled). */
const X = 14
const V = 15
/** A settle query as given: displacement, velocity, position and speed tolerances. */
const QX = 16
const QV = 17
const POSITION = 18
const SPEED = 19
/**
 * The power of two each exit is searched at: 1 unless its coefficients would
 * pass TOP_ORDER as given.
 */
const POSITION_SCALE = 20
const SPEED_SCALE = 21
/** The phase `φ` of an underdamped response, and a peak index. */
const PHI = 22
const PEAK = 23
/** The exponent `r` of a decay `e^(−r)`, passed to `decay`. */
const RATE = 24

const S = /*@__PURE__*/ new Float64Array(25)

/*
 * The basis of the last evaluation: its regime and time, and what `evaluate`
 * computed from them alone (the trigonometric pair, the decay factors). A
 * spring's readings at one time (a timing's velocity then position, a
 * retarget's value and velocity, the channels of one shared spring
 * launched together) share it, so the next evaluation at the same regime and
 * time reads it back instead of computing it again.
 */
let basisOwner: DampingRegime | null = null
export const BASIS = /*@__PURE__*/ new Float64Array(8)
const BT = 0
export const BU = 1
export const BW = 2
export const BE1 = 3
export const BE2 = 4
const BF1 = 5
const BF2 = 6
/** Whether the basis is an overdamped one past `2γt ≥ 1` (two modes). */
const FAR = 7

// The bits of one double, read as signed 32-bit words (optimized code keeps
// those unboxed; an unsigned word above 2³¹ would not be). Each is made by a
// call a bundler may drop (C-1.4).
const BITS = /*@__PURE__*/ new Float64Array(1)
const WORDS = /*@__PURE__*/ wordsOf(BITS)
const LOW = /*@__PURE__*/ lowWord()
const HIGH = /*@__PURE__*/ highWord()

function wordsOf(bits: Float64Array): Int32Array {
    return new Int32Array(bits.buffer)
}

/** The index of the low 32-bit word of a double: 0 on a little-endian platform. */
function lowWord(): 0 | 1 {
    return new Uint8Array(new Uint16Array([1]).buffer)[0] === 1 ? 0 : 1
}

function highWord(): 0 | 1 {
    return lowWord() === 0 ? 1 : 0
}

/** `⌊log₂|x|⌋` of `x = BITS[0]`, finite normal and `≠ 0` (−1023 for 0 and subnormals). */
function exponent(): number {
    return ((WORDS[HIGH]! >>> 20) & 0x7ff) - 1023
}

/** Writes `2^e` to `BITS[0]`, exactly, for an integer `e` in [−1022, 1023]. */
function powerOfTwo(e: number): void {
    WORDS[LOW] = 0
    WORDS[HIGH] = (e + 1023) << 20
}

/**
 * Steps `BITS[0]`, a finite double `> 0`, to the next double above (`step` 1)
 * or below (`step` −1).
 */
function adjacent(step: 1 | -1): void {
    const low = WORDS[LOW]!
    // the low word counts 0 … 2³¹−1, −2³¹ … −1 as an unsigned 0 … 2³²−1
    if (step === 1) {
        if (low === -1) {
            WORDS[LOW] = 0
            WORDS[HIGH] = WORDS[HIGH]! + 1
        } else WORDS[LOW] = low + 1
    } else if (low === 0) {
        WORDS[LOW] = -1
        WORDS[HIGH] = WORDS[HIGH]! - 1
    } else WORDS[LOW] = low - 1
}

/** One damping regime: the evaluation of a response and its exact last exit. */
export abstract class DampingRegime {
    /** Decay rate `ζω`. */
    public readonly alpha: number
    /** `ω²`. */
    public readonly omega2: number
    /** The slowest decay rate of a response: `α`, or `λ1 = α − γ` overdamped. */
    public readonly slowRate: number
    /** A time of the spring's own order (its duration): the first width a search tries. */
    public readonly scale: number
    /** How fast it swings, `√(ω² − α²)`; 0 where it does not. */
    public readonly beta: number
    /** `⌊log₂ ω⌋`: the order of a velocity against a displacement. */
    private readonly omegaExponent: number
    /** This regime's key in the answer tables, from 1. */
    public readonly id: number

    protected constructor(
        alpha: number,
        omega2: number,
        slowRate: number,
        scale: number,
        beta = 0
    ) {
        this.alpha = alpha
        this.omega2 = omega2
        this.slowRate = slowRate
        this.scale = scale
        this.beta = beta
        this.id = ++regimes
        BITS[0] = Math.sqrt(omega2)
        this.omegaExponent = exponent()
    }

    /** The displacement at `t > 0` from displacement `x0` and velocity `v0`. */
    public position(t: number, x0: number, v0: number): number {
        S[T] = t
        this.ready()
        return (
            (x0 * BASIS[BU]! + (v0 + this.alpha * x0) * BASIS[BW]!) *
            BASIS[BE1]! *
            BASIS[BE2]!
        )
    }

    /** The velocity at `t > 0` from displacement `x0` and velocity `v0`. */
    public velocity(t: number, x0: number, v0: number): number {
        S[T] = t
        this.ready()
        const alpha = this.alpha
        const slope = -this.omega2 * x0 - 2 * alpha * v0
        return (
            (v0 * BASIS[BU]! + (slope + alpha * v0) * BASIS[BW]!) *
            BASIS[BE1]! *
            BASIS[BE2]!
        )
    }

    /**
     * The settle time of the query in `QUERY` (displacement `x0`, velocity
     * `v0`): the later of the exact last exits of the displacement from the
     * position tolerance and of the velocity from the speed tolerance
     * (C-3.2): the settled end of a one-ulp bracket on the evaluated curve,
     * within both tolerances there and outside one of them one ulp before. 0
     * when neither ever exceeds its tolerance; `Infinity` when the settle time
     * is beyond `MAX_SETTLE`, or when an exit searched scaled down (its
     * readings overflow as given) has its tolerance underflow to 0. Bounded
     * work, whatever the input.
     */
    public settleTime(): number {
        const x0 = QUERY[QUERY_X0]!
        const v0 = QUERY[QUERY_V0]!
        const position = QUERY[QUERY_POSITION]!
        const speed = QUERY[QUERY_SPEED]!
        const memo = (SETTLED ??= new Float64Array(SETTLED_SLOTS * SETTLED_ROW))
        const at = settledSlot(x0, v0, position, speed) * SETTLED_ROW
        if (
            memo[at] === this.id &&
            memo[at + 1] === x0 &&
            memo[at + 2] === v0 &&
            memo[at + 3] === position &&
            memo[at + 4] === speed
        )
            return memo[at + 5]!
        const settled = this.solveSettleTime()
        memo[at] = this.id
        memo[at + 1] = x0
        memo[at + 2] = v0
        memo[at + 3] = position
        memo[at + 4] = speed
        memo[at + 5] = settled
        return settled
    }

    /**
     * Whether the query in `QUERY` is settled at `t`, as `t >= settleTime()`
     * says, where that can be told from the reading at `t` alone: it is not
     * while the speed is past its tolerance, and it is once nothing to come
     * can pass either (`calm`). `null` where only the exact time tells.
     */
    public settledAt(t: number): boolean | null {
        if (!(t > 0 && t < MAX_SETTLE)) return null
        const x = this.position(t, QUERY[QUERY_X0]!, QUERY[QUERY_V0]!)
        const v = this.velocity(t, QUERY[QUERY_X0]!, QUERY[QUERY_V0]!)
        const speed = QUERY[QUERY_SPEED]!
        const { alpha, omega2 } = this
        const push = -omega2 * x - 2 * alpha * v
        const fast = Math.abs(v)
        if (fast - speed > INSTANT * Math.abs(push) + CLEAR * fast) return false
        if (!(fast < speed * (1 - CLEAR))) return null
        S[X] = x
        S[V] = v
        S[DA] = push
        return this.calm()
    }

    /**
     * `settledAt` for a response within both tolerances now: displacement
     * `S[X]`, velocity `S[V]`, and how fast that changes, `S[DA]`.
     */
    protected calm(): boolean | null {
        return null
    }

    /** `settleTime` as solved, without the memo. */
    private solveSettleTime(): number {
        S[QX] = QUERY[QUERY_X0]!
        S[QV] = QUERY[QUERY_V0]!
        if (S[QX] === 0 && S[QV] === 0) return 0
        const position = QUERY[QUERY_POSITION]!
        const speed = QUERY[QUERY_SPEED]!
        const plain = this.solvePlainly(S[QX]!, S[QV]!, position, speed)
        if (plain >= 0) return plain
        S[POSITION] = position
        S[SPEED] = speed
        // far from any order that needs a scale
        const { alpha, omega2 } = this
        const growth = 1 + alpha + omega2
        if (
            this.beta > 0 &&
            (Math.abs(S[QX]!) + Math.abs(S[QV]!)) * growth * growth < 1e280
        ) {
            S[POSITION_SCALE] = 1
            S[SPEED_SCALE] = 1
        } else {
            this.scaleExit(POSITION_SCALE)
            this.scaleExit(SPEED_SCALE)
        }
        // the exit that is the later one as a rule comes first: where the
        // other quantity can only be inside from there on, its own exit is
        // earlier and is not searched
        const rate2 =
            this.slowRate < this.alpha ? this.slowRate ** 2 : this.omega2
        const speedFirst = position * position * rate2 > speed * speed
        this.loadExit(speedFirst ? SPEED_SCALE : POSITION_SCALE)
        this.exitOf()
        const settled = S[OUT]!
        if (settled === Number.POSITIVE_INFINITY) return settled
        this.loadExit(speedFirst ? POSITION_SCALE : SPEED_SCALE)
        S[T] = settled
        this.evaluate()
        if (!this.enclosed()) {
            this.exitOf()
            if (settled > S[OUT]!) S[OUT] = settled
        }
        if (S[OUT]! > 0 && S[OUT]! < MAX_SETTLE) this.settleBoth()
        return S[OUT]!
    }

    /**
     * The settle time where nothing about the query is near a rounding, by the
     * same steps on local numbers: negative where some of it is, and the search
     * below has to tell. Code that has just been loaded runs it in a third of
     * the time.
     */
    protected solvePlainly(
        _x0: number,
        _v0: number,
        _position: number,
        _speed: number
    ): number {
        return -1
    }

    /**
     * Whether the loaded response, just evaluated, stays within `S[EPS]` from
     * `S[T]` on, by an envelope that only falls (ENCLOSED leaves room for the
     * rounding of either). `false` proves nothing.
     */
    protected abstract enclosed(): boolean

    /**
     * Finds the scale of the exit whose scale is at `slot`. Each exit is
     * homogeneous in (response, tolerance), so one whose coefficients would
     * pass TOP_ORDER as given (its readings overflow) is searched scaled down
     * by an exact power of two, to TOP_ORDER and no further, losing no more of
     * the tolerance's bits than it must. Every other exit is searched as
     * given: it is evaluated exactly as the readings `at` and `velocity` are,
     * down to their rounding and underflow, so its bracket is a bracket on
     * them.
     */
    private scaleExit(slot: number): void {
        S[slot] = 1
        this.loadExit(slot)
        let order = this.order()
        if (order <= TOP_ORDER) return
        // an overflowed coefficient has no order: the largest of its terms
        // (and one for their sum) stands in for it
        if (order > MAX_ORDER) order = this.termOrder(slot) + 1
        let shift = 0
        // the slow amplitude of an overdamped response is a quotient, beyond
        // the terms: a second pass scales it if the first did not reach
        for (let pass = 0; pass < 2 && order > TOP_ORDER; pass++) {
            shift += TOP_ORDER - order
            powerOfTwo(shift)
            S[slot] = BITS[0]!
            this.loadExit(slot)
            order = this.order()
            if (order > MAX_ORDER) order = TOP_ORDER + 64
        }
    }

    /**
     * The order of the largest term of the coefficients at `slot`'s exit, as
     * given: `ω²·x0` or `ω·v0` for the displacement, `ω³·x0` or `ω²·v0` for the
     * velocity.
     */
    private termOrder(slot: number): number {
        BITS[0] = S[QX]!
        const ex = exponent()
        BITS[0] = S[QV]!
        const ev = exponent()
        const w = this.omegaExponent
        // the velocity's terms are the displacement's, one factor ω higher
        const lift = slot === POSITION_SCALE ? 0 : w
        return (ex + 2 * w > ev + w ? ex + 2 * w : ev + w) + lift
    }

    /**
     * Loads the response of the exit whose scale is at `slot` (`POSITION_SCALE`
     * or `SPEED_SCALE`), and its tolerance, as searched.
     */
    private loadExit(slot: number): void {
        S[X] = S[QX]! * S[slot]!
        S[V] = S[QV]! * S[slot]!
        if (slot === POSITION_SCALE) {
            S[EPS] = S[POSITION]! * S[slot]!
            this.loadPosition()
        } else {
            S[EPS] = S[SPEED]! * S[slot]!
            this.loadVelocity()
        }
    }

    /** The largest order of the loaded coefficients (`MAX_ORDER + 1` for a non-finite one). */
    protected order(): number {
        BITS[0] = S[A]!
        let order = exponent()
        BITS[0] = S[DA]!
        let next = exponent()
        if (next > order) order = next
        BITS[0] = S[C]!
        next = exponent()
        if (next > order) order = next
        BITS[0] = S[DC]!
        next = exponent()
        return next > order ? next : order
    }

    /**
     * Makes the settle time in `S[OUT]` settled on both tolerances. It is the
     * later of the two exits, each settled on its own tolerance; on a smooth
     * curve the earlier one's quantity stays inside after it. Where the
     * evaluated curve is noise (a phase that moves a sizeable angle in one ulp
     * of time) it may be outside again there: the search then steps on from
     * it, in strides growing from one ulp, to a time inside both (the cap
     * the last tried: outside there, the settle time is past it), and halves
     * that bracket (geometrically while it spans more than a doubling) to one
     * ulp on either tolerance being exceeded.
     */
    private settleBoth(): void {
        let lo = S[OUT]!
        S[T] = lo
        if (!this.eitherExceeds()) return
        BITS[0] = lo
        adjacent(1)
        let width = BITS[0]! - lo
        let hi = lo
        let inside = false
        for (let i = 0; i < WALK_STEPS && !inside && hi < MAX_SETTLE; i++) {
            hi = lo + width
            if (!(hi < MAX_SETTLE)) hi = MAX_SETTLE
            S[T] = hi
            inside = !this.eitherExceeds()
            if (!inside) lo = hi
            width *= STRIDE_GROWTH
        }
        if (!inside) {
            S[OUT] = Number.POSITIVE_INFINITY
            return
        }
        for (let i = 0; i < BISECTION_STEPS; i++) {
            const mid =
                hi > 2 * lo ? Math.sqrt(lo) * Math.sqrt(hi) : lo + (hi - lo) / 2
            if (!(mid > lo && mid < hi)) break
            S[T] = mid
            if (this.eitherExceeds()) lo = mid
            else hi = mid
        }
        S[OUT] = hi
    }

    /** Whether the displacement or the velocity exceeds its tolerance at `S[T]`. */
    private eitherExceeds(): boolean {
        this.loadExit(POSITION_SCALE)
        if (this.exceeds()) return true
        this.loadExit(SPEED_SCALE)
        return this.exceeds()
    }

    /** Loads the displacement response `(x0, v0)` of `S[X]`, `S[V]`. */
    protected loadPosition(): void {
        S[A] = S[X]!
        S[DA] = S[V]!
        this.load()
    }

    /** Loads the velocity response `(v0, −ω²·x0 − 2α·v0)` of `S[X]`, `S[V]`. */
    protected loadVelocity(): void {
        S[A] = S[V]!
        S[DA] = -this.omega2 * S[X]! - 2 * this.alpha * S[V]!
        this.load()
    }

    /** Completes the response of value `S[A]` and slope `S[DA]` at 0. */
    private load(): void {
        S[C] = S[DA]! + this.alpha * S[A]!
        S[DC] = -this.omega2 * S[A]! - this.alpha * S[DA]!
    }

    /**
     * Writes the loaded response's value and slope at `S[T]` to `S[F]`,
     * `S[SLOPE]`, from the basis at that time (`BASIS`): computed by `basis`
     * unless this regime's last evaluation was at the same time.
     */
    protected evaluate(): void {
        const t = S[T]!
        if (basisOwner !== this || t !== BASIS[BT]) {
            basisOwner = this
            BASIS[BT] = t
            this.basis()
        }
        this.respond()
    }

    /** Leaves the basis at `S[T]` in `BASIS`. */
    protected ready(): void {
        const t = S[T]!
        if (basisOwner !== this || t !== BASIS[BT]) {
            basisOwner = this
            BASIS[BT] = t
            this.basis()
        }
    }

    /**
     * Writes the basis at `t = BASIS[BT]` to `BASIS`: a function of the
     * regime and `t` alone.
     */
    protected abstract basis(): void

    /**
     * The loaded response on the basis `u`, `w` and the decay `e1·e2`:
     * `(a·u + c·w)·e1·e2` and its slope alike.
     */
    protected respond(): void {
        const u = BASIS[BU]!
        const w = BASIS[BW]!
        const e1 = BASIS[BE1]!
        const e2 = BASIS[BE2]!
        S[F] = (S[A]! * u + S[C]! * w) * e1 * e2
        S[SLOPE] = (S[DA]! * u + S[DC]! * w) * e1 * e2
    }

    /**
     * Writes `e^(−S[RATE])` as the product `BASIS[at]·BASIS[at + 1]` of two
     * factors, each a normal double as far as the product can be one
     * (EXP_SPLIT).
     */
    protected decay(at: number): void {
        const rate = S[RATE]!
        if (rate <= EXP_SPLIT) {
            BASIS[at] = Math.exp(-rate)
            BASIS[at + 1] = 1
        } else {
            BASIS[at] = Math.exp(-0.5 * rate)
            BASIS[at + 1] = BASIS[at]!
        }
    }

    /** Finds the exact last exit of the loaded response from `S[EPS]`, into `S[OUT]`. */
    private exitOf(): void {
        const eps = S[EPS]!
        if (S[A] === 0 && S[DA] === 0) {
            S[OUT] = 0
        } else if (eps === Number.POSITIVE_INFINITY) {
            S[OUT] = 0
        } else if (eps > 0) {
            this.exit()
        } else {
            // the tolerance underflowed against the motion's magnitude
            S[OUT] = Number.POSITIVE_INFINITY
        }
    }

    /** Writes the regime's last exit of the loaded response from `S[EPS]` to `S[OUT]`. */
    protected abstract exit(): void

    /** `|f(S[T])| > eps` for the loaded response. */
    protected exceeds(): boolean {
        this.evaluate()
        return Math.abs(S[F]!) > S[EPS]!
    }

    /**
     * Writes to `S[OUT]` the settled end of the one crossing of `eps` in the
     * bracket `[S[LO], S[HI]]`, a piece on which `|f|` decreases from above
     * `eps` to within it; `Infinity` beyond `MAX_SETTLE`. Safeguarded Newton
     * on `ln|f| − ln eps` (concave or convex on such a piece, so it closes in a
     * few steps from either side; a step that leaves the bracket bisects
     * instead) from a first guess on the slowest decay, then strides of 1,
     * 2, 4, … ulps from the Newton root pass the step, and bisection closes
     * the bracket: the answer is the upper end of a bracket one ulp wide. Each
     * end keeps its side on the evaluated curve throughout (`lo` outside, `hi`
     * inside), so the bracket is one on it however level the curve is there.
     */
    protected settle(): void {
        let lo = +S[LO]!
        let hi = +S[HI]!
        if (lo >= MAX_SETTLE) {
            S[OUT] = Number.POSITIVE_INFINITY
            return
        }
        const eps = S[EPS]!
        S[T] = lo
        this.evaluate()
        let t = lo + Math.log(Math.abs(S[F]!) / eps) / this.slowRate
        if (!(t > lo && t < hi)) t = lo + (hi - lo) / 2
        for (let i = 0; i < NEWTON_STEPS; i++) {
            S[T] = t
            this.evaluate()
            const f = S[F]!
            const slope = S[SLOPE]!
            if (Math.abs(f) > eps) lo = t
            else hi = t
            let next =
                f !== 0 && slope !== 0
                    ? t - (Math.log(Math.abs(f) / eps) * f) / slope
                    : Number.NaN
            // a Newton step of a few ulps is the root
            if (Math.abs(next - t) <= 4 * Number.EPSILON * Math.abs(t)) break
            if (!(next > lo && next < hi)) {
                next = lo + (hi - lo) / 2
                // the bracket is two adjacent doubles: nothing is left to try
                if (!(next > lo && next < hi)) break
            }
            t = next
        }
        // the Newton root is one end of the bracket: stride from it toward
        // the other until the step is passed
        if (hi === t) {
            BITS[0] = hi
            adjacent(-1)
            let stride = hi - BITS[0]!
            for (let i = 0; i < GALLOP_STEPS; i++) {
                const below = hi - stride
                if (!(below > lo)) break
                S[T] = below
                if (this.exceeds()) {
                    lo = below
                    break
                }
                hi = below
                stride *= 2
            }
        } else {
            BITS[0] = lo
            adjacent(1)
            let stride = BITS[0]! - lo
            for (let i = 0; i < GALLOP_STEPS; i++) {
                const above = lo + stride
                if (!(above < hi)) break
                S[T] = above
                if (!this.exceeds()) {
                    hi = above
                    break
                }
                lo = above
                stride *= 2
            }
        }
        // halve the bracket to adjacent doubles (geometrically while it spans
        // more than a doubling)
        for (let i = 0; i < BISECTION_STEPS; i++) {
            const mid =
                lo > 0 && hi > 2 * lo
                    ? Math.sqrt(lo) * Math.sqrt(hi)
                    : lo + (hi - lo) / 2
            if (!(mid > lo && mid < hi)) break
            S[T] = mid
            if (this.exceeds()) lo = mid
            else hi = mid
        }
        S[OUT] = hi > MAX_SETTLE ? Number.POSITIVE_INFINITY : hi
    }
}

/**
 * Underdamped (`ζ < 1`): `f = R·e^(−αt)·cos(βt − φ)` with `β = ω√(1 − ζ²)`.
 * The peaks of `|f|` are the zeros of `f′`, at `βt − φ = −δ + nπ`
 * (`δ = atan2(α, β)`), and every peak is `R·(β/ω)·e^(−αt)` high, so the last
 * peak above `eps` is found in closed form (confirmed on the evaluated curve,
 * a bounded number of peaks either way) and the exit is the one crossing
 * between it and the next zero of `f`.
 */
export class UnderdampedRegime extends DampingRegime {
    /** `atan2(α, β)`: how far a peak precedes the crest of the cosine. */
    private readonly delta: number
    /** `ln(β/ω)`: the height of a peak over the envelope, in logs. */
    private readonly logPeakRatio: number
    /** Whether a peak is clearly lower than the one before it, and seen as one. */
    private readonly distinct: boolean

    /** `g2 = ω²(ζ² − 1) < 0`. */
    public constructor(
        alpha: number,
        omega2: number,
        g2: number,
        scale: number
    ) {
        super(alpha, omega2, alpha, scale, Math.sqrt(-g2))
        this.delta = Math.atan2(alpha, this.beta)
        this.logPeakRatio = Math.log(this.beta) - 0.5 * Math.log(omega2)
        this.distinct = alpha > 1e-3 * this.beta && alpha < 4 * this.beta
    }

    protected override basis(): void {
        const t = BASIS[BT]!
        const beta = this.beta
        const bt = beta * t
        BASIS[BU] = Math.cos(bt)
        BASIS[BW] =
            Math.abs(bt) < SERIES
                ? t * (1 - (bt * bt) / 6)
                : Math.sin(bt) / beta
        const rate = this.alpha * t
        if (rate <= EXP_SPLIT) {
            BASIS[BE1] = Math.exp(-rate)
            BASIS[BE2] = 1
        } else {
            S[RATE] = rate
            this.decay(BE1)
        }
    }

    /**
     * In place for good once its envelope is inside, and then the next crest
     * of its speed tells: every later one is lower.
     */
    protected override calm(): boolean | null {
        const { alpha, beta, omega2 } = this
        if (!(beta * S[T]! < STEADY)) return null
        const x = S[X]!
        const v = S[V]!
        const push = S[DA]!
        const position = QUERY[QUERY_POSITION]!
        const speed = QUERY[QUERY_SPEED]!
        const swing = (v + alpha * x) / beta
        if (!(x * x + swing * swing < position * position * (1 - CLEAR)))
            return null
        const turn = (push + alpha * v) / beta
        let phase = Math.atan((push * beta) / (omega2 * v + alpha * push))
        if (!(phase > 0)) phase += Math.PI
        const crest =
            Math.sqrt((v * v + turn * turn) / omega2) *
            beta *
            Math.exp((-alpha * phase) / beta)
        if (crest < speed * (1 - CLEAR)) return true
        return crest > speed * (1 + CLEAR) ? false : null
    }

    protected override solvePlainly(
        x0: number,
        v0: number,
        position: number,
        speed: number
    ): number {
        const { alpha, beta, omega2 } = this
        if (!(this.distinct && position > 0 && speed > 0)) return -1
        const size = Math.abs(x0) + Math.abs(v0)
        if (!(size < 1e100 && size > 1e-100 && omega2 < 1e20)) return -1
        // the velocity's response starts at `v0` with this slope
        const push = -omega2 * x0 - 2 * alpha * v0
        const speedFirst = position * position * omega2 > speed * speed
        const first = speedFirst
            ? this.exitPlainly(v0, push, speed)
            : this.exitPlainly(x0, v0, position)
        if (first < 0) return -1
        // where the other can only be inside from there on, its exit is earlier
        const a = speedFirst ? x0 : v0
        const da = speedFirst ? v0 : push
        const eps = speedFirst ? position : speed
        const c = da + alpha * a
        const u = Math.cos(beta * first)
        const w = Math.sin(beta * first) / beta
        const e = Math.exp(-alpha * first)
        const inside = ENCLOSED * eps
        const ax = Math.abs(a)
        const cx = Math.abs(c) / beta
        const crest = ax > cx ? ax + 0.4143 * cx : cx + 0.4143 * ax
        const f = Math.abs((a * u + c * w) * e)
        let settled = first
        if (
            !(
                f < inside &&
                ((crest * beta) / Math.sqrt(omega2)) * e < inside
            )
        ) {
            const other = this.exitPlainly(a, da, eps)
            if (other < 0) return -1
            if (other > first) settled = other
        }
        // on both tolerances at once
        const at = beta * settled
        const cos = Math.cos(at)
        const sin = Math.sin(at) / beta
        const fade = Math.exp(-alpha * settled)
        return Math.abs((x0 * cos + (v0 + alpha * x0) * sin) * fade) >
            position ||
            Math.abs((v0 * cos + (push + alpha * v0) * sin) * fade) > speed
            ? -1
            : settled
    }

    /**
     * `exit` and `settle` where the closed form alone tells the last peak, of
     * the response of value `a` and slope `da` at 0: negative where it does
     * not. The steps are theirs, one by one: where the evaluated curve is
     * level for some ulps, which of them is the exit hangs on the way there.
     */
    private exitPlainly(a: number, da: number, eps: number): number {
        const { alpha, beta, omega2, delta } = this
        const c = da + alpha * a
        const dc = -omega2 * a - alpha * da
        const cb = c / beta
        const phi = Math.atan2(cb, a)
        const first = Math.floor((delta - phi) / Math.PI) + 1
        const ax = Math.abs(a)
        const ay = Math.abs(cb)
        const big = ax > ay ? ax : ay
        const p = ax / big
        const q = ay / big
        const envelope = Math.log(big) + 0.5 * Math.log(p * p + q * q)
        const above = envelope + this.logPeakRatio - Math.log(eps)
        if (!(above > 0)) return -1
        const height = (beta * (above / alpha) - phi + delta) / Math.PI
        const next = Math.ceil(height)
        const n = next - 1
        if (
            !(
                n >= first &&
                next - height > PLAIN &&
                height - n > PLAIN &&
                height < PLAINLY
            )
        )
            return -1
        let lo = (phi - delta + n * Math.PI) / beta
        let hi = (phi + Math.PI / 2 + n * Math.PI) / beta
        // far from the cap, from the series of the basis and from its split decay
        if (
            !(
                hi > lo &&
                hi < 1e3 &&
                beta * lo > SERIES &&
                alpha * hi < EXP_SPLIT
            )
        )
            return -1
        // Newton from a guess, strides from its root, and halving: each a
        // reading of the curve, and what comes next is told by the step
        let step = GUESS
        let t = lo
        let stride = 0
        for (let i = 0; i < PLAIN_STEPS; i++) {
            const bt = beta * t
            const u = Math.cos(bt)
            const w = Math.sin(bt) / beta
            const e = Math.exp(-alpha * t)
            const f = (a * u + c * w) * e
            const off = Math.abs(f)
            if (step === NEWTON) {
                const slope = (da * u + dc * w) * e
                if (off > eps) lo = t
                else hi = t
                let to =
                    f !== 0 && slope !== 0
                        ? t - (Math.log(off / eps) * f) / slope
                        : Number.NaN
                if (!(Math.abs(to - t) <= 4 * Number.EPSILON * Math.abs(t))) {
                    if (!(to > lo && to < hi)) to = lo + (hi - lo) / 2
                    if (to > lo && to < hi) {
                        t = to
                        continue
                    }
                }
                // the root is one end of the bracket: stride toward the other
                BITS[0] = t
                adjacent(hi === t ? -1 : 1)
                stride = BITS[0]! - t
                step = STRIDE
            } else if (step === GUESS) {
                t = lo + Math.log(off / eps) / alpha
                if (!(t > lo && t < hi)) t = lo + (hi - lo) / 2
                step = NEWTON
                continue
            } else {
                if (off > eps) lo = t
                else hi = t
                // past the exit
                if (step === STRIDE && stride < 0 === off > eps) step = HALVE
                else stride *= 2
            }
            if (step === STRIDE) {
                t = (stride < 0 ? hi : lo) + stride
                if (t > lo && t < hi) continue
                step = HALVE
            }
            t = hi > 2 * lo ? Math.sqrt(lo) * Math.sqrt(hi) : lo + (hi - lo) / 2
            if (!(t > lo && t < hi)) return hi
        }
        return -1
    }

    protected override enclosed(): boolean {
        const a = Math.abs(S[A]!)
        const c = Math.abs(S[C]!) / this.beta
        // at least √(a² + c²), by less than a tenth
        const crest = a > c ? a + 0.4143 * c : c + 0.4143 * a
        const eps = ENCLOSED * S[EPS]!
        return (
            // where it is not noise, only a later peak could pass its value now
            this.beta * S[T]! < 1e6 &&
            Math.abs(S[F]!) < eps &&
            ((crest * this.beta) / Math.sqrt(this.omega2)) *
                BASIS[BE1]! *
                BASIS[BE2]! <
                eps
        )
    }

    protected override exit(): void {
        const a = S[A]!
        const cb = S[C]! / this.beta
        const eps = S[EPS]!
        const phi = Math.atan2(cb, a)
        // n is the index of a peak: t(n) = (φ − δ + nπ)/β; the first after 0
        S[PHI] = phi
        const first = Math.floor((this.delta - phi) / Math.PI) + 1
        let n = first - 1
        // ln √(a² + (c/β)²), the envelope at 0, free of overflow and underflow
        // (`Math.hypot` is variadic and allocates its argument list in V8)
        const ax = Math.abs(a)
        const ay = Math.abs(cb)
        const big = ax > ay ? ax : ay
        const p = ax / big
        const q = ay / big
        const envelope = Math.log(big) + 0.5 * Math.log(p * p + q * q)
        const above = envelope + this.logPeakRatio - Math.log(eps)
        // whether no rounding can move what the closed form says of a peak
        let plain = false
        if (above > 0) {
            // the last peak strictly above eps, from its height in closed form
            const last = above / this.alpha
            const height = (this.beta * last - phi + this.delta) / Math.PI
            const next = Math.ceil(height)
            n = Math.max(first - 1, next - 1)
            plain =
                this.distinct &&
                n >= first &&
                next - height > PLAIN &&
                height - n > PLAIN &&
                height < PLAINLY
        }
        if (above > 0 && !plain) {
            // the true last peak is n − 1, n or n + 1, and the exit follows it
            S[PEAK] = n - 1
            this.atPeak()
            if (S[T]! >= MAX_SETTLE) {
                S[OUT] = Number.POSITIVE_INFINITY
                return
            }
            // rounding of the evaluated curve moves it by at most one
            for (let i = 0; i < PEAK_STEPS; i++) {
                S[PEAK] = n + 1
                this.atPeak()
                if (!this.exceeds()) break
                n += 1
            }
            n = this.lastExceeding(first, n)
        }
        let start: number
        if (n >= first) {
            S[PEAK] = n
            this.atPeak()
            start = S[T]!
        } else {
            // no peak above eps: only the stretch from 0 can exit, and it
            // decreases there (a rise from 0 would end at a peak above eps)
            if (!(Math.abs(a) > eps)) {
                S[OUT] = 0
                return
            }
            start = 0
        }
        // the zero of f after the peak: βt − φ = π/2 + nπ (a rounding that
        // puts it at or before the start takes the zero half a period on)
        let zero = (phi + Math.PI / 2 + n * Math.PI) / this.beta
        if (!(zero > start))
            zero = (phi + Math.PI / 2 + (n + 1) * Math.PI) / this.beta
        S[LO] = start
        S[HI] = zero
        // the end of the bracket must be inside on the evaluated curve: where
        // the phase is noise it may not be, and the search moves on to the
        // first zero, one, two, four, … half periods later, that is (the cap
        // the last tried: outside there, the exit is past it)
        S[T] = zero
        if (!plain && this.exceeds()) {
            let k = 1
            let inside = false
            for (
                let i = 0;
                i < WALK_STEPS && !inside && S[T]! < MAX_SETTLE;
                i++
            ) {
                S[LO] = S[T]!
                S[T] = (phi + Math.PI / 2 + (n + k) * Math.PI) / this.beta
                if (!(S[T]! < MAX_SETTLE)) S[T] = MAX_SETTLE
                inside = !this.exceeds()
                k *= 2
            }
            if (!inside) {
                S[OUT] = Number.POSITIVE_INFINITY
                return
            }
            S[HI] = S[T]!
        }
        this.settle()
    }

    /**
     * The last peak from `first` to `n` that exceeds on the evaluated curve, or
     * `first − 1` when none of those tried does: back from `n` in doubling
     * strides to one that exceeds, then halving between it and the stride
     * after it to the last that does before one that does not.
     */
    private lastExceeding(first: number, n: number): number {
        let below = n + 1
        let stride = 1
        let at = n
        let found = first - 1
        for (let i = 0; i < WALK_STEPS && at >= first; i++) {
            S[PEAK] = at
            this.atPeak()
            if (this.exceeds()) {
                found = at
                break
            }
            below = at
            if (at === first) break
            at = at - stride > first ? at - stride : first
            stride *= 2
        }
        if (found < first) return found
        // found exceeds and below does not: halve the gap to adjacent peaks
        for (let i = 0; i < WALK_STEPS && below - found > 1; i++) {
            const mid = found + Math.floor((below - found) / 2)
            if (!(mid > found && mid < below)) break
            S[PEAK] = mid
            this.atPeak()
            if (this.exceeds()) found = mid
            else below = mid
        }
        return found
    }

    /** Writes the time of peak `S[PEAK]` of phase `S[PHI]` to `S[T]`. */
    private atPeak(): void {
        S[T] = (S[PHI]! - this.delta + S[PEAK]! * Math.PI) / this.beta
    }
}

/**
 * Critically damped and overdamped (`ζ ≥ 1`): `f` and `f′` each have at most
 * one zero after 0, so `|f|` is monotone on at most three pieces and the last
 * piece decays to 0. The pieces are walked from the last one back; the first
 * that starts above `eps` decreases and holds the exit.
 */
abstract class NonOscillatingRegime extends DampingRegime {
    /** Writes the zeros after 0 of `f` and `f′` to `S[Z1]`, `S[Z2]` (`NaN` when absent). */
    protected abstract zeros(): void

    protected override exit(): void {
        this.zeros()
        const z1 = S[Z1]!
        const z2 = S[Z2]!
        // the piece boundaries after 0, ascending (NaN means absent)
        const early = z1 < z2 || Number.isNaN(z2) ? z1 : z2
        const late = z1 < z2 || Number.isNaN(z2) ? z2 : z1
        let start: number
        let end = Number.POSITIVE_INFINITY
        S[T] = late
        if (late > 0 && this.exceeds()) {
            start = late
        } else {
            S[T] = early
            if (early > 0 && this.exceeds()) {
                start = early
                if (late > 0) end = late
            } else if (Math.abs(S[A]!) > S[EPS]!) {
                start = 0
                if (early > 0) end = early
                else if (late > 0) end = late
            } else {
                S[OUT] = 0
                return
            }
        }
        if (start >= MAX_SETTLE) {
            S[OUT] = Number.POSITIVE_INFINITY
            return
        }
        if (end === Number.POSITIVE_INFINITY) {
            // the last piece decays to 0: widen until it is inside eps
            let width = this.scale
            end = start + width
            S[T] = end
            while (this.exceeds()) {
                if (end > MAX_SETTLE) {
                    S[OUT] = Number.POSITIVE_INFINITY
                    return
                }
                width *= 2
                end = start + width
                S[T] = end
            }
        }
        S[LO] = start
        S[HI] = end
        this.settle()
    }
}

/** Critically damped (`ζ = 1`): `f = (a + c·t)·e^(−αt)`, zero at `−a/c`, peak `1/α` later. */
export class CriticalRegime extends NonOscillatingRegime {
    public constructor(alpha: number, scale: number) {
        super(alpha, alpha * alpha, alpha, scale)
    }

    protected override basis(): void {
        const t = BASIS[BT]!
        // (a + c·t)·e: `a·1` is `a`, bit for bit
        BASIS[BU] = 1
        BASIS[BW] = t
        S[RATE] = this.alpha * t
        this.decay(BE1)
    }

    protected override enclosed(): boolean {
        const t = S[T]!
        return (
            // from its peak on
            this.alpha * t >= 1 &&
            (Math.abs(S[A]!) + Math.abs(S[C]!) * t) *
                BASIS[BE1]! *
                BASIS[BE2]! <
                ENCLOSED * S[EPS]!
        )
    }

    protected override zeros(): void {
        const c = S[C]!
        if (c === 0) {
            // f = a·e^(−αt) has no zero, and neither has its slope
            S[Z1] = Number.NaN
            S[Z2] = Number.NaN
            return
        }
        const zero = -S[A]! / c
        const peak = zero + 1 / this.alpha
        S[Z1] = zero > 0 ? zero : Number.NaN
        S[Z2] = peak > 0 ? peak : Number.NaN
    }
}

/**
 * Overdamped (`ζ > 1`): `f = A·e^(−λ1·t) + B·e^(−λ2·t)` with the slow rate
 * `λ1 = α − γ = ω²/(α + γ)` (free of the cancellation of the difference), the
 * fast rate `λ2 = α + γ` and `γ = ω√(ζ² − 1)`. Before `2γt = 1` a response is
 * evaluated in the basis (`w` through `expm1`, exact as `γ → 0`); from there
 * on, in its two modes (exact as `ζ → ∞`, where the basis would cancel). The
 * slow amplitude `A` of each response is carried exactly, and the zeros of
 * `f` and `f′` follow from it in closed form through `log1p`.
 */
export class OverdampedRegime extends NonOscillatingRegime {
    private readonly gamma: number
    /** `λ2 = α + γ`. */
    private readonly fast: number

    /** `g2 = ω²(ζ² − 1) > 0`; `ω²` apart from it (`α² − g2` would cancel). */
    public constructor(
        alpha: number,
        omega2: number,
        g2: number,
        scale: number
    ) {
        const gamma = Math.sqrt(g2)
        super(alpha, omega2, omega2 / (alpha + gamma), scale)
        this.gamma = gamma
        this.fast = alpha + gamma
    }

    protected override loadPosition(): void {
        super.loadPosition()
        S[SLOW] = (this.fast * S[X]! + S[V]!) / (2 * this.gamma)
    }

    protected override loadVelocity(): void {
        super.loadVelocity()
        S[SLOW] =
            (-this.slowRate * (this.fast * S[X]! + S[V]!)) / (2 * this.gamma)
    }

    /** The modes' amplitudes are coefficients too (a quotient by `2γ`). */
    protected override order(): number {
        const order = super.order()
        BITS[0] = S[SLOW]!
        let next = exponent()
        BITS[0] = S[A]! - S[SLOW]!
        const fast = exponent()
        if (fast > next) next = fast
        return next > order ? next : order
    }

    protected override basis(): void {
        const t = BASIS[BT]!
        const gamma = this.gamma
        S[RATE] = this.slowRate * t
        this.decay(BE1)
        if (2 * gamma * t < 1) {
            // e^(−λ1·t) times the basis: (1 + e^(−2γt))/2 and (1 − e^(−2γt))/(2γ)
            const m = Math.expm1(-2 * gamma * t)
            BASIS[BU] = 1 + m / 2
            BASIS[BW] = -m / (2 * gamma)
            BASIS[FAR] = 0
        } else {
            S[RATE] = this.fast * t
            this.decay(BF1)
            BASIS[FAR] = 1
        }
    }

    public override position(t: number, x0: number, v0: number): number {
        S[T] = t
        this.ready()
        if (BASIS[FAR] === 0) return super.position(t, x0, v0)
        const slow = (this.fast * x0 + v0) / (2 * this.gamma)
        return (
            slow * BASIS[BE1]! * BASIS[BE2]! +
            (x0 - slow) * BASIS[BF1]! * BASIS[BF2]!
        )
    }

    public override velocity(t: number, x0: number, v0: number): number {
        S[T] = t
        this.ready()
        if (BASIS[FAR] === 0) return super.velocity(t, x0, v0)
        const slow = (-this.slowRate * (this.fast * x0 + v0)) / (2 * this.gamma)
        return (
            slow * BASIS[BE1]! * BASIS[BE2]! +
            (v0 - slow) * BASIS[BF1]! * BASIS[BF2]!
        )
    }

    protected override respond(): void {
        if (BASIS[FAR] === 0) {
            super.respond()
            return
        }
        // past 2γt ≥ 1 the two modes separately
        const slow = S[SLOW]! * BASIS[BE1]! * BASIS[BE2]!
        const fast = (S[A]! - S[SLOW]!) * BASIS[BF1]! * BASIS[BF2]!
        S[F] = slow + fast
        S[SLOPE] = -this.slowRate * slow - this.fast * fast
    }

    protected override enclosed(): boolean {
        // past 2γt ≥ 1 only (`respond`): by then the modes hardly cancel
        return (
            BASIS[FAR] === 1 &&
            Math.abs(S[SLOW]!) * BASIS[BE1]! * BASIS[BE2]! +
                Math.abs(S[A]! - S[SLOW]!) * BASIS[BF1]! * BASIS[BF2]! <
                ENCLOSED * S[EPS]!
        )
    }

    protected override zeros(): void {
        // e^(2γt) = −B/A for f and −λ2·B′/(λ1·A′) for f′; with A + B = f(0)
        // and A′ + B′ = f′(0) they are t = log1p(−f(0)/A)/(2γ) and
        // t = log1p(f′(0)/(λ1·A))/(2γ), exact as γ → 0 and as ζ → ∞
        const slow = S[SLOW]!
        if (slow === 0) {
            // a pure fast mode: no zero of f or of f′
            S[Z1] = Number.NaN
            S[Z2] = Number.NaN
            return
        }
        const twoGamma = 2 * this.gamma
        const zero = -S[A]! / slow
        S[Z1] = zero > 0 ? Math.log1p(zero) / twoGamma : Number.NaN
        const peak = S[DA]! / (this.slowRate * slow)
        S[Z2] = peak > 0 ? Math.log1p(peak) / twoGamma : Number.NaN
    }
}

/** The regime of the spring `{ duration, bounce }` (C-3.1), its numbers already checked. */
export function regimeOf(duration: number, bounce: number): DampingRegime {
    const omega = (2 * Math.PI) / duration
    const zeta = bounce >= 0 ? 1 - bounce : 1 / (1 + bounce)
    const alpha = zeta * omega
    const omega2 = omega * omega
    const g2 = dampingGap(bounce, omega2)
    return g2 < 0
        ? new UnderdampedRegime(alpha, omega2, g2, duration)
        : g2 === 0
          ? new CriticalRegime(alpha, duration)
          : new OverdampedRegime(alpha, omega2, g2, duration)
}
