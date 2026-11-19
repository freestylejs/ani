/**
 * One animated number in closed form (ARCHITECTURE §4, C-4.x): a list of legs
 * on its owner's time, each heading for a target by a physical spring, a
 * smootherstep tween or at once. Pure: no clock, no DOM.
 */

import { createAniError } from '../error'
import { numericError } from '../error/numeric'
import { type Spring, type SpringOptions, springOf } from '../physics/spring'

declare const __ANI_DEV__: boolean

export type ChannelMotion =
    | {
          readonly kind: 'spring'
          readonly spring: SpringOptions | Spring
          /** Seconds, >= 0. */
          readonly delay?: number
          /** The substitute under reduced motion (`FrameEngine.motion`, C-5.5). */
          readonly reduced?: ChannelMotion
      }
    | {
          readonly kind: 'tween'
          /** Seconds, >= 0; 0 lands at once. */
          readonly duration: number
          readonly delay?: number
      }
    | { readonly kind: 'jump' }

/** Lands at once (C-4.2). */
export const JUMP: ChannelMotion = Object.freeze({ kind: 'jump' })

/** When a spring leg counts as settled, in the channel's units. */
export interface ChannelTolerance {
    readonly position: number
    readonly speed: number
}

/** A value and its velocity (units per second). */
export interface ChannelState {
    readonly value: number
    readonly velocity: number
}

export interface Channel {
    /** Where the last planned leg lands (the resting value with nothing planned). */
    readonly target: number
    /** When the last planned leg settles; `-Infinity` with nothing planned. */
    readonly settlesAt: number
    /** The value at `time`. Allocates nothing. */
    valueAt(time: number): number
    /** The velocity at `time` (units per second). Allocates nothing. */
    velocityAt(time: number): number
    /** `time >= settlesAt`. */
    settledAt(time: number): boolean
    /**
     * A command: heads for `to` from the state drawn at `at + delay`, value and
     * velocity included. Legs planned at or after that start are replaced.
     */
    retarget(to: number, at: number, motion: ChannelMotion): void
    /**
     * Heads for `to` from the explicit state `from` (a finger's release, a
     * swell folded into the change). Delayed, it carries on from `from` toward
     * the previous heading until `at + delay`, then turns.
     */
    launch(
        to: number,
        at: number,
        motion: ChannelMotion,
        from: ChannelState
    ): void
    /** Lands at `value` now and drops every planned leg. */
    jump(value: number): void
}

const DEFAULT_TOLERANCE: ChannelTolerance = Object.freeze({
    position: 0.01,
    speed: 0.5,
})

/**
 * Creates a channel resting at `initial` (C-4.1).
 * @param tolerance When a spring leg is settled (default 0.01 / 0.5 per s).
 */
export function channel(
    initial: number,
    tolerance: ChannelTolerance = DEFAULT_TOLERANCE
): Channel {
    return new SpringChannel(initial, tolerance)
}

interface Leg {
    readonly start: number
    readonly from: number
    readonly velocity: number
    readonly to: number
    /** The spring, or `null` for a tween or a jump. */
    readonly spring: Spring | null
    /** A tween's duration in seconds; 0 for a spring or a jump. */
    readonly tween: number
    /** When the leg is settled (absolute time). */
    readonly end: number
}

function invalid(message: string, ...subjects: readonly unknown[]): Error {
    return numericError(
        'ANI_INVALID_CONFIG',
        __ANI_DEV__ ? `[channel] ${message}` : '',
        ...subjects
    )
}

function assertFinite(name: string, value: number): void {
    if (typeof value !== 'number' || !Number.isFinite(value))
        throw invalid(
            __ANI_DEV__
                ? `${name} must be a finite number, received ${String(value)}.`
                : '',
            value
        )
}

const springs = new Map<string, Spring>()

/**
 * The physical spring of a motion's `spring` (C-3.1 through `springOf`),
 * shared per numeric `{ duration, bounce }` pair. Only an input `springOf`
 * would accept as exactly that pair is served from the cache; every other
 * input goes through `springOf`, so a call is accepted or rejected the same
 * way whatever ran before it (C-4.6).
 */
