/**
 * What moves: the numbers of a value or a list, and the timelines on them. It
 * is given definitions and never describes one.
 *
 * A timeline takes only the keys its motion names; every other key goes on
 * with its own. Everything a call is given is checked before anything
 * changes, so a rejected call changes nothing.
 */
import { devKey, devWarn } from '~/dev'
import { createAniError } from '~/error'
import {
    type Animatable,
    type AnimationClockInterface,
    defaultClock,
    isTimedClock,
    type TimedClock,
} from '~/loop'
import { Aims, firstOf } from './aims'
import { fail, report, SET, shown } from './fault'
import { DEFAULT, type How, isHow } from './how'
import { EPSILON, type Lane, type Rest, speedOf } from './lane'
import type { Said } from './link'
import { Painter, type Render, type Style, type Target } from './look'
import { copied, isFields } from './node'
import type { Plan } from './read'
import { type Drive, Run, type Speeds, type TimelineStatus } from './run'
import { Item, type Values } from './shape'

declare const __ANI_DEV__: boolean

export type Status = 'IDLE' | 'PLAYING'
export type ReducedMotion = 'jump' | 'ignore' | { readonly maxDuration: number }

declare const ENGINE: unique symbol
/** Who draws: `ani.browser`. A value, so an app that never names one ships none. */
export interface Engine {
    readonly [ENGINE]: true
}

/** What an `Engine` is. */
export interface Staging {
    /** Draws `core` from now on. */
    stage(core: Core): Stage
}

/** An engine at work on one value: it draws the items that move, the core those that do not. */
export interface Stage {
    /** Seconds since it was last asked. */
    passed(): number
    /** Items that are `changed` go other ways from now on. */
    draw(): void
    /** Leaves an item, which is written inline. */
    land(item: Item): void
    /** Nothing moves any more. */
    rest(): void
    /** Whether what moves would look the same, drawn by what a component says now. */
    looksLike(
        before: Said,
        now: Said,
        count: number,
        same: (a: unknown, b: unknown) => boolean
    ): boolean
}

/** Options as checked at construction. */
export interface CoreOptions {
    readonly transition?: unknown
    readonly engine?: Engine | undefined
    readonly reducedMotion?: ReducedMotion | undefined
    readonly tolerance?: unknown
    readonly clock?:
        | (AnimationClockInterface & { readonly reducedMotion?: boolean })
        | undefined
}

const OPTIONS = [
    'transition',
    'engine',
    'reducedMotion',
    'tolerance',
    'clock',
    'count',
]

export type Listener = (frame: {
    readonly value: unknown
    readonly status: Status
}) => void

/** How often a render function may move what it draws, before it is left as it is. */
const PASSES = 100

/** Shared by every value until it has its own: never written to. */
const NO_RUNS: Run[] = []
const NO_ITEMS: readonly Item[] = []
const NO_PAINTERS: readonly Painter[] = []

/** When a spring has settled, in a key's units, unless `tolerance` says. */
export const REST: Rest = { position: 1e-3, speed: 1e-3 }

/** The one at hand; taken while in use, since a function of the app may move something itself. */
let spare: Aims | null = null

export class Core {
    /** What an item starts with. */
    initial: unknown
    /** One set of keys, not a list. */
    readonly one: boolean
    readonly clock: AnimationClockInterface & {
        readonly reducedMotion?: boolean
    }
    /** The way of a motion that names none. */
    how: How
    readonly items: Item[] = []
    /** What the items of a list are copies of, when they all start alike. */
    private seed: Item | undefined = undefined
    disposed = false
    private readonly reducedMotion: ReducedMotion
    private readonly tolerance: Readonly<Record<string, unknown>> | undefined
    private rests: Map<string, Rest> | null = null
    /** Reads the inputs before anything moves; the clock asks one that has some. */
    read: (() => void) | undefined = undefined
    /** Whether the clock runs it. */
    private ticking = false
    /** The engine at work, when it is not the clock. */
    readonly stage: Stage | null

    /** The clock, when it measures time. */
    private readonly timed: TimedClock | null
    /** When `set` last put values in place, on a clock that measures time. */
    private since: number | null = null
    /**
     * Since when a motion that a finger let go of goes on: the instant its
     * values became true, not the frame after. `null`: since it was asked for.
     */
    origin: number | null = null

