import { AniError } from '../error/ani_error'
import { numericError } from '../error/numeric'
import { getterOf, guardEpoch, OBJECT_PROTOTYPE } from '../utils/array'

declare const __ANI_DEV__: boolean

import {
    cancelFrame as cancelSourceFrame,
    type FrameSource,
    frameNow,
    isFrameStale,
    requestFrame as requestSourceFrame,
    resolveFrameSource,
} from './frame_source'
import {
    assertCreateClockOptions,
    resolveReducedMotion,
    resolveVisibility,
} from './options'
import { TimeBase } from './time_base'
import type {
    Animatable,
    AnimationClockInterface,
    Clock,
    ClockTimingOptions,
    CreateClockOptions,
    ReducedMotionSource,
    TimedClock,
} from './types'
import { VisibilityWatch } from './visibility_watch'

export type {
    Animatable,
    AnimationClockInterface,
    Clock,
    ClockTimingOptions,
    CreateClockOptions,
    ReducedMotionSource,
    TimedClock,
    VisibilitySource,
} from './types'

/** Whether `clock` measures time (see {@link TimedClock}). */
export function isTimedClock(
    clock: AnimationClockInterface
): clock is TimedClock {
    const timed = clock as Partial<TimedClock>
    return (
        typeof timed.now === 'function' &&
        typeof timed.startDelta === 'function'
    )
}

/**
 * Consecutive failing ticks after which a subscriber is unsubscribed.
 */
const QUARANTINE_AFTER = 3
// Marks "did not throw this tick" in the per-tick failure slots.
const NO_ERROR = /*@__PURE__*/ Symbol('no-error')
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

function rethrowAsync(error: unknown): void {
    if (typeof queueMicrotask === 'function') {
        queueMicrotask(() => {
            throw error
        })
    } else {
        setTimeout(() => {
            throw error
        }, 0)
    }
}

/**
 * Single-loop animation clock.
 *
 * Invariants:
 * - at most one pending frame request at any time;
 * - every tick runs three phases over all subscribers: read (one-shot
 *   `read(fn)` callbacks, then `read()`), update, commit;
 * - a subscriber added during a tick first updates on the next tick;
 * - a subscriber that updated in a tick commits in it, even if it
 *   unsubscribed meanwhile; one unsubscribed before its update does not;
 * - a throwing subscriber never affects other subscribers or the next frame;
 * - subscribing always (re)starts the loop when no live frame is pending;
 * - without a frame source (SSR, plain workers) subscribing is a no-op.
 */
/*
 * Quiet turns: a clock's update phase calls its subscribers one after
 * another, and between two of them runs only its own loop. When a subscriber
 * ends its update having run no user code since its last window opened
 * (`endQuiet`), and the next one starts its update before any user code
 * (`takeQuiet`), the next one's windows continue that epoch
 * (utils/array: guard windows): the subscribers of one frame that share a
 * spring, a tolerance and the prototypes ask the guards once. Only the
 * update loop below passes the turn, to the subscriber it is about to call
 * and only when the subscriber it called before ended quiet; a turn names
 * its subscriber and is taken once. The loop sets these two itself rather
 * than through calls, which would spend the inlining budget its
 * `subscriber.update(delta)` call needs to pass `delta` unboxed.
 */
let quietTurn: unknown = null
let quietEnd: unknown = null

/** Whether the turn names `subscriber`; taken once. */
export function takeQuiet(subscriber: unknown): boolean {
    const quiet = quietTurn === subscriber
    quietTurn = null
    return quiet
}

/** Says that `subscriber` ends its update having run no user code since its last window opened. */
export function endQuiet(subscriber: unknown): void {
    quietEnd = subscriber
}

/** Clocks whose options are their own `{}` (made without options). */
const OWN_OPTIONS = /*@__PURE__*/ new WeakSet<object>()

