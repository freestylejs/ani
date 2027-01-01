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
    type ClockLike,
    defaultClock,
    isTimedClock,
    type TimedClock,
} from '~/loop'
import { Aims, firstOf } from './aims'
import { auto } from './auto'
import { type AniStyle, isStyle, styled } from './css'
import { fail, report, SET } from './fault'
import { DEFAULT, type How, INSTANT, isHow } from './how'
import { EPSILON, LANE_SIZE, Lane, type Rest, speedOf } from './lane'
import type { Said } from './link'
import { type Given, Painter, type Render, type Target } from './look'
import { copied, isFields } from './node'
import type { Plan } from './read'
import {
    assertRoom,
    colorsOf,
    colorsToSrgb,
    type Layout,
    layoutOf,
    type NumberBuffer,
} from './reads'
import { type Drive, Run, type Speeds, type TimelineStatus } from './run'
import { Item, itemOf, type Shape, type Values } from './shape'

declare const __ANI_DEV__: boolean

export type Status = 'IDLE' | 'PLAYING'
export type ReducedMotion = 'jump' | 'ignore' | { readonly maxDuration: number }

declare const ENGINE: unique symbol
/** Who draws: `ani.browser` or `ani.frames`. Without one, it is chosen for each motion. */
export interface Engine {
    readonly [ENGINE]: true
}

/** What an `Engine` is. */
export interface Staging {
    /** Draws `core` from now on; `null`: the clock does. */
    stage(core: Core): Stage | null
    /** Who chooses between the clock and the browser, motion by motion; `null`: nobody. */
    readonly chooser: Chooser | null
}

/** Chooses who draws a value that names no engine. */
export interface Chooser {
    /** Whether the browser may draw what moves now. `sent`: it goes somewhere else since just now; `again`: it waited for room. */
    takes(core: Core, sent: boolean, again?: boolean): boolean
    stage(core: Core): Stage
    /** The browser's time is the clock's from now on, or the core is told to `reclaim`. Returns when the clock last drew, in ms of the page. */
    lend(core: Core): number
    unlend(core: Core): void
}

/** An engine at work on one value: it draws the items that move, the core those that do not. */
export interface Stage {
    /** Seconds since it was last asked. */
    passed(): number
    /** Items that are `changed` go other ways from now on. */
    draw(): void
    /** Leaves an item, which is written inline. */
    land(item: Item): void
    /** A hand has the item from now: it is drawn by frames until it is left alone. */
    take(item: Item): void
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
        | (ClockLike & { readonly reducedMotion?: boolean })
        | undefined
}

export type Listener = (frame: {
    readonly value: unknown
    readonly status: Status
}) => void

/** How often a render function may move what it draws, before it is left as it is. */
const PASSES = 100

/** Where a timeline is: not on the list of those on their way, on it, or on it though it is over. */
const NONE = 0
const LISTED = 1
const OVER = 2

/** How long after a hand last moved a value its speed is still the hand's, in seconds. */
const HAND = 0.05
/** The least time a hand's speed is measured over, in seconds: events one frame brings are one. */
const HAND_MIN = 0.008

/** A number, or `size` of them. */
const isNumbers = (to: unknown, size: number): boolean =>
    size === 1
        ? typeof to === 'number' && to - to === 0
        : Array.isArray(to) &&
          to.length === size &&
          to.every((n) => typeof n === 'number' && n - n === 0)

/** What `follow` moves by: a spring, or `ani.instant`. */
function assertFollow(way: How): How {
    if (!isHow(way) || (way.spring === null && way !== INSTANT))
        fail(
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? 'follow moves by a spring, or by `ani.instant`: a curve starts again from rest each time and never gets there.'
                : ''
        )
    return way
}

/** Where and when a hand last put an item (`ani.instant`), and the speeds it gave. */
interface Hand {
    at: number
    readonly from: number[]
    readonly speeds: number[]
}

/** Shared by every value until it has its own: never written to. */
const NO_RUNS: Run[] = []
const NO_ITEMS: readonly Item[] = []
const NO_LISTENERS: readonly Listener[] = []
const NO_WAKES: number[] = []
const NO_SLEEPERS: (Run | null)[] = []

/** Every way of coming to rest that was asked for, one object each: values told alike share it. */
const RESTS = new Map<string, Rest>()
function restFor(position: number, speed: number): Rest {
    const key = `${position},${speed}`
    let rest = RESTS.get(key)
    if (rest === undefined) RESTS.set(key, (rest = { position, speed }))
    return rest
}

/** When a spring has settled, in a key's units, unless `tolerance` says. */
export const REST: Rest = { position: 1e-3, speed: 1e-3 }

const NO_COLORS: readonly number[] = []

const UNREAD = /*@__PURE__*/ Symbol()
/** The key of the one warning that a frame was read after its call. */
const LATE_READ = {}

/**
 * What `onUpdate` tells: its value is made only when a listener reads it,
 * so a listener that reads none (a framework that only redraws) costs no
 * object a frame. Read it during the call: read later, it is what is then.
 */
class Frame {
    readonly #core: Core
    readonly #status: 'PLAYING' | 'IDLE'
    #value: unknown = UNREAD
    #open = true

    constructor(core: Core, status: 'PLAYING' | 'IDLE') {
        this.#core = core
        this.#status = status
    }