function resolveSpring(source: SpringOptions | Spring): Spring {
    if (
        typeof source !== 'object' ||
        source === null ||
        typeof (source as Spring).at === 'function' ||
        'm' in source ||
        'k' in source ||
        'c' in source ||
        typeof source.duration !== 'number' ||
        (source.bounce !== undefined && typeof source.bounce !== 'number')
    ) {
        return springOf(source, 'channel')
    }
    const key = `${source.duration}/${source.bounce ?? 0}`
    let found = springs.get(key)
    if (!found) {
        found = springOf(source, 'channel')
        springs.set(key, found)
    }
    return found
}

/** A motion's spring, resolved (and validated) before the plan changes. */
function springOfMotion(motion: ChannelMotion): Spring | null {
    return motion.kind === 'spring' ? resolveSpring(motion.spring) : null
}

const smoother = (u: number): number => u * u * u * (u * (6 * u - 15) + 10)
const smootherSlope = (u: number): number => 30 * u * u * (u - 1) * (u - 1)

function delayOf(motion: ChannelMotion): number {
    if (motion.kind === 'jump') return 0
    const delay = motion.delay ?? 0
    if (typeof delay !== 'number' || !Number.isFinite(delay) || delay < 0)
        throw invalid(
            __ANI_DEV__
                ? `a motion delay must be a finite number of seconds >= 0, received ${String(delay)}.`
                : '',
            delay
        )
    return delay
}

function assertMotion(motion: ChannelMotion): void {
    if (
        typeof motion !== 'object' ||
        motion === null ||
        (motion.kind !== 'spring' &&
            motion.kind !== 'tween' &&
            motion.kind !== 'jump')
    ) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? `[channel] a motion must be { kind: 'spring' | 'tween' | 'jump' }, received ${String((motion as { kind?: unknown })?.kind ?? motion)}.`
                : ''
        )
    }
    if (motion.kind === 'tween') {
        const d = motion.duration
        if (typeof d !== 'number' || !Number.isFinite(d) || d < 0)
            throw invalid(
                __ANI_DEV__
                    ? `a tween duration must be a finite number of seconds >= 0, received ${String(d)}.`
                    : '',
                d
            )
    }
}

function legValueAt(leg: Leg, time: number): number {
    if (time >= leg.end) return leg.to
    const dt = time - leg.start
    if (leg.spring !== null)
        return leg.to + leg.spring.at(dt, leg.from - leg.to, leg.velocity)
    if (dt <= 0) return leg.from
    return leg.from + (leg.to - leg.from) * smoother(dt / leg.tween)
}

function legVelocityAt(leg: Leg, time: number): number {
    if (time >= leg.end) return 0
    const dt = time - leg.start
    if (leg.spring !== null)
        return leg.spring.velocity(dt, leg.from - leg.to, leg.velocity)
    if (dt <= 0) return 0
    return ((leg.to - leg.from) * smootherSlope(dt / leg.tween)) / leg.tween
}

class SpringChannel implements Channel {
    private legs: Leg[] = []
    private resting: number
    private readonly tolerance: ChannelTolerance

    constructor(initial: number, tolerance: ChannelTolerance) {
        assertFinite('a channel initial value', initial)
        if (
            typeof tolerance !== 'object' ||
            tolerance === null ||
            !(tolerance.position > 0) ||
            !(tolerance.speed > 0) ||
            !Number.isFinite(tolerance.position) ||
            !Number.isFinite(tolerance.speed)
        )
            throw invalid(
                __ANI_DEV__
                    ? 'a channel tolerance must be { position, speed } with finite values > 0.'
                    : '',
                tolerance?.position,
                tolerance?.speed
            )
        this.resting = initial
        this.tolerance = tolerance
    }

    get target(): number {
        const last = this.legs[this.legs.length - 1]
        return last ? last.to : this.resting
    }

    get settlesAt(): number {
        const last = this.legs[this.legs.length - 1]
        return last ? last.end : Number.NEGATIVE_INFINITY
    }

    settledAt(time: number): boolean {
        return time >= this.settlesAt
    }

    valueAt(time: number): number {
        const leg = this.legAt(time)
        if (leg === undefined) {
            const first = this.legs[0]
            return first === undefined ? this.resting : first.from
        }
        return legValueAt(leg, time)
    }

