/**
 * One moving number: the leg it is on, and where it stands in its plan. A
 * lane is a pure function of its timeline's own time, in both directions, so
 * a timeline is held, sought and followed by an input without touching what
 * its lanes hold.
 *
 *   A step starts from the state its key has at that instant: value and velocity.
 *   A step takes up its written duration; a spring goes on settling until the
 *   next step takes the key.
 */
import {
    QUERY,
    QUERY_POSITION,
    QUERY_SPEED,
    QUERY_V0,
    QUERY_X0,
} from '~/physics/regime'
import type { How } from './how'
import type { Plan } from './read'
import type { Run } from './run'

/** Instants closer than this are one. */
export const EPSILON = 1e-9

/** When a spring counts as settled, in the key's units. */
export interface Rest {
    readonly position: number
    readonly speed: number
}

/*
 * A lane's own numbers live in one block of doubles with its item's values:
 * nothing is boxed when they change, and an item holds one array however many
 * keys it has. These are their places after the lane's `base`.
 */
/** When its leg began (-Infinity: at rest since ever). */
export const AT = 0
/** Where its leg goes. */
export const TO = 1
/** A spring: its displacement from `TO` at the start. A curve: its value there. */
export const X0 = 2
/** Its speed at the start, in the leg's own seconds. */
export const V0 = 3
/** How fast its leg passes: 1, but where a timeline of another pace took it over. */
export const RATE = 4
/** When its leg is over; `Infinity` for a spring whose settling is not solved yet. */
export const ENDS = 5
/** When its plan's next step takes it (`Infinity`: none does). */
export const DUE = 6
/** How many numbers a lane holds. */
export const LANE_SIZE = 7

/** Where a lane stands in its plan, and the leg it was on when the plan began. */
interface Course {
    /** The leg before the first step, to go back to: the lane's first `ENDS + 1` numbers. */
    readonly first: number[]
    readonly how: How | null
    /** Which number of a value of many (a color) the lane is. */
    readonly part: number
    /** How long the whole plan waits (a stagger over the items of a list). */
    readonly wait: number
    /** The next step, counting through the plan's steps and then the turn's. */
    next: number
    turn: number
}

export class Lane {
    /** The item's block: its values, then its lanes' numbers. A value that takes more keys gives it a wider one (`Core.extend`). */
    block: number[]
    /** Where the lane's value is in the block, and where its numbers begin. */
    readonly slot: number
    base: number
    readonly rest: Rest
    /** How its leg moves; `null` at rest. */
    how: How | null = null
    plan: Plan | null = null
    course: Course | null = null
    /** The timeline it belongs to: the last one that took it. */
    run: Run | null = null
    /** Whether a frame has to work it out. */
    moving = false

    /** It has the numbers `block` has for it: `hold` gives it its first. */
    constructor(block: number[], slot: number, base: number, rest: Rest) {
        this.block = block
        this.slot = slot
        this.base = base
        this.rest = rest
    }

    /** At rest at `x`; `speed` is what a step to come leaves with. */
    hold(x: number, speed: number): void {
        const { block, base } = this
        block[base + AT] = -Number.POSITIVE_INFINITY
        block[base + TO] = x
        block[base + X0] = x
        block[base + V0] = speed
        block[base + RATE] = 1
        block[base + ENDS] = -Number.POSITIVE_INFINITY
        block[base + DUE] = Number.POSITIVE_INFINITY
        this.how = null
        this.plan = null
    }

    /** At rest at `x`, where it rests already. */
    stand(x: number): void {
        const { block, base } = this
        block[base + TO] = x
        block[base + X0] = x
    }

    /** Where its leg goes. */
    get to(): number {
        return this.block[this.base + TO]!
    }

    /** Its value at `t`; `Infinity` is where its motion leaves it. */
    value(t: number): number {
        if (this.plan !== null) {
            if (t === Number.POSITIVE_INFINITY) return this.last()
            this.walk(t)
        }
        return this.read(t)
    }

