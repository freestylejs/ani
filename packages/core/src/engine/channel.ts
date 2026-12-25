/**
 * One animated number in closed form (ARCHITECTURE §4, C-4.x): a list of legs
 * on its owner's time, each heading for a target by a physical spring, a
 * smootherstep tween or at once. Pure: no clock, no DOM.
 */

import { createAniError } from '../error'
import { numericError } from '../error/numeric'
import { springOf } from '../physics/registry'
import {
    CERT,
    CERT_L,
    deferrableSettle,
    extendSettleBound,
    type Spring,
    type SpringOptions,
    solveSettle,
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
    return new SpringChannel(initial, tolerance)
}

/**
 * A channel whose tolerance object the engine made (a follower's own), so
 * a `physics.spring` leg may solve its settle time lazily: only once a
 * query reaches a certified lower bound of it, and only while that object
 * still holds the snapshot's values as plain data. Every reading is the
 * one an eager `channel` gives.
 */
export function internalChannel(
    initial: number,
    tolerance: ChannelTolerance,
    snapshot: LazyTolerance = lazyTolerance(tolerance),
    unbounded = false
): Channel {
    const c = new SpringChannel(initial, tolerance)
    // through the fields, not a method: a public channel's prototype keeps
    // the members it had
    const legs = c['legs']
    legs.lazy = snapshot
    legs.owner = tolerance
    legs.unbounded = unbounded
    return c
}

/**
 * The tolerances an internal channel solves a deferred settle time with: a
 * copy taken at construction (one may serve every channel of a follower). A
 * leg defers only while its channel's tolerance object still holds them,
 * as plain data.
 */
export interface LazyTolerance {
    readonly position: number
    readonly speed: number
}

// the last snapshot made: followers of equal tolerances share it (a frozen
// pair of numbers, holding nothing of theirs)
let lastSnapshot: LazyTolerance = /*@__PURE__*/ Object.freeze({
    position: 0,
    speed: 0,
})

/** The snapshot of `tolerance` for `internalChannel`. */
export function lazyTolerance(tolerance: ChannelTolerance): LazyTolerance {
    const position = tolerance.position
    const speed = tolerance.speed
    if (lastSnapshot.position !== position || lastSnapshot.speed !== speed)
        lastSnapshot = Object.freeze({ position, speed })
    return lastSnapshot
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

/** A motion's spring, resolved (and validated) before the plan changes. */
function springOfMotion(motion: ChannelMotion): Spring | null {
    return motion.kind === 'spring' ? springOf(motion.spring, 'channel') : null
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
        if (!Number.isFinite(d) || d < 0)
            throw invalid(
                __ANI_DEV__
                    ? `a tween duration must be a finite number of seconds >= 0, received ${String(d)}.`
                    : '',
                d
            )
    }
}

// A leg is one row of `ROW` doubles in `LegRows.rows`, its spring at the
// same index of `LegRows.springs` (`null` for a tween or a jump). A double
// array reads back every number it stored, so a leg computes what the leg
// object it replaces did.
const START = 0
const FROM = 1
const VELOCITY = 2
const TO = 3
/**
 * A tween's duration in seconds; 0 for a spring or a jump, `LAZY` for a
 * spring leg whose `END` is a bound, not yet its settle time.
 */
const TWEEN = 4
/**
 * When the leg is settled (absolute time). A lazy leg holds `start + L`
 * instead, `L` a certified lower bound on its settle time `S`: `L < S` gives
 * `fl(start + L) <= fl(start + S)`, so a time before it is before the end,
 * and only a time at or past it needs the solve (`LegRows.solve`).
 */
const END = 5
const ROW = 6
/** The `TWEEN` of a lazy spring leg (a duration is never negative). */
const LAZY = -1

/** The value of a leg at `time`. */
function legValueAt(
    start: number,
    from: number,
    velocity: number,
    to: number,
    spring: Spring | null,
    tween: number,
    end: number,
    time: number
): number {
    if (time >= end) return to
    const dt = time - start
    if (spring !== null) return to + spring.at(dt, from - to, velocity)
    if (dt <= 0) return from
    return from + (to - from) * smoother(dt / tween)
}

