import { physics, type Spring } from '@freestylejs/ani-core'

/**
 * One animated number of the island, in closed form on Ani's physical spring.
 *
 * A channel is a list of legs. Each leg starts at a time, from a value and a
 * velocity, and heads for a target on a spring (SwiftUI `response` and
 * `dampingFraction`, solved by `physics.spring`), on a tween (reduced motion)
 * or at once. `set` starts a new leg from the state drawn at its start, so a
 * retarget keeps value and velocity. A delayed `set` queues: the legs already
 * planned run until it starts, and a later `set` that starts earlier replaces
 * it. Because every leg is closed form, any time can be evaluated exactly,
 * which is what makes a manual clock replay bit for bit.
 */

/** SwiftUI's spring: `response` is the undamped period (s), `dampingFraction` ζ. */
export interface SpringConfig {
    readonly response: number
    readonly dampingFraction: number
}
export interface DelayedSpring extends SpringConfig {
    readonly delay: number
}
export type ChannelMotion =
    | { readonly kind: 'instant' }
    | {
          readonly kind: 'spring'
          readonly spring: SpringConfig
          readonly delay?: number
      }
    | {
          readonly kind: 'tween'
          readonly duration: number
          readonly delay?: number
      }
export interface ChannelState {
    readonly value: number
    readonly velocity: number
}
/** When a leg counts as settled, in the channel's units. */
export interface ChannelTolerance {
    readonly position: number
    readonly speed: number
}

export const INSTANT: ChannelMotion = { kind: 'instant' }

export function spring(config: SpringConfig, delay = 0): ChannelMotion {
    return { kind: 'spring', spring: config, delay }
}

/**
 * Ani's `bounce` for a damping ratio: `ζ = 1 − b` up to critical damping and
 * `ζ = 1/(1 + b)` past it (`physics.spring`), so every SwiftUI spring has
 * exactly one Ani spring.
 */
export function bounceOf(dampingFraction: number): number {
    if (!(dampingFraction > 0) || !Number.isFinite(dampingFraction))
        throw new RangeError(
            `dampingFraction must be finite and > 0, got ${dampingFraction}`
        )
    return dampingFraction <= 1 ? 1 - dampingFraction : 1 / dampingFraction - 1
}

const cache = new Map<string, Spring>()
/** The Ani spring for a SwiftUI spring, shared per parameter pair. */
export function physicalSpring(config: SpringConfig): Spring {
    const key = `${config.response}/${config.dampingFraction}`
    let found = cache.get(key)
    if (!found) {
        found = physics.spring({
            duration: config.response,
            bounce: bounceOf(config.dampingFraction),
        })
        cache.set(key, found)
    }
    return found
}

interface Leg {
    readonly start: number
    readonly from: number
    readonly velocity: number
    readonly to: number
    /** `null` lands at once. */
    readonly spring: Spring | null
    /** A tween's duration in s (reduced motion), else 0. */
    readonly tween: number
    /** The absolute time the leg is settled. */
    readonly end: number
}

const smoother = (u: number) => u * u * u * (u * (6 * u - 15) + 10)
const smootherSlope = (u: number) => 30 * u * u * (u - 1) * (u - 1)

export class SpringChannel {
    private legs: Leg[] = []
    private resting: number

    constructor(
        value: number,
        private readonly tolerance: ChannelTolerance = {
            position: 0.01,
            speed: 0.5,
        }
    ) {
        if (!Number.isFinite(value))
            throw new RangeError(`a channel starts finite, got ${value}`)
        this.resting = value
    }

    /** Where the last planned leg lands. */
    get target(): number {
        const last = this.legs[this.legs.length - 1]
        return last ? last.to : this.resting
    }

    /** The time the last planned leg is settled (`-Infinity` at rest). */
    get settlesAt(): number {
        const last = this.legs[this.legs.length - 1]
        return last ? last.end : Number.NEGATIVE_INFINITY
    }

    settledAt(time: number): boolean {
        return time >= this.settlesAt
    }

    valueAt(time: number): number {
        return this.stateAt(time).value
    }

    velocityAt(time: number): number {
        return this.stateAt(time).velocity
    }