    /** Its speed at `t`, per second of the timeline. */
    velocity(t: number): number {
        if (this.plan !== null && t !== Number.POSITIVE_INFINITY) this.walk(t)
        return this.speed(t)
    }

    /** Whether nothing will move it any more after `t`. */
    settled(t: number): boolean {
        const { block, base } = this
        return block[base + DUE] === Number.POSITIVE_INFINITY && this.over(t)
    }

    /** Until when it stands where it is, waiting for its next step; `-Infinity` where it moves. */
    waits(): number {
        if (this.how !== null || this.run?.drive !== null)
            return -Number.POSITIVE_INFINITY
        const due = this.block[this.base + DUE]!
        // no step to come: the next frame sees that it is over
        return due === Number.POSITIVE_INFINITY ? -due : due
    }

    /** Whether its leg already is this step. */
    goes(to: number, how: How): boolean {
        return (
            this.moving &&
            this.plan === null &&
            this.block[this.base + TO] === to &&
            (this.how === how ||
                // a curve of the app's own is a new way each time it is written
                (this.how !== null &&
                    how.ease !== null &&
                    this.how.ease === how.ease &&
                    this.how.duration === how.duration))
        )
    }

    /** Goes straight to `to` from `x`, on a time that starts now. */
    go(to: number, how: How, x: number, speed: number): void {
        this.plan = null
        this.block[this.base + DUE] = Number.POSITIVE_INFINITY
        this.leg(to, how, 0, x, speed)
    }

    /** Aimed anew while its timeline plays: a leg from `x` at `at`, leaving with `speed`, and no plan. */
    aim(to: number, how: How, at: number, x: number, speed: number): void {
        this.plan = null
        this.course = null
        this.block[this.base + DUE] = Number.POSITIVE_INFINITY
        this.leg(to, how, at, x, how.spring === null ? 0 : speed)
    }

    /** At rest, and the speed a hand gave it is gone. */
    calm(): void {
        this.block[this.base + V0] = 0
    }

    /** Goes to `to` from `x` at `at`, leaving with `speed`. */
    private leg(
        to: number,
        how: How | null,
        at: number,
        x: number,
        speed: number
    ): void {
        const { block, base } = this
        block[base + TO] = to
        block[base + AT] = at
        block[base + RATE] = 1
        if (how === null || how.duration === 0) {
            this.how = null
            block[base + X0] = to
            block[base + V0] = 0
            block[base + ENDS] = at
            return
        }
        this.how = how
        if (how.spring === null) {
            block[base + X0] = x
            block[base + V0] = 0
            block[base + ENDS] = at + how.duration
        } else {
            block[base + X0] = x - to
            block[base + V0] = speed
            block[base + ENDS] = Number.POSITIVE_INFINITY
        }
    }

    /** The same leg on another time: `from` there is 0 here, and `ratio` seconds here are one there. */
    shift(from: number, ratio: number): void {
        // one that was drawn from another did not walk its plan
        if (this.plan !== null) this.walk(from)
        const { block, base } = this
        block[base + AT] = (block[base + AT]! - from) * ratio
        block[base + ENDS] = (block[base + ENDS]! - from) * ratio
        block[base + RATE] = block[base + RATE]! / ratio
        // a speed it waits with is one of the timeline's seconds
        if (this.how === null) block[base + V0] = block[base + V0]! / ratio
    }

    /** The same lane, on `block`: a copy of this one's, at the same places. */
    copy(block: number[]): Lane {
        const lane = new Lane(block, this.slot, this.base, this.rest)
        const { plan, course } = this
        lane.how = this.how
        lane.plan = plan
        // only a plan walks its course: without one it is read by nobody
        lane.course =
            plan === null || course === null
                ? course
                : {
                      first: course.first,
                      how: course.how,
                      part: course.part,
                      wait: course.wait,
                      next: course.next,
                      turn: course.turn,
                  }
        lane.run = this.run
        lane.moving = this.moving
        return lane
    }