/** The velocity of a leg at `time` (units per second). */
function legVelocityAt(
    start: number,
    from: number,
    velocity: number,
    to: number,
    spring: Spring | null,
    tween: number,
    end: number,
    time: number
): number {
    if (time >= end) return 0
    const dt = time - start
    if (spring !== null) return spring.velocity(dt, from - to, velocity)
    if (dt <= 0) return 0
    return ((to - from) * smootherSlope(dt / tween)) / tween
}

/** The settle time (absolute) of a lazy leg, on the channel's snapshot. */
function solveLeg(
    lazy: LazyTolerance,
    start: number,
    from: number,
    velocity: number,
    to: number,
    spring: Spring
): number {
    return (
        start +
        solveSettle(spring, from - to, velocity, lazy.position, lazy.speed)
    )
}

const NO_ROWS: number[] = []
const NO_SPRINGS: (Spring | null)[] = []

/**
 * The planned legs of a channel, `[0, length)`, in order of start: no
 * object per leg. The arrays grow to the largest plan; a slot past `length`
 * holds no spring, so a dropped leg keeps none alive. They are only read
 * below their length and grow by copies whose elements are defined, so
 * they reach nothing user code put on `Array.prototype` for an index. The
 */
class LegRows {
    length = 0
    rows: number[] = NO_ROWS
    springs: (Spring | null)[] = NO_SPRINGS
    /** The tolerances of a lazy channel (`internalChannel`), else `null`. */
    lazy: LazyTolerance | null = null
    /** The engine-made tolerance object `lazy` was taken from. */
    owner: ChannelTolerance | null = null
    /** The owner decides when a motion is over: no settle time is computed. */
    unbounded = false

    /** Appends a leg. */
    push(
        start: number,
        from: number,
        velocity: number,
        to: number,
        spring: Spring | null,
        tween: number,
        end: number
    ): void {
        const i = this.length
        const r = i * ROW
        let rows = this.rows
        if (rows.length < r + ROW) {
            // exact size: a plan rarely holds more than a carry and a turn.
            // Filled first, then the old ones copied: an engine may canonicalize a NaN it
            // defines, and assigns its bits as they are. Each array is made
            // where only its own kind is (a site's arrays share one kind of
            // element): the rows are doubles from the start (-0, a double,
            // never read: `push` writes a row whole)
            const grown: number[] = new Array(r + ROW)
            for (let k = 0; k < r + ROW; k++) grown[k] = -0
            for (let k = 0; k < r; k++) grown[k] = rows[k]!
            this.rows = rows = grown
            const springs: (Spring | null)[] = new Array(i + 1)
            for (let k = 0; k <= i; k++) springs[k] = null
            for (let k = 0; k < i; k++) springs[k] = this.springs[k]!
            this.springs = springs
        }
        rows[r + START] = start
        rows[r + FROM] = from
        rows[r + VELOCITY] = velocity
        rows[r + TO] = to
        rows[r + TWEEN] = tween
        rows[r + END] = end
        this.springs[i] = spring
        this.length = i + 1
    }

    /**
     * Solves the settle time of lazy leg `i` and stores it: what
     * `settleTime` returned when the leg was built (this module's pure
     * solver on the spring's private state, the tolerances it read then).
     */
    solve(i: number): number {
        const rows = this.rows
        const r = i * ROW
        rows[r + TWEEN] = 0
        return (rows[r + END] = solveLeg(
            this.lazy!,
            rows[r + START]!,
            rows[r + FROM]!,
            rows[r + VELOCITY]!,
            rows[r + TO]!,
            this.springs[i]!
        ))
    }