    /** The timelines on their way. */
    runs: Run[] = NO_RUNS
    /** The items a frame works out: those with lanes that move. */
    protected movers: readonly Item[] = NO_ITEMS
    /** `movers` no longer holds. */
    protected stale = true
    private painting = false
    /** Items that changed since the last paint; the one item of a value says so itself. */
    private touched: Item[] | null = null
    /** Timelines that ended in this frame, not told yet. */
    private arrived: Run[] = NO_RUNS
    /** Timelines someone waits for. */
    private awaited: Set<Run> | null = null
    protected listeners: readonly Listener[] = []
    /** Told when anything was sent another way, or put in place. */
    heard: (() => void) | null = null
    private telling = false

    constructor(
        initial: unknown,
        count: number,
        options: CoreOptions,
        one: boolean
    ) {
        this.initial = initial
        this.one = one
        const { clock, transition, reducedMotion, tolerance, engine } = options
        this.how = wayOf(transition)
        this.clock = clock ?? defaultClock
        this.timed = isTimedClock(this.clock) ? this.clock : null
        this.reducedMotion = reducedMotion ?? 'jump'
        this.tolerance = tolerance as typeof this.tolerance
        assertOptions(options, this.reducedMotion)
        this.stage = (engine as Staging | undefined)?.stage(this) ?? null
        this.grow(count)
    }

    get status(): Status {
        this.sync()
        return this.runs.length > 0 ? 'PLAYING' : 'IDLE'
    }

    /* ───────────── items ───────────── */

    /** Adds items up to `count`. */
    protected grow(count: number): void {
        const { items, initial } = this
        const restOf = (key: string) => this.restOf(key)
        while (items.length < count) {
            if (typeof initial === 'function')
                items.push(new Item(initial(items.length), restOf))
            else if (this.one) items.push(new Item(initial, restOf))
            else {
                this.seed ??= new Item(initial, restOf)
                items.push(new Item(initial, restOf, this.seed))
            }
        }
    }

    /** One object a key: items that move alike are told by it. */
    private restOf(key: string): Rest {
        const { tolerance } = this
        if (tolerance === undefined) return REST
        this.rests ??= new Map()
        let rest = this.rests.get(key)
        if (rest === undefined) {
            rest = this.makeRest(tolerance, key)
            this.rests.set(key, rest)
        }
        return rest
    }

    private makeRest(
        tolerance: Readonly<Record<string, unknown>>,
        key: string
    ): Rest {
        // one for every key, or one a key: a key may be called `speed` itself
        const own = isFields(tolerance[key])
            ? tolerance[key]
            : typeof (tolerance.position ?? tolerance.speed) === 'number'
              ? tolerance
              : {}
        const { position = REST.position, speed = REST.speed } =
            own as Partial<Rest>
        return { position, speed }
    }

    /** Nothing moves it any more: whoever did lost it. */
    protected free(lane: Lane): void {
        lane.run?.lose(lane.moving)
        lane.run = null
        lane.moving = false
    }

    /** The items a timeline moves. */
    private itemsOf(run: Run): readonly Item[] {
        const { only } = run
        if (only === -1) return this.items
        return this.items.slice(firstOf(only), only < 0 ? undefined : only + 1)
    }

    assertItem(index: number): void {
        const { length } = this.items
        if (!(index >= 0 && index < length))
            fail(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `at(${index}): this list has ${length} items.`
                    : '',
                RangeError
            )
    }

    /* ───────────── starting ───────────── */

    /** A timeline of a motion, not playing yet. Its definition is checked now. */
    prepare(motion: unknown, how: unknown, only = -1): Run {
        // it may play much later: what the object given says by then is not its business
        const own = isFields(motion) ? copied(motion) : motion
        const run = this.make(own, how, only)
        if (!this.disposed) new Aims().list(run)
        return run
    }

    to(motion: unknown, how?: unknown, only = -1): Run {
        return this.launch(this.make(motion, how, only), false)
    }

    /** `how`: a way of moving, or `{ transition, velocity }`. */
    private make(motion: unknown, how: unknown, only: number): Run {
        if (how === undefined || isHow(how))
            return new Run(this, motion, how, undefined, only)
        const options = isFields(how) ? how : { transition: null }
        for (const name in options)
            if (name !== 'transition' && name !== 'velocity')
                fail(
                    'ANI_INVALID_NODE',
                    __ANI_DEV__
                        ? `the second argument takes \`transition\` and \`velocity\`, received \`${name}\`: a way of moving is ani.spring(...) or ani.curve(...).`
                        : ''
                )
        const { transition, velocity } = options
        if (transition !== undefined && !isHow(transition))
            fail(
                'ANI_INVALID_NODE',
                __ANI_DEV__
                    ? 'the second argument is ani.spring(...), ani.curve(...) or { transition, velocity }.'
                    : ''
            )
        return new Run(
            this,
            motion,
            transition,
            velocity as Speeds | undefined,
            only
        )
    }