    /** The same lane beside itself: what would come of a motion is tried on it. */
    ghost(): Lane {
        const { block, base } = this
        const ghost = new Lane([block[this.slot]!], 0, 1, this.rest)
        for (let i = 0; i < LANE_SIZE; i++)
            ghost.block[1 + i] = block[base + i]!
        ghost.how = this.how
        ghost.plan = this.plan
        ghost.course = this.course && { ...this.course }
        ghost.moving = this.moving
        return ghost
    }

    /** Takes up a plan at `wait`, on the leg it is on now. */
    follow(plan: Plan, part: number, wait: number): void {
        const { block, base } = this
        this.plan = plan
        this.course = {
            first: block.slice(base, base + ENDS + 1),
            how: this.how,
            part,
            wait,
            next: 0,
            turn: 0,
        }
        this.look()
        this.walk(0)
    }

    /** Where its motion leaves it; an endless one, at the end of its first turn. */
    last(): number {
        const { plan } = this
        if (plan === null) return this.block[this.base + TO]!
        return this.targetOf((plan.cycle ?? plan).steps.at(-1)!.to)
    }

    /** When all of its motion is over; `Infinity` for an endless one. */
    end(): number {
        const { plan } = this
        if (plan !== null) {
            if (plan.cycle !== null) return Number.POSITIVE_INFINITY
            this.walk(this.course!.wait + plan.steps.at(-1)!.at)
        }
        return this.settles()
    }

    private targetOf(to: unknown): number {
        return typeof to === 'number'
            ? to
            : (to as readonly number[])[this.course!.part]!
    }

    /** Finds when the next step is due. */
    private look(): void {
        const { steps, cycle } = this.plan!
        const { next, turn, wait } = this.course!
        const n = steps.length
        this.block[this.base + DUE] =
            wait +
            (next < n
                ? steps[next]!.at
                : cycle === null
                  ? Number.POSITIVE_INFINITY
                  : cycle.at + turn * cycle.period + cycle.steps[next - n]!.at)
    }

    /** Walks the plan to `t`, from its start again when `t` lies behind. */
    walk(t: number): void {
        const { block, base } = this
        const plan = this.plan!
        const course = this.course!
        if (t < block[base + AT]! - EPSILON) {
            const { first } = course
            for (let i = 0; i < first.length; i++) block[base + i] = first[i]!
            this.how = course.how
            course.next = 0
            course.turn = 0
            this.look()
        }
        // most frames pass no step: the plan is not read then
        while (t >= block[base + DUE]! - EPSILON) {
            const { steps, cycle } = plan
            const n = steps.length
            const at = block[base + DUE]!
            const step =
                course.next < n
                    ? steps[course.next]!
                    : cycle!.steps[course.next - n]!
            this.leg(
                this.targetOf(step.to),
                step.how,
                at,
                this.read(at),
                // only a spring leaves with the speed it finds
                step.how?.spring ? this.speed(at) : 0
            )
            if (++course.next === n + (cycle?.steps.length ?? 0) && cycle) {
                course.next = n
                course.turn++
            }
            this.look()
        }
    }

    /** Its value on the leg it is on. */
    read(t: number): number {
        const { block, base, how } = this
        const to = block[base + TO]!
        if (how === null || t >= block[base + ENDS]! - EPSILON) return to
        const s = (t - block[base + AT]!) * block[base + RATE]!
        const x0 = block[base + X0]!
        if (how.spring === null)
            return x0 + (to - x0) * how.ease!(s > 0 ? s / how.duration : 0)
        const x = s > 0 ? how.spring.position(s, x0, block[base + V0]!) : x0
        return Math.abs(x) < this.rest.position &&
            block[base + ENDS] === Number.POSITIVE_INFINITY &&
            this.lands(t, s)
            ? to
            : to + x
    }

