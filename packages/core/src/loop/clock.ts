import { devWarn } from '../dev'
import { createAniError } from '../error/ani_error'
import { numericError } from '../error/numeric'
import { rethrow } from '../error/rethrow'

declare const __ANI_DEV__: boolean

import {
    cancelFrame as cancelSourceFrame,
    type FrameCancel,
    type FrameRequest,
    type FrameSource,
    frameNow,
    isFrameStale,
    requestFrame as requestSourceFrame,
    resolveFrameSource,
    sourceOf,
} from './frame_source'
import { TimeBase } from './time_base'
import type {
    Animatable,
    AnimationClockInterface,
    Clock,
    ClockTimingOptions,
    CreateClockOptions,
    DrivenClock,
    Frames,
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
    DrivenClock,
    Frames,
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
const DEFAULT_FPS = 60

/** A worker: it has no page to draw, but it lives on, and a timer can tick it. */
function isWorker(): boolean {
    return (
        typeof (globalThis as { importScripts?: unknown }).importScripts ===
        'function'
    )
}

/** The key of the one warning that a clock has no frames here. */
const NO_FRAMES = {}
/** The key of the one warning that a given frame went back in time. */
const FRAME_BACK = {}

/** Frames on a timer, corrected for drift: one every `1000 / fps` ms on average. */
class TimerFrames {
    readonly #interval: number
    readonly #now: (() => number) | undefined
    #due = 0

    constructor(fps: number, now: (() => number) | undefined) {
        this.#interval = 1000 / fps
        this.#now = now
    }

    request(callback: (timestamp: number) => void): number {
        const now = frameNow(this.#now)
        // the first frame, or one long after the last: from now
        if (this.#due < now - this.#interval) this.#due = now
        const delay = this.#due - now
        this.#due += this.#interval
        // not unref'd: whoever awaits `finished` keeps the process alive
        return setTimeout(
            () => callback(frameNow(this.#now)),
            delay > 0 ? delay : 0
        ) as unknown as number
    }

    cancel(id: number): void {
        clearTimeout(id as unknown as ReturnType<typeof setTimeout>)
    }
}

/** Frames the application gives with `frame(timestamp)`. */
class GivenFrames {
    #callback: ((timestamp: number) => void) | null = null
    #id = 0

    request(callback: (timestamp: number) => void): number {
        this.#callback = callback
        return ++this.#id
    }

    cancel(id: number): void {
        if (id === this.#id) this.#callback = null
    }

    /** The frame asked for, if any; asked for once. */
    take(): ((timestamp: number) => void) | null {
        const callback = this.#callback
        this.#callback = null
        return callback
    }
}

function assertFps(fps: number): number {
    if (!(fps > 0 && fps < Number.POSITIVE_INFINITY))
        throw numericError(
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? `[Clock] fps must be a finite number > 0, received ${String(fps)}.`
                : '',
            fps
        )
    return fps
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

    readonly #frames: Frames
    /** Its own frames: a timer, or the application's; `null`: the page's. */
    #driver: TimerFrames | GivenFrames | null = null
    /** The time of the last frame the application gave; `null` before the first. */
    #given: number | null = null
    /** What runs after every frame (`onFrame`). */
    #after: Set<() => void> | null = null
    #afterRunning: (() => void)[] = []
    /** Frames in a row an `onFrame` hook threw; touched only on errors. */
    #afterStrikes: Map<() => void, number> | null = null
    /** A frame was asked for a change between frames (once until it runs). */
    #asked = false
    /** The `onFrame` hooks are running: a change now asks for the next frame. */
    #drawing = false
    #again = false

    public constructor(options: CreateClockOptions = {}) {
        const frames = options.frames ?? 'auto'
        if (frames !== 'auto' && frames !== 'timer' && frames !== 'manual')
            throw createAniError(
                TypeError,
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `[Clock] frames is 'auto', 'timer' or 'manual', received ${String(frames)}.`
                    : ''
            )
        if (frames !== 'auto' && options.requestFrame !== undefined)
            throw createAniError(
                TypeError,
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `[Clock] give frames or requestFrame, not both: frames '${frames}' brings its own.`
                    : ''
            )
        const fps = assertFps(options.fps ?? DEFAULT_FPS)
        this.#frames = frames
        if (frames === 'timer') this.#driver = new TimerFrames(fps, options.now)
        else if (frames === 'manual') this.#driver = new GivenFrames()
        this.#options = options
        this.#visibility = new VisibilityWatch(
            options.visibility ?? frames !== 'manual',
            (error) => this.#report(error)
        )
        this.#time = new TimeBase(() => this.now())
        if (options.timeScale !== undefined) {
            this.#time.scale = options.timeScale
        }
        // frames it is given are as far apart as the application says
        if (frames === 'manual' && options.lagThreshold === undefined)
            this.#time.configure({ lagThreshold: Infinity })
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
            this.#frames === 'auto' &&
            this.#driver === null &&
            this.#options.requestFrame === undefined &&
            this.#options.now === undefined &&
            (this.#after === null || this.#after.size === 0) &&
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
        this.#after = null
        this.#afterStrikes = null
        // in place: a tick that disposes the clock is running through one
        this.#readQueue.fill(undefined)
        this.#readRunning.fill(undefined)
        this.#readCount = 0
        this.#asked = false
        this.#again = false
        this.#cancelPending()
        this.#armed = false
        this.#visibility.detach()
        for (const subscriber of dropped) this.#drop(subscriber)
    }

    /** Tells one that the clock let go of it. */
    #drop(subscriber: Animatable): void {
        this.#run(() => subscriber.dropped?.())
    }

    /** Runs an `onFrame` hook; three frames in a row that throw take it off, as a subscriber. */
    #draw(after: Set<() => void>, fn: () => void): void {
        try {
            fn()
            if (this.#afterStrikes?.size) this.#afterStrikes.delete(fn)
        } catch (error) {
            this.#report(error)
            this.#afterStrikes ??= new Map()
            const failed = (this.#afterStrikes.get(fn) ?? 0) + 1
            if (failed < QUARANTINE_AFTER) {
                this.#afterStrikes.set(fn, failed)
                return
            }
            this.#afterStrikes.delete(fn)
            after.delete(fn)
            const quarantined = createAniError(
                Error,
                'ANI_SUBSCRIBER_QUARANTINED',
                __ANI_DEV__
                    ? `An onFrame hook threw in ${QUARANTINE_AFTER} consecutive frames and was removed.`
                    : '',
                { cause: error }
            )
            quarantined.name = 'AniError'
            this.#report(quarantined)
        }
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
        if (this.#frames === 'manual' && this.#options.now === undefined)
            return this.#given ?? 0
        return frameNow(this.#options.now)
    }

    public onFrame(fn: () => void): () => void {
        if (typeof fn !== 'function')
            throw createAniError(
                TypeError,
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__ ? '[Clock] onFrame(fn) takes a function.' : ''
            )
        // a registration of its own: the same function may be given twice
        const own = (): void => fn()
        this.#after ??= new Set()
        this.#after.add(own)
        // a clock someone draws from keeps its values: the browser would move them unseen
        this.#reclaim()
        return () => {
            this.#after?.delete(own)
            this.#afterStrikes?.delete(own)
        }
    }

    /** @private Internal: something changed between frames; one is asked for, where someone draws after frames. */
    changed(): void {
        if (this.#after === null || this.#after.size === 0) return
        // in a frame, the hooks see it, unless they are the ones changing it
        if (this.#ticking) {
            if (this.#drawing) this.#again = true
            return
        }
        if (this.#asked) return
        const source = this.#source()
        if (source === null) return
        this.#asked = true
        this.#readQueue[this.#readCount++] = undefined
        this.#ensureArmed(source)
    }

    /** One frame the application gives (`frames: 'manual'`). */
    public frame(timestamp: number): boolean {
        const driver = this.#driver
        if (!(driver instanceof GivenFrames))
            throw createAniError(
                TypeError,
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? "[Clock] frame(timestamp) is for a clock made with frames: 'manual'."
                    : ''
            )
        if (!Number.isFinite(timestamp))
            throw numericError(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `[Clock] frame(timestamp) takes a finite time in ms, received ${String(timestamp)}.`
                    : '',
                timestamp
            )
        if (this.#ticking) return false
        const last = this.#given ?? 0
        if (timestamp < last) {
            if (__ANI_DEV__)
                devWarn(
                    'ANI_DEV_FRAME_BACK',
                    `clock.frame(${timestamp}) is earlier than the last frame (${last}): time does not go back, so it counts as ${last}. To show an earlier time, seek a timeline.`,
                    FRAME_BACK
                )
            timestamp = last
        }
        // its time starts at 0, as now() said before the first frame: a first
        // frame at 2000 is 2 s in (a live loop passes lagThreshold to shorten it)
        this.#given = timestamp
        const callback = driver.take()
        if (callback === null) return false
        callback(timestamp)
        return true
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
        const driver = this.#driver
        if (driver !== null)
            return sourceOf(
                this.#armedSource,
                driver,
                driver.request as FrameRequest,
                driver.cancel as FrameCancel
            )
        const source = resolveFrameSource(
            this.#options.requestFrame,
            this.#options.cancelFrame,
            this.#armedSource
        )
        if (source !== null || this.#options.requestFrame !== undefined)
            return source
        if (isWorker()) {
            this.#driver = new TimerFrames(
                this.#options.fps ?? DEFAULT_FPS,
                this.#options.now
            )
            return this.#source()
        }
        if (__ANI_DEV__)
            devWarn(
                'ANI_DEV_NO_FRAMES',
                "This clock has no frames here: there is no requestAnimationFrame and this is not a worker, so nothing moves (a server render). To run here, make a clock with createClock({ frames: 'timer' }), or give it frames with createClock({ frames: 'manual' }).",
                NO_FRAMES
            )
        return null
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
        this.#asked = false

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

            // one draw of the whole scene, after everyone moved
            const after = this.#after
            if (after !== null && after.size > 0) {
                const running = this.#afterRunning
                let n = 0
                for (const fn of after) running[n++] = fn
                this.#drawing = true
                for (let i = 0; i < n; i++) {
                    const fn = running[i]!
                    running[i] = undefined as unknown as () => void
                    // one removed by an earlier hook, or by dispose(), draws no more
                    if (this.#after === after && after.has(fn))
                        this.#draw(after, fn)
                }
                this.#drawing = false
            }
        } finally {
            // Clear the slots (no retention) but keep the capacity:
            // `length = 0` drops the backing store, re-allocated every frame.
            for (let i = 0; i < count; i++) snapshot[i] = undefined
            if (failures.size > 0) failures.clear()
            if (readCount > 0) reads.fill(undefined)
            this.#ticking = false
            this.#armed = false
            this.#drawing = false
            if (this.#again) {
                this.#again = false
                this.#asked = true
                this.#readQueue[this.#readCount++] = undefined
            }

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
export function createClock(
    options: CreateClockOptions & { frames: 'manual' }
): DrivenClock
export function createClock(options?: CreateClockOptions): Clock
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