    /**
     * Starts a timeline from the state its keys have now. `again`: it is the
     * very one that has to play; a new one may find its motion on its way
     * already, and is then the one that does it.
     */
    launch(run: Run, again: boolean): Run {
        const aims = spare ?? new Aims()
        spare = null
        aims.list(run)
        if (this.disposed) {
            this.warnDisposed()
            run.end('disposed')
        } else {
            const jumps = this.jumps
            const doing =
                again || jumps || run.speeds !== undefined
                    ? null
                    : this.doing(aims)
            if (doing !== null) {
                spare = aims.clear()
                return doing
            }
            this.open()
            if (run.speeds !== undefined && this.runs.length === 0)
                this.origin = this.since
            this.since = null
            this.enter(run, aims)
            if (jumps) this.place(run, Number.POSITIVE_INFINITY, 'ENDED')
            this.settle(run)
        }
        spare = aims.clear()
        return run
    }

    /** The timeline that is already doing exactly this. */
    private doing(aims: Aims): Run | null {
        if (!aims.pose) return null
        const run = aims.items[0]!.lanes[aims.keys[0]!.first]!.run
        if (
            run === null ||
            run.cut ||
            !run.pose ||
            run.state !== 'PLAYING' ||
            run.drive !== null
        )
            return null
        let lanes = 0
        for (let at = 0; at < aims.size; at++) {
            const { first, size } = aims.keys[at]!
            for (let part = 0; part < size; part++, lanes++) {
                const lane = aims.items[at]!.lanes[first + part]!
                const to = numberOf(aims.goals[at], part)
                if (lane.run !== run) return null
                if (
                    lane.moving
                        ? !lane.goes(to, aims.hows[at]!)
                        : lane.to !== to
                )
                    return null
            }
        }
        return lanes === run.size ? run : null
    }

    /** `reducedMotion: 'jump'`, and it is on. */
    private get jumps(): boolean {
        return (
            this.reducedMotion === 'jump' && this.clock.reducedMotion === true
        )
    }

    /** How much faster than written `{ maxDuration }` plays a motion of `written` seconds. */
    private paceOf(written: number): number {
        const policy = this.reducedMotion
        if (typeof policy !== 'object' || this.clock.reducedMotion !== true)
            return 1
        return written > policy.maxDuration &&
            written < Number.POSITIVE_INFINITY
            ? written / policy.maxDuration
            : 1
    }

    /** Puts the lanes of a timeline on its first step, on its own time, from 0. */
    private enter(run: Run, aims: Aims): void {
        const { size, pose, written } = aims
        const pace = this.paceOf(written)
        let left = 0
        let lanes = 0
        for (let at = 0; at < size; at++) {
            const item = aims.items[at]!
            const key = aims.keys[at]!
            item.changed = true
            for (let part = 0; part < key.size; part++, lanes++) {
                const lane = item.lanes[key.first + part]!
                start(lane, lane, aims, at, part, pace)
                const { run: before } = lane
                if (before !== run) {
                    before?.lose(lane.moving)
                    lane.run = run
                }
                const moves = !lane.settled(0)
                if (moves) left++
                if (moves !== lane.moving) {
                    lane.moving = moves
                    item.moving += moves ? 1 : -1
                }
                // a step at 0, and one that is over by now, is there
                if (!moves || lane.plan !== null) {
                    item.block[lane.slot] = lane.value(0)
                    this.touch(item)
                }
            }
        }
        // one step a key is over when it has settled, however long it was written
        run.restart(pose ? 0 : written, pace)
        run.left = left
        run.size = lanes
        run.pose = pose
    }

    /** How long a timeline that has not started would last from the state its keys have now. */
    measure(run: Run): number {
        this.open()
        // its item is gone
        if (run.only >= this.items.length) return 0
        const aims = new Aims().list(run)
        const pace = this.paceOf(aims.written)
        let longest = aims.pose ? 0 : aims.written
        for (let at = 0; at < aims.size; at++) {
            const { first, size } = aims.keys[at]!
            for (let part = 0; part < size; part++) {
                const lane = aims.items[at]!.lanes[first + part]!
                const ghost = lane.ghost()
                start(ghost, lane, aims, at, part, pace)
                longest = Math.max(longest, ghost.end())
            }
        }
        return longest
    }

