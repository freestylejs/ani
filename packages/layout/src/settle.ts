/**
 * The settle time of a spring track (§5.3): the latest exact settle time
 * (core C-3.2) over a set of initial states of one spring, asked of core for
 * as few states as a rigorous upper bound allows. Pure: no DOM, no clock.
 *
 * A plan asks for the latest settle of up to ten states (origin point and
 * size channels, the four visible edges, the anchor offset). Most of them are
 * dominated by another: an edge of a box that moved 600 px settles within a
 * millisecond of its origin point. `SettleQueries` bounds every state from
 * above (`SettleBounds`), asks core for the state of the highest bound, and
 * asks for the next only while its bound is above the latest settle found.
 * The latest of exact values is the same whatever order they are taken in,
 * and a state is left out only when its bound, which is never below its exact
 * settle time, is not above the latest found; so the result is bit-identical
 * to asking every state.
 */
import type { Spring } from '@freestylejs/ani-core'
import {
    MAX_SETTLE,
    SETTLE_POSITION,
    SETTLE_SPEED,
} from '@freestylejs/ani-core/adapter'

/**
 * A bound is the last exit of the closed-form response from its tolerance
 * shrunk by 2⁻²⁰. Core's exact settle time is a one-ulp bracket on its
 * evaluated readings, which stand a few ulps of the response's magnitude off
 * the closed form; the shrink is millions of times wider, so from the bound
 * on every evaluated reading is inside its full tolerance and the exact settle
 * time cannot be later than the bound. `1 − 2⁻²⁰`, written as a literal so
 * a bundler can drop it with the module (core C-1.4).
 */
const SHRINK = 0.9999990463256836
/** `1 + 2⁻³²`: covers the rounding of the bound's own arithmetic (a few ulps of a time). */
const PAD = 1.0000000002328306
/**
 * A log height within this of the tolerance counts as reaching it: the side
 * of the tolerance a peak or start stands on is then not taken from a reading
 * that rounding could flip, and the bound takes the later answer.
 */
const LEVEL = 1e-9
/** Newton steps on a piece's crossing; it is tight to ulps within four or five. */
const NEWTON_STEPS = 8
/** A step this small, relative to the time, ends the search. */
const CLOSE = 1e-13
/**
 * Below this `β/α` (underdamped) or `2γ/α` (overdamped) a response is bounded
 * in the basis: its phase or its modes cancel, and the closed form's own
 * arithmetic loses more than the shrink covers.
 */
const NEAR_CRITICAL = 1e-4
/**
 * Above this ratio of the fast decay rate to the slow one an overdamped
 * spring (bounce at −1 to within about 1e−5) is not bounded: its modes stand
 * too far apart in scale for the bound's arithmetic, and every one of its
 * settle times is asked exactly.
 */
const STIFF = 1e10

/**
 * Rigorous upper bounds of a spring's exact settle time (core C-3.2), one
 * damping regime each, chosen by the sign of `ζ² − 1` computed as core
 * computes it, so a spring's bounds and its exact settle read one regime. A
 * bound is the later of the bounds of the displacement's exit from the
 * position tolerance and of the velocity's from the speed tolerance. Each
 * response `f = a·u + c·w` (value `a`, slope `a′`, `c = a′ + α·a`, the basis
 * of core's regimes) is split at the zeros of `f` and `f′` into pieces on
 * which `|f|` is monotone. The exit is on the last piece that starts above
 * the tolerance, and `h = ln|f| − ln eps` is concave and decreasing there
 * (convex for an overdamped response whose modes share a sign), so Newton's
 * tangent from any point of the piece ends at or after the crossing (for the
 * convex piece, the chord does), and so does the piece's end.
 */
export abstract class SettleBounds {
    protected readonly alpha: number
    protected readonly omega2: number
    /** `ln eps` of the exit being bounded. */
    protected logEps = 0

    protected constructor(spring: Spring) {
        // as core computes them, so a loaded response is core's to the bit
        this.omega2 = spring.omega * spring.omega
        this.alpha = spring.zeta * spring.omega
    }