    velocityAt(time: number): number {
        const leg = this.legAt(time)
        return leg === undefined ? 0 : legVelocityAt(leg, time)
    }

    retarget(to: number, at: number, motion: ChannelMotion): void {
        assertFinite('a channel target', to)
        assertFinite('a channel time', at)
        assertMotion(motion)
        const start = at + delayOf(motion)
        const spring = springOfMotion(motion)
        const value = this.valueAt(start)
        const velocity = this.velocityAt(start)
        const leg = this.motionLeg(to, start, motion, spring, value, velocity)
        this.install(leg, at)
    }

    launch(
        to: number,
        at: number,
        motion: ChannelMotion,
        from: ChannelState
    ): void {
        assertFinite('a channel target', to)
        assertFinite('a channel time', at)
        assertMotion(motion)
        if (typeof from !== 'object' || from === null)
            throw invalid(
                __ANI_DEV__
                    ? 'a launch needs a { value, velocity } state.'
                    : '',
                from
            )
        assertFinite('a launch value', from.value)
        assertFinite('a launch velocity', from.velocity)
        const delay = delayOf(motion)
        const spring = springOfMotion(motion)
        if (delay === 0) {
            const leg = this.motionLeg(
                to,
                at,
                motion,
                spring,
                from.value,
                from.velocity
            )
            this.install(leg, at)
            return
        }
        // Delayed: carry on from `from` toward the previous heading until the
        // delay (J-002). A spring carries its velocity; a tween or a jump
        // holds the value (a substitute is not physical).
        const carry =
            spring === null
                ? this.makeLeg(at, from.value, 0, from.value, null, 0)
                : this.makeLeg(
                      at,
                      from.value,
                      from.velocity,
                      this.target,
                      spring,
                      0
                  )
        const start = at + delay
        const turn = this.motionLeg(
            to,
            start,
            motion,
            spring,
            legValueAt(carry, start),
            legVelocityAt(carry, start)
        )
        // Either spring leg can reject its initial state while computing
        // settle time. The original plan stays intact until both are ready.
        this.drop(at)
        this.legs.push(carry)
        this.install(turn, at)
    }

    jump(value: number): void {
        assertFinite('a channel jump value', value)
        this.legs = []
        this.resting = value
    }

    /** Replaces the legs from the new leg's start onward. */
    private install(leg: Leg, now: number): void {
        this.drop(leg.start)
        this.prune(now)
        this.legs.push(leg)
    }

    private motionLeg(
        to: number,
        start: number,
        motion: ChannelMotion,
        spring: Spring | null,
        value: number,
        velocity: number
    ): Leg {
        if (motion.kind === 'jump')
            return this.makeLeg(start, to, 0, to, null, 0)
        if (motion.kind === 'tween')
            return this.makeLeg(start, value, 0, to, null, motion.duration)
        return this.makeLeg(start, value, velocity, to, spring, 0)
    }

    private makeLeg(
        start: number,
        from: number,
        velocity: number,
        to: number,
        spring: Spring | null,
        tween: number
    ): Leg {
        // a spring leg ends at its exact settle time (C-3.2); one that does
        // not settle within 10^4 s never ends
        const end =
            start +
            (spring === null
                ? tween
                : spring.settleTime(from - to, velocity, this.tolerance))
        return { start, from, velocity, to, spring, tween, end }
    }

    /** Drops the legs planned to start at or after `start`. */
    private drop(start: number): void {
        let keep = this.legs.length
        while (keep > 0 && this.legs[keep - 1]!.start >= start) keep--
        if (keep < this.legs.length) this.legs.length = keep
    }

    /** Drops legs that ended before the one running at `now`. */
    private prune(now: number): void {
        let running = -1
        for (let i = 0; i < this.legs.length; i++)
            if (this.legs[i]!.start <= now) running = i
        if (running > 0) this.legs.splice(0, running)
    }

    private legAt(time: number): Leg | undefined {
        let found: Leg | undefined
        for (let i = 0; i < this.legs.length; i++) {
            const leg = this.legs[i]!
            if (leg.start > time) break
            found = leg
        }
        return found
    }
}
