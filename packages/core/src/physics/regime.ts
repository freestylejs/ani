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
 * Readings and queries work in one module scratch of doubles: a number
 * written to a typed array is never boxed, where one passed to or returned
 * from a call that is not inlined may be (C-4.5). Neither is re-entrant: no
 * callback runs inside one.
 */

/** Settle times beyond this many seconds are `Infinity` (C-3.2). */
export const MAX_SETTLE = 1e4

/** Below this `|βt|` the underdamped `sin(βt)/β` is its two-term series (exact to 1e-13). */
const SERIES = 1e-3

/** Newton steps on the crossing; it closes in a few (the ulp walk and bisection finish it). */
const NEWTON_STEPS = 64
/** Single-ulp steps from the Newton root before bisection takes over. */
const ULP_STEPS = 8
/** Bisection halvings: enough to close any bracket of doubles. */
const BISECTION_STEPS = 128
/** How far the evaluated last peak may stand from its closed form (rounding moves it by one). */
const PEAK_STEPS = 2
/** Magnitudes past `2^±SCALE_LIMIT` are rescaled by an exact power of two. */
const SCALE_LIMIT = 256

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
/** A time of the spring's own order, where an outward search starts. */
const SCALE = 14

const S = new Float64Array(15)

// The bits of one double, read as signed 32-bit words (optimized code keeps
// those unboxed; an unsigned word above 2³¹ would not be). The high word, the
// one holding the exponent, is found by the platform's byte order.
const BITS = new Float64Array(1)
const WORDS = new Int32Array(BITS.buffer)
const LOW = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1 ? 0 : 1
const HIGH = 1 - LOW

/** `⌊log₂|x|⌋` for a finite normal `x ≠ 0` (−1023 for 0 and subnormals). */
function exponentOf(x: number): number {
    BITS[0] = x
    return ((WORDS[HIGH]! >>> 20) & 0x7ff) - 1023
}

/** Writes `2^e` to `BITS[0]`, exactly, for an integer `e` in [−1022, 1023]. */
function powerOfTwo(e: number): void {
    WORDS[LOW] = 0
    WORDS[HIGH] = (e + 1023) << 20
}

/**
 * Writes to `BITS[0]` the next double above (`step` 1) or below (`step` −1) a
 * finite `x > 0`.
 */