    /** The bounds of `spring`'s damping regime. */
    public static of(spring: Spring): SettleBounds {
        const b = spring.bounce
        const omega2 = spring.omega * spring.omega
        const alpha = spring.zeta * spring.omega
        // ζ² − 1 times ω², factored as core factors it (C-3.1)
        const g2 =
            b >= 0
                ? -omega2 * b * (2 - b)
                : (-omega2 * b * (2 + b)) / ((1 + b) * (1 + b))
        if (g2 < 0) {
            const beta = Math.sqrt(-g2)
            return beta < NEAR_CRITICAL * alpha
                ? new BasisBounds(spring, alpha)
                : new UnderdampedBounds(spring, beta)
        }
        if (g2 === 0) return new CriticalBounds(spring)
        const gamma = Math.sqrt(g2)
        const slow = omega2 / (alpha + gamma)
        if (2 * gamma < NEAR_CRITICAL * alpha)
            return new BasisBounds(spring, slow)
        return alpha + gamma > STIFF * slow
            ? new UnboundedSettle(spring)
            : new OverdampedBounds(spring, gamma, slow)
    }

    /**
     * An upper bound of `spring.settleTime(x0, v0)` with the default
     * tolerances: never below it, and on a moderate spring within a few
     * millionths of it, relatively. `Infinity` when it is not finite or past
     * core's cap; 0 for a state at rest on its target.
     */
    public settle(x0: number, v0: number): number {
        if (x0 === 0 && v0 === 0) return 0
        const position = this.position(x0, v0, SETTLE_POSITION * SHRINK)
        const speed = this.speed(x0, v0, SETTLE_SPEED * SHRINK)
        const t = (position > speed ? position : speed) * PAD
        // NaN (an overflowing state) bounds nothing either
        return t < MAX_SETTLE ? t : Number.POSITIVE_INFINITY
    }

    /** The bound of the displacement `(x0, v0)`'s exit from `eps`. */
    protected position(x0: number, v0: number, eps: number): number {
        return this.exit(x0, v0, eps)
    }

    /** The bound of the velocity `(v0, −ω²·x0 − 2α·v0)`'s exit from `eps`. */
    protected speed(x0: number, v0: number, eps: number): number {
        return this.exit(v0, -this.omega2 * x0 - 2 * this.alpha * v0, eps)
    }

    /** The bound of the exit from `eps` of the response of value `a` and slope `da` at 0. */
    protected abstract exit(a: number, da: number, eps: number): number

    /** `h` at `t` on the piece being bounded. */
    protected abstract level(t: number): number

    /** `h′` at `t` on the piece being bounded. */
    protected abstract slope(t: number): number

    /**
     * The crossing of `h = 0` on a piece where `h` is concave and decreasing
     * up to `end`, bounded from above: Newton from `t`, each tangent's root
     * at or after the crossing. A root past `end` (a tangent from well before
     * the crossing) moves the next try halfway to `end`.
     */
    protected crossing(t: number, end: number): number {
        let bound = end
        for (let i = 0; i < NEWTON_STEPS; i++) {
            const next = t - this.level(t) / this.slope(t)
            if (next < bound) {
                const step = t - next
                bound = next
                t = next
                if (step <= CLOSE * next && step >= -CLOSE * next) break
            } else if (bound < Number.POSITIVE_INFINITY) {
                t = t + (bound - t) / 2
            } else break
        }
        return bound
    }
}

/**
 * Underdamped: `f = R·e^(−αt)·cos(βt − φ)`. Peak `k` of `|f|` is at
 * `βt − φ = kπ − δ` (`δ = atan2(α, β)`), `R·(β/ω)·e^(−αt)` high, and zero `k`
 * follows it at `βt − φ = kπ + π/2`. The exit follows the last peak above the
 * tolerance (or starts at 0 when none is) and ends by the zero after it; on
 * that piece `ln|cos|` is concave.
 */
class UnderdampedBounds extends SettleBounds {
    private readonly beta: number
    private readonly delta: number
    /** `ln(β/ω)`: a peak's height over the envelope, in logs. */
    private readonly logPeakRatio: number
    /** The response being bounded: its phase and `ln R`. */
    private phi = 0
    private logR = 0