    /** How long a timeline that has started lasts. */
    lengthOf(run: Run): number {
        // what a cut one still holds is all that is left of it
        let longest = run.cut ? 0 : run.written
        for (const { lead, lanes } of this.itemsOf(run)) {
            if (lead !== null) continue
            for (const lane of lanes) {
                if (lane.run !== run) continue
                const end = lane.end()
                if (end > longest) longest = end
            }
        }
        return longest
    }

    /* ───────────── a timeline held, sought, scrubbed, let go ───────────── */

    /** Takes a timeline to a time, and lets the clock move it on from there, or no one. */
    move(run: Run, at: number, state: TimelineStatus): void {
        if (this.disposed) return
        this.open()
        const fresh = run.cut || run.state === 'IDLE'
        if (fresh) this.take(run)
        const jumps = state === 'PLAYING' && this.jumps
        const time =
            jumps || at === run.at || at === Number.POSITIVE_INFINITY
                ? at
                : Math.min(Math.max(0, at), run.duration)
        if (jumps) this.place(run, Number.POSITIVE_INFINITY, 'ENDED')
        else this.place(run, time, state)
        this.settle(run)
    }

    /** Lets an input move a timeline's time. */
    follow(run: Run, progress: () => number): void {
        if (this.disposed) return
        // the application's function runs before anything changes
        const first = progress()
        if (this.disposed) return
        this.open()
        if (run.cut || run.state === 'IDLE') this.take(run)
        const { duration } = run
        const at = run.state === 'ENDED' ? duration : run.at
        const drive: Drive = { progress, next: at, was: 0, took: 0 }
        aimAt(drive, first, duration)
        this.place(run, drive.next, 'PLAYING')
        run.drive = drive
        drive.was = run.at
        for (const item of this.items) {
            for (const lane of item.lanes)
                if (lane.run === run && !lane.moving) {
                    lane.moving = true
                    item.moving++
                }
        }
        run.left = run.size
        this.settle(run)
    }

    /** A timeline takes its keys over, and stands at 0. */
    private take(run: Run): void {
        this.enter(run, new Aims().list(run))
    }

    /** Shows a time of a timeline, in a state. */
    private place(run: Run, at: number, state: TimelineStatus): void {
        run.begin(state)
        const moved = at !== run.at
        run.at = at
        run.left = 0
        for (const item of this.itemsOf(run)) {
            item.changed = true
            for (const lane of item.lanes) {
                if (lane.run !== run) continue
                if (moved) item.block[lane.slot] = lane.value(at)
                if (moved || this.stage !== null) this.touch(item)
                const moves = state === 'PLAYING' && !lane.settled(at)
                if (moves) run.left++
                if (moves !== lane.moving) {
                    lane.moving = moves
                    item.moving += moves ? 1 : -1
                }
            }
        }
    }

    /** One that was cut lets go of what it still holds: it stays where it is. */
    release(run: Run): void {
        this.open()
        for (const item of this.items)
            for (const lane of item.lanes) {
                if (lane.run !== run) continue
                if (lane.moving) item.moving--
                item.changed = true
                this.touch(item)
                lane.hold(item.block[lane.slot]!, 0)
                lane.moving = false
                lane.run = null
            }
        run.left = 0
        this.settle()
    }

    /** Puts values in place, at rest. */
    set(values: unknown, only = -1): void {
        if (this.disposed) return this.warnDisposed()
        if (only >= 0) this.assertItem(only)
        const { items } = this
        const count = items.length
        const from = only < 0 ? 0 : only
        const until = only < 0 ? count : only + 1
        const each =
            typeof values === 'function'
                ? Array.from({ length: until - from }, (_, i) =>
                      values(from + i, count)
                  )
                : null
        for (let i = from; i < until; i++) {
            const own = each === null ? values : each[i - from]
            if (!isFields(own))
                fail(
                    'ANI_INVALID_NODE',
                    __ANI_DEV__
                        ? `set() takes values like { opacity: 1 }, received ${shown(own)}.`
                        : ''
                )
            const item = items[i]!
            for (const name in own)
                if (own[name] !== undefined)
                    item.numbers(item.key(name, SET), own[name], SET)
        }
        this.open()
        let lost = this.stage !== null
        for (let i = from; i < until; i++) {
            const own = (each === null ? values : each[i - from]) as Values
            const item = items[i]!
            item.changed = true
            for (const name in own) {
                if (own[name] === undefined) continue
                const key = item.shape.byName.get(name)!
                const numbers = item.numbers(key, own[name], SET)
                for (let part = 0; part < key.size; part++) {
                    const lane = item.lanes[key.first + part]!
                    if (lane.run !== null) {
                        if (lane.moving) item.moving--
                        this.free(lane)
                        lost = true
                    }
                    const x = numberOf(numbers, part)
                    item.block[lane.slot] = x
                    lane.hold(x, 0)
                }
            }
            this.touch(item)
        }
        if (this.timed !== null) this.since = this.timed.now()
        if (lost) this.settle()
        else {
            this.paint()
            this.heard?.()
        }
    }

