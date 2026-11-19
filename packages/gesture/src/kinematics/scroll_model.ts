/**
 * `ScrollModel` (G-7.1, G-7.2; exact motion D-G47): a pure numeric model of
 * one scroll axis. It owns no Pan, no timer, no frame loop and no DOM: the
 * caller feeds it a Pan's deltas, steps it from its own frame loop and writes
 * the offset wherever it wants.
 *
 * Units: offsets in px, velocities in px/s, times in ms of the caller's clock; the `bounceDuration` option is in seconds (G-1.5).
 * Motion after a release is a sequence of closed-form segments, so `step(now)`
 * is a function of `now` alone between transitions, whatever the frame rate.
 */
import {
    assertAtLeast,
    assertDuration,
    assertFinite,
    invalidOptions,
} from '../errors'
import { DECELERATION_NORMAL } from './decay'
import { rubberBand } from './math'

/** UIScrollView's edge resistance (G-6.4). */
const RESISTANCE = 0.55
/** A motion slower than this (px/s) is at rest (D-G47). */
const REST_SPEED = 1
/** A bounce this close to its bound (px), and slower than {@link REST_SPEED}, is at rest. */
const REST_DISTANCE = 0.5
/** The provisional bounce response (seconds, G-7.1). */
const BOUNCE_DURATION = 0.4

export interface ScrollModelOptions {
    readonly min: number
    readonly max: number
    /** The viewport extent (px) the rubber band scales with. */
    readonly size: number
    /** The deceleration rate per ms (default 0.998). */
    readonly rate?: number
    /** The bounce response in seconds (default 0.4; at most 30, G-1.5). */
    readonly bounceDuration?: number
}

/** §6.2 deceleration from `(x0, v0)` at `t0`: `x(t) = x0 + v0·(r^t − 1)/(1000·ln r)`. */
class Deceleration {
    /** When its speed falls to {@link REST_SPEED}. */
    readonly restAt: number

    constructor(
        readonly t0: number,
        private readonly x0: number,
        private readonly v0: number,
        private readonly lnRate: number
    ) {
        this.restAt = t0 + Math.log(REST_SPEED / Math.abs(v0)) / lnRate
    }

    position(now: number): number {
        const t = Math.max(0, now - this.t0)
        return (
            this.x0 +
            (this.v0 * (Math.exp(t * this.lnRate) - 1)) / (1000 * this.lnRate)
        )
    }

    velocity(now: number): number {
        return this.v0 * Math.exp(Math.max(0, now - this.t0) * this.lnRate)
    }

    /** The exact time it reaches `bound`, or `Infinity` when it rests first. */
    crossing(bound: number): number {
        const ahead = (bound - this.x0) * Math.sign(this.v0)
        if (ahead < 0) return Number.POSITIVE_INFINITY
        // r^t = 1 + (bound − x0)·1000·ln r / v0
        const power = 1 + ((bound - this.x0) * 1000 * this.lnRate) / this.v0
        if (power <= 0) return Number.POSITIVE_INFINITY
        const at = this.t0 + Math.log(power) / this.lnRate
        return at < this.restAt ? at : Number.POSITIVE_INFINITY
    }
}

/**
 * A critically damped return to `bound`: with `y` the offset past it and
 * `ω = 2π/(1000·bounceDuration)`, `y(t) = (y0 + (w0 + ω·y0)·t)·e^(−ωt)` (`t` in ms, `w0` in px/ms).
 */
class Bounce {
    private readonly w0: number

    constructor(
        readonly t0: number,
        readonly bound: number,
        private readonly y0: number,
        velocity: number,
        private readonly omega: number
    ) {
        this.w0 = velocity / 1000
    }

    private past(now: number): number {
        const t = Math.max(0, now - this.t0)
        return (
            (this.y0 + (this.w0 + this.omega * this.y0) * t) *
            Math.exp(-this.omega * t)
        )
    }

    position(now: number): number {
        return this.bound + this.past(now)
    }

    /** px/s. */
    velocity(now: number): number {
        const t = Math.max(0, now - this.t0)
        const slope = this.w0 + this.omega * this.y0
        return (
            1000 *
            Math.exp(-this.omega * t) *
            (this.w0 - this.omega * slope * t)
        )
    }

    rests(now: number): boolean {
        return (
            Math.abs(this.past(now)) <= REST_DISTANCE &&
            Math.abs(this.velocity(now)) <= REST_SPEED
        )
    }
}

type Motion = Deceleration | Bounce

/** One scroll axis: drag with a rubber band, release, decelerate and bounce (G-7.1). */
export class ScrollModel {
    private min: number
    private max: number
    private size: number
    private readonly lnRate: number
    private readonly omega: number
    private current: number
    /** The finger's unresisted position while dragging (D-G47). */
    private raw: number
    private dragging = false
    private motion: Motion | null = null

    constructor(options: ScrollModelOptions) {
        const { min, max, size } = options
        const rate = options.rate ?? DECELERATION_NORMAL
        const bounceDuration = options.bounceDuration ?? BOUNCE_DURATION
        assertBounds(min, max)
        assertAtLeast(size, 0, 'size', true)
        assertFinite(rate, 'rate')
        if (rate <= 0 || rate >= 1)
            throw invalidOptions('rate must lie in (0, 1).')
        assertDuration(bounceDuration, 'bounceDuration')
        this.min = min
        this.max = max
        this.size = size
        this.lnRate = Math.log(rate)
        this.omega = (2 * Math.PI) / (1000 * bounceDuration)
        this.current = min
        this.raw = min
    }