    get value(): unknown {
        if (this.#value === UNREAD) {
            if (__ANI_DEV__ && !this.#open)
                devWarn(
                    'ANI_DEV_LATE_FRAME_READ',
                    'An onUpdate frame was read after its listener returned: it shows the value as it is now, not as it was then. Read frame.value during the call.',
                    LATE_READ
                )
            this.#value = this.#core.frameValue()
        }
        return this.#value
    }

    get status(): 'PLAYING' | 'IDLE' {
        return this.#status
    }

    close(): void {
        this.#open = false
    }

    /** A plain copy for `JSON.stringify`. A spread, `structuredClone` or `postMessage` of the frame is empty: they take `frame.value`. */
    toJSON(): { value: unknown; status: 'PLAYING' | 'IDLE' } {
        return { value: this.value, status: this.#status }
    }
}

/** The one at hand; taken while in use, since a function of the app may move something itself. */
let spare: Aims | null = null

export class Core {
    /** What an item starts with. */
    initial: unknown
    /** One set of keys, not a list. */
    readonly one: boolean
    readonly clock: ClockLike & {
        readonly reducedMotion?: boolean
    }
    /** The way of a motion that names none. */
    how: How
    items: Item[] = []
    /** What the items of a list are copies of, when they all start alike. */
    seed: Item | undefined = undefined
    /** Nothing moved yet: its items have no lanes. */
    still = true
    disposed = false
    private readonly reducedMotion: ReducedMotion
    private readonly tolerance: Readonly<Record<string, unknown>> | undefined
    private rests: Map<string, Rest> | null = null
    /** Reads the inputs before anything moves; the clock asks one that has some. */
    read: (() => void) | undefined = undefined
    /** Whether the clock runs it. */
    private ticking = false
    /** The clock drew it since the browser last had it: its numbers are those of the clock's last frame. */
    private drew = false
    /** The engine at work, when it is not the clock. */
    stage: Stage | null
    /** Chooses the engine, where the application named none. */
    readonly chooser: Chooser | null
    /** The browser's engine, once it was chosen. */
    private own: Stage | null = null
    /** When it was last sent somewhere, in whole ms of the page, and whether it was drawn since. */
    sent = 0
    shown = false
    /** The clock draws it for good. */
    pinned = false
    /** It follows something (`follow`): the clock draws it while it does. */
    get chasing(): boolean {
        // most never follow: one item's retarget in a long list stays O(1)
        const { chases } = this
        if (chases === null || chases.size === 0) return false
        for (const chase of chases.values())
            if (!chase.cut && chase.state === 'PLAYING') return true
        // none is live any more: let them go, so the next read is O(1) again
        chases.clear()
        return false
    }
    /**
     * The timeline `follow` aims anew while it plays, of each item that holds
     * one (live or not); emptied once a read found none live. Most items
     * never follow: they keep no field for it.
     */
    private chases: Map<Item, Run> | null = null
    /** The way `follow` was last given, checked. */
    private followed: How | null = null
    /** What `settled()` gave, and what resolves it, until it rests. */
    private resting: {
        readonly promise: Promise<void>
        readonly resolve: () => void
    } | null = null

    /** The clock, when it measures time. */
    private readonly timed: TimedClock | null
    /** When `set` last put values in place, on a clock that measures time. */
    private since: number | null = null
    /**
     * Since when a motion that a finger let go of goes on: the instant its
     * values became true, not the frame after. `null`: since it was asked for.
     */
    origin: number | null = null

    /** The timelines on their way, and `over` that no longer are: they leave the list when it is walked. */
    runs: Run[] = NO_RUNS
    private over = 0
    /** The items a frame works out: those with lanes that move. */
    protected movers: readonly Item[] = NO_ITEMS
    /**
     * Until when nothing of each of `movers` changes, on the time of its
     * timeline in `sleepers`: a frame passes it by. A value keeps its one
     * item's in `due` and `sleeper`. Kept here, not by the items: most of a
     * list's never move, or move like another.
     */
    private due = 0
    private sleeper: Run | null = null
    private wakes: number[] = NO_WAKES
    private sleepers: (Run | null)[] = NO_SLEEPERS
    /** `movers` no longer holds. */
    protected stale = true
    private painting = false
    /** Items that changed since the last paint; the one item of a value says so itself. */
    private touched: Item[] | null = null
    /** Timelines that ended in this frame, not told yet. */
    private arrived: Run[] = NO_RUNS
    /** Timelines someone waits for. */
    private awaited: Set<Run> | null = null
    listeners: readonly Listener[] = NO_LISTENERS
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
        const { chooser, stage } = (engine ?? auto) as unknown as Staging
        this.chooser = chooser
        this.stage = stage(this)
        this.grow(count)
    }

    get status(): Status {
        this.sync()
        return this.busy ? 'PLAYING' : 'IDLE'
    }

    /** Whether any timeline is on its way. */
    get busy(): boolean {
        return this.runs.length > this.over
    }

    /* ───────────── items ───────────── */

    /** Adds items up to `count`. */
    protected grow(count: number): void {
        const { items } = this
        const initial = this.initial as Values | ((index: number) => Values)
        if (this.one && typeof initial !== 'function') {
            this.items = [itemOf(initial)]
            return
        }
        while (items.length < count) {
            let item: Item
            if (typeof initial === 'function')
                item = itemOf(initial(items.length))
            else {
                this.seed ??= itemOf(initial)
                item = new Item(this.seed.shape, this.seed.block)
            }
            if (!this.still) item.wake(this)
            items.push(item)
        }
    }

    /**
     * A value of one item takes keys it did not have, after those it has
     * (`ani.animate`). Nothing that moves stops: its lanes keep their state,
     * at the place the wider block keeps it.
     */
    extend(more: Values): void {
        const item = this.items[0]!
        const old = item.shape
        const initial: Record<string, unknown> = {}
        const now = item.value as Record<string, unknown>
        for (const { name } of old.keys) initial[name] = now[name]
        let added = false
        for (const name in more)
            if (!old.byName.has(name)) {
                initial[name] = more[name]
                added = true
            }
        if (!added) return
        // the browser gives back what it draws: it is baked from the old shape
        this.reclaim()
        const fresh = itemOf(initial as Values)
        const { shape } = fresh
        this.initial = initial
        item.snapshot = null
        this.held?.delete(item)
        if (item.lanes.length === 0) {
            item.shape = shape
            item.block = fresh.block
            return
        }
        const count = shape.count
        const block = new Array<number>(count * (1 + LANE_SIZE)).fill(0.5)
        for (let slot = 0; slot < count; slot++)
            block[slot] =
                slot < old.count ? item.block[slot]! : fresh.block[slot]!
        const lanes = new Array<Lane>(count)
        for (let slot = 0; slot < old.count; slot++) {
            const lane = item.lanes[slot]!
            const base = count + slot * LANE_SIZE
            for (let i = 0; i < LANE_SIZE; i++)
                block[base + i] = lane.block[lane.base + i]!
            lane.block = block
            lane.base = base
            lanes[slot] = lane
        }
        for (const key of shape.keys) {
            if (key.first < old.count) continue
            const rest = this.restOf(key.name)
            for (let slot = key.first; slot < key.first + key.size; slot++) {
                const lane = new Lane(
                    block,
                    slot,
                    count + slot * LANE_SIZE,
                    rest
                )
                lane.hold(block[slot]!, 0)
                lanes[slot] = lane
            }
        }
        item.shape = shape
        item.block = block
        item.lanes = lanes
        this.stale = true
    }

    /** Something is to move, or to be read as if it might. */
    private wake(): void {
        if (!this.still) return
        this.still = false
        for (const item of this.items) item.wake(this)
    }

    /** One object a key: items that move alike are told by it. */
    restOf(key: string): Rest {
        const { tolerance } = this
        if (tolerance === undefined) return REST
        // one for every key: no key needs one of its own
        if (this.rests === null && !isFields(tolerance[key])) {
            const { position = REST.position, speed = REST.speed } = (
                typeof (tolerance.position ?? tolerance.speed) === 'number'
                    ? tolerance
                    : {}
            ) as Partial<Rest>
            if (!Object.values(tolerance).some(isFields))
                return restFor(position, speed)
        }
        this.rests ??= new Map()
        const known = this.rests.get(key)
        if (known !== undefined) return known
        // one for every key, or one a key: a key may be called `speed` itself
        const own = isFields(tolerance[key])
            ? tolerance[key]
            : typeof (tolerance.position ?? tolerance.speed) === 'number'
              ? tolerance
              : {}
        const { position = REST.position, speed = REST.speed } =
            own as Partial<Rest>
        const rest = restFor(position, speed)
        this.rests.set(key, rest)
        return rest
    }

    /** An item that is gone: nothing of it is kept for it any more. */
    protected forget(item: Item): void {
        this.chases?.delete(item)
        this.held?.delete(item)
    }

    /** Nothing moves it any more: whoever did lost it. */
    protected free(item: Item, lane: Lane): void {
        lane.run?.lose(lane.moving)
        lane.run = null
        turn(item, lane, false)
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

    /* ───────────── following ───────────── */

    /**
     * Goes after `goal` from where it is now, at the speed it has: no timeline
     * is made for it. While it is on its way, each call aims its lanes anew in
     * place, so a hand that moves every frame costs what a step costs.
     */
    follow(goal: unknown, how?: unknown, only = -1): void {
        if (this.disposed) {
            if (__ANI_DEV__) warnDisposed(this)
            return
        }
        // a value that moves by a curve follows by the spring nobody names
        const way =
            how === undefined
                ? this.how.spring === null
                    ? DEFAULT
                    : this.how
                : (how as How)
        // what was checked once stays good: a way is frozen, and a goal is checked key by key below
        if (way !== this.followed) this.followed = assertFollow(way)
        if (only >= 0) this.assertItem(only)
        const item = this.items[only < 0 ? 0 : only]!
        // the keys of a definition are none of its lanes: it is turned away below
        if (
            way !== INSTANT &&
            typeof goal === 'object' &&
            goal !== null &&
            this.aimed(item, goal as Values, way, only)
        )
            return
        if (!isFields(goal))
            fail(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? 'follow(goal) takes the numbers to go to, key by key.'
                    : ''
            )
        if (way === INSTANT) return this.hand(goal as Values, only)
        const run = this.make(goal, way, only)
        run.chased = true
        // nobody else's timeline is taken for it, nor is it handed to anybody;
        // it is the item's before it starts, so the engine that is chosen knows
        ;(this.chases ??= new Map()).set(item, run)
        this.launch(run, true)
        // on `ani.browser` it is a hand's from the first call: drawn by frames
        // while calls come, and given to the browser once, when they stop
        if (this.stage !== null && this.chooser === null && item.moving > 0) {
            item.changed = 2
            this.stage.take(item)
        }
    }

    /**
     * Aims the lanes of the timeline it follows with anew, where that one still
     * has every key of `goal`. On `ani.browser` the browser has the item back
     * from the clock's hand (as for `set`) while it is aimed again and again,
     * and is given what is left once it rests: no animation a call.
     */
    private aimed(item: Item, goal: Values, way: How, only: number): boolean {
        // a chosen engine gives a value that follows to the clock; a fixed one keeps it
        if (this.stage !== null) {
            if (this.chooser !== null) return false
            this.sync()
        }
        const run = this.chases?.get(item)
        if (
            run === undefined ||
            run.cut ||
            run.state !== 'PLAYING' ||
            run.place !== LISTED ||
            run.drive !== null ||
            run.only !== only
        )
            return false
        // one that copies another, or is copied, keeps its own course
        if (item.lead !== null || (item.twins?.length ?? 0) > 0) return false
        const { byName } = item.shape
        for (const name in goal) {
            const key = byName.get(name)
            const to = goal[name]
            if (key === undefined) return false
            // a text (a color) is its numbers: decoded once, kept by the key
            if (typeof to === 'string') {
                if (key.text === null) return false
                item.numbers(key, to, 'follow(goal)')
            } else if (!isNumbers(to, key.size)) return false
            for (let part = 0; part < key.size; part++)
                if (item.lanes[key.first + part]!.run !== run) return false
        }
        const { at } = run
        let woke = false
        item.own()
        for (const name in goal) {
            const key = byName.get(name)!
            const goalOf = goal[name]
            const numbers =
                typeof goalOf === 'string'
                    ? item.numbers(key, goalOf, 'follow(goal)')
                    : goalOf
            for (let part = 0; part < key.size; part++) {
                const lane = item.lanes[key.first + part]!
                const to = numberOf(numbers, part)
                if (lane.moving && lane.to === to && lane.how === way) continue
                const speed = lane.moving ? lane.velocity(at) : 0
                lane.aim(to, way, at, item.block[lane.slot]!, speed)
                if (!lane.moving) {
                    turn(item, lane, true)
                    run.left++
                    woke = true
                }
            }
        }
        if (woke) this.stale = true
        // a goal further away is a longer motion: what is left of it is measured anew
        run.remeasure()
        if (this.stage === null) this.tick()
        else {
            // as a hand's: drawn as the clock would until it is left alone
            item.changed = 2
            this.draw()
        }
        return true
    }

    /** An instant `follow`: values put in place, with the speed a hand moved them at. */
    private hand(goal: Values, only: number): void {
        const now = this.timed === null ? performance.now() : this.timed.now()
        const item = this.items[only < 0 ? 0 : only]!
        const hand = this.held?.get(item) ?? null
        const took = hand === null ? 0 : (now - hand.at) / 1000
        const fresh = hand !== null && took <= HAND
        // events closer than that are one: the speed measured before stays
        const measure = fresh && took >= HAND_MIN
        this.set(goal, only)
        if (this.disposed) return
        // it may move like another again since (`List.pair`): what the hand
        // gives is its own, whoever shares its lanes
        item.own()
        const { byName } = item.shape
        for (const name in goal) {
            const key = byName.get(name)
            if (key === undefined) continue
            for (let part = 0; part < key.size; part++) {
                const lane = item.lanes[key.first + part]!
                const x = item.block[lane.slot]!
                const speed = measure
                    ? (x - hand.from[lane.slot]!) / took
                    : fresh
                      ? hand.speeds[lane.slot]!
                      : 0
                lane.hold(x, speed)
                if (hand !== null) hand.speeds[lane.slot] = speed
            }
        }
        if (hand === null) {
            ;(this.held ??= new Map()).set(item, {
                at: now,
                from: item.block.slice(0, item.shape.count),
                speeds: new Array<number>(item.shape.count).fill(0),
            })
        } else if (!fresh || measure) {
            hand.at = now
            for (let i = 0; i < item.shape.count; i++)
                hand.from[i] = item.block[i]!
        }
    }

    /**
     * Where and when a hand last put each item it moves, or moved
     * (`ani.instant`), and the speeds it gave: they are the hand's for a
     * moment. Most items are never put in place so: they keep no field for it.
     */
    private held: Map<Item, Hand> | null = null

    /** The items a timeline takes from a hand keep the hand's speed only while it moved a moment ago. */
    private letGo(run: Run): void {
        const now = this.timed === null ? performance.now() : this.timed.now()
        const held = this.held!
        for (const item of this.itemsOf(run)) {
            const hand = held.get(item)
            if (hand === undefined) continue
            held.delete(item)
            if ((now - hand.at) / 1000 <= HAND) continue
            // lanes it shares (a twin's) are others' too: it takes its own;
            // a lead's are its own already (`List.pair`)
            item.own()
            for (const lane of item.lanes)
                if (lane.run === null && !lane.moving) lane.calm()
        }
    }

    /** Resolves when nothing moves it any more: at once, where nothing does. One promise until then. */
    settled(): Promise<void> {
        this.sync()
        if (!this.busy || this.disposed) return Promise.resolve()
        if (this.resting === null) {
            let resolve!: () => void
            const promise = new Promise<void>((done) => {
                resolve = done
            })
            this.resting = { promise, resolve }
        }
        return this.resting.promise
    }

    /** Whoever waited for it to rest is told. */
    private calmed(): void {
        const { resting } = this
        if (resting === null || (this.busy && !this.disposed)) return
        this.resting = null
        resting.resolve()
    }

    /** `how`: a way of moving, or `{ transition, velocity }`. */
    private make(motion: unknown, how: unknown, only: number): Run {
        if (how === undefined || isHow(how))
            return new Run(this, motion, how, undefined, only)
        const { transition, velocity } = how as {
            transition?: How
            velocity?: Speeds
        }
        return new Run(this, motion, transition, velocity, only)
    }

    /**
     * Starts a timeline from the state its keys have now. `again`: it is the
     * very one that has to play; a new one may find its motion on its way
     * already, and is then the one that does it.
     */
    launch(run: Run, again: boolean): Run {
        if (this.held !== null && this.held.size > 0) this.letGo(run)
        const aims = spare ?? new Aims()
        spare = null
        aims.list(run)
        if (this.disposed) {
            if (__ANI_DEV__) warnDisposed(this)
            run.end('disposed')
        } else {
            const jumps = this.jumps
            const doing =
                again || jumps || run.speeds !== undefined
                    ? null
                    : this.doing(aims)
            if (doing !== null) {
                spare = aims.clear()
                this.tick()
                return doing
            }
            this.open()
            if (run.speeds !== undefined && !this.busy) this.origin = this.since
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
        if (!aims.pose || this.still) return null
        const run = aims.items[0]!.lanes[aims.keys[0]!.first]!.run
        if (
            run === null ||
            run.cut ||
            run.chased ||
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
        // the last item that shared its lanes took a copy of them (`copy`):
        // its entries from `first` on, how many lanes they moved, and whether
        // it changed. One that shared the same is started on that copy.
        let shared: readonly Lane[] | null = null
        let copy: Item | null = null
        let first = 0
        let entries = 0
        let moved = 0
        let touched = false
        for (let at = 0; at < size; ) {
            const item = aims.items[at]!
            // an item's entries come one after another
            let end = at + 1
            while (end < size && aims.items[end] === item) end++
            item.changed = 1
            if (
                item.lanes === shared &&
                end - at === entries &&
                startsAlike(aims, first, at, entries)
            ) {
                // it would be started as that one was: it is, once
                for (let e = at; e < end; e++) {
                    const key = aims.keys[e]!
                    const again = aims.keys.indexOf(key, at) < e
                    for (let part = 0; part < key.size; part++, lanes++) {
                        const { run: before, moving } =
                            item.lanes[key.first + part]!
                        if (before !== run && !again) before?.lose(moving)
                    }
                }
                left += moved
                join(item, copy!)
                if (touched) this.touch(item)
                at = end
                continue
            }
            const was = left
            let changes = false
            if (item.shared) {
                shared = item.lanes
                item.own()
                copy = item
                first = at
                entries = end - at
            }
            for (; at < end; at++) {
                const key = aims.keys[at]!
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
                    turn(item, lane, moves)
                    // a step at 0, and one that is over by now, is there
                    if (!moves || lane.plan !== null) {
                        item.block[lane.slot] = lane.value(0)
                        this.touch(item)
                        changes = true
                    }
                }
            }
            if (copy === item) {
                moved = left - was
                touched = changes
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
        this.take(run)
        if (state === 'PLAYING' && this.jumps)
            this.place(run, Number.POSITIVE_INFINITY, 'ENDED')
        else
            this.place(
                run,
                at === run.at || at === Number.POSITIVE_INFINITY
                    ? at
                    : Math.min(Math.max(0, at), run.duration),
                state
            )
        this.settle(run)
    }

    /** Lets an input move a timeline's time. */
    steer(run: Run, progress: () => number): void {
        if (this.disposed) return
        // the application's function runs before anything changes
        const first = progress()
        if (this.disposed) return
        this.open()
        this.take(run)
        const { duration } = run
        const at = run.state === 'ENDED' ? duration : run.at
        const drive: Drive = { progress, next: at, was: 0, took: 0 }
        aimAt(drive, first, duration)
        this.place(run, drive.next, 'PLAYING')
        run.drive = drive
        drive.was = run.at
        let shared: readonly Lane[] | null = null
        let copy: Item | null = null
        for (const item of this.items) {
            if (!holds(item, run)) continue
            if (item.lanes === shared) {
                join(item, copy!)
                continue
            }
            if (item.shared) {
                shared = item.lanes
                item.own()
                copy = item
            }
            for (const lane of item.lanes)
                if (lane.run === run) turn(item, lane, true)
        }
        run.left = run.size
        this.read = readInputs
        this.settle(run)
    }

    /** A timeline that has not started, or was cut, takes its keys over, and stands at 0. */
    private take(run: Run): void {
        if (run.cut || run.state === 'IDLE')
            this.enter(run, new Aims().list(run))
    }

    /** Shows a time of a timeline, in a state. */
    private place(run: Run, at: number, state: TimelineStatus): void {
        run.begin(state)
        const moved = at !== run.at
        run.at = at
        run.left = 0
        // one that shares the lanes another took a copy of is placed on it
        let shared: readonly Lane[] | null = null
        let copy: Item | null = null
        let left = 0
        for (const item of this.itemsOf(run)) {
            item.changed = 1
            if (!holds(item, run)) continue
            if (item.lanes === shared) {
                run.left += left
                join(item, copy!)
                if (moved || this.stage !== null) this.touch(item)
                continue
            }
            const was = run.left
            if (item.shared) {
                shared = item.lanes
                item.own()
                copy = item
            }
            for (const lane of item.lanes) {
                if (lane.run !== run) continue
                if (moved) item.block[lane.slot] = lane.value(at)
                if (moved || this.stage !== null) this.touch(item)
                const moves = state === 'PLAYING' && !lane.settled(at)
                if (moves) run.left++
                turn(item, lane, moves)
            }
            if (copy === item) left = run.left - was
        }
    }

    /** One that was cut lets go of what it still holds: it stays where it is. */
    release(run: Run): void {
        this.open()
        let shared: readonly Lane[] | null = null
        let copy: Item | null = null
        for (const item of this.items) {
            if (!holds(item, run)) continue
            item.changed = 1
            this.touch(item)
            if (item.lanes === shared) {
                join(item, copy!)
                continue
            }
            if (item.shared) {
                shared = item.lanes
                item.own()
                copy = item
            }
            for (const lane of item.lanes) {
                if (lane.run !== run) continue
                turn(item, lane, false)
                lane.hold(item.block[lane.slot]!, 0)
                lane.run = null
            }
        }
        run.left = 0
        this.leaves(run)
        this.settle()
    }

    /** Puts values in place, at rest. */
    set(values: unknown, only = -1): void {
        if (this.disposed) {
            if (__ANI_DEV__) warnDisposed(this)
            return
        }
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
            const own = (each === null ? values : each[i - from]) as Values
            const item = items[i]!
            for (const name in own)
                if (own[name] !== undefined)
                    item.numbers(item.key(name, SET), own[name], SET)
        }
        this.open()
        // a hand puts it there: it is as quick as the clock
        if (this.chooser !== null) this.quit()
        let lost = this.stage !== null
        // one that shares the lanes another took a copy of is put on it
        let shared: readonly Lane[] | null = null
        let copy: Item | null = null
        for (let i = from; i < until; i++) {
            const own = (each === null ? values : each[i - from]) as Values
            const item = items[i]!
            item.changed = 2
            if (item.lanes === shared) {
                for (const name in own) {
                    if (own[name] === undefined) continue
                    const key = item.shape.byName.get(name)!
                    for (let part = 0; part < key.size; part++) {
                        const { run, moving } = item.lanes[key.first + part]!
                        if (run === null) continue
                        run.lose(moving)
                        lost = true
                    }
                }
                join(item, copy!)
                this.touch(item)
                continue
            }
            if (item.shared && each === null) {
                shared = item.lanes
                copy = item
            }
            item.own()
            for (const name in own) {
                if (own[name] === undefined) continue
                const key = item.shape.byName.get(name)!
                const numbers = item.numbers(key, own[name], SET)
                for (let part = 0; part < key.size; part++) {
                    const lane = item.lanes[key.first + part]!
                    if (lane.run !== null) {
                        this.free(item, lane)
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

    /** What one timeline moves stays where it is; the rest goes on (`ani.animate`). */
    stopRun(run: Run): void {
        if (this.disposed || run.cut || run.state === 'ENDED') return
        this.open()
        if (run.left === 0) run.lose(false)
        let shared: readonly Lane[] | null = null
        let copy: Item | null = null
        for (const item of this.itemsOf(run)) {
            if (!holds(item, run)) {
                this.touch(item)
                continue
            }
            if (item.lanes === shared) {
                for (const lane of item.lanes)
                    if (lane.run === run) run.lose(lane.moving)
                join(item, copy!)
                this.touch(item)
                continue
            }
            if (item.shared) {
                shared = item.lanes
                item.own()
                copy = item
            }
            for (const lane of item.lanes)
                if (lane.run === run) {
                    this.free(item, lane)
                    lane.hold(item.block[lane.slot]!, 0)
                }
            this.touch(item)
        }
        this.settle()
    }

    /** Everything stays where it is. */
    stop(): void {
        if (this.disposed) return
        this.chases?.clear()
        this.open()
        // one that only waits holds no lane that moves
        for (const run of this.runs) if (run.left === 0) run.lose(false)
        let shared: readonly Lane[] | null = null
        let copy: Item | null = null
        for (const item of this.items) {
            if (item.lanes === shared) {
                for (const lane of item.lanes) lane.run?.lose(lane.moving)
                join(item, copy!)
                this.touch(item)
                continue
            }
            if (item.shared) {
                shared = item.lanes
                item.own()
                copy = item
            }
            for (const lane of item.lanes) {
                this.free(item, lane)
                lane.hold(item.block[lane.slot]!, 0)
            }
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
        if (!this.busy) stage.rest()
        if (this.resting !== null) this.calmed()
        // `stale`: some item came to rest
        if (this.arrived.length === 0 && !this.stale) return
        this.tell()
        this.paint(!this.busy)
        if (this.chooser !== null && !this.busy) this.leaveStage()
    }

    /* ───────────── who draws ───────────── */

    /**
     * Chooses between the clock and the browser for what moves now. `sent`: a
     * timeline was just sent somewhere; else one the clock has stays with it.
     */
    private choose(sent: boolean): void {
        const { chooser, stage } = this
        if (chooser === null || (stage === null && !sent)) return
        if (!this.busy || !chooser.takes(this, sent)) return this.quit()
        if (stage !== null) return
        this.toStage()
    }

    /** What the clock has of a motion goes to the browser, which had no room for it when it started. */
    offer(): void {
        const { chooser } = this
        if (
            chooser === null ||
            this.stage !== null ||
            this.disposed ||
            !this.busy ||
            !chooser.takes(this, false, true)
        )
            return
        this.open()
        this.toStage()
        this.tick()
        this.draw()
        this.paint()
    }

    private toStage(): void {
        const { chooser, items } = this
        this.own ??= chooser!.stage(this)
        this.stage = this.own
        for (const item of items) item.changed = item.moving > 0 ? 1 : 0
        const last = chooser!.lend(this)
        // it goes on from the frame that drew it last
        if (this.ticking && this.drew && this.runs.some((run) => run.at > 0))
            this.origin ??= last
    }

    /** The browser, chosen for the last motion, has nothing of it any more. */
    private leaveStage(): void {
        this.stage = null
        this.chooser!.unlend(this)
    }

    /** The clock has back what the browser was given, as it is now. */
    private quit(): void {
        const { stage } = this
        if (stage === null) return
        for (const item of this.items) {
            if (item.lead !== null) continue
            stage.land(item)
            this.touch(item)
        }
        stage.rest()
        this.leaveStage()
        // what it has now is the browser's, as of now: no frame of the clock drew it yet
        this.drew = false
        this.tick()
    }

    /** The same at any time, and drawn at once. */
    reclaim(): void {
        if (this.chooser === null || this.stage === null) return
        this.open()
        this.quit()
        this.paint(false)
    }

    /** What is drawn, or by what, changed under a motion on its way. */
    private review(sent: boolean): void {
        const { chooser, stage } = this
        if (chooser === null || !this.busy) return
        this.choose(sent)
        this.tick()
        if (stage !== null && this.stage === null) this.paint(false)
    }

    /** Before lanes go other ways: every item has its own numbers, as they are now. */
    protected open(): void {
        this.wake()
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
            if (goesOn(run)) this.list(run)
            else this.leaves(run)
        }
        // most calls only add one, and there may be one an item
        if (
            this.stage !== null ||
            this.read !== undefined ||
            this.over * 2 > this.runs.length
        )
            this.prune()
        this.choose(run !== undefined)
        this.tick()
        this.draw()
        this.paint()
        this.heard?.()
    }

    /** Puts a timeline on the list; one that is over there leaves it first. */
    private list(run: Run): void {
        if (run.place === OVER) this.prune()
        if (run.place !== NONE) return
        run.place = LISTED
        if (this.runs === NO_RUNS) this.runs = [run]
        else this.runs.push(run)
    }

    /** One on the list may be over by now. */
    leaves(run: Run): void {
        if (run.place !== LISTED || goesOn(run)) return
        run.place = OVER
        this.over++
    }

    /** Takes those that are over off the list. */
    private prune(): void {
        const { runs } = this
        let kept = 0
        this.read = undefined
        for (const run of runs) {
            if (run.place === OVER) {
                run.place = NONE
                continue
            }
            runs[kept++] = run
            if (run.drive !== null) this.read = readInputs
        }
        while (runs.length > kept) runs.pop()
        this.over = 0
    }

    /** Lets another engine draw from the state things have now. */
    private draw(): void {
        const { stage } = this
        if (stage === null) return
        if (!this.busy) return stage.rest()
        if (this.stale) this.sort()
        stage.draw()
    }

    /** The clock runs it while it is busy, unless an engine draws it. */
    private tick(): void {
        if (this.resting !== null) this.calmed()
        const ticks = this.busy && this.stage === null
        if (ticks === this.ticking) return
        this.ticking = ticks
        if (ticks) this.clock.subscribe(this as Animatable)
        else this.clock.unsubscribe(this as Animatable)
    }

    /** The clock let go of it: what is sent somewhere next goes back on it. */
    dropped(): void {
        this.ticking = false
    }

    update(seconds: number): void {
        const { origin } = this
        this.origin = null
        this.shown = true
        this.drew = true
        this.advance(origin === null ? seconds : this.timed!.startDelta(origin))
        this.tick()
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
            if (run.place === OVER) continue
            const { drive } = run
            if (drive === null) run.at += seconds * run.pace
            else {
                drive.was = run.at
                run.at = drive.next
                drive.took = seconds
            }
        }
        const { wakes, sleepers, one } = this
        let still = false
        for (let i = 0; i < movers.length; i++) {
            const item = movers[i]!
            const sleeper = one ? this.sleeper : sleepers[i]!
            if (sleeper!.at < (one ? this.due : wakes[i]!) - EPSILON) continue
            const { block, lanes } = item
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
        for (let i = 0; i < runs.length; i++) {
            const run = runs[i]!
            if (run.place === OVER || goesOn(run)) continue
            if (!run.cut && run.state === 'PLAYING') {
                run.arrive()
                if (this.arrived === NO_RUNS) this.arrived = [run]
                else this.arrived.push(run)
            }
            this.leaves(run)
        }
        if (this.over > 0) this.prune()
    }

    /** A lane of an item settled, and so did those that copy it. */
    private land(item: Item, k: number): void {
        const lane = item.lanes[k]!
        const run = lane.run!
        turn(item, lane, false)
        run.left--
        const { twins } = item
        if (twins === null) return
        // its twins share one copy of their lanes (`List.pair`), but for one
        // written since, which has its own: each counts its own
        const shared = twins[0]!.lanes[k]!
        const moved = shared.moving
        for (let i = 0; i < twins.length; i++) {
            const twin = twins[i]!
            const own = twin.lanes[k]!
            if (own === shared) {
                if (moved) twin.moving--
            } else if (own.moving) {
                own.moving = false
                twin.moving--
            }
            run.left--
        }
        shared.moving = false
    }

    /** Lists the items a frame works out. */
    sort(): void {
        this.stale = false
        const { items } = this
        const all = items.every((item) => item.moving > 0 && item.lead === null)
        const movers = all
            ? items
            : items.filter((item) => item.moving > 0 && item.lead === null)
        this.movers = movers
        if (this.one) {
            if (movers.length > 0) this.due = this.rest(movers[0]!)
            return
        }
        if (this.wakes === NO_WAKES) {
            if (movers.length === 0) return
            this.wakes = []
            this.sleepers = []
        }
        const { wakes, sleepers } = this
        // they only grow: past the movers they hold nothing that is read
        for (let i = 0; i < movers.length; i++) {
            const until = this.rest(movers[i]!)
            if (i < wakes.length) {
                wakes[i] = until
                sleepers[i] = this.sleeper
            } else {
                wakes.push(until)
                sleepers.push(this.sleeper)
            }
        }
        // what ended is not kept for it
        sleepers.fill(null, movers.length)
    }

    /** Until when an item stands still, on the time of the timeline it leaves in `sleeper`. */
    private rest(item: Item): number {
        let run: Run | null = null
        let until = Number.POSITIVE_INFINITY
        for (const lane of item.lanes) {
            if (!lane.moving) continue
            run ??= lane.run
            until = lane.run === run ? Math.min(until, lane.waits()) : -until
            if (until < 0) break
        }
        this.sleeper = run
        return until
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
        if (tells && this.listeners.length > 0)
            this.notify()
            // a canvas drawn after frames sees what changed between them
        ;(this.clock as { changed?(): void }).changed?.()
    }

    private redo(item: Item): void {
        item.dirty = false
        // one that was touched before it moved like another is drawn with that one
        if (item.lead !== null) return this.touch(item.lead)
        if (this.stage !== null) {
            // what moves is the engine's to draw
            if (item.moving > 0) return
            this.stage.land(item)
        }
        this.show(item)
    }

    /** Draws an item, and those that move exactly like it. */
    show(item: Item): void {
        const { twins, painter: only } = item
        if (twins === null && only !== null && only.next === null) {
            const painter = only
            const { render } = painter
            // what the application gave may throw: everyone else goes on
            try {
                if (render === null)
                    painter.draw(painter.look ?? item.shape, item.block)
                else painter.sheet(render(item.drawable, painter.index))
            } catch (error) {
                report(error)
            }
            return
        }
        let first: Painter | null = null
        let drawn: Shape | null = null
        let render: Render | null = null
        let style: Given | null = null
        for (let i = -1; i < (twins?.length ?? 0); i++) {
            for (
                let painter = i < 0 ? only : twins![i]!.painter;
                painter !== null;
                painter = painter.next
            ) {
                // what the application gave may throw: everyone else goes on
                try {
                    if (painter.render === null) {
                        const shape = painter.look ?? item.shape
                        // one drawn another way is drawn by itself
                        if (first === null || shape !== drawn) {
                            painter.draw(shape, item.block)
                            if (first === null) {
                                first = painter
                                drawn = shape
                            }
                        } else painter.copy(shape, first)
                        continue
                    }
                    if (painter.render !== render || style === null) {
                        style = painter.render(item.drawable, painter.index)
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
        const frame = new Frame(this, this.busy ? 'PLAYING' : 'IDLE')
        this.telling = true
        for (const listener of this.listeners)
            try {
                listener(frame)
            } catch (error) {
                report(error)
            }
        this.telling = false
        frame.close()
    }

    /** What `onUpdate` tells, made only when a listener reads it. */
    frameValue(): unknown {
        return this.shape((item) => item.value)
    }

    onUpdate(listener: Listener): () => void {
        // a registration of its own: the same function may be given twice
        const own: Listener = (frame) => listener(frame)
        this.listeners = [...this.listeners, own]
        // it is told every frame
        this.reclaim()
        return () => {
            this.listeners = this.listeners.filter((one) => one !== own)
        }
    }

    /** Of one item, or of all of them in an array. */
    protected shape<T>(
        of: (item: Item) => T,
        index = this.one ? 0 : -1
    ): T | undefined | readonly T[] {
        const { items } = this
        if (index < 0) return Object.freeze(items.map(of))
        const item = items[index]
        return item && of(item)
    }

    get value(): unknown {
        return this.valueAt()
    }

    get velocity(): unknown {
        return this.velocityAt()
    }

    get target(): unknown {
        return this.targetAt()
    }

    valueAt(index?: number): unknown {
        this.sync()
        return this.shape((item) => item.value, index)
    }

    velocityAt(index?: number): unknown {
        this.wake()
        this.sync()
        return this.shape((item) => {
            // a speed is read by walking its lanes: those it shares are others' too
            if (item.lead === null) item.own()
            const { lanes } = item.lead ?? item
            return item.record((slot) => {
                const lane = lanes[slot]!
                const speed = speedOf(lane)
                // one that waits stands still, whatever it leaves with; one a
                // hand holds has the speed of the hand, which `to()` leaves with
                return lane.how === null && lane.run !== null && !lane.run.drive
                    ? 0
                    : speed
            }, true)
        }, index)
    }

    /* ───────────── reading without objects ───────────── */

    /** How one item's numbers sit in what `readInto` writes. */
    get layout(): Layout {
        const shape = this.items[0]?.shape ?? this.seed?.shape
        if (shape === undefined) {
            const initial = this.initial
            return layoutOf(
                itemOf(
                    (typeof initial === 'function'
                        ? (initial as (index: number) => Values)(0)
                        : initial) as Values
                ).shape
            )
        }
        return layoutOf(shape)
    }

    /** One number of one item, as it is now: nothing is made to read it. */
    readAt(index: number, name: string): number {
        const item = this.items[index]
        if (item === undefined) this.assertItem(index)
        const key = item!.shape.byName.get(name)
        if (key === undefined || !key.single)
            fail(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `get(${JSON.stringify(name)}): ${key === undefined ? 'there is no such key' : 'that key is not one number; readInto writes it'}.`
                    : ''
            )
        this.sync()
        const from = item!.lead ?? item!
        return from.block[key.first]!
    }

    /**
     * Every number of every item, item after item, each as `layout` says, at
     * `offset` of `out`: colors in sRGB 0..1. `'velocity'`: their speeds a
     * second (a color's in OKLab). Returns the offset after the last number.
     */
    readInto(
        out: NumberBuffer,
        offset = 0,
        what: 'value' | 'velocity' = 'value'
    ): number {
        const { items } = this
        const count = items.length
        if (count === 0) return offset
        const shape = items[0]!.shape
        const stride = shape.count
        assertRoom(out, offset, count * stride)
        const speeds = what === 'velocity'
        if (!speeds && what !== 'value')
            fail(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `readInto(out, offset, what): what is 'value' or 'velocity', received ${String(what)}.`
                    : ''
            )
        if (speeds) this.wake()
        this.sync()
        const colors = speeds ? NO_COLORS : colorsOf(shape)
        let at = offset
        for (let i = 0; i < count; i++) {
            const item = items[i]!
            if (item.shape !== shape)
                fail(
                    'ANI_INVALID_OPTIONS',
                    __ANI_DEV__
                        ? `readInto: item ${i} has other keys than item 0; read it with valueAt.`
                        : ''
                )
            const from = item.lead ?? item
            if (speeds) {
                // a speed is read by walking its lanes: those it shares are others' too
                from.own()
                const { lanes } = from
                for (let slot = 0; slot < stride; slot++) {
                    const lane = lanes[slot]!
                    out[at + slot] =
                        lane.how === null &&
                        lane.run !== null &&
                        !lane.run.drive
                            ? 0
                            : speedOf(lane)
                }
            } else {
                const { block } = from
                for (let slot = 0; slot < stride; slot++)
                    out[at + slot] = block[slot]!
                if (colors.length > 0) colorsToSrgb(colors, block, out, at)
            }
            at += stride
        }
        return at
    }

    targetAt(index?: number): unknown {
        this.wake()
        return this.shape(
            (item) => item.record((slot) => item.lanes[slot]!.last()),
            index
        )
    }

    bindAt(
        index: number,
        target: Target,
        render: Render | AniStyle | null = null
    ): () => void {
        if (this.disposed) {
            if (__ANI_DEV__) warnDisposed(this)
            return () => undefined
        }
        const painter = isStyle(render)
            ? this.hang(index, target, null, render)
            : this.hang(index, target, render)
        return () => this.unbind(painter)
    }

    /** `bindAt` for one that calls `unbind` itself, while it is not disposed. */
    hang(
        index: number,
        target: Target,
        render: Render | null,
        look: AniStyle | null = null
    ): Painter {
        const item = this.items[index]
        const unstyled =
            render === null && look === null ? item?.shape.unstyled : undefined
        if (unstyled !== undefined) throw unstyledError(unstyled.name)
        if (
            this.stage !== null &&
            this.chooser === null &&
            !('animate' in target)
        )
            fail(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? '`ani.browser` draws on elements: this one has no `animate`.'
                    : ''
            )
        const painter = new Painter(target, index, render)
        this.attach(painter, look)
        return painter
    }

    /** An element shows its item from now on; `asked`: the `ani.style` it was bound with. */
    protected attach(painter: Painter, asked: AniStyle | null): void {
        this.sync()
        const item = this.items[painter.index]!
        painter.asked = asked
        if (asked !== null) painter.look = styled(item.shape, asked)
        item.adopt(painter)
        this.show(item.lead ?? item)
        // one that came while it moves; a list finds out when it is sent somewhere next
        if (this.stage !== null || this.one) this.review(this.stage === null)
        if (this.stage !== null) {
            item.changed = 1
            this.draw()
        }
    }

    unbind(painter: Painter): void {
        const item = this.items[painter.index]
        if (item === undefined || !item.holds(painter)) return
        // it keeps what it shows now
        if (this.stage !== null) {
            this.sync()
            this.show(item.lead ?? item)
            this.stage?.land(item.lead ?? item)
            item.changed = 1
        }
        item.drop(painter)
        // nobody may see it any more
        this.review(false)
        this.draw()
        painter.release()
    }

    /** Its elements show what it last drew, whatever was written there since. */
    again(): void {
        for (const { painter: first, shape } of this.items)
            for (let painter = first; painter !== null; painter = painter.next)
                painter.again(painter.look ?? shape)
    }

    /** Draws everything once more. No value changed, so nobody is told. */
    redraw(): void {
        if (this.disposed) return
        this.sync()
        for (const item of this.items) {
            // one that was just sent somewhere is on its way all the same
            item.changed ||= 2
            const from = item.lead ?? item
            const { snapshot } = from
            this.touch(from)
            // no value changed: whoever compares them by identity finds the same
            from.snapshot = snapshot
        }
        // it may be drawn by a function now
        this.review(false)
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
        if (this.chooser !== null && stage !== null) this.leaveStage()
        this.tell()
        this.disposed = true
        for (const run of this.runs) run.end('disposed')
        if (this.awaited !== null)
            for (const run of [...this.awaited]) run.end('disposed')
        this.runs = NO_RUNS
        this.over = 0
        this.chases = null
        this.held = null
        this.tick()
        const { items } = this
        for (let i = 0; i < items.length; i++) {
            const item = items[i]!
            const { lanes } = item
            for (let j = 0; j < lanes.length; j++) {
                const lane = lanes[j]!
                const { run } = lane
                if (run !== null) run.cut = true
                if (lane.moving) lane.moving = false
            }
            item.moving = 0
            if (__ANI_DEV__)
                for (let one = item.painter; one !== null; one = one.next)
                    one.release()
            item.painter = null
        }
        this.movers = NO_ITEMS
        this.touched = null
        this.listeners = NO_LISTENERS
    }
}

const warnDisposed = (core: Core): void =>
    devWarn(
        'ANI_DEV_DISPOSED_USE',
        'a value was used after dispose(): nothing moves.',
        devKey(core, 'disposed')
    )

/** The way a value moves by default, as an option gives it. */
export const wayOf = (transition: unknown): How =>
    (transition as How | undefined) ?? DEFAULT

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

/** A lane moves, or no longer does. */
function turn(item: Item, lane: Lane, moves: boolean): void {
    if (moves === lane.moving) return
    lane.moving = moves
    item.moving += moves ? 1 : -1
}

/** Whether a timeline has one of its lanes. */
function holds(item: Item, run: Run): boolean {
    const { lanes } = item
    for (let k = 0; k < lanes.length; k++)
        if (lanes[k]!.run === run) return true
    return false
}

/**
 * An item that shared its lanes with `copy` is written as `copy` was, which
 * took a copy of them (`Item.own`): it takes that copy, as it is now, and
 * the two share it.
 */
function join(item: Item, copy: Item): void {
    item.lanes = copy.lanes
    item.block = copy.block
    item.moving = copy.moving
    copy.shared = true
}

/**
 * Whether the `n` entries of an item from `b` on start its lanes as those
 * from `a` on start another's alike: the same keys, goals, ways, waits and
 * speeds. A plan is the very one; a step after a wait is a plan made for it
 * (`stepPlan`), so it is never alike.
 */
function startsAlike(aims: Aims, a: number, b: number, n: number): boolean {
    const { keys, goals, hows, waits, speeds } = aims
    for (let i = 0; i < n; i++) {
        const p = a + i
        const q = b + i
        const how = hows[p]
        if (
            keys[p] !== keys[q] ||
            how !== hows[q] ||
            waits[p] !== waits[q] ||
            !sameGoal(speeds[p], speeds[q])
        )
            return false
        if (how === null ? goals[p] !== goals[q] : waits[p] !== 0) return false
        if (!sameGoal(goals[p], goals[q])) return false
    }
    return true
}

/** Whether two goals (or speeds) are the same numbers. */
function sameGoal(a: unknown, b: unknown): boolean {
    if (a === b) return true
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length)
        return false
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
    return true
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
        else
            lane.go(
                to,
                how,
                x,
                how.spring === null ? 0 : (given ?? speedOf(now)) / pace
            )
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

const isTime = (value: unknown): boolean =>
    (value as number) > 0 && (value as number) < Number.POSITIVE_INFINITY

function assertOptions(
    { tolerance }: CoreOptions,
    policy: ReducedMotion
): void {
    if (typeof policy === 'object' && !isTime(policy.maxDuration))
        fail(
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? '`reducedMotion: { maxDuration }` is seconds above 0.'
                : ''
        )
    if (tolerance === undefined) return
    for (const value of Object.values(tolerance as object))
        for (const n of isFields(value) ? Object.values(value) : [value])
            if (!isTime(n))
                fail(
                    'ANI_INVALID_OPTIONS',
                    __ANI_DEV__ ? '`tolerance` is numbers above 0.' : '',
                    RangeError
                )
}