    /** Everything stays where it is. */
    stop(): void {
        if (this.disposed) return
        this.open()
        // one that only waits holds no lane that moves
        for (const run of this.runs) if (run.left === 0) run.lose(false)
        for (const item of this.items) {
            for (const lane of item.lanes) {
                this.free(lane)
                lane.hold(item.block[lane.slot]!, 0)
            }
            item.moving = 0
            this.touch(item)
        }
        this.settle()
    }

    /* ───────────── the clock ───────────── */

    /** Brings the numbers to now: only an engine other than the clock lets them fall behind. */
    sync(): void {
        const { stage } = this
        if (stage === null || this.runs.length === 0) return
        this.advance(stage.passed())
        if (this.runs.length === 0) stage.rest()
        // `stale`: some item came to rest
        if (this.arrived.length === 0 && !this.stale) return
        this.tell()
        this.paint(this.runs.length === 0)
    }

    /** Before lanes go other ways: every item has its own numbers, as they are now. */
    protected open(): void {
        this.sync()
        this.stale = true
    }

    /** After lanes went other ways. `run`: the timeline that may have ended without taking any time. */
    protected settle(run?: Run): void {
        if (run !== undefined) {
            if (
                run.state === 'PLAYING' &&
                run.left === 0 &&
                run.at >= run.written - EPSILON
            )
                run.arrive()
            if (run.state === 'ENDED') run.endLater()
            else if (run.state === 'PLAYING') {
                if (this.runs === NO_RUNS) this.runs = [run]
                else if (!this.runs.includes(run)) this.runs.push(run)
            }
        }
        const { runs } = this
        let kept = 0
        let driven = false
        for (const one of runs) {
            if (!goesOn(one)) continue
            runs[kept++] = one
            if (one.drive !== null) driven = true
        }
        if (kept < runs.length) runs.length = kept
        this.read = driven ? readInputs : undefined
        if (kept > 0) this.start()
        else this.halt()
        this.draw()
        this.paint()
        this.heard?.()
    }

    /** Lets another engine draw from the state things have now. */
    private draw(): void {
        const { stage } = this
        if (stage === null) return
        if (this.runs.length === 0) return stage.rest()
        if (this.stale) this.sort()
        stage.draw()
    }

    private start(): void {
        if (this.ticking || this.stage !== null) return
        this.ticking = true
        this.clock.subscribe(this as Animatable)
    }

    private halt(): void {
        if (!this.ticking) return
        this.ticking = false
        this.clock.unsubscribe(this as Animatable)
    }

    update(seconds: number): void {
        const { origin } = this
        this.origin = null
        this.advance(origin === null ? seconds : this.timed!.startDelta(origin))
        if (this.runs.length === 0) this.halt()
    }

    commit(): void {
        this.tell()
        this.paint()
    }

    private advance(seconds: number): void {
        if (this.stale) this.sort()
        const { runs, movers } = this
        for (let i = 0; i < runs.length; i++) {
            const run = runs[i]!
            const { drive } = run
            if (drive === null) run.at += seconds * run.pace
            else {
                drive.was = run.at
                run.at = drive.next
                drive.took = seconds
            }
        }
        let still = false
        for (let i = 0; i < movers.length; i++) {
            const item = movers[i]!
            const { block, lanes, wakes } = item
            if (item.sleeper!.at < wakes - EPSILON) continue
            for (let k = 0; k < lanes.length; k++) {
                const lane = lanes[k]!
                if (!lane.moving) continue
                const run = lane.run!
                const { at } = run
                const x = lane.value(at)
                block[lane.slot] = x
                if (x === lane.to && run.drive === null && lane.settled(at))
                    this.land(item, k)
            }
            this.touch(item)
            if (item.moving === 0) still = true
        }
        if (still) this.stale = true
        let kept = 0
        for (let i = 0; i < runs.length; i++) {
            const run = runs[i]!
            if (goesOn(run)) runs[kept++] = run
            else if (!run.cut && run.state === 'PLAYING') {
                run.arrive()
                if (this.arrived === NO_RUNS) this.arrived = [run]
                else this.arrived.push(run)
            }
        }
        if (kept < runs.length) runs.length = kept
    }