    public constructor(spring: Spring, beta: number) {
        super(spring)
        this.beta = beta
        this.delta = Math.atan2(this.alpha, this.beta)
        this.logPeakRatio = Math.log(this.beta) - 0.5 * Math.log(this.omega2)
    }

    protected override exit(a: number, da: number, eps: number): number {
        if (a === 0 && da === 0) return 0
        const beta = this.beta
        const cb = (da + this.alpha * a) / beta
        const phi = Math.atan2(cb, a)
        const ax = Math.abs(a)
        const ay = Math.abs(cb)
        const big = ax > ay ? ax : ay
        const p = ax / big
        const q = ay / big
        this.phi = phi
        this.logR = Math.log(big) + 0.5 * Math.log(p * p + q * q)
        this.logEps = Math.log(eps)
        // the first peak after 0, and the last whose height may reach eps
        const first = Math.floor((this.delta - phi) / Math.PI) + 1
        let k = first - 1
        const above = this.logR + this.logPeakRatio - this.logEps
        if (above > -LEVEL) {
            const y = ((beta * above) / this.alpha - phi + this.delta) / Math.PI
            k = Math.ceil(y + LEVEL * (1 + Math.abs(y))) - 1
            if (k < first - 1) k = first - 1
            // a peak plainly below eps has none above it after it
            for (let i = 0; i < 4 && k >= first; i++) {
                if (this.peakLevel(k) >= -LEVEL) break
                k -= 1
            }
        }
        if (k >= first) {
            const start = (phi - this.delta + k * Math.PI) / beta
            let zero = (phi + Math.PI / 2 + k * Math.PI) / beta
            if (!(zero > start))
                zero = (phi + Math.PI / 2 + (k + 1) * Math.PI) / beta
            // a peak level with eps: its piece may hold no exit, the zero is
            // a bound either way
            if (this.peakLevel(k) <= LEVEL) return zero
            return this.crossing(start + (zero - start) / 2, zero)
        }
        // no peak reaches eps: only the stretch from 0 can exit, and it
        // decreases to the first zero after 0
        if (!(ax > eps)) return 0
        const j = Math.floor((-phi - Math.PI / 2) / Math.PI) + 1
        let zero = (phi + Math.PI / 2 + j * Math.PI) / beta
        if (!(zero > 0)) zero = (phi + Math.PI / 2 + (j + 1) * Math.PI) / beta
        return this.crossing(zero / 2, zero)
    }

    /** `ln` of peak `k`'s height over eps. */
    private peakLevel(k: number): number {
        const at = (this.phi - this.delta + k * Math.PI) / this.beta
        return this.logR + this.logPeakRatio - this.alpha * at - this.logEps
    }

    protected override level(t: number): number {
        const cos = Math.cos(this.beta * t - this.phi)
        return (
            this.logR - this.alpha * t + Math.log(Math.abs(cos)) - this.logEps
        )
    }

    protected override slope(t: number): number {
        return -this.alpha - this.beta * Math.tan(this.beta * t - this.phi)
    }
}

/**
 * Critically damped: `f = (a + c·t)·e^(−αt)`, zero at `t_z = −a/c`, peak
 * `1/α` later. `|f|` decreases before `t_z`, rises to the peak and decreases
 * after it; `ln|a + c·t| − αt` is concave on either side of `t_z`.
 */
class CriticalBounds extends SettleBounds {
    /** The response being bounded. */
    private a = 0
    private c = 0

    public constructor(spring: Spring) {
        super(spring)
    }

    protected override exit(a: number, da: number, eps: number): number {
        if (a === 0 && da === 0) return 0
        const alpha = this.alpha
        const c = da + alpha * a
        const ax = Math.abs(a)
        this.a = a
        this.c = c
        this.logEps = Math.log(eps)
        if (c === 0) return ax > eps ? (Math.log(ax) - this.logEps) / alpha : 0
        const zero = -a / c
        const peak = zero + 1 / alpha
        let bound = 0
        // the stretch from 0 to the zero
        if (zero > 0 && ax > eps) bound = this.crossing(zero / 2, zero)
        // the tail after the peak (or after 0)
        const from = peak > 0 ? peak : 0
        if (this.level(from) > -LEVEL) {
            const steep = zero + 2 / alpha
            const tail = this.crossing(
                from > steep ? from : steep,
                Number.POSITIVE_INFINITY
            )
            if (tail > bound) bound = tail
        }
        return bound
    }