function adjacent(x: number, step: 1 | -1): void {
    BITS[0] = x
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

/**
 * `ln √(x² + y²)` without overflow or underflow, for `(x, y) ≠ (0, 0)`.
 * (`Math.hypot` is variadic and allocates its argument list in V8.)
 */
function logHypot(x: number, y: number): number {
    const ax = Math.abs(x)
    const ay = Math.abs(y)
    const big = ax > ay ? ax : ay
    const p = ax / big
    const q = ay / big
    return Math.log(big) + 0.5 * Math.log(p * p + q * q)
}

/** One damping regime: the evaluation of a response and its exact last exit. */
export abstract class DampingRegime {
    /** Decay rate `ζω`. */
    public readonly alpha: number
    /** `ω²`. */
    public readonly omega2: number
    /** The slowest decay rate of a response: `α`, or `λ1 = α − γ` overdamped. */
    public readonly decay: number
    /** `⌊log₂ ω⌋`: the order of a velocity against a displacement. */
    private readonly omegaExponent: number

    protected constructor(alpha: number, omega2: number, decay: number) {
        this.alpha = alpha
        this.omega2 = omega2
        this.decay = decay
        this.omegaExponent = exponentOf(Math.sqrt(omega2))
    }

    /** The displacement at `t > 0` from displacement `x0` and velocity `v0`. */
    public position(t: number, x0: number, v0: number): number {
        this.loadPosition(x0, v0)
        S[T] = t
        this.evaluate()
        return S[F]!
    }

    /** The velocity at `t > 0` from displacement `x0` and velocity `v0`. */
    public velocity(t: number, x0: number, v0: number): number {
        this.loadVelocity(x0, v0)
        S[T] = t
        this.evaluate()
        return S[F]!
    }

    /**
     * The settle time of displacement `x0` and velocity `v0`: the later of the
     * exact last exits of the displacement from `position` and of the velocity
     * from `speed` (C-3.2). Each exit is the settled end of a one-ulp bracket
     * of the crossing on the decreasing piece that holds it: within its
     * tolerance there, outside it one ulp before. 0 when neither ever exceeds
     * its tolerance; `Infinity` when the settle time is beyond `MAX_SETTLE`, or
     * when a tolerance is below 2⁻¹⁰⁷⁴ of the motion's own magnitude (the
     * smallest ratio doubles hold). `scale` is a time of the spring's own
     * order (its duration). Bounded work, whatever the input.
     */
    public settleTime(
        x0: number,
        v0: number,
        position: number,
        speed: number,
        scale: number
    ): number {
        if (x0 === 0 && v0 === 0) return 0
        let x = +x0
        let v = +v0
        let px = +position
        let sp = +speed
        // The exits are homogeneous in (response, tolerance): far from 1 the
        // whole problem is rescaled by an exact power of two, so no
        // intermediate overflows or loses bits to underflow.
        const e = Math.max(exponentOf(x), exponentOf(v) - this.omegaExponent)
        if (e > SCALE_LIMIT || e < -SCALE_LIMIT) {
            const half = (e / 2) | 0
            powerOfTwo(-half)
            const first = BITS[0]!
            powerOfTwo(half - e)
            const second = BITS[0]!
            x = x * first * second
            v = v * first * second
            px = px * first * second
            sp = sp * first * second
        }
        S[SCALE] = scale
        this.loadPosition(x, v)
        this.exitOf(px)
        const settled = S[OUT]!
        if (settled === Number.POSITIVE_INFINITY) return settled
        this.loadVelocity(x, v)
        this.exitOf(sp)
        const moving = S[OUT]!
        return moving > settled ? moving : settled
    }

    /** Loads the displacement response `(x0, v0)`. */
    protected loadPosition(x0: number, v0: number): void {
        this.load(x0, v0)
    }

    /** Loads the velocity response `(v0, −ω²·x0 − 2α·v0)`. */
    protected loadVelocity(x0: number, v0: number): void {
        this.load(v0, -this.omega2 * x0 - 2 * this.alpha * v0)
    }

    /** Loads the response of value `a` and slope `da` at 0. */
    private load(a: number, da: number): void {
        S[A] = a
        S[DA] = da
        S[C] = da + this.alpha * a
        S[DC] = -this.omega2 * a - this.alpha * da
    }

    /** Writes the loaded response's value and slope at `S[T]` to `S[F]`, `S[SLOPE]`. */
    protected abstract evaluate(): void

    /** Finds the exact last exit of the loaded response from `eps`, into `S[OUT]`. */
    private exitOf(eps: number): void {
        if (S[A] === 0 && S[DA] === 0) {
            S[OUT] = 0
        } else if (eps === Number.POSITIVE_INFINITY) {
            S[OUT] = 0
        } else if (eps > 0) {
            S[EPS] = eps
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
     * instead) from a first guess on the slowest decay, then a walk of single
     * ulps from the Newton root finds the step, and bisection closes the
     * bracket when the walk is long: the answer is the upper end of a bracket
     * one ulp wide.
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
        let t = lo + Math.log(Math.abs(S[F]!) / eps) / this.decay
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
            if (!(next > lo && next < hi)) next = lo + (hi - lo) / 2
            t = next
        }
        let found = Number.NaN
        if (hi === t) {
            for (let i = 0; i < ULP_STEPS && Number.isNaN(found); i++) {
                adjacent(hi, -1)
                const below = BITS[0]!
                S[T] = below
                if (!(below > lo) || this.exceeds()) found = hi
                else hi = below
            }
        } else {
            for (let i = 0; i < ULP_STEPS && Number.isNaN(found); i++) {
                adjacent(lo, 1)
                const above = BITS[0]!
                S[T] = above
                if (!(above < hi)) found = hi
                else if (this.exceeds()) lo = above
                else found = above
            }
        }
        if (Number.isNaN(found)) {
            for (let i = 0; i < BISECTION_STEPS; i++) {
                const mid = lo + (hi - lo) / 2
                if (!(mid > lo && mid < hi)) break
                S[T] = mid
                if (this.exceeds()) lo = mid
                else hi = mid
            }
            found = hi
        }
        S[OUT] = found > MAX_SETTLE ? Number.POSITIVE_INFINITY : found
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
    private readonly beta: number
    /** `atan2(α, β)`: how far a peak precedes the crest of the cosine. */
    private readonly delta: number
    /** `ln(β/ω)`: the height of a peak over the envelope, in logs. */
    private readonly logPeakRatio: number

    /** `g2 = ω²(ζ² − 1) < 0`. */
    public constructor(alpha: number, omega2: number, g2: number) {
        super(alpha, omega2, alpha)
        this.beta = Math.sqrt(-g2)
        this.delta = Math.atan2(alpha, this.beta)
        this.logPeakRatio = Math.log(this.beta) - 0.5 * Math.log(omega2)
    }

    protected override evaluate(): void {
        const t = S[T]!
        const beta = this.beta
        const e = Math.exp(-this.alpha * t)
        const bt = beta * t
        const u = e * Math.cos(bt)
        const w =
            e *
            (Math.abs(bt) < SERIES
                ? t * (1 - (bt * bt) / 6)
                : Math.sin(bt) / beta)
        S[F] = S[A]! * u + S[C]! * w
        S[SLOPE] = S[DA]! * u + S[DC]! * w
    }

    protected override exit(): void {
        const a = S[A]!
        const cb = S[C]! / this.beta
        const eps = S[EPS]!
        const phi = Math.atan2(cb, a)
        // n is the index of a peak: t(n) = (φ − δ + nπ)/β; the first after 0
        const first = Math.floor((this.delta - phi) / Math.PI) + 1
        let n = first - 1
        const above = logHypot(a, cb) + this.logPeakRatio - Math.log(eps)
        if (above > 0) {
            // the last peak strictly above eps, from its height in closed form
            const last = above / this.alpha
            n = Math.max(
                first - 1,
                Math.ceil((this.beta * last - phi + this.delta) / Math.PI) - 1
            )
            // the true last peak is n − 1, n or n + 1, and the exit follows it
            this.atPeak(phi, n - 1)
            if (S[T]! >= MAX_SETTLE) {
                S[OUT] = Number.POSITIVE_INFINITY
                return
            }
            // rounding of the evaluated curve moves it by at most one
            for (let i = 0; i < PEAK_STEPS; i++) {
                this.atPeak(phi, n + 1)
                if (!this.exceeds()) break
                n += 1
            }
            for (let i = 0; i < PEAK_STEPS && n >= first; i++) {
                this.atPeak(phi, n)
                if (this.exceeds()) break
                n -= 1
            }
        }
        let start: number
        if (n >= first) {
            this.atPeak(phi, n)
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
        this.settle()
    }

    /** Writes the time of peak `n` to `S[T]`. */
    private atPeak(phi: number, n: number): void {
        S[T] = (phi - this.delta + n * Math.PI) / this.beta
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
            let width = S[SCALE]!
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
    public constructor(alpha: number) {
        super(alpha, alpha * alpha, alpha)
    }

    protected override evaluate(): void {
        const t = S[T]!
        const e = Math.exp(-this.alpha * t)
        S[F] = e * (S[A]! + S[C]! * t)
        S[SLOPE] = e * (S[DA]! + S[DC]! * t)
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
    public constructor(alpha: number, omega2: number, g2: number) {
        const gamma = Math.sqrt(g2)
        super(alpha, omega2, omega2 / (alpha + gamma))
        this.gamma = gamma
        this.fast = alpha + gamma
    }

    protected override loadPosition(x0: number, v0: number): void {
        super.loadPosition(x0, v0)
        S[SLOW] = (this.fast * x0 + v0) / (2 * this.gamma)
    }

    protected override loadVelocity(x0: number, v0: number): void {
        super.loadVelocity(x0, v0)
        S[SLOW] = (-this.decay * (this.fast * x0 + v0)) / (2 * this.gamma)
    }

    protected override evaluate(): void {
        const t = S[T]!
        const gamma = this.gamma
        const p = Math.exp(-this.decay * t)
        const q = Math.exp(-this.fast * t)
        if (2 * gamma * t < 1) {
            const u = (p + q) / 2
            const w = (-p * Math.expm1(-2 * gamma * t)) / (2 * gamma)
            S[F] = S[A]! * u + S[C]! * w
            S[SLOPE] = S[DA]! * u + S[DC]! * w
            return
        }
        const slow = S[SLOW]! * p
        const fast = (S[A]! - S[SLOW]!) * q
        S[F] = slow + fast
        S[SLOPE] = -this.decay * slow - this.fast * fast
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
        const peak = S[DA]! / (this.decay * slow)
        S[Z2] = peak > 0 ? Math.log1p(peak) / twoGamma : Number.NaN
    }
}