    /** A lane of an item settled, and so did those that copy it. */
    private land(item: Item, k: number): void {
        const { twins } = item
        for (let i = -1; i < (twins?.length ?? 0); i++) {
            const one = i < 0 ? item : twins![i]!
            const lane = one.lanes[k]!
            lane.moving = false
            one.moving--
            lane.run!.left--
        }
    }

    /** Lists the items a frame works out. */
    sort(): void {
        this.stale = false
        const { items } = this
        const all = items.every((item) => item.moving > 0 && item.lead === null)
        this.movers = all
            ? items
            : items.filter((item) => item.moving > 0 && item.lead === null)
        for (const item of this.movers) item.rest()
    }

    /** What ended is told before the application's functions run: one of them may play it again, or throw. */
    private tell(): void {
        if (this.arrived.length === 0) return
        const { arrived } = this
        this.arrived = NO_RUNS
        for (const run of arrived) if (run.state === 'ENDED') run.end('ended')
    }

    await(run: Run): void {
        this.awaited ??= new Set()
        this.awaited.add(run)
    }

    unawait(run: Run): void {
        this.awaited?.delete(run)
    }

    /* ───────────── drawing ───────────── */

    protected touch(item: Item): void {
        item.snapshot = null
        if (item.dirty) return
        item.dirty = true
        if (this.one) return
        if (this.touched === null) this.touched = [item]
        else this.touched.push(item)
    }

    /** Draws what changed, and tells it. */
    private paint(tells = true): void {
        // a render function that moves this very value: what it moved is drawn after it
        if (this.painting) return
        this.painting = true
        if (this.one) {
            const item = this.items[0]!
            for (let i = 0; item.dirty && i < PASSES; i++) this.redo(item)
        } else if (this.touched !== null) {
            const { touched } = this
            const most = touched.length + PASSES * this.items.length
            for (let i = 0; i < touched.length && i < most; i++)
                this.redo(touched[i]!)
            touched.length = 0
        }
        this.painting = false
        if (tells && this.listeners.length > 0) this.notify()
    }

    private redo(item: Item): void {
        item.dirty = false
        if (this.stage !== null) {
            // what moves is the engine's to draw
            if (item.moving > 0) return
            this.stage.land(item)
        }
        this.show(item)
    }

    /** Draws an item, and those that move exactly like it. */
    protected show(item: Item): void {
        const { twins, painters } = item
        if (twins === null && painters.length === 1) {
            const painter = painters[0]!
            if (painter.render === null) {
                try {
                    painter.draw(item.shape, item.block)
                } catch (error) {
                    report(error)
                }
                return
            }
        }
        let first: Painter | null = null
        let render: Render | null = null
        let style: Style | null = null
        for (let i = -1; i < (twins?.length ?? 0); i++) {
            const own = i < 0 ? painters : twins![i]!.painters
            for (let k = 0; k < own.length; k++) {
                const painter = own[k]!
                // what the application gave may throw: everyone else goes on
                try {
                    if (painter.render === null) {
                        if (first === null) {
                            painter.draw(item.shape, item.block)
                            first = painter
                        } else painter.copy(item.shape, first)
                        continue
                    }
                    if (painter.render !== render || style === null) {
                        style = painter.render(item.value, painter.index)
                        // one that asks which item it draws is asked for each
                        render =
                            painter.render.length === 1 ? painter.render : null
                    }
                    painter.sheet(style)
                } catch (error) {
                    report(error)
                }
            }
        }
    }

    private notify(): void {
        // a listener may move this very value: that is drawn, not told again
        if (this.telling) return
        const frame = Object.freeze({
            value: this.shape((item) => item.value),
            status: this.runs.length > 0 ? 'PLAYING' : 'IDLE',
        } as const)
        this.telling = true
        for (const listener of this.listeners)
            try {
                listener(frame)
            } catch (error) {
                report(error)
            }
        this.telling = false
    }