    protected override level(t: number): number {
        return (
            Math.log(Math.abs(this.a + this.c * t)) -
            this.alpha * t -
            this.logEps
        )
    }

    protected override slope(t: number): number {
        return this.c / (this.a + this.c * t) - this.alpha
    }
}

/**
 * Near critical damping, from either side: `f = a·u + c·w` in core's basis,
 * `u = e^(−αt)·cos βt`, `w = e^(−αt)·sin(βt)/β` (underdamped) or
 * `u = e^(−αt)·cosh γt`, `w = e^(−αt)·sinh(γt)/γ` (overdamped). With `r` the
 * slower decay (`α`, or `λ1 = α − γ`), `|u| ≤ e^(−rt)` and `|w| ≤ t·e^(−rt)`,
 * so `|f| ≤ (|a| + |c|·t)·e^(−rt)`, `ln` of it concave: it rises to its top
 * `1/r − |a|/|c|`, then decreases. No phase and no cancelling modes, so it
 * holds where `β` or `γ` is too small for the closed form's arithmetic.
 */
class BasisBounds extends SettleBounds {
    /** The decay rate of the bound. */
    private readonly rate: number
    /** The response being bounded: `|a|`, `|c|`. */
    private m1 = 0
    private m2 = 0

    public constructor(spring: Spring, rate: number) {
        super(spring)
        this.rate = rate
    }

    protected override exit(a: number, da: number, eps: number): number {
        if (a === 0 && da === 0) return 0
        const rate = this.rate
        const ax = Math.abs(a)
        const cx = Math.abs(da + this.alpha * a)
        this.logEps = Math.log(eps)
        if (cx === 0) return ax > eps ? (Math.log(ax) - this.logEps) / rate : 0
        this.m1 = ax
        this.m2 = cx
        const top = 1 / rate - ax / cx
        const from = top > 0 ? top : 0
        if (this.level(from) <= -LEVEL) return 0
        return this.crossing(from + 1 / rate, Number.POSITIVE_INFINITY)
    }

    protected override level(t: number): number {
        return Math.log(this.m1 + this.m2 * t) - this.rate * t - this.logEps
    }

    protected override slope(t: number): number {
        return this.m2 / (this.m1 + this.m2 * t) - this.rate
    }
}

/**
 * An overdamped spring too stiff to bound (`STIFF`): every state's bound is
 * `Infinity`, so its exact settle is always asked. Such a settle lasts
 * microseconds; it costs a query, never a wrong plan.
 */
class UnboundedSettle extends SettleBounds {
    public constructor(spring: Spring) {
        super(spring)
    }

    protected override exit(): number {
        return Number.POSITIVE_INFINITY
    }

    /** Never read: no piece is bounded. */
    protected override level(): number {
        return 0
    }

    /** Never read: no piece is bounded. */
    protected override slope(): number {
        return -1
    }
}

/** The pieces of a two-signed overdamped response that `level` and `slope` read. */
const HEAD = 1
const TAIL = 2

/**
 * Overdamped: `f = A·e^(−λ1·t) + B·e^(−λ2·t)` (slow amplitude `A` as core
 * carries it, `B = a − A`, `λ1 < λ2`, `Δ = λ2 − λ1 = 2γ`). With one sign
 * `|f|` decreases and `ln|f|` is convex: a chord bounds the crossing from
 * above, a tangent from below. With two, `|f|` decreases to the zero
 * `e^(Δt) = |B|/|A|` (the head), rises to the peak `ln(λ2/λ1)/Δ` later and
 * decreases (the tail), `ln|f|` concave on either side of the zero. Near
 * critical damping (`BasisBounds`) and past `STIFF` (`UnboundedSettle`) it is
 * not used.
 */
class OverdampedBounds extends SettleBounds {
    private readonly gamma: number
    private readonly fast: number
    private readonly slow: number
    /** The piece being bounded, and its magnitudes `|A|`, `|B|`. */
    private piece = HEAD
    private m1 = 0
    private m2 = 0

