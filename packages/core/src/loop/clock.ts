import { AniError } from '../error/ani_error'
import { numericError } from '../error/numeric'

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
    assertConfigureOptions,
    assertCreateClockOptions,
    assertPositive,
    assertTimeScale,
    resolveReducedMotion,
    resolveVisibility,
} from './options'
import type {
    Animatable,
    AnimationClockInterface,
    Clock,
    ClockTimingOptions,
    CreateClockOptions,
    ReducedMotionSource,
    TimedClock,
    VisibilitySource,
} from './types'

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

const DEFAULT_LAG_THRESHOLD = 1 / 2
/**
 * Gaps up to this (seconds) are ordinary frames (>= 20 fps); the latest one
 * is what a suspension advances by.
 */
const ORDINARY_FRAME_LIMIT = 1 / 20
const DEFAULT_FRAME = 1 / 60
/**
 * Consecutive failing ticks after which a subscriber is unsubscribed.
 */
const QUARANTINE_AFTER = 3
// Marks "did not throw this tick" in the per-tick failure slots.
const NO_ERROR = Symbol('no-error')
// `true` resolves the environment document lazily, so server rendering and
// documents without event support are a silent no-op.
function defaultVisibilitySource(): VisibilitySource | null {
    const doc = (globalThis as { document?: VisibilitySource }).document
    if (!doc) return null
    return typeof doc.addEventListener === 'function' &&
        typeof doc.removeEventListener === 'function'
        ? doc
        : null
}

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

    #scale = 1
    #isPaused = false
    #maxDeltaTime = Infinity
    #lagThreshold = DEFAULT_LAG_THRESHOLD
    // Latest ordinary frame gap: what a suspension advances by.
    #ordinaryFrame = DEFAULT_FRAME
    readonly #options: CreateClockOptions
    readonly #visibility: boolean | VisibilitySource
    readonly #reducedMotionOption: 'system' | boolean | ReducedMotionSource
    // Created once, on the first read of the 'system' preference.
    #systemQuery: ReducedMotionSource | null = null

    // Page visibility: the listener exists only while the loop is armed and is
    // created once per clock. `suspended` is sticky for one frame.
    #visibilitySource: VisibilitySource | null = null
    #visibilityAttached = false
    #visibilityListener: (() => void) | null = null
    #suspended = false

    #armed = false
    #ticking = false
    #frameId: number | null = null
    // Distinguishes the live request from cancelled / dropped ones.
    #generation = 0
    #armedSource: FrameSource | null = null
    #armedAt = 0
    #lastTimestamp = 0
    // The frame being run (valid while `ticking`): its timestamp and its time
    // scale, so `startDelta` measures with the scale `dt` was computed with.
    #frameTimestamp = 0
    #frameScale = 1

    public constructor(options: CreateClockOptions = {}) {
        this.#options = options
        this.#visibility = resolveVisibility(this.#options.visibility)
        this.#reducedMotionOption = resolveReducedMotion(
            this.#options.reducedMotion
        )
        if (this.#options.timeScale !== undefined) {
            this.#scale = assertTimeScale(this.#options.timeScale)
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
        assertConfigureOptions(timing)
        const lag =
            timing.lagThreshold === undefined
                ? this.#lagThreshold
                : assertPositive('lagThreshold', timing.lagThreshold)
        const max =
            timing.maxDeltaTime === undefined
                ? this.#maxDeltaTime
                : assertPositive('maxDeltaTime', timing.maxDeltaTime)
        this.#lagThreshold = lag
        this.#maxDeltaTime = max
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
        return this.#scale
    }

    public set timeScale(value: number) {
        this.#scale = assertTimeScale(value)
    }

    public get paused(): boolean {
        return this.#isPaused
    }

    public pause(): void {
        if (this.#isPaused) return
        this.#isPaused = true
        // A running tick holds no pending frame and skips re-arming itself.
        if (this.#ticking) return
        this.#cancelPending()
        this.#armed = false
        this.#detachVisibility()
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
        this.#subscribers.delete(animatable)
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
            this.#detachVisibility()
        }
    }

    /**
     * Stops the frame loop and drops every subscriber and queued read.
     */
    public dispose(): void {
        this.#subscribers.clear()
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
        this.#detachVisibility()
    }

    /**
     * @private Internal: `dispose()` plus the defaults (timing options,
     * `timeScale` 1, not paused), for `resetDefaultClock`.
     */
    restoreDefaults(): void {
        this.dispose()
        this.#scale = 1
        this.#maxDeltaTime = Infinity
        this.#lagThreshold = DEFAULT_LAG_THRESHOLD
        this.#ordinaryFrame = DEFAULT_FRAME
    }

    /**
     * Listens only while the loop is armed: `true` resolves the environment
     * document, a broken or missing source is skipped silently. Attaching
     * happens once per armed period, so re-arms never add a second listener.
     */
    #attachVisibility(): void {
        if (this.#visibilityAttached || this.#visibility === false) return
        const source =
            this.#visibility === true
                ? defaultVisibilitySource()
                : this.#visibility
        if (!source) return
        this.#visibilityAttached = true
        this.#visibilitySource = source
        if (!this.#visibilityListener) {
            // One function per clock; it reads the source's state at event
            // time, which is what makes only real hidden events suspend.
            this.#visibilityListener = () => {
                if (this.#visibilitySource?.hidden) this.#suspended = true
            }
        }
        try {
            source.addEventListener(
                'visibilitychange',
                this.#visibilityListener
            )
        } catch (error) {
            this.#report(error)
        }
    }

    #detachVisibility(): void {
        this.#suspended = false
        if (!this.#visibilityAttached) return
        this.#visibilityAttached = false
        const source = this.#visibilitySource
        if (!source || !this.#visibilityListener) return
        try {
            source.removeEventListener(
                'visibilitychange',
                this.#visibilityListener
            )
        } catch (error) {
            this.#report(error)
        }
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
        const ticking = this.#ticking
        const seconds =
            ((ticking ? this.#frameTimestamp : this.now()) - origin) / 1000
        if (!(seconds > 0)) return 0
        const delta = Math.min(seconds, this.#ordinaryFrame, this.#maxDeltaTime)
        return delta * (ticking ? this.#frameScale : this.#scale)
    }

    #arm(source: FrameSource, restartTime: boolean): void {
        const generation = ++this.#generation
        const callback = (timestamp: number) => this.tick(generation, timestamp)
        try {
            if (restartTime) this.#lastTimestamp = this.now()
            this.#attachVisibility()
            this.#frameId = requestSourceFrame(source, callback)
            this.#armed = true
            this.#armedSource = source
            this.#armedAt = this.now()
        } catch (error) {
            // Frame source is broken: stay idle, a later subscribe retries.
            this.#armed = false
            this.#frameId = null
            this.#detachVisibility()
            this.#report(error)
        }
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

    /**
     * Elapsed seconds -> delta handed to subscribers (lag smoothing):
     * negative / NaN -> 0; up to `lagThreshold` -> real time; a longer gap or
     * a suspended frame -> one ordinary frame, never more than the elapsed
     * time of the subscriber itself. Never above `maxDeltaTime`.
     */
    #toDelta(seconds: number, suspended: boolean): number {
        if (!(seconds > 0)) return 0
        let delta = seconds
        if (suspended) {
            delta = Math.min(this.#ordinaryFrame, seconds)
        } else if (seconds > this.#lagThreshold) {
            delta = this.#ordinaryFrame
        }
        return delta > this.#maxDeltaTime ? this.#maxDeltaTime : delta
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

        const elapsed = (timestamp - this.#lastTimestamp) / 1000
        const suspended = this.#suspended
        this.#suspended = false
        const scale = this.#scale
        const dt = this.#toDelta(elapsed, suspended) * scale
        this.#frameTimestamp = timestamp
        this.#frameScale = scale
        if (!suspended && elapsed > 0 && elapsed <= ORDINARY_FRAME_LIMIT) {
            this.#ordinaryFrame = elapsed
        }
        this.#lastTimestamp = timestamp

        const snapshot = this.#snapshot
        const updated = this.#updated
        const failures = this.#failures
        let count = 0
        for (const subscriber of this.#subscribers) {
            snapshot[count] = subscriber
            failures[count] = NO_ERROR
            updated[count++] = false
        }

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
                    this.#report(error)
                }
            }

            for (let i = 0; i < count; i++) {
                const subscriber = snapshot[i]!
                // unsubscribed by an earlier subscriber in this very tick
                if (!this.#subscribers.has(subscriber)) continue
                let delta = dt
                if (this.#joinedAt.size > 0) {
                    const joined = this.#joinedAt.get(subscriber)
                    if (joined !== undefined) {
                        this.#joinedAt.delete(subscriber)
                        delta =
                            this.#toDelta(
                                (timestamp - joined) / 1000,
                                suspended
                            ) * scale
                    }
                }
                updated[i] = true
                try {
                    subscriber.update(delta)
                } catch (error) {
                    failures[i] = error
                    this.#report(error)
                }
            }

            for (let i = 0; i < count; i++) {
                if (!updated[i]) continue
                const subscriber = snapshot[i]!
                if (!subscriber.commit) continue
                try {
                    subscriber.commit()
                } catch (error) {
                    failures[i] = error
                    this.#report(error)
                }
            }

            this.#settleStrikes(count)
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
            if (!this.#armed) this.#detachVisibility()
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
    return new AnimationClock(options ?? {})
}

/**
 * The process-wide shared clock, used by `rafTimeline` and `createStates`
 * when no clock is given. Creating it touches neither the DOM nor
 * `requestAnimationFrame`; the frame source resolves when the loop starts.
 */
export const defaultClock: Clock = new AnimationClock()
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