    /**
     * The end of lazy leg `i` as a query at `time` (at or past its bound)
     * sees it: a later certified bound when the readings at a time past
     * `time` prove the leg still moving there (`extendSettleBound`), else
     * its solved settle time. A bound is below the settle time, so every
     * comparison with it answers as the settle time would; only a query
     * at or past a bound looks again.
     */
    reach(i: number, time: number): number {
        const rows = this.rows
        const r = i * ROW
        const start = rows[r + START]!
        const lazy = this.lazy!
        const c = extendSettleBound(
            this.springs[i]!,
            time - start,
            rows[r + FROM]! - rows[r + TO]!,
            rows[r + VELOCITY]!,
            lazy.position,
            lazy.speed
        )
        if (c > 0) {
            const end = start + c
            if (time < end) return (rows[r + END] = end)
        }
        return this.solve(i)
    }

    /** `time >= ` the last leg's end (`-Infinity` with none), lazily. */
    settledAt(time: number): boolean {
        const n = this.length
        if (n === 0) return time >= Number.NEGATIVE_INFINITY
        const r = (n - 1) * ROW
        // before its bound, a lazy leg is not settled: no solve
        return (
            time >= this.rows[r + END]! &&
            (this.rows[r + TWEEN]! >= 0 || time >= this.reach(n - 1, time))
        )
    }

    /** The settle time of leg `i`, solved if lazy. */
    endOf(i: number): number {
        const r = i * ROW
        return this.rows[r + TWEEN]! < 0 ? this.solve(i) : this.rows[r + END]!
    }

    /** Keeps the first `count` legs. */
    truncate(count: number): void {
        const springs = this.springs
        for (let i = count; i < this.length; i++) springs[i] = null
        this.length = count
    }

    /** Drops the first `count` legs. */
    shift(count: number): void {
        const rows = this.rows
        const springs = this.springs
        const n = this.length - count
        for (let k = 0; k < n * ROW; k++) rows[k] = rows[k + count * ROW]!
        for (let i = 0; i < n; i++) springs[i] = springs[i + count]!
        this.truncate(n)
    }

    /** The value of leg `i` at `time`. */
    valueAt(i: number, time: number): number {
        const rows = this.rows
        const r = i * ROW
        let end = rows[r + END]!
        // a lazy end compares as its bound until `time` reaches it
        if (time >= end && rows[r + TWEEN]! < 0) end = this.reach(i, time)
        return legValueAt(
            rows[r + START]!,
            rows[r + FROM]!,
            rows[r + VELOCITY]!,
            rows[r + TO]!,
            this.springs[i]!,
            rows[r + TWEEN]!,
            end,
            time
        )
    }

    /** The velocity of leg `i` at `time`. */
    velocityAt(i: number, time: number): number {
        const rows = this.rows
        const r = i * ROW
        let end = rows[r + END]!
        // a lazy end compares as its bound until `time` reaches it
        if (time >= end && rows[r + TWEEN]! < 0) end = this.reach(i, time)
        return legVelocityAt(
            rows[r + START]!,
            rows[r + FROM]!,
            rows[r + VELOCITY]!,
            rows[r + TO]!,
            this.springs[i]!,
            rows[r + TWEEN]!,
            end,
            time
        )
    }
}

/**
 * A lazy channel (rows `legs`, tolerance object `tolerance`) may defer a
 * leg's settle time: `tolerance` is still the engine-made object the
 * snapshot was taken from and holds its values as plain data (checked
 * without running a getter: a user `settleTime` may have been handed it),
 * and `deferrableSettle` certifies the spring and state. Returns the
 * certified bound, read from `CERT` before anything else runs, or -1 (a
 * bound is > 0). A module function: a channel's prototype keeps its
 * members.
 */
function deferredBound(
    legs: LegRows,
    tolerance: ChannelTolerance,
    spring: Spring,
    x0: number,
    velocity: number
): number {
    const lazy = legs.lazy
    if (lazy === null || !Number.isFinite(x0) || !Number.isFinite(velocity))
        return -1
    const position = lazy.position
    const speed = lazy.speed
    if (tolerance !== legs.owner) return -1
    CERT[0] = x0
    CERT[1] = velocity
    CERT[2] = position
    CERT[3] = speed
    return deferrableSettle(spring) ? CERT[CERT_L]! : -1
}