    onUpdate(listener: Listener): () => void {
        // a registration of its own: the same function may be given twice
        const own: Listener = (frame) => listener(frame)
        this.listeners = [...this.listeners, own]
        return () => {
            this.listeners = this.listeners.filter((one) => one !== own)
        }
    }

    /** One set of keys, or an array of them. */
    protected shape<T>(of: (item: Item) => T): T | readonly T[] {
        return this.one ? of(this.items[0]!) : Object.freeze(this.items.map(of))
    }

    get value(): unknown {
        this.sync()
        return this.shape((item) => item.value)
    }

    get velocity(): unknown {
        this.sync()
        return this.shape((item) => {
            const { lanes } = item.lead ?? item
            return item.record((slot) => {
                const lane = lanes[slot]!
                const speed = speedOf(lane)
                // one that waits stands still, whatever it leaves with
                return lane.how === null && !lane.run?.drive ? 0 : speed
            }, true)
        })
    }

    get target(): unknown {
        return this.shape((item) =>
            item.record((slot) => item.lanes[slot]!.last())
        )
    }

    bindAt(index: number, target: Target, render?: Render | null): () => void {
        if (typeof target?.style !== 'object')
            fail(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? 'bind() needs an element, or an object with a `style`.'
                    : ''
            )
        const own = render ?? null
        if (own !== null && typeof own !== 'function')
            fail(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? 'the second argument of bind() is a function from the values to styles.'
                    : ''
            )
        if (this.disposed) {
            this.warnDisposed()
            return () => undefined
        }
        const item = this.items[index]
        const unstyled = own === null ? item?.shape.unstyled : undefined
        if (unstyled !== undefined) throw unstyledError(unstyled.name)
        if (this.stage !== null && !('animate' in target))
            fail(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? '`ani.browser` draws on elements: this one has no `animate`.'
                    : ''
            )
        const painter = new Painter(target, index, own)
        this.attach(painter)
        return () => this.unbind(painter)
    }

    /** An element shows its item from now on. */
    protected attach(painter: Painter): void {
        this.sync()
        const item = this.items[painter.index]!
        const { painters } = item
        item.painters =
            painters.length === 0 ? [painter] : [...painters, painter]
        this.show(item.lead ?? item)
        item.changed = true
        this.draw()
    }

    protected unbind(painter: Painter): void {
        const item = this.items[painter.index]
        if (!item?.painters.includes(painter)) return
        // it keeps what it shows now
        if (this.stage !== null) {
            this.sync()
            this.show(item.lead ?? item)
            this.stage.land(item.lead ?? item)
            item.changed = true
        }
        item.painters =
            item.painters.length === 1
                ? NO_PAINTERS
                : item.painters.filter((one) => one !== painter)
        this.draw()
        painter.release()
    }

    /** Draws everything once more. No value changed, so nobody is told. */
    redraw(): void {
        if (this.disposed) return
        this.sync()
        for (const item of this.items) {
            item.changed = true
            const from = item.lead ?? item
            const { snapshot } = from
            this.touch(from)
            // no value changed: whoever compares them by identity finds the same
            from.snapshot = snapshot
        }
        this.draw()
        this.paint(false)
    }

    dispose(): void {
        if (this.disposed) return
        this.sync()
        const { stage } = this
        if (stage !== null)
            for (const item of this.items)
                if (item.lead === null) {
                    this.show(item)
                    stage.land(item)
                }
        stage?.rest()
        this.tell()
        this.disposed = true
        for (const run of this.runs) run.end('disposed')
        if (this.awaited !== null)
            for (const run of [...this.awaited]) run.end('disposed')
        this.runs = NO_RUNS
        this.halt()
        for (const item of this.items) {
            for (const lane of item.lanes) {
                if (lane.run !== null) lane.run.cut = true
                lane.moving = false
            }
            item.moving = 0
            for (const painter of item.painters) painter.release()
            item.painters = []
        }
        this.movers = NO_ITEMS
        this.touched = null
        this.listeners = []
    }

    private warnDisposed(): void {
        if (__ANI_DEV__)
            devWarn(
                'ANI_DEV_DISPOSED_USE',
                'a value was used after dispose(): nothing moves.',
                devKey(this, 'disposed')
            )
    }
}

