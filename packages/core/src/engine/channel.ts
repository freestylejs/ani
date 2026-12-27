/**
 * One animated number in closed form (ARCHITECTURE §4, C-4.x): a list of legs
 * on its owner's time, each heading for a target by a physical spring, a
 * smootherstep tween or at once. Pure: no clock, no DOM.
 */

import { numericError } from '../error/numeric'
import { springOf } from '../physics/registry'
import {
    defersSettle,
    type PhysicalSpring,
    type Spring,
    type SpringOptions,
    stillMoving,
} from '../physics/spring'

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
export const JUMP: ChannelMotion = /*@__PURE__*/ Object.freeze({ kind: 'jump' })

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

const DEFAULT_TOLERANCE: ChannelTolerance = /*@__PURE__*/ Object.freeze({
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
    return new SpringChannel(initial, tolerance, false)
}

/**
 * A channel of a follower, relaunched up to once a frame: a leg's settle time
 * is solved only when a reading comes near it, so one replaced on its way
 * never pays for it, and never at all with a `null` tolerance (the follower
 * decides when the motion is over). Every reading is a `channel`'s.
 */
export function followerChannel(
    initial: number,
    tolerance: ChannelTolerance | null
): Channel {
    return new SpringChannel(initial, tolerance, true)
}

function invalid(message: string, ...subjects: readonly unknown[]): Error {
    return numericError(
        'ANI_INVALID_CONFIG',
        __ANI_DEV__ ? `[channel] ${message}` : '',
        ...subjects
    )
}

function assertFinite(name: string, value: number): void {
    if (!Number.isFinite(value))
        throw invalid(
            __ANI_DEV__
                ? `${name} must be a finite number, received ${String(value)}.`
                : '',
            value
        )
}

const smoother = (u: number): number => u * u * u * (u * (6 * u - 15) + 10)
const smootherSlope = (u: number): number => 30 * u * u * (u - 1) * (u - 1)

function delayOf(motion: ChannelMotion): number {
    if (motion.kind === 'jump') return 0
    const delay = motion.delay ?? 0
    if (!Number.isFinite(delay) || delay < 0)
        throw invalid(
            __ANI_DEV__
                ? `a motion delay must be a finite number of seconds >= 0, received ${String(delay)}.`
                : '',
            delay
        )
    return delay
}

function assertDuration(duration: number): void {
    if (!Number.isFinite(duration) || duration < 0)
        throw invalid(
            __ANI_DEV__
                ? `a tween duration must be a finite number of seconds >= 0, received ${String(duration)}.`
                : '',
            duration
        )
}

// A leg is one row of `ROW` doubles, its spring at the same index of
// `springs` (`null` for a tween or a jump): launching allocates no object.
const START = 0
const FROM = 1
const VELOCITY = 2
const TO = 3
/** A tween's duration in seconds; 0 for a spring or a jump, `UNSOLVED` below. */
const TWEEN = 4
/**
 * When the leg is settled (absolute time). An `UNSOLVED` leg holds a time at
 * which it is known to be moving still.
 */
const END = 5
const ROW = 6
/**
 * The `TWEEN` of a spring leg whose settle time is not solved yet
 * (`defersSettle`): a leg replaced on its way never pays for the solve.
 */
const UNSOLVED = -1

/** The first leg of a delayed launch: on from the given state until the turn. */
interface Carry {
    readonly from: number
    readonly velocity: number
    readonly to: number
    readonly spring: Spring | null
    readonly end: number
}

class SpringChannel implements Channel {
    /** The planned legs, `[0, count)` in order of start. */
    private count = 0
    private readonly rows: number[] = []
    private readonly springs: (Spring | null)[] = []
    private resting: number
    private readonly tolerance: ChannelTolerance | null
    /** Whether settle times are put off (`followerChannel`). */
    private readonly lazy: boolean

    constructor(
        initial: number,
        tolerance: ChannelTolerance | null,
        lazy: boolean
    ) {
        assertFinite('a channel initial value', initial)
        if (
            tolerance !== null &&
            !(
                tolerance.position > 0 &&
                tolerance.position < Infinity &&
                tolerance.speed > 0 &&
                tolerance.speed < Infinity
            )
        )
            throw invalid(
                __ANI_DEV__
                    ? 'a channel tolerance must be { position, speed } with finite values > 0.'
                    : '',
                tolerance.position,
                tolerance.speed
            )
        this.resting = initial
        this.tolerance = tolerance
        this.lazy = lazy
    }

    get target(): number {
        const n = this.count
        return n > 0 ? this.rows[(n - 1) * ROW + TO]! : this.resting
    }

    get settlesAt(): number {
        const n = this.count
        if (n === 0) return -Number.POSITIVE_INFINITY
        const r = (n - 1) * ROW
        return this.rows[r + TWEEN] === UNSOLVED
            ? this.solve(n - 1)
            : this.rows[r + END]!
    }

    settledAt(time: number): boolean {
        const n = this.count
        if (n === 0) return time >= -Number.POSITIVE_INFINITY
        const r = (n - 1) * ROW
        return this.rows[r + TWEEN] === UNSOLVED
            ? this.unsolvedSettled(n - 1, time)
            : time >= this.rows[r + END]!
    }

    valueAt(time: number): number {
        const i = this.legAt(time)
        const rows = this.rows
        if (i === -1) return this.count > 0 ? rows[FROM]! : this.resting
        const r = i * ROW
        const to = rows[r + TO]!
        if (
            rows[r + TWEEN] === UNSOLVED
                ? this.unsolvedSettled(i, time)
                : time >= rows[r + END]!
        )
            return to
        const dt = time - rows[r + START]!
        const from = rows[r + FROM]!
        const spring = this.springs[i]!
        if (spring !== null)
            return to + spring.at(dt, from - to, rows[r + VELOCITY]!)
        if (dt <= 0) return from
        return from + (to - from) * smoother(dt / rows[r + TWEEN]!)
    }

    velocityAt(time: number): number {
        const i = this.legAt(time)
        if (i === -1) return 0
        const rows = this.rows
        const r = i * ROW
        if (
            rows[r + TWEEN] === UNSOLVED
                ? this.unsolvedSettled(i, time)
                : time >= rows[r + END]!
        )
            return 0
        const dt = time - rows[r + START]!
        const from = rows[r + FROM]!
        const to = rows[r + TO]!
        const spring = this.springs[i]!
        if (spring !== null)
            return spring.velocity(dt, from - to, rows[r + VELOCITY]!)
        if (dt <= 0) return 0
        const tween = rows[r + TWEEN]!
        return ((to - from) * smootherSlope(dt / tween)) / tween
    }

    retarget(to: number, at: number, motion: ChannelMotion): void {
        assertFinite('a channel target', to)
        assertFinite('a channel time', at)
        if (motion.kind === 'tween') assertDuration(motion.duration)
        const start = at + delayOf(motion)
        const spring = motion.kind === 'spring' ? springOf(motion.spring) : null
        const value = this.valueAt(start)
        const velocity = this.velocityAt(start)
        this.plan(to, start, motion, spring, value, velocity, at, null)
    }

    launch(
        to: number,
        at: number,
        motion: ChannelMotion,
        from: ChannelState
    ): void {
        assertFinite('a channel target', to)
        assertFinite('a channel time', at)
        if (motion.kind === 'tween') assertDuration(motion.duration)
        const { value, velocity } = from
        assertFinite('a launch value', value)
        assertFinite('a launch velocity', velocity)
        const delay = delayOf(motion)
        const spring = motion.kind === 'spring' ? springOf(motion.spring) : null
        if (delay === 0) {
            this.plan(to, at, motion, spring, value, velocity, at, null)
            return
        }
        const start = at + delay
        if (spring === null) {
            // held until the turn: a substitute is not physical
            this.plan(to, start, motion, null, value, 0, at, {
                from: value,
                velocity: 0,
                to: value,
                spring,
                end: at,
            })
            return
        }
        // on toward the previous heading until the turn (J-002)
        const target = this.target
        const x0 = value - target
        const end = at + this.settleTime(spring, x0, velocity)
        const over = start >= end
        this.plan(
            to,
            start,
            motion,
            spring,
            over ? target : target + spring.at(start - at, x0, velocity),
            over ? 0 : spring.velocity(start - at, x0, velocity),
            at,
            { from: value, velocity, to: target, spring, end }
        )
    }

    jump(value: number): void {
        assertFinite('a channel jump value', value)
        this.truncate(0)
        this.resting = value
    }

    /**
     * Installs the leg of `motion` at `now`, after the carry of a delayed
     * launch. The plan changes only once the settle time, which may be an
     * application's spring's, is known: a throw leaves it as it was.
     */
    private plan(
        to: number,
        start: number,
        motion: ChannelMotion,
        spring: Spring | null,
        value: number,
        velocity: number,
        now: number,
        carry: Carry | null
    ): void {
        let tween = 0
        let end = start
        if (spring === null) {
            velocity = 0
            if (motion.kind === 'tween') {
                tween = motion.duration
                end += tween
            } else value = to
        } else {
            const tolerance = this.tolerance
            if (
                this.lazy &&
                tolerance !== null &&
                defersSettle(
                    spring,
                    value - to,
                    velocity,
                    tolerance.position,
                    tolerance.speed,
                    start
                )
            )
                tween = UNSOLVED
            else end += this.settleTime(spring, value - to, velocity)
        }
        if (carry !== null) {
            this.drop(now)
            this.push(
                now,
                carry.from,
                carry.velocity,
                carry.to,
                carry.spring,
                0,
                carry.end
            )
        }
        this.drop(start)
        this.prune(now)
        this.push(start, value, velocity, to, spring, tween, end)
    }

    private settleTime(spring: Spring, x0: number, v0: number): number {
        const tolerance = this.tolerance
        return tolerance === null
            ? Infinity
            : spring.settleTime(x0, v0, tolerance)
    }

    /**
     * Whether unsolved leg `i` is settled at `time`: solved only once a
     * reading is near its tolerance.
     */
    private unsolvedSettled(i: number, time: number): boolean {
        const rows = this.rows
        const r = i * ROW
        if (time <= rows[r + END]!) return false
        const { position, speed } = this.tolerance!
        if (
            stillMoving(
                this.springs[i] as PhysicalSpring,
                time,
                rows[r + START]!,
                rows[r + FROM]! - rows[r + TO]!,
                rows[r + VELOCITY]!,
                position,
                speed
            )
        ) {
            rows[r + END] = time
            return false
        }
        return time >= this.solve(i)
    }

    /** Solves the settle time of unsolved leg `i`. */
    private solve(i: number): number {
        const rows = this.rows
        const r = i * ROW
        rows[r + TWEEN] = 0
        return (rows[r + END] =
            rows[r + START]! +
            this.settleTime(
                this.springs[i]!,
                rows[r + FROM]! - rows[r + TO]!,
                rows[r + VELOCITY]!
            ))
    }

    private push(
        start: number,
        from: number,
        velocity: number,
        to: number,
        spring: Spring | null,
        tween: number,
        end: number
    ): void {
        const rows = this.rows
        const r = this.count * ROW
        // -0 is a double: the array holds unboxed doubles from its first leg
        while (rows.length < r + ROW) rows.push(-0)
        rows[r + START] = start
        rows[r + FROM] = from
        rows[r + VELOCITY] = velocity
        rows[r + TO] = to
        rows[r + TWEEN] = tween
        rows[r + END] = end
        this.springs[this.count++] = spring
    }

    /** Keeps the first `count` legs; a dropped one keeps no spring alive. */
    private truncate(count: number): void {
        for (let i = count; i < this.count; i++) this.springs[i] = null
        this.count = count
    }

    /** Drops the legs planned to start at or after `start`. */
    private drop(start: number): void {
        let keep = this.count
        while (keep > 0 && this.rows[(keep - 1) * ROW + START]! >= start) keep--
        this.truncate(keep)
    }

    /** Drops the legs that ended before the one running at `now`. */
    private prune(now: number): void {
        const running = this.legAt(now)
        if (running <= 0) return
        const { rows, springs } = this
        const kept = this.count - running
        for (let k = 0; k < kept * ROW; k++) rows[k] = rows[k + running * ROW]!
        for (let i = 0; i < kept; i++) springs[i] = springs[i + running]!
        this.truncate(kept)
    }

    /** The index of the leg running at `time`, or -1. */
    private legAt(time: number): number {
        const rows = this.rows
        let i = this.count - 1
        while (i >= 0 && rows[i * ROW + START]! > time) i--
        return i
    }
}