    stateAt(time: number): ChannelState {
        const leg = this.legAt(time)
        if (!leg) {
            const first = this.legs[0]
            return first
                ? { value: first.from, velocity: 0 }
                : { value: this.resting, velocity: 0 }
        }
        return evaluate(leg, time)
    }

    /**
     * Heads for `to`. The leg starts at `time + delay` from the state drawn
     * then. `from` is a state that replaces the drawn one at `time` (a swell
     * folded into the change that ends it): undelayed, the leg starts from
     * it; delayed, the channel carries on from it (value and velocity) toward
     * where it was going, on the same spring, and turns at the delay. Planned
     * legs starting at or after it are
     * replaced.
     */
    set(
        to: number,
        time: number,
        motion: ChannelMotion,
        from?: ChannelState
    ): void {
        if (!Number.isFinite(to) || !Number.isFinite(time))
            throw new RangeError(
                `a channel moves to finite values at finite times`
            )
        const delay =
            motion.kind === 'instant' ? 0 : Math.max(0, motion.delay ?? 0)
        const start = time + delay
        if (from && delay > 0 && motion.kind === 'spring') {
            // Carry on from `from` until the delay: continuous at `time`.
            const heading = this.target
            this.legs = this.legs.filter((leg) => leg.start < time)
            this.prune(time)
            const physical = physicalSpring(motion.spring)
            const settle = physical.settleTime(
                from.value - heading,
                from.velocity,
                this.tolerance
            )
            this.legs.push({
                start: time,
                from: from.value,
                velocity: from.velocity,
                to: heading,
                spring: physical,
                tween: 0,
                end: time + (Number.isFinite(settle) ? settle : 10),
            })
        }
        const state = from && delay === 0 ? from : this.stateAt(start)
        this.legs = this.legs.filter((leg) => leg.start < start)
        this.prune(time)
        if (
            motion.kind === 'instant' ||
            (motion.kind === 'spring' && motion.spring.response <= 0)
        ) {
            this.legs.push({
                start,
                from: to,
                velocity: 0,
                to,
                spring: null,
                tween: 0,
                end: start,
            })
            return
        }
        if (motion.kind === 'tween') {
            const duration = Math.max(1e-6, motion.duration)
            this.legs.push({
                start,
                from: state.value,
                velocity: 0,
                to,
                spring: null,
                tween: duration,
                end: start + duration,
            })
            return
        }
        const physical = physicalSpring(motion.spring)
        const x0 = state.value - to
        const settle = physical.settleTime(x0, state.velocity, this.tolerance)
        this.legs.push({
            start,
            from: state.value,
            velocity: state.velocity,
            to,
            spring: physical,
            tween: 0,
            end: start + (Number.isFinite(settle) ? settle : 10),
        })
    }

    /** Lands at `value` now: no motion, nothing planned. */
    jump(value: number): void {
        if (!Number.isFinite(value))
            throw new RangeError(
                `a channel jumps to finite values, got ${value}`
            )
        this.legs = []
        this.resting = value
    }

    /** Drops legs that ended before the one running at `time` (now). */
    private prune(time: number) {
        let running = -1
        for (let i = 0; i < this.legs.length; i++)
            if (this.legs[i]!.start <= time) running = i
        if (running > 0) this.legs = this.legs.slice(running)
    }

    private legAt(time: number): Leg | undefined {
        let found: Leg | undefined
        for (const leg of this.legs) {
            if (leg.start > time) break
            found = leg
        }
        return found
    }
}

function evaluate(leg: Leg, time: number): ChannelState {
    const dt = time - leg.start
    if (leg.spring) {
        if (time >= leg.end) return { value: leg.to, velocity: 0 }
        const x0 = leg.from - leg.to
        return {
            value: leg.to + leg.spring.at(dt, x0, leg.velocity),
            velocity: leg.spring.velocity(dt, x0, leg.velocity),
        }
    }
    if (leg.tween > 0) {
        const u = Math.min(1, Math.max(0, dt / leg.tween))
        const span = leg.to - leg.from
        return {
            value: leg.from + span * smoother(u),
            velocity: u >= 1 ? 0 : (span * smootherSlope(u)) / leg.tween,
        }
    }
    return { value: leg.to, velocity: 0 }
}