/** The way a value moves by default, as an option gives it. */
export function wayOf(transition: unknown): How {
    if (transition === undefined) return DEFAULT
    if (!isHow(transition))
        fail(
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? '`transition` is ani.spring(...) or ani.curve(...).'
                : ''
        )
    return transition
}

function readInputs(this: Core): void {
    const { runs } = this
    // from the last one: an input may hold its own timeline, which leaves the list
    for (let i = runs.length - 1; i >= 0; i--) {
        const run = runs[i]
        const drive = run?.drive
        if (!drive || this.disposed) continue
        try {
            const progress = drive.progress()
            if (run!.drive === drive) aimAt(drive, progress, run!.full)
        } catch (error) {
            report(error)
        }
    }
}

/** What a value of many numbers is asked for, where it is drawn by its own keys. */
export const unstyledError = (name: string): Error =>
    createAniError(
        TypeError,
        'ANI_INVALID_OPTIONS',
        __ANI_DEV__
            ? `"${name}" is an array of numbers: give a function that turns it into styles.`
            : ''
    )

/** Whether a timeline still has a frame to come. */
const goesOn = (run: Run): boolean =>
    run.state === 'PLAYING' &&
    (run.left > 0 ||
        (!run.cut && run.drive === null && run.at < run.written - EPSILON))

/** Where an input wants a timeline next; what is no number leaves it where it was. */
function aimAt(drive: Drive, progress: number, length: number): void {
    if (Number.isFinite(progress))
        drive.next = Math.min(1, Math.max(0, progress)) * length
}

const numberOf = (goal: unknown, part: number): number =>
    typeof goal === 'number' ? goal : (goal as readonly number[])[part]!

/**
 * Puts a lane on what a motion starts, on a time that starts now. `lane` is
 * `now` itself, or a ghost of it.
 */
function start(
    lane: Lane,
    now: Lane,
    aims: Aims,
    at: number,
    part: number,
    pace: number
): void {
    const { run } = now
    const goal = aims.goals[at]
    const how = aims.hows[at]!
    const wait = aims.waits[at]!
    const speed = aims.speeds[at]
    const given = speed === undefined ? undefined : numberOf(speed, part)
    const x = now.block[now.slot]!
    const onItsWay =
        given === undefined && now.moving && run !== null && run.drive === null
    if (how !== null && wait === 0) {
        const to = numberOf(goal, part)
        // the same step goes on as it is
        if (onItsWay && now.goes(to, how)) lane.shift(run.at, pace / run.pace)
        else lane.go(to, how, x, (given ?? speedOf(now)) / pace)
        return
    }
    // until its first step it goes on as it did
    if (onItsWay) lane.shift(run.at, pace / run.pace)
    else lane.hold(x, (given ?? speedOf(now)) / pace)
    lane.follow(how === null ? (goal as Plan) : stepPlan(goal, how), part, wait)
}

/** One step as a plan. The items of a list go to one target the same way: they share it. */
let lastPlan: Plan | null = null
function stepPlan(to: unknown, how: How): Plan {
    const step = lastPlan?.steps[0]
    if (step === undefined || step.to !== to || step.how !== how)
        lastPlan = { plain: true, steps: [{ at: 0, to, how }], cycle: null }
    return lastPlan!
}

function assertOptions(options: CoreOptions, policy: ReducedMotion): void {
    if (__ANI_DEV__)
        for (const name in options)
            if (!OPTIONS.includes(name))
                fail('ANI_INVALID_OPTIONS', `there is no option \`${name}\`.`)
    const isTime = (value: unknown) =>
        typeof value === 'number' &&
        value > 0 &&
        value < Number.POSITIVE_INFINITY
    if (
        policy !== 'jump' &&
        policy !== 'ignore' &&
        !isTime((policy as { maxDuration?: unknown }).maxDuration)
    )
        fail(
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? "`reducedMotion` is 'jump', 'ignore' or { maxDuration: seconds above 0 }."
                : ''
        )
    const { tolerance, engine } = options
    for (const value of Object.values(tolerance ?? {}))
        for (const n of isFields(value) ? Object.values(value) : [value])
            if (!isTime(n))
                fail(
                    'ANI_INVALID_OPTIONS',
                    __ANI_DEV__ ? '`tolerance` is numbers above 0.' : '',
                    RangeError
                )
    if (
        engine !== undefined &&
        typeof (engine as Partial<Staging> | null)?.stage !== 'function'
    )
        fail(
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? '`engine` is ani.browser, or nothing for the frame clock.'
                : ''
        )
}