    /** The offset: the last value `step` returned, or the dragged offset. */
    get offset(): number {
        return this.current
    }

    /** At rest or dragging: nothing for a frame loop to step. */
    get settled(): boolean {
        return this.motion === null
    }

    /**
     * Applies what fits of the finger increment `delta` and returns the rest
     * (G-7.2). With `overscroll` it takes all of it, past a bound through the
     * rubber band. Implies `stop()`.
     */
    drag(delta: number, options?: { readonly overscroll?: boolean }): number {
        assertFinite(delta, 'delta')
        if (!this.dragging) {
            this.stop()
            this.raw = this.rawOf(this.current)
            this.dragging = true
        }
        const target = this.raw + delta
        let next = target
        if (options?.overscroll !== true) {
            // an offset past a bound may move back toward it, never further out
            const low = Math.min(this.min, this.raw)
            const high = Math.max(this.max, this.raw)
            next = Math.min(high, Math.max(low, target))
        }
        this.raw = next
        this.current = this.displayed(next)
        return target - next
    }

    /** Releases at `velocity` (px/s): deceleration inside the bounds, a bounce past one. */
    release(velocity: number, now: number): void {
        assertFinite(velocity, 'velocity')
        assertFinite(now, 'now')
        this.dragging = false
        this.launch(this.current, velocity, now)
    }

    /** Freezes the offset at the last stepped value (a finger lands). */
    stop(): void {
        this.motion = null
        this.dragging = false
    }

    /** The offset at `now` (closed form), with any transition it implies. */
    step(now: number): number {
        assertFinite(now, 'now')
        let motion = this.motion
        if (motion instanceof Deceleration) {
            const crossing = this.crossingOf(motion)
            if (now >= crossing.at) {
                motion = this.bounceAt(
                    crossing.at,
                    crossing.bound,
                    0,
                    motion.velocity(crossing.at)
                )
            } else if (now >= motion.restAt) {
                this.current = motion.position(motion.restAt)
                this.motion = null
                return this.current
            }
        }
        if (motion instanceof Bounce && motion.rests(now)) {
            this.current = motion.bound
            this.motion = null
            return this.current
        }
        if (motion) this.current = motion.position(now)
        return this.current
    }

    /** Restores `offset` (a list opened already scrolled); stops any motion. */
    set(offset: number): void {
        assertFinite(offset, 'offset')
        this.stop()
        this.current = offset
        this.raw = offset
    }

    /**
     * Follows a content resize; an offset left past a bound bounces from `now`.
     * A given `size` replaces the rubber band's extent (a viewport resize).
     */
    setBounds(min: number, max: number, now: number, size?: number): void {
        assertBounds(min, max)
        assertFinite(now, 'now')
        if (size !== undefined) {
            assertAtLeast(size, 0, 'size', true)
            this.size = size
        }
        if (this.dragging) {
            this.min = min
            this.max = max
            this.current = this.displayed(this.raw)
            return
        }
        const moving = this.motion
        const offset = moving ? this.step(now) : this.current
        const velocity = this.motion ? this.motion.velocity(now) : 0
        this.min = min
        this.max = max
        if (moving && this.motion) this.launch(offset, velocity, now)
        else if (offset > max || offset < min) this.launch(offset, 0, now)
    }

    // Motion ----------------------------------------------------------------

    private launch(offset: number, velocity: number, now: number): void {
        this.current = offset
        if (offset > this.max)
            this.bounceAt(now, this.max, offset - this.max, velocity)
        else if (offset < this.min)
            this.bounceAt(now, this.min, offset - this.min, velocity)
        else if (Math.abs(velocity) <= REST_SPEED) this.motion = null
        else this.motion = new Deceleration(now, offset, velocity, this.lnRate)
    }

    private bounceAt(
        t0: number,
        bound: number,
        past: number,
        velocity: number
    ): Bounce {
        const bounce = new Bounce(t0, bound, past, velocity, this.omega)
        this.motion = bounce
        return bounce
    }

    private crossingOf(motion: Deceleration): { at: number; bound: number } {
        const bound = motion.velocity(motion.t0) > 0 ? this.max : this.min
        return { at: motion.crossing(bound), bound }
    }

    // Rubber band (G-6.4) ---------------------------------------------------

    /** The offset shown for the unresisted position `raw`. */
    private displayed(raw: number): number {
        const limit = this.size / RESISTANCE
        if (raw > this.max)
            return this.max + RESISTANCE * rubberBand(raw - this.max, limit)
        if (raw < this.min)
            return this.min - RESISTANCE * rubberBand(this.min - raw, limit)
        return raw
    }

    /**
     * The unresisted position that shows `offset` (the rubber band's inverse,
     * `d = o·L/(size − o)` with `L = size/0.55`). The band never shows `size`
     * or more past a bound; an offset left there (by `set` or a shrinking
     * bound) is taken as the band's edge.
     */
    private rawOf(offset: number): number {
        const limit = this.size / RESISTANCE
        const edge = this.size * (1 - Number.EPSILON)
        const inverse = (over: number) => {
            const o = Math.min(over, edge)
            return (o * limit) / (this.size - o)
        }
        if (offset > this.max) return this.max + inverse(offset - this.max)
        if (offset < this.min) return this.min - inverse(this.min - offset)
        return offset
    }
}

function assertBounds(min: unknown, max: unknown): void {
    assertFinite(min, 'min')
    assertFinite(max, 'max')
    if (min > max) throw invalidOptions('min must not exceed max.')
}