/**
 * The carry of a delayed launch, built before the turn: installed with the
 * turn once both are built (one object per delayed launch, as the leg
 * object it was).
 */
interface Carry {
    readonly from: number
    readonly velocity: number
    readonly to: number
    readonly spring: Spring | null
    readonly tween: number
    readonly end: number
}

class SpringChannel implements Channel {
    // the planned legs; replaced by `jump` (a frozen channel throws there)
    private legs = new LegRows()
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
        const legs = this.legs
        const n = legs.length
        if (n > 0) return legs.rows[(n - 1) * ROW + TO]!
        return this.resting
    }

    get settlesAt(): number {
        const legs = this.legs
        const n = legs.length
        if (n > 0) return legs.endOf(n - 1)
        return Number.NEGATIVE_INFINITY
    }

    settledAt(time: number): boolean {
        const legs = this.legs
        if (legs.lazy !== null) return legs.settledAt(time)
        return time >= this.settlesAt
    }

    valueAt(time: number): number {
        const i = this.legAt(time)
        const legs = this.legs
        if (i !== -1) return legs.valueAt(i, time)
        return legs.length > 0 ? legs.rows[FROM]! : this.resting
    }

    velocityAt(time: number): number {
        const i = this.legAt(time)
        return i === -1 ? 0 : this.legs.velocityAt(i, time)
    }

    retarget(to: number, at: number, motion: ChannelMotion): void {
        assertFinite('a channel target', to)
        assertFinite('a channel time', at)
        assertMotion(motion)
        const start = at + delayOf(motion)
        const spring = springOfMotion(motion)
        const value = this.valueAt(start)
        const velocity = this.velocityAt(start)
        this.motionLeg(to, start, motion, spring, value, velocity, at, null)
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
            this.motionLeg(
                to,
                at,
                motion,
                spring,
                from.value,
                from.velocity,
                at,
                null
            )
            return
        }
        // Delayed: carry on from `from` toward the previous heading until the
        // delay (J-002). A spring carries its velocity; a tween or a jump
        // holds the value (a substitute is not physical).
        // read as the carry's leg was built: `from.value` twice without a
        // spring, then `from.velocity` and the heading with one
        const cFrom = from.value
        const cVelocity = spring === null ? 0 : from.velocity
        const cTo = spring === null ? from.value : this.target
        // its settle time added once (see `makeLeg`)
        let cTween = 0
        let cSpan = cTween
        if (spring !== null && this.legs.unbounded) cSpan = Infinity
        else if (spring !== null) {
            const legs = this.legs
            const bound = deferredBound(
                legs,
                this.tolerance,
                spring,
                cFrom - cTo,
                cVelocity
            )
            if (bound >= 0) {
                cSpan = bound
                cTween = LAZY
            } else
                cSpan = spring.settleTime(
                    cFrom - cTo,
                    cVelocity,
                    this.tolerance
                )
        }
        let cEnd = at + cSpan
        const start = at + delay
        // a lazy carry solves only if the turn is at or past its bound
        if (start >= cEnd && cTween < 0) {
            cTween = 0
            cEnd = solveLeg(this.legs.lazy!, at, cFrom, cVelocity, cTo, spring!)
        }
        this.motionLeg(
            to,
            start,
            motion,
            spring,
            legValueAt(at, cFrom, cVelocity, cTo, spring, cTween, cEnd, start),
            legVelocityAt(
                at,
                cFrom,
                cVelocity,
                cTo,
                spring,
                cTween,
                cEnd,
                start
            ),
            at,
            {
                from: cFrom,
                velocity: cVelocity,
                to: cTo,
                spring,
                tween: cTween,
                end: cEnd,
            }
        )
    }

    jump(value: number): void {
        assertFinite('a channel jump value', value)
        // a new plan, as base assigned a new array (a frozen channel throws
        // here, before anything changes; a proxy that ignores the
        // assignment keeps the plan)
        const legs = this.legs
        const next = new LegRows()
        next.lazy = legs.lazy
        next.owner = legs.owner
        next.unbounded = legs.unbounded
        this.legs = next
        this.resting = value
    }

    /** Replaces the legs from the leg's start onward with it. */
    private install(
        start: number,
        from: number,
        velocity: number,
        to: number,
        spring: Spring | null,
        tween: number,
        end: number,
        now: number
    ): void {
        this.drop(start)
        this.prune(now)
        this.legs.push(start, from, velocity, to, spring, tween, end)
    }

    /** Builds the leg of `motion` and installs it (see `makeLeg`). */
    private motionLeg(
        to: number,
        start: number,
        motion: ChannelMotion,
        spring: Spring | null,
        value: number,
        velocity: number,
        now: number,
        carry: Carry | null
    ): void {
        if (motion.kind === 'jump')
            this.makeLeg(start, to, 0, to, null, 0, now, carry)
        else if (motion.kind === 'tween')
            this.makeLeg(start, value, 0, to, null, motion.duration, now, carry)
        else this.makeLeg(start, value, velocity, to, spring, 0, now, carry)
    }

    /**
     * Builds a leg (its spring's settle time is user code), then installs
     * it at `now`, after the carry of a delayed launch: the plan changes
     * only once both are built, so a throwing settle time leaves it intact.
     * The leg's fields stay in this call's arguments: nothing a re-entrant
     * call (another channel's, or this one's) could overwrite holds them.
     *
     * A spring leg ends at its exact settle time (C-3.2); one that does not
     * settle within 10^4 s never ends. A lazy leg holds a certified bound
     * until a query reaches it (see `END`): its solve is this module's own
     * pure code on the spring's private state, so it returns then what
     * `settleTime` returns now, and no user code runs either way.
     */
    private makeLeg(
        start: number,
        from: number,
        velocity: number,
        to: number,
        spring: Spring | null,
        tween: number,
        now: number,
        carry: Carry | null
    ): void {
        // the settle time (or its bound) is added once, as base added it:
        // a NaN a user spring returned keeps its bits through the sum, where
        // an optimized join of two sums may make it the canonical NaN
        let span = tween
        if (spring !== null && this.legs.unbounded) span = Infinity
        else if (spring !== null) {
            // a receiver without legs (`{}`) reaches `settleTime`, as base did
            const legs = this.legs
            const bound = deferredBound(
                legs,
                this.tolerance,
                spring,
                from - to,
                velocity
            )
            if (bound >= 0) {
                span = bound
                tween = LAZY
            } else span = spring.settleTime(from - to, velocity, this.tolerance)
        }
        const end = start + span
        if (carry !== null) {
            this.drop(now)
            this.legs.push(
                now,
                carry.from,
                carry.velocity,
                carry.to,
                carry.spring,
                carry.tween,
                carry.end
            )
        }
        this.install(start, from, velocity, to, spring, tween, end, now)
    }

    /** Drops the legs planned to start at or after `start`. */
    private drop(start: number): void {
        const legs = this.legs
        let keep = legs.length
        const rows = legs.rows
        while (keep > 0 && rows[(keep - 1) * ROW + START]! >= start) keep--
        if (keep < legs.length) legs.truncate(keep)
    }

    /** Drops legs that ended before the one running at `now`. */
    private prune(now: number): void {
        const legs = this.legs
        const n = legs.length
        const rows = legs.rows
        let running = -1
        for (let i = 0; i < n; i++)
            if (rows[i * ROW + START]! <= now) running = i
        if (running > 0) legs.shift(running)
    }

    /** The index of the leg running at `time`, or -1. */
    private legAt(time: number): number {
        const legs = this.legs
        // the count first, as base read it
        const n = legs.length
        const rows = legs.rows
        let found = -1
        for (let i = 0; i < n; i++) {
            if (rows[i * ROW + START]! > time) break
            found = i
        }
        return found
    }
}
