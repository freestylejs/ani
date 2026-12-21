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
import {
    appendOwn,
    defineAt,
    getterOf,
    guardEpoch,
    inheritsIndex,
} from '../utils/array'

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
/**
 * The legs of channels whose spring legs never end (`internalChannel`'s
 * `unbounded`): their owner decides when the motion is over, so no settle
 * time is computed. A set, not a field: asking it reads nothing a receiver
 * could define.
 */
const UNBOUNDED = /*@__PURE__*/ new WeakSet<object>()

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
    if (unbounded) UNBOUNDED.add(legs)
    return c
}

/**
 * Whether the readings of a channel `internalChannel` made (`valueAt`,
 * `velocityAt`, `settledAt`, `target`) read only its rows and call only its
 * springs: its legs never met an index property of `Array.prototype` or
 * `Object.prototype` (`LegRows`), and with no leg planned, none is there for
 * the empty array's reads. With springs that evaluate purely (`pureAt`),
 * they then run no user code.
 */
export function quietChannel(c: Channel): boolean {
    const legs = (c as SpringChannel)['legs']
    return (
        legs.list === null &&
        (legs.length > 0 || (!inheritsIndex(0) && !inheritsIndex(-1)))
    )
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
    if (typeof value !== 'number' || !Number.isFinite(value))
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
 * A leg as an object, as the channel held its legs before rows: the form
 * the legs take once an index property of `Array.prototype` or
 * `Object.prototype` is in play (`LegRows.list`).
 */
interface Leg {
    readonly start: number
    readonly from: number
    readonly velocity: number
    readonly to: number
    readonly spring: Spring | null
    readonly tween: number
    readonly end: number
}

/** The value of `leg` at `time`, its fields read as they are needed. */
function listLegValueAt(leg: Leg, time: number): number {
    if (time >= leg.end) return leg.to
    const dt = time - leg.start
    if (leg.spring !== null)
        return leg.to + leg.spring.at(dt, leg.from - leg.to, leg.velocity)
    if (dt <= 0) return leg.from
    return leg.from + (leg.to - leg.from) * smoother(dt / leg.tween)
}

/** The velocity of `leg` at `time`, its fields read as they are needed. */
function listLegVelocityAt(leg: Leg, time: number): number {
    if (time >= leg.end) return 0
    const dt = time - leg.start
    if (leg.spring !== null)
        return leg.spring.velocity(dt, leg.from - leg.to, leg.velocity)
    if (dt <= 0) return 0
    return ((leg.to - leg.from) * smootherSlope(dt / leg.tween)) / leg.tween
}

/**
 * The planned legs of a channel, `[0, length)`, in order of start: no
 * object per leg. The arrays grow to the largest plan; a slot past `length`
 * holds no spring, so a dropped leg keeps none alive. They are only read
 * below their length and grow by copies whose elements are defined, so
 * they reach nothing user code put on `Array.prototype` for an index. The
 * count is `length`, as the array's: a method called on a receiver without
 * legs (`{}`) fails reading it where base's did.
 *
 * The array of leg objects the rows replace did reach such a property: its
 * `push` assigns the index past its end, and a read of the last leg of an
 * empty array reads index -1, of its first leg index 0. Before the first
 * such step that would meet one (`inheritsIndex`), the legs become that
 * array (`list`), and the channel runs on it as it ran on that array, until
 * it is disposed of (`jump` gives it a new, empty one).
 */
class LegRows {
    length = 0
    rows: number[] = NO_ROWS
    springs: (Spring | null)[] = NO_SPRINGS
    /** The tolerances of a lazy channel (`internalChannel`), else `null`. */
    lazy: LazyTolerance | null = null
    /** The engine-made tolerance object `lazy` was taken from. */
    owner: ChannelTolerance | null = null
    /** The legs as objects once they meet an index property, else `null`. */
    list: Leg[] | null = null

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
            // Each element defined first (`defineAt`), then the old ones
            // assigned over them: an engine may canonicalize a NaN it
            // defines, and assigns its bits as they are. Each array is made
            // where only its own kind is (a site's arrays share one kind of
            // element): the rows are doubles from the start (-0, a double,
            // never read: `push` writes a row whole)
            const grown: number[] = new Array(r + ROW)
            for (let k = 0; k < r + ROW; k++) defineAt(grown, k, -0)
            for (let k = 0; k < r; k++) grown[k] = rows[k]!
            this.rows = rows = grown
            const springs: (Spring | null)[] = new Array(i + 1)
            for (let k = 0; k <= i; k++) defineAt(springs, k, null)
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
     * The legs as leg objects (a lazy leg's settle time solved: what its
     * `settleTime` returned when it was built), held as `list` from now on.
     * Each leg is defined on the array, as `push` defined it while no index
     * property was in play. Returns the array made, which is not `list` if
     * a proxy refused the assignments (the rows are then kept).
     */
    toList(): Leg[] {
        const list: Leg[] = []
        const rows = this.rows
        for (let i = 0; i < this.length; i++) {
            const r = i * ROW
            const end = this.endOf(i)
            appendOwn(list, {
                start: rows[r + START]!,
                from: rows[r + FROM]!,
                velocity: rows[r + VELOCITY]!,
                to: rows[r + TO]!,
                spring: this.springs[i]!,
                tween: rows[r + TWEEN]!,
                end,
            })
        }
        this.truncate(0)
        this.rows = NO_ROWS
        this.springs = NO_SPRINGS
        this.list = list
        return list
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

const hasOwn = Object.hasOwn

/**
 * Whether `tolerance` holds `position` and `speed` as own data properties,
 * read without running user code: it is the engine's own object (an
 * ordinary one, never a Proxy), which user code may still have reached (as
 * a `settleTime` argument) and changed, or given accessors. Each field is
 * read by name: a keyed read of a double field boxes it.
 */
function holdsData(
    tolerance: ChannelTolerance,
    position: number,
    speed: number
): boolean {
    // both own data properties (asked once a window, `plainTolerance`), so
    // the reads run no getter
    return (
        plainTolerance(tolerance) &&
        tolerance.position === position &&
        tolerance.speed === speed
    )
}

// `holdsData`'s answer kept for one guard window, with what it was asked
let dataEpoch = -1
let dataTolerance: unknown = null
let dataPosition = 0
let dataSpeed = 0
let dataKept = false

function keepData(
    epoch: number,
    tolerance: ChannelTolerance,
    position: number,
    speed: number
): boolean {
    const held = holdsData(tolerance, position, speed)
    if (epoch !== -1) {
        dataEpoch = epoch
        dataTolerance = tolerance
        dataPosition = position
        dataSpeed = speed
        dataKept = held
    }
    return held
}

/**
 * Whether reading `tolerance.position` and `tolerance.speed` runs no user
 * code: both own data properties (looked at without running a getter).
 */
export function plainTolerance(tolerance: ChannelTolerance): boolean {
    const epoch = guardEpoch()
    if (epoch !== -1 && epoch === plainEpoch && tolerance === plainOf)
        return plainKept
    const plain = plainNow(tolerance)
    if (epoch !== -1) {
        plainEpoch = epoch
        plainOf = tolerance
        plainKept = plain
    }
    return plain
}

// `plainTolerance`'s answer kept for one guard window
let plainEpoch = -1
let plainOf: unknown = null
let plainKept = false

function plainNow(tolerance: ChannelTolerance): boolean {
    return (
        hasOwn(tolerance, 'position') &&
        getterOf(tolerance, 'position') === undefined &&
        hasOwn(tolerance, 'speed') &&
        getterOf(tolerance, 'speed') === undefined
    )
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
    const epoch = guardEpoch()
    if (
        !(epoch !== -1 &&
        epoch === dataEpoch &&
        tolerance === dataTolerance &&
        position === dataPosition &&
        speed === dataSpeed
            ? dataKept
            : keepData(epoch, tolerance, position, speed))
    )
        return -1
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
        // an empty array's last leg is at index -1
        if (legs.list === null && !inheritsIndex(-1)) return this.resting
        const list = legs.list ?? legs.toList()
        const last = list[list.length - 1]
        return last ? last.to : this.resting
    }

    get settlesAt(): number {
        const legs = this.legs
        const n = legs.length
        if (n > 0) return legs.endOf(n - 1)
        if (legs.list === null && !inheritsIndex(-1))
            return Number.NEGATIVE_INFINITY
        const list = legs.list ?? legs.toList()
        const last = list[list.length - 1]
        return last ? last.end : Number.NEGATIVE_INFINITY
    }

    settledAt(time: number): boolean {
        const legs = this.legs
        // a receiver without legs (`{}`) reads `settlesAt`, as base did
        if (legs !== undefined && legs.lazy !== null && legs.list === null) {
            if (legs.length > 0 || !inheritsIndex(-1))
                return legs.settledAt(time)
        }
        return time >= this.settlesAt
    }

    valueAt(time: number): number {
        // `legAt` first, as base called it (a list's rows are empty)
        const i = this.legAt(time)
        const legs = this.legs
        if (legs.list !== null) return listValueAt(this, time)
        if (i !== -1) return legs.valueAt(i, time)
        if (legs.length > 0) return legs.rows[FROM]!
        // an empty array's first leg is at index 0
        if (!inheritsIndex(0)) return this.resting
        const first = legs.toList()[0]
        return first === undefined ? this.resting : first.from
    }

    velocityAt(time: number): number {
        // `legAt` first, as base called it (a list's rows are empty)
        const i = this.legAt(time)
        if (this.legs.list !== null) return listVelocityAt(this, time)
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
        if (spring !== null && UNBOUNDED.has(this.legs)) cSpan = Infinity
        else if (spring !== null) {
            const legs = this.legs
            const bound =
                legs.list === null
                    ? deferredBound(
                          legs,
                          this.tolerance,
                          spring,
                          cFrom - cTo,
                          cVelocity
                      )
                    : -1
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
        // a receiver without legs (`{}`) gets them, as base gave it an array
        if (legs !== undefined) {
            next.lazy = legs.lazy
            next.owner = legs.owner
            if (UNBOUNDED.has(legs)) UNBOUNDED.add(next)
            if (legs.list !== null) next.list = []
        }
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
        pushLeg(this, start, from, velocity, to, spring, tween, end)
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
        if (spring !== null && UNBOUNDED.has(this.legs)) span = Infinity
        else if (spring !== null) {
            // a receiver without legs (`{}`) reaches `settleTime`, as base did
            const legs = this.legs
            const bound =
                legs !== undefined && legs.list === null
                    ? deferredBound(
                          legs,
                          this.tolerance,
                          spring,
                          from - to,
                          velocity
                      )
                    : -1
            if (bound >= 0) {
                span = bound
                tween = LAZY
            } else span = spring.settleTime(from - to, velocity, this.tolerance)
        }
        const end = start + span
        if (carry !== null) {
            this.drop(now)
            pushLeg(
                this,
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
        // the count first, as base read it (a list's rows are empty)
        let keep = legs.length
        if (legs.list !== null) {
            // the list read again at each step, as the array field was
            keep = this.legs.list!.length
            while (keep > 0 && this.legs.list![keep - 1]!.start >= start) keep--
            if (keep < this.legs.list!.length) this.legs.list!.length = keep
            return
        }
        const rows = legs.rows
        while (keep > 0 && rows[(keep - 1) * ROW + START]! >= start) keep--
        if (keep < legs.length) legs.truncate(keep)
    }

    /** Drops legs that ended before the one running at `now`. */
    private prune(now: number): void {
        const legs = this.legs
        // the count first, as base read it (a list's rows are empty)
        const n = legs.length
        if (legs.list !== null) {
            let running = -1
            for (let i = 0; i < this.legs.list!.length; i++)
                if (this.legs.list![i]!.start <= now) running = i
            if (running > 0) this.legs.list!.splice(0, running)
            return
        }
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

/**
 * Appends a leg to `channel`, as the array's `push` (an index property in
 * play). A module function, as the list readings below: a channel's
 * prototype keeps base's members.
 */
function pushLeg(
    channel: SpringChannel,
    start: number,
    from: number,
    velocity: number,
    to: number,
    spring: Spring | null,
    tween: number,
    end: number
): void {
    const legs = channel['legs']
    if (legs.list === null && !inheritsIndex(legs.length))
        legs.push(start, from, velocity, to, spring, tween, end)
    else {
        // as built eagerly: a lazy leg's solve is its settle time
        if (tween < 0) {
            tween = 0
            end = solveLeg(legs.lazy!, start, from, velocity, to, spring!)
        }
        if (legs.list === null) legs.toList()
        // read again: a proxy of the channel that refuses assignments (a
        // Vue `readonly()`) kept the rows, as it kept the array unchanged
        channel['legs'].list?.push({
            start,
            from,
            velocity,
            to,
            spring,
            tween,
            end,
        })
    }
}

/** `valueAt` of `channel` on its list. */
function listValueAt(channel: SpringChannel, time: number): number {
    const leg = listLegAt(channel, time)
    if (leg === undefined) {
        const first = channel['legs'].list![0]
        return first === undefined ? channel['resting'] : first.from
    }
    return listLegValueAt(leg, time)
}

/** `velocityAt` of `channel` on its list. */
function listVelocityAt(channel: SpringChannel, time: number): number {
    const leg = listLegAt(channel, time)
    return leg === undefined ? 0 : listLegVelocityAt(leg, time)
}

/** The leg of `channel`'s list running at `time`. */
function listLegAt(channel: SpringChannel, time: number): Leg | undefined {
    let found: Leg | undefined
    for (let i = 0; i < channel['legs'].list!.length; i++) {
        const leg = channel['legs'].list![i]!
        if (leg.start > time) break
        found = leg
    }
    return found
}