    public constructor(spring: Spring, gamma: number, slow: number) {
        super(spring)
        this.gamma = gamma
        this.fast = this.alpha + gamma
        this.slow = slow
    }

    // the slow amplitudes in the forms that keep their bits (λ1·λ2 = ω²)
    protected override position(x0: number, v0: number, eps: number): number {
        return this.modes(x0, (this.fast * x0 + v0) / (2 * this.gamma), eps)
    }

    protected override speed(x0: number, v0: number, eps: number): number {
        return this.modes(
            v0,
            (-this.slow * (this.fast * x0 + v0)) / (2 * this.gamma),
            eps
        )
    }

    /** The response of value `a` and slope `da`: slow amplitude `(λ2·a + da)/Δ`. */
    protected override exit(a: number, da: number, eps: number): number {
        return this.modes(a, (this.fast * a + da) / (2 * this.gamma), eps)
    }

    /** The bound of the response of value `a` and slow amplitude `A`. */
    private modes(a: number, A: number, eps: number): number {
        const B = a - A
        const ax = Math.abs(A)
        const bx = Math.abs(B)
        this.logEps = Math.log(eps)
        if (ax === 0)
            return bx > eps ? (Math.log(bx) - this.logEps) / this.fast : 0
        if (!(Math.abs(a) > eps) && (bx === 0 || A > 0 === B > 0)) return 0
        if (bx === 0 || A > 0 === B > 0) return this.oneSign(ax, bx)
        this.m1 = ax
        this.m2 = bx
        const delta = 2 * this.gamma
        const zero = Math.log(bx / ax) / delta
        const peak = zero + Math.log(this.fast / this.slow) / delta
        let bound = 0
        if (zero > 0 && Math.abs(a) > eps) {
            this.piece = HEAD
            bound = this.crossing(zero / 2, zero)
        }
        this.piece = TAIL
        const from = peak > 0 ? peak : 0
        if (this.level(from) > -LEVEL) {
            const steep = peak + 1 / delta
            const tail = this.crossing(
                from > steep ? from : steep,
                Number.POSITIVE_INFINITY
            )
            if (tail > bound) bound = tail
        }
        return bound
    }

    protected override level(t: number): number {
        const m1 = this.m1
        const m2 = this.m2
        if (this.piece === HEAD) {
            // ln|B| − λ2·t + ln(1 − p), p = (|A|/|B|)·e^(Δt)
            const p = (m1 / m2) * Math.exp(2 * this.gamma * t)
            return Math.log(m2) - this.fast * t + Math.log1p(-p) - this.logEps
        }
        // ln|A| − λ1·t + ln(1 − q), q = (|B|/|A|)·e^(−Δt)
        const q = (m2 / m1) * Math.exp(-2 * this.gamma * t)
        return Math.log(m1) - this.slow * t + Math.log1p(-q) - this.logEps
    }

    protected override slope(t: number): number {
        const m1 = this.m1
        const m2 = this.m2
        const delta = 2 * this.gamma
        if (this.piece === HEAD) {
            const p = (m1 / m2) * Math.exp(delta * t)
            return -this.fast - (delta * p) / (1 - p)
        }
        const q = (m2 / m1) * Math.exp(-delta * t)
        return -this.slow + (delta * q) / (1 - q)
    }

    /**
     * One sign: `h = ln(|A|·e^(−λ1·t) + |B|·e^(−λ2·t)) − ln eps`, convex and
     * decreasing from `h(0) > 0`. The chord between a point at or before the
     * crossing and one at or after it ends at or after it; the tangent at the
     * earlier point ends at or before it.
     */
    private oneSign(ax: number, bx: number): number {
        const slow = this.slow
        const delta = 2 * this.gamma
        const ratio = bx / ax
        const logA = Math.log(ax)
        let lo = (logA - this.logEps) / slow
        if (!(lo > 0)) lo = 0
        let hi = (Math.log(ax + bx) - this.logEps) / slow
        for (let i = 0; i < NEWTON_STEPS; i++) {
            const e = ratio * Math.exp(-delta * lo)
            const hl = logA - slow * lo + Math.log1p(e) - this.logEps
            const hh =
                logA -
                slow * hi +
                Math.log1p(ratio * Math.exp(-delta * hi)) -
                this.logEps
            if (!(hl > hh)) return hi
            const chord = lo + (hl * (hi - lo)) / (hl - hh)
            if (!(chord < hi)) return hi
            hi = chord
            const tangent = lo + hl / (slow + (delta * e) / (1 + e))
            if (tangent > lo && tangent < hi) lo = tangent
            if (hi - lo <= CLOSE * hi) return hi
        }
        return hi
    }
}