class AnimationClock implements Clock {
    readonly #subscribers: Set<Animatable> = new Set()
    // Reused per-tick snapshot, avoids a per-frame allocation.
    readonly #snapshot: (Animatable | undefined)[] = []
    // Parallel to `snapshot`: whether the subscriber's update ran this tick.
    readonly #updated: boolean[] = []
    // One-shot read callbacks: two reusable arrays swapped every tick.
    #readQueue: ((() => void) | undefined)[] = []
    #readCount = 0
    #readRunning: ((() => void) | undefined)[] = []
    #readRunningCount = 0
    // Subscribe time of animatables that joined while the loop was already
    // running; their first update only advances by the time since joining.
    readonly #joinedAt: Map<Animatable, number> = new Map()
    // Parallel to `snapshot`: the last error thrown this tick, or NO_ERROR.
    readonly #failures: unknown[] = []
    // Consecutive failing ticks per subscriber; touched only on errors.
    readonly #strikes: Map<Animatable, number> = new Map()
    // Monotonic counts of removed subscribers and of failure records. A tick
    // compares them with their value at its snapshot: unchanged, every
    // snapshot subscriber is still subscribed and no slot holds an error.
    // Never reset, so a re-entrant tick only ever makes them differ.
    #removals = 0
    #failureCount = 0

    #isPaused = false
    readonly #time: TimeBase
    readonly #options: CreateClockOptions
    readonly #visibility: VisibilityWatch
    readonly #reducedMotionOption: 'system' | boolean | ReducedMotionSource
    // Created once, on the first read of the 'system' preference.
    #systemQuery: ReducedMotionSource | null = null

    #armed = false
    #ticking = false
    #frameId: number | null = null
    // Distinguishes the live request from cancelled / dropped ones: bumped
    // whenever a pending request is invalidated.
    #generation = 0
    // The frame callback of `#callbackGeneration` (see `#frameCallback`).
    #callback: (timestamp: number) => void = () => undefined
    #callbackGeneration = -1
    #armedSource: FrameSource | null = null
    #armedAt = 0