    /** Its speed on the leg it is on. */
    private speed(t: number): number {
        const { block, base, how } = this
        const v0 = block[base + V0]!
        // at rest, or waiting with the speed it was given
        if (how === null) return v0
        if (this.over(t)) return 0
        const at = block[base + AT]!
        const rate = block[base + RATE]!
        if (how.spring !== null) {
            const s = (t - at) * rate
            return s > 0
                ? how.spring.velocity(s, block[base + X0]!, v0) * rate
                : v0 * rate
        }
        const from = Math.max(at, t - 1e-5)
        const until = Math.min(block[base + ENDS]!, t + 1e-5)
        const progress = (time: number) =>
            how.ease!(((time - at) * rate) / how.duration)
        return (
            ((block[base + TO]! - block[base + X0]!) *
                (progress(until) - progress(from))) /
            (until - from)
        )
    }

    /** When its leg is over. */
    settles(): number {
        const { block, base, how } = this
        if (
            block[base + ENDS] === Number.POSITIVE_INFINITY &&
            how !== null &&
            how.spring !== null
        ) {
            this.query()
            block[base + ENDS] =
                block[base + AT]! +
                how.spring.settleTime() / block[base + RATE]!
        }
        return block[base + ENDS]!
    }

    /** Whether its leg is over: a curve by its time, a spring once it is within `rest` for good. */
    over(t: number): boolean {
        const { block, base, how } = this
        if (t >= block[base + ENDS]! - EPSILON) return true
        if (
            how === null ||
            how.spring === null ||
            block[base + ENDS] !== Number.POSITIVE_INFINITY
        )
            return false
        const s = (t - block[base + AT]!) * block[base + RATE]!
        const x0 = block[base + X0]!
        const x = s > 0 ? how.spring.position(s, x0, block[base + V0]!) : x0
        return Math.abs(x) < this.rest.position && this.lands(t, s)
    }

    /**
     * Whether a spring that is within its tolerance of place at `t`, `s`
     * seconds into its leg, has settled there. How it moves then mostly tells;
     * else its end is solved, once.
     */
    private lands(t: number, s: number): boolean {
        const { block, base } = this
        if (
            block[base + RATE] === 1 &&
            block[base + ENDS] === Number.POSITIVE_INFINITY
        ) {
            this.query()
            const settled = this.how!.spring!.settledAt(s)
            if (settled !== null) return settled
        }
        return t >= this.settles() - EPSILON
    }

    /** Asks its spring about its leg. */
    private query(): void {
        const { block, base, rest } = this
        QUERY[QUERY_X0] = block[base + X0]!
        QUERY[QUERY_V0] = block[base + V0]!
        QUERY[QUERY_POSITION] = rest.position
        QUERY[QUERY_SPEED] = rest.speed
    }
}

/** The speed a lane has, in seconds of the clock. */
export function speedOf(lane: Lane): number {
    const { run } = lane
    // a hand put it in place, and it keeps the speed the hand had
    if (run === null) return lane.moving ? 0 : lane.block[lane.base + V0]!
    if (!lane.moving) return 0
    const { drive } = run
    if (drive === null) return lane.velocity(run.at) * run.pace
    // moved by an input: how far it went in the last frame
    if (!(drive.took > 0)) return 0
    const before = lane.value(drive.was)
    return (lane.value(run.at) - before) / drive.took
}

/** Whether two lanes of one timeline show the same numbers from now on. */
export function alike(a: Lane, b: Lane): boolean {
    if (
        a.run !== b.run ||
        a.moving !== b.moving ||
        a.how !== b.how ||
        a.plan !== b.plan ||
        a.rest !== b.rest ||
        a.block[a.slot] !== b.block[b.slot]
    )
        return false
    for (let i = 0; i < LANE_SIZE; i++)
        if (a.block[a.base + i] !== b.block[b.base + i]) return false
    if (a.plan === null) return true
    const p = a.course!
    const q = b.course!
    return (
        p.next === q.next &&
        p.wait === q.wait &&
        p.turn === q.turn &&
        p.how === q.how &&
        p.first.every((x, i) => x === q.first[i])
    )
}