/**
 * A cheap upper bound of `spring.settleTime(x0, v0)` from the decay envelope,
 * to rank a plan's states: within a few percent of the exact settle, so the
 * dominant state is asked first, but too loose to separate states whose
 * settles are close (`SettleBounds` does that). In the basis of core's regimes (`α = ζω`, displacement response
 * `(x0, v0)`, velocity response `(v0, −ω²x0 − 2αv0)`, each `f = a·u + c·w`
 * with `c = a′ + αa`):
 *
 * - underdamped, `|u|, β|w| ≤ e^(−αt)`: `|f| ≤ (|a| + |c|/β)·e^(−αt)`;
 * - critical, `u = e^(−αt)`, `w = t·e^(−αt) ≤ 8/(αe)·e^(−7αt/8)` (the
 *   largest `t·e^(−αt/8)` is `8/(αe)`; an eighth keeps the rate near `α`):
 *   `|f| ≤ (|a| + 8|c|/(αe))·e^(−7αt/8)`;
 * - overdamped, modes `A·e^(−λ₁t) + B·e^(−λ₂t)`, `A = (λ₂x0 + v0)/(2γ)`,
 *   `B = x0 − A`: `|f| ≤ (|A| + |B|)·e^(−λ₁t)`, `|f′| ≤ (λ₁|A| + λ₂|B|)·e^(−λ₁t)`.
 *
 * The bound is where both envelopes are at half their tolerance (0.1 px and
 * 1 px/s): from there on the evaluated readings, a few ulps off the exact
 * ones, stay inside, so the exact last exit (C-3.2) is before it. The regime
 * follows the sign of `bounce`; a bound that is not finite, or past core's
 * cap, is `Infinity`, which skips nothing.
 */
export function envelopeBound(s: Spring, x0: number, v0: number): number {
    if (x0 === 0 && v0 === 0) return 0
    const omega = s.omega
    const omega2 = omega * omega
    const alpha = s.zeta * omega
    const b = s.bounce
    // the velocity response's coefficient c of its own basis
    const cv = -omega2 * x0 - alpha * v0
    let mx: number
    let mv: number
    let rate: number
    if (b > 0) {
        const beta = Math.sqrt(omega2 * b * (2 - b))
        mx = Math.abs(x0) + Math.abs(v0 + alpha * x0) / beta
        mv = Math.abs(v0) + Math.abs(cv) / beta
        rate = alpha
    } else if (b === 0) {
        const k = 8 / (alpha * Math.E)
        mx = Math.abs(x0) + k * Math.abs(v0 + alpha * x0)
        mv = Math.abs(v0) + k * Math.abs(cv)
        rate = (7 / 8) * alpha
    } else {
        const gamma = Math.sqrt((omega2 * -b * (2 + b)) / ((1 + b) * (1 + b)))
        const fast = alpha + gamma
        const slow = omega2 / fast
        const a = (fast * x0 + v0) / (2 * gamma)
        const rest = Math.abs(x0 - a)
        mx = Math.abs(a) + rest
        mv = slow * Math.abs(a) + fast * rest
        rate = slow
    }
    const t =
        Math.max(
            Math.log(mx / (SETTLE_POSITION / 2)),
            Math.log(mv / (SETTLE_SPEED / 2))
        ) / rate
    // past core's cap the exact settle is `Infinity`; NaN (an infinite
    // amplitude over an infinite rate) skips nothing either
    return t < 0 ? 0 : t < MAX_SETTLE ? t : Number.POSITIVE_INFINITY
}