    public constructor(options?: CreateClockOptions) {
        // options the clock made itself are a `{}` no other code can reach
        if (options === undefined) OWN_OPTIONS.add(this)
        this.#options = options ?? {}
        const visibility = resolveVisibility(this.#options.visibility)
        this.#visibility = new VisibilityWatch(visibility, (error) =>
            this.#report(error)
        )
        this.#reducedMotionOption = resolveReducedMotion(
            this.#options.reducedMotion
        )
        this.#time = new TimeBase(() => this.now())
        if (this.#options.timeScale !== undefined) {
            this.#time.scale = this.#options.timeScale
        }
        const timing: ClockTimingOptions = {}
        if (this.#options.lagThreshold !== undefined) {
            timing.lagThreshold = this.#options.lagThreshold
        }
        if (this.#options.maxDeltaTime !== undefined) {
            timing.maxDeltaTime = this.#options.maxDeltaTime
        }
        this.configure(timing)
    }

    /**
     * Reconfigure frame timing (`lagThreshold` / `maxDeltaTime`). Atomic:
     * every field is validated first, and an invalid one throws and changes
     * nothing.
     */
    public configure(timing: ClockTimingOptions): void {
        this.#time.configure(timing)
    }

    /**
     * Number of animatables currently driven by this clock.
     */
    public get size(): number {
        return this.#subscribers.size
    }

    public get reducedMotion(): boolean {
        const option = this.#reducedMotionOption
        if (typeof option === 'boolean') return option
        if (option !== 'system') return option.matches
        if (this.#systemQuery === null) {
            const matchMedia = (
                globalThis as {
                    matchMedia?: (query: string) => ReducedMotionSource | null
                }
            ).matchMedia
            if (typeof matchMedia !== 'function') return false
            this.#systemQuery = matchMedia.call(
                globalThis,
                REDUCED_MOTION_QUERY
            )
        }
        return this.#systemQuery?.matches === true
    }

    public get timeScale(): number {
        return this.#time.scale
    }

    public set timeScale(value: number) {
        this.#time.scale = value
    }

    public get paused(): boolean {
        return this.#isPaused
    }

    public get onDocumentTimeline(): boolean {
        return (
            this.#options.requestFrame === undefined &&
            this.#options.now === undefined &&
            this.#time.scale === 1 &&
            this.#time.maxDeltaTime === Infinity &&
            !this.#isPaused
        )
    }

    public pause(): void {
        if (this.#isPaused) return
        this.#isPaused = true
        // A running tick holds no pending frame and skips re-arming itself.
        if (this.#ticking) return
        this.#cancelPending()
        this.#armed = false
        this.#visibility.detach()
    }

    public resume(): void {
        if (!this.#isPaused) return
        this.#isPaused = false
        // The restarted time base covers the paused gap from here on.
        this.#joinedAt.clear()
        if (this.#ticking) return
        if (this.#subscribers.size === 0 && this.#readCount === 0) return
        const source = resolveFrameSource(
            this.#options.requestFrame,
            this.#options.cancelFrame,
            this.#armedSource
        )
        if (source) this.#arm(source, true)
    }

    public subscribe(animatable: Animatable): void {
        const source = resolveFrameSource(
            this.#options.requestFrame,
            this.#options.cancelFrame,
            this.#armedSource
        )
        // No frame source (SSR / worker without rAF): never retain.
        if (!source) return

        const joining = !this.#subscribers.has(animatable)
        this.#subscribers.add(animatable)
        // Joining an idle clock needs no entry: the loop starts "now", so the
        // first frame delta already begins at the subscribe time.
        if (joining && (this.#armed || this.#ticking)) {
            this.#joinedAt.set(animatable, this.now())
        }

        this.#ensureArmed(source)
    }

    /**
     * Queues `fn` for the read phase of the next frame, before any
     * subscriber's `read` / `update`. Runs once and does not keep the loop
     * alive afterwards. Without a frame source it is a silent no-op.
     */
    public get inFrame(): boolean {
        return this.#ticking
    }

    public read(fn: () => void): void {
        const source = resolveFrameSource(
            this.#options.requestFrame,
            this.#options.cancelFrame,
            this.#armedSource
        )
        if (!source) return
        this.#readQueue[this.#readCount++] = fn
        this.#ensureArmed(source)
    }

    #ensureArmed(source: FrameSource): void {
        // A running tick re-arms itself once it finishes.
        if (this.#ticking || this.#isPaused) return

        if (!this.#armed) {
            this.#arm(source, true)
        } else if (
            isFrameStale(
                this.#armedSource,
                source,
                this.#armedAt,
                this.#options.now
            )
        ) {
            // The environment may have dropped the pending request
            // (e.g. fake rAF reinstalled): never trust the old handle.
            this.#cancelPending()
            this.#arm(source, false)
        }
    }

    public unsubscribe(animatable: Animatable): void {
        if (this.#subscribers.delete(animatable)) this.#removals++
        this.#joinedAt.delete(animatable)
        this.#strikes.delete(animatable)
        // During a tick the loop decides after all updates ran, so that an
        // unsubscribe + subscribe pair never spawns a second loop.
        if (
            this.#subscribers.size === 0 &&
            this.#readCount === 0 &&
            !this.#ticking
        ) {
            this.#cancelPending()
            this.#armed = false
            this.#visibility.detach()
        }
    }

    /**
     * Stops the frame loop and drops every subscriber and queued read.
     */
    public dispose(): void {
        this.#subscribers.clear()
        this.#removals++
        this.#joinedAt.clear()
        this.#strikes.clear()
        this.#isPaused = false
        for (let i = 0; i < this.#readCount; i++) this.#readQueue[i] = undefined
        for (let i = 0; i < this.#readRunningCount; i++) {
            this.#readRunning[i] = undefined
        }
        this.#readCount = 0
        this.#cancelPending()
        this.#armed = false
        this.#visibility.detach()
    }

    /**
     * @private Internal: `dispose()` plus the defaults (timing options,
     * `timeScale` 1, not paused), for `resetDefaultClock`.
     */
    restoreDefaults(): void {
        this.dispose()
        this.#time.restoreDefaults()
    }

    public now(): number {
        return frameNow(this.#options.now)
    }

    public startDelta(origin: number): number {
        if (!Number.isFinite(origin)) {
            throw numericError(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `[Clock] startDelta(origin) takes a finite time in the clock's now() domain, received ${String(origin)}.`
                    : '',
                origin
            )
        }
        return this.#time.startDelta(origin, this.#ticking)
    }

    #arm(source: FrameSource, restartTime: boolean): void {
        const callback = this.#frameCallback()
        try {
            if (restartTime) this.#time.restart(this.now())
            this.#visibility.attach()
            this.#frameId = requestSourceFrame(source, callback)
            this.#armed = true
            this.#armedSource = source
            this.#armedAt = this.now()
        } catch (error) {
            // Frame source is broken: stay idle, a later subscribe retries.
            this.#armed = false
            this.#frameId = null
            this.#visibility.detach()
            this.#report(error)
        }
    }

    /**
     * The callback of the next request, bound to the live generation. A
     * request consumed by its tick leaves the generation as it was, so the
     * steady loop re-arms with the same callback and allocates nothing per
     * frame; only an invalidation (`#cancelPending`) makes a new one, which
     * a request issued before it can no longer pass for.
     */
    #frameCallback(): (timestamp: number) => void {
        const generation = this.#generation
        if (this.#callbackGeneration !== generation) {
            this.#callbackGeneration = generation
            this.#callback = (timestamp: number) =>
                this.tick(generation, timestamp)
        }
        return this.#callback
    }

    #cancelPending(): void {
        // Invalidate the callback even if the environment cannot cancel it.
        this.#generation++
        const source = this.#armedSource
        const id = this.#frameId
        this.#frameId = null
        if (id === null || !source?.cancel) return
        try {
            cancelSourceFrame(source, id)
        } catch (error) {
            this.#report(error)
        }
    }

    #report(error: unknown): void {
        try {
            if (this.#options.onError) this.#options.onError(error)
            else rethrowAsync(error)
        } catch (reportError) {
            rethrowAsync(reportError)
        }
    }

    // Counts consecutive failing ticks; the third one quarantines the subscriber.
    #settleStrikes(count: number): void {
        const snapshot = this.#snapshot
        const failures = this.#failures
        const strikes = this.#strikes
        for (let i = 0; i < count; i++) {
            const subscriber = snapshot[i]!
            // unsubscribed meanwhile: its count is already gone
            if (!this.#subscribers.has(subscriber)) continue
            const error = failures[i]
            if (error === NO_ERROR) {
                if (strikes.size > 0) strikes.delete(subscriber)
                continue
            }
            const failed = (strikes.get(subscriber) ?? 0) + 1
            if (failed < QUARANTINE_AFTER) {
                strikes.set(subscriber, failed)
                continue
            }
            this.unsubscribe(subscriber)
            this.#report(
                new AniError(
                    'ANI_SUBSCRIBER_QUARANTINED',
                    __ANI_DEV__
                        ? `A subscriber threw in ${QUARANTINE_AFTER} consecutive ticks and was unsubscribed.`
                        : '',
                    { cause: error }
                )
            )
        }
    }

    private tick(generation: number, timestamp: number): void {
        if (generation !== this.#generation || !this.#armed) return

        this.#frameId = null
        this.#ticking = true

        const suspended = this.#visibility.takeSuspended()
        const dt = this.#time.beginFrame(timestamp, suspended)

        const snapshot = this.#snapshot
        const updated = this.#updated
        const failures = this.#failures
        let count = 0
        for (const subscriber of this.#subscribers) {
            snapshot[count] = subscriber
            failures[count] = NO_ERROR
            updated[count++] = false
        }

        const removals = this.#removals
        const failureCount = this.#failureCount

        // Reads queued from now on belong to the next tick.
        const reads = this.#readQueue
        const readCount = this.#readCount
        this.#readQueue = this.#readRunning
        this.#readRunning = reads
        this.#readCount = 0
        this.#readRunningCount = readCount

        try {
            for (let i = 0; i < readCount; i++) {
                const fn = reads[i]
                if (!fn) continue
                try {
                    fn()
                } catch (error) {
                    this.#report(error)
                }
            }

            for (let i = 0; i < count; i++) {
                const subscriber = snapshot[i]!
                if (!subscriber.read) continue
                try {
                    subscriber.read()
                } catch (error) {
                    failures[i] = error
                    this.#failureCount++
                    this.#report(error)
                }
            }

            let carry = false
            for (let i = 0; i < count; i++) {
                const subscriber = snapshot[i]!
                // unsubscribed by an earlier subscriber in this very tick (a
                // slot a re-entrant tick cleared reads undefined)
                if (
                    (this.#removals !== removals || subscriber === undefined) &&
                    !this.#subscribers.has(subscriber)
                ) {
                    continue
                }
                let delta = dt
                if (this.#joinedAt.size > 0) {
                    const joined = this.#joinedAt.get(subscriber)
                    if (joined !== undefined) {
                        this.#joinedAt.delete(subscriber)
                        delta = this.#time.joinDelta(
                            timestamp,
                            joined,
                            suspended
                        )
                    }
                }
                updated[i] = true
                // the turn passes on only from a subscriber that ended quiet,
                // through this loop's own code (quiet turns, above)
                quietTurn = carry ? subscriber : null
                quietEnd = null
                try {
                    subscriber.update(delta)
                    carry = quietEnd === subscriber
                    quietEnd = null
                } catch (error) {
                    carry = false
                    failures[i] = error
                    this.#failureCount++
                    this.#report(error)
                }
            }
            quietTurn = null
            quietEnd = null

            for (let i = 0; i < count; i++) {
                if (!updated[i]) continue
                const subscriber = snapshot[i]!
                if (!subscriber.commit) continue
                try {
                    subscriber.commit()
                } catch (error) {
                    failures[i] = error
                    this.#failureCount++
                    this.#report(error)
                }
            }

            // nothing failed and nobody holds a strike: nothing to settle
            if (this.#failureCount !== failureCount || this.#strikes.size > 0) {
                this.#settleStrikes(count)
            }
        } finally {
            // Clear the slots (no retention) but keep the capacity:
            // `length = 0` drops the backing store, re-allocated every frame.
            for (let i = 0; i < count; i++) {
                snapshot[i] = undefined
                failures[i] = NO_ERROR
                updated[i] = false
            }
            for (let i = 0; i < readCount; i++) reads[i] = undefined
            this.#readRunningCount = 0
            this.#ticking = false
            this.#armed = false

            if (
                !this.#isPaused &&
                (this.#subscribers.size > 0 || this.#readCount > 0)
            ) {
                const source = resolveFrameSource(
                    this.#options.requestFrame,
                    this.#options.cancelFrame,
                    this.#armedSource
                )
                if (source) this.#arm(source, false)
            }
            // Anything but a live loop holds no visibility listener.
            if (!this.#armed) this.#visibility.detach()
        }
    }
}

/**
 * Creates an independent (non-singleton) animation clock with its own frame
 * loop. Pass it to `rafTimeline` / `createStates` to isolate engines, drive
 * animations manually in tests (custom `requestFrame`) or use pure
 * wall-clock semantics (`lagThreshold: Infinity`).
 */
export function createClock(options?: CreateClockOptions): Clock {
    if (options !== undefined) assertCreateClockOptions(options)
    return new AnimationClock(options)
}

/**
 * The process-wide shared clock, used by `rafTimeline` and `createStates`
 * when no clock is given. Creating it touches neither the DOM nor
 * `requestAnimationFrame`; the frame source resolves when the loop starts.
 * So the construction is pure, and a bundle that never reaches the shared
 * clock drops it (C-1.4).
 */
export const defaultClock: Clock = /*@__PURE__*/ new AnimationClock()
const sharedClock = defaultClock as AnimationClock

/**
 * Disposes {@link defaultClock} (stops its frame loop and drops its
 * subscribers) and restores its defaults: timing options, `timeScale` 1, not
 * paused. The instance stays the same, so references remain valid. Intended
 * for test isolation and hot-reload teardown.
 */
export function resetDefaultClock(): void {
    sharedClock.restoreDefaults()
}

const hasOwn = Object.hasOwn
const prototypeOf = Object.getPrototypeOf
const ORIGINAL_NOW = /*@__PURE__*/ ownNow()

function ownNow(): unknown {
    return AnimationClock.prototype.now
}

/*
 * The platform's time source as it was when this module loaded, the time a
 * clock without `now` reads (`frameNow`): `globalThis.performance`, an own
 * property of the global (an accessor in a browser, whose getter is the
 * host's), and the `now` its prototype holds. As with every built-in the
 * engine captured at load, what stood then is the platform.
 */
interface PlatformNow {
    readonly getter: unknown
    readonly performance: object
    readonly proto: object
    readonly now: unknown
}
const PLATFORM_NOW = /*@__PURE__*/ platformNow()

function platformNow(): PlatformNow | null {
    const g = globalThis as Record<string, unknown>
    if (!hasOwn(g, 'performance')) return null
    const getter = getterOf(g, 'performance')
    const performance = g.performance
    if (typeof performance !== 'object' || performance === null) return null
    const proto = prototypeOf(performance) as object | null
    if (proto === null || hasOwn(performance, 'now')) return null
    if (!hasOwn(proto, 'now') || getterOf(proto, 'now') !== undefined)
        return null
    return {
        getter,
        performance,
        proto,
        now: (proto as Record<string, unknown>).now,
    }
}

function holds(o: object, key: string, value: unknown): boolean {
    return (
        hasOwn(o, key) &&
        getterOf(o, key) === undefined &&
        (o as Record<string, unknown>)[key] === value
    )
}

// `quietNow`'s answer kept for one guard window
let nowEpoch = -1
let nowClock: unknown = null
let nowKept = false

/**
 * Whether `clock.now()` runs no user code: a clock made without options
 * (its `{}` unreachable, and `Object.prototype` without `now`), whose `now`
 * is this module's, reading the platform's time source as it was at load
 * (looked at without running a getter but the host's). Kept for a window.
 */
export function quietNow(clock: unknown): boolean {
    const epoch = guardEpoch()
    if (epoch !== -1 && epoch === nowEpoch && clock === nowClock) return nowKept
    const quiet = readsPlatformNow(clock)
    if (epoch !== -1) {
        nowEpoch = epoch
        nowClock = clock
        nowKept = quiet
    }
    return quiet
}

function readsPlatformNow(clock: unknown): boolean {
    const p = PLATFORM_NOW
    if (p === null || typeof clock !== 'object' || clock === null) return false
    if (!OWN_OPTIONS.has(clock)) return false
    const proto = AnimationClock.prototype
    if (
        prototypeOf(clock) !== proto ||
        hasOwn(clock, 'now') ||
        !holds(proto, 'now', ORIGINAL_NOW) ||
        hasOwn(OBJECT_PROTOTYPE, 'now')
    )
        return false
    const g = globalThis as Record<string, unknown>
    if (!hasOwn(g, 'performance')) return false
    const getter = getterOf(g, 'performance')
    if (getter !== p.getter) return false
    // a data property is read without running code; the host's getter
    // returns the platform's object
    if (getter === undefined && g.performance !== p.performance) return false
    return (
        !hasOwn(p.performance, 'now') &&
        prototypeOf(p.performance) === p.proto &&
        holds(p.proto, 'now', p.now)
    )
}
