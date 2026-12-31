import { createAniError } from '../error/ani_error'
import { numericError } from '../error/numeric'
import { rethrow } from '../error/rethrow'

declare const __ANI_DEV__: boolean

import {
    cancelFrame as cancelSourceFrame,
    type FrameSource,
    frameNow,
    isFrameStale,
    requestFrame as requestSourceFrame,
    resolveFrameSource,
} from './frame_source'
import { TimeBase } from './time_base'
import type {
    Animatable,
    AnimationClockInterface,
    Clock,
    ClockTimingOptions,
    CreateClockOptions,
    Guest,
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
    Guest,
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
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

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
class AnimationClock implements Clock {
    readonly #subscribers: Set<Animatable> = new Set()
    // Reused per-tick snapshot, avoids a per-frame allocation.
    readonly #snapshot: (Animatable | undefined)[] = []
    // One-shot read callbacks: two reusable arrays swapped every tick.
    #readQueue: ((() => void) | undefined)[] = []
    #readCount = 0
    #readRunning: ((() => void) | undefined)[] = []
    // Subscribe time of animatables that joined while the loop was already
    // running; their first update only advances by the time since joining.
    readonly #joinedAt: Map<Animatable, number> = new Map()
    // The last error each subscriber threw this tick.
    readonly #failures: Map<Animatable, unknown> = new Map()
    // Consecutive failing ticks per subscriber; touched only on errors.
    readonly #strikes: Map<Animatable, number> = new Map()
    // Removed subscribers so far. A tick compares it with its value at its
    // snapshot: unchanged, every snapshot subscriber is still subscribed.
    // Never reset, so a re-entrant tick only ever makes it differ.
    #removals = 0

    // Who draws by the document's time in place of this clock's.
    #guests: Set<Guest> | null = null
    #isPaused = false
    readonly #time: TimeBase
    readonly #options: CreateClockOptions
    readonly #visibility: VisibilityWatch
    // Created once, on the first read of the 'system' preference.
    #systemQuery: ReducedMotionSource | null = null

    #armed = false
    #ticking = false
    #frameId: number | null = null
    // Distinguishes the live request from cancelled / dropped ones: bumped
    // whenever a pending request is invalidated.
    #generation = 0
    // The frame callback of the live generation (see `#frameCallback`).
    #callback: ((timestamp: number) => void) | null = null
    #armedSource: FrameSource | null = null
    #armedAt = 0

    public constructor(options: CreateClockOptions = {}) {
        this.#options = options
        this.#visibility = new VisibilityWatch(
            options.visibility ?? true,
            (error) => this.#report(error)
        )
        this.#time = new TimeBase(() => this.now())
        if (options.timeScale !== undefined) {
            this.#time.scale = options.timeScale
        }
        this.configure(options)
    }

    /**
     * Reconfigure frame timing (`lagThreshold` / `maxDeltaTime`). Atomic:
     * every field is validated first, and an invalid one throws and changes
     * nothing.
     */
    public configure(timing: ClockTimingOptions): void {
        this.#time.configure(timing)
        this.#reclaim()
    }

    /**
     * Number of animatables currently driven by this clock.
     */
    public get size(): number {
        return this.#subscribers.size
    }

    public get reducedMotion(): boolean {
        const option = this.#options.reducedMotion ?? 'system'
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
        this.#reclaim()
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
        this.#reclaim()
        // A running tick holds no pending frame and skips re-arming itself.
        if (this.#ticking) return
        this.#cancelPending()
        this.#armed = false
        this.#visibility.detach()
    }

    /** @private Internal: `guest` draws by the document's time, until it is told that this clock's is another. */
    lend(guest: Guest): void {
        this.#guests ??= new Set()
        this.#guests.add(guest)
    }

    unlend(guest: Guest): void {
        this.#guests?.delete(guest)
    }

    /** @private Internal: the timestamp of the last frame. */
    get lastFrame(): number {
        return this.#time.frame
    }

    #reclaim(always = false): void {
        const guests = this.#guests
        if (guests === null || guests.size === 0) return
        if (!always && this.onDocumentTimeline) return
        for (const guest of [...guests]) this.#run(() => guest.reclaim())
    }

    public resume(): void {
        if (!this.#isPaused) return
        this.#isPaused = false
        // The restarted time base covers the paused gap from here on.
        this.#joinedAt.clear()
        if (this.#ticking) return
        if (this.#subscribers.size === 0 && this.#readCount === 0) return
        const source = this.#source()
        if (source) this.#arm(source, true)
    }

    public subscribe(animatable: Animatable): void {
        const source = this.#source()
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
        const source = this.#source()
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
        // it lets go of them too, where they are now
        this.#reclaim(true)
        const dropped = [...this.#subscribers]
        this.#subscribers.clear()
        this.#removals++
        this.#joinedAt.clear()
        this.#strikes.clear()
        this.#isPaused = false
        // in place: a tick that disposes the clock is running through one
        this.#readQueue.fill(undefined)
        this.#readRunning.fill(undefined)
        this.#readCount = 0
        this.#cancelPending()
        this.#armed = false
        this.#visibility.detach()
        for (const subscriber of dropped) this.#drop(subscriber)
    }

    /** Tells one that the clock let go of it. */
    #drop(subscriber: Animatable): void {
        this.#run(() => subscriber.dropped?.())
    }

    /** Runs `fn`, and reports what it throws. */
    #run(fn: () => void): void {
        try {
            fn()
        } catch (error) {
            this.#report(error)
        }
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

    #source(): FrameSource | null {
        return resolveFrameSource(
            this.#options.requestFrame,
            this.#options.cancelFrame,
            this.#armedSource
        )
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
        this.#callback ??= (timestamp) => this.tick(generation, timestamp)
        return this.#callback
    }

    #cancelPending(): void {
        // Invalidate the callback even if the environment cannot cancel it.
        this.#generation++
        this.#callback = null
        const source = this.#armedSource
        const id = this.#frameId
        this.#frameId = null
        if (id === null || source === null) return
        this.#run(() => cancelSourceFrame(source, id))
    }

    #report(error: unknown): void {
        try {
            if (this.#options.onError) this.#options.onError(error)
            else rethrow(error)
        } catch (reportError) {
            rethrow(reportError)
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
            if (!failures.has(subscriber)) {
                strikes.delete(subscriber)
                continue
            }
            const failed = (strikes.get(subscriber) ?? 0) + 1
            if (failed < QUARANTINE_AFTER) {
                strikes.set(subscriber, failed)
                continue
            }
            this.unsubscribe(subscriber)
            this.#drop(subscriber)
            const error = createAniError(
                Error,
                'ANI_SUBSCRIBER_QUARANTINED',
                __ANI_DEV__
                    ? `A subscriber threw in ${QUARANTINE_AFTER} consecutive ticks and was unsubscribed.`
                    : '',
                { cause: failures.get(subscriber) }
            )
            error.name = 'AniError'
            this.#report(error)
        }
    }

    private tick(generation: number, timestamp: number): void {
        if (generation !== this.#generation || !this.#armed) return

        this.#frameId = null
        this.#ticking = true

        const suspended = this.#visibility.takeSuspended()
        const dt = this.#time.beginFrame(timestamp, suspended)

        const snapshot = this.#snapshot
        const failures = this.#failures
        // a tick inside a tick starts over
        if (failures.size > 0) failures.clear()
        let count = 0
        for (const subscriber of this.#subscribers) {
            snapshot[count++] = subscriber
        }
        const removals = this.#removals

        // Reads queued from now on belong to the next tick.
        const reads = this.#readQueue
        const readCount = this.#readCount
        this.#readQueue = this.#readRunning
        this.#readRunning = reads
        this.#readCount = 0

        try {
            for (let i = 0; i < readCount; i++) {
                const fn = reads[i]
                if (fn) this.#run(fn)
            }

            for (let i = 0; i < count; i++) {
                const subscriber = snapshot[i]!
                if (!subscriber.read) continue
                try {
                    subscriber.read()
                } catch (error) {
                    failures.set(subscriber, error)
                    this.#report(error)
                }
            }

            for (let i = 0; i < count; i++) {
                const subscriber = snapshot[i]!
                // unsubscribed by an earlier subscriber in this very tick (a
                // slot a re-entrant tick cleared reads undefined)
                if (
                    (this.#removals !== removals || subscriber === undefined) &&
                    !this.#subscribers.has(subscriber)
                ) {
                    // and so out of the commit phase
                    snapshot[i] = undefined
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
                try {
                    subscriber.update(delta)
                } catch (error) {
                    failures.set(subscriber, error)
                    this.#report(error)
                }
            }

            for (let i = 0; i < count; i++) {
                const subscriber = snapshot[i]
                if (!subscriber?.commit) continue
                try {
                    subscriber.commit()
                } catch (error) {
                    failures.set(subscriber, error)
                    this.#report(error)
                }
            }

            // nothing failed and nobody holds a strike: nothing to settle
            if (failures.size > 0 || this.#strikes.size > 0) {
                this.#settleStrikes(count)
            }
        } finally {
            // Clear the slots (no retention) but keep the capacity:
            // `length = 0` drops the backing store, re-allocated every frame.
            for (let i = 0; i < count; i++) snapshot[i] = undefined
            if (failures.size > 0) failures.clear()
            if (readCount > 0) reads.fill(undefined)
            this.#ticking = false
            this.#armed = false

            if (
                !this.#isPaused &&
                (this.#subscribers.size > 0 || this.#readCount > 0)
            ) {
                const source = this.#source()
                if (source) this.#arm(source, false)
            }
            // Anything but a live loop holds no visibility listener.
            if (!this.#armed) this.#visibility.detach()
        }
    }
}

/**
 * Creates an independent (non-singleton) animation clock with its own frame
 * loop. Pass it to `ani.value` / `ani.list` to isolate engines, drive
 * animations manually in tests (custom `requestFrame`) or use pure
 * wall-clock semantics (`lagThreshold: Infinity`).
 */
export function createClock(options?: CreateClockOptions): Clock {
    return new AnimationClock(options)
}

/**
 * The process-wide shared clock, used where no clock is
 * given. Creating it touches neither the DOM nor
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