/**
 * Exact settle times of one spring, reused across tracks and flushes, and its
 * bounds. Springs are core's shared springs (core C-3.4), and `settleTime` is
 * a pure function of the spring and its initial state, so two tracks with the
 * same parameters and the same displacement and velocity get the same answer;
 * reusing it changes no motion. The record is bounded, so an app with
 * endlessly varied motions cannot grow it without limit.
 */
class SpringSettles {
    private static readonly MAX = 4096
    private static readonly all = new WeakMap<Spring, SpringSettles>()
    public readonly bounds: SettleBounds
    private readonly byX = new Map<number, Map<number, number>>()
    private size = 0

    private constructor(private readonly spring: Spring) {
        this.bounds = SettleBounds.of(spring)
    }

    /** The record of `spring`. */
    public static of(spring: Spring): SpringSettles {
        let settles = SpringSettles.all.get(spring)
        if (!settles) {
            settles = new SpringSettles(spring)
            SpringSettles.all.set(spring, settles)
        }
        return settles
    }

    /** `spring.settleTime(x0, v0)`, exact (core C-3.2). */
    public exact(x0: number, v0: number): number {
        // a channel that starts and stays at its target settles at once
        if (x0 === 0 && v0 === 0) return 0
        let byV = this.byX.get(x0)
        if (!byV) {
            byV = new Map()
            this.byX.set(x0, byV)
        }
        const known = byV.get(v0)
        if (known !== undefined) return known
        const value = this.spring.settleTime(x0, v0)
        if (this.size >= SpringSettles.MAX) {
            this.byX.clear()
            this.size = 0
            byV = new Map()
            this.byX.set(x0, byV)
        }
        byV.set(v0, value)
        this.size += 1
        return value
    }
}

/** A rigorous, tight upper bound of `spring.settleTime(x0, v0)` (`SettleBounds.settle`). */
export function settleBound(spring: Spring, x0: number, v0: number): number {
    return SpringSettles.of(spring).bounds.settle(x0, v0)
}

/**
 * The initial states of one settle question, and its answer: the latest
 * exact settle time over them (§5.3). States are added, then `latest` ranks
 * them by their envelope bounds and asks core for the highest first. Each
 * later candidate is bounded tightly before it is asked, and asked only while
 * that bound is above the latest found. One instance serves one question at
 * a time (nothing it calls plans a track); it keeps its states in typed
 * arrays, so a question allocates nothing.
 */
export class SettleQueries {
    /** Four channels, four edges, two anchor offsets. */
    private static readonly CAPACITY = 10
    private readonly x = new Float64Array(SettleQueries.CAPACITY)
    private readonly v = new Float64Array(SettleQueries.CAPACITY)
    private readonly bound = new Float64Array(SettleQueries.CAPACITY)
    private readonly tight = new Uint8Array(SettleQueries.CAPACITY)
    private count = 0

    /** Empties the set. */
    public clear(): void {
        this.count = 0
    }

    /** Adds the state `(x0, v0)`. */
    public add(x0: number, v0: number): void {
        const n = this.count
        if (n === SettleQueries.CAPACITY) {
            throw new RangeError('SettleQueries holds ten states')
        }
        this.x[n] = x0
        this.v[n] = v0
        this.count = n + 1
    }

    /** The latest exact settle time of `spring` over the states added. */
    public latest(spring: Spring): number {
        const n = this.count
        const { x, v, bound, tight } = this
        for (let i = 0; i < n; i++) {
            bound[i] = envelopeBound(spring, x[i]!, v[i]!)
            tight[i] = 0
        }
        const settles = SpringSettles.of(spring)
        let t = 0
        for (;;) {
            let k = -1
            let best = t
            for (let i = 0; i < n; i++) {
                if (bound[i]! > best) {
                    best = bound[i]!
                    k = i
                }
            }
            if (k < 0) return t
            // the first answer is asked at once; a later candidate is
            // bounded tightly first, which often shows it cannot be later
            if (t > 0 && tight[k] === 0) {
                tight[k] = 1
                bound[k] = settles.bounds.settle(x[k]!, v[k]!)
                continue
            }
            bound[k] = -1
            const exact = settles.exact(x[k]!, v[k]!)
            if (exact > t) t = exact
        }
    }
}
