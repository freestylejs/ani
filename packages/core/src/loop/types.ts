// Public clock interfaces/types only; imported and re-exported by loop/clock.
export interface Animatable {
    /** Read phase: measure layout or sample inputs. Must not write the DOM. */
    read?(): void
    /**
     * Update phase: advance by `dt` seconds and compute. Must not touch the DOM.
     * @param dt delta time
     */
    update(dt: number): void
    /** Commit phase: write the results of this frame. */
    commit?(): void
    /**
     * The clock let go of it by itself: the clock was disposed, or the
     * animatable threw in three frames in a row. It may subscribe again.
     */
    dropped?(): void
}

/**
 * Animation clock interface, can be user-injected.
 */
export interface AnimationClockInterface {
    subscribe(animatable: Animatable): void
    unsubscribe(animatable: Animatable): void
}

/**
 * How frame gaps become animation time.
 */
export interface ClockTimingOptions {
    /**
     * Lag smoothing threshold (seconds). A gap between frames up to this is
     * applied as the real elapsed time, so jank never slows animations down
     * (they stay on the wall clock, in sync with WAAPI, CSS and timers). A
     * longer gap is treated as a suspension (hidden tab, debugger, sleep)
     * and advances by one ordinary frame, so animations resume where they
     * paused instead of jumping. `Infinity` gives pure wall-clock time.
     * @default 0.5
     */
    lagThreshold?: number | undefined
    /**
     * Hard upper bound (seconds) of one frame's delta. Unlimited by default;
     * a finite value dilates animation time whenever a frame takes longer.
     * @default Infinity
     */
    maxDeltaTime?: number | undefined
}

/**
 * Page visibility source used to tell a suspension from ordinary jank.
 * `Document` satisfies this shape, so injecting it in tests is trivial.
 */
export interface VisibilitySource {
    readonly hidden: boolean
    addEventListener(type: 'visibilitychange', listener: () => void): void
    removeEventListener(type: 'visibilitychange', listener: () => void): void
}

/**
 * Who gives the clock its frames. `'auto'`: the page's
 * `requestAnimationFrame`; a worker without it ticks on a timer; a server
 * (no `requestAnimationFrame`, not a worker) runs nothing. `'timer'`: a
 * drift-corrected `setTimeout` at `fps`. `'manual'`: the application, with
 * `frame(timestamp)` (see {@link DrivenClock}).
 */
export type Frames = 'auto' | 'timer' | 'manual'

export interface CreateClockOptions extends ClockTimingOptions {
    /** Who gives the frames. Default `'auto'`. Not with `requestFrame`. */
    frames?: Frames | undefined
    /** Frames a second of a timer (`'timer'`, or `'auto'` in a worker). Default 60. */
    fps?: number | undefined
    /**
     * Multiplier of every delta handed to subscribers: `0` freezes animation
     * time, `0.5` is half speed, `2` double speed. Finite and >= 0.
     * @default 1
     */
    timeScale?: number | undefined
    /**
     * Frame source. Resolved lazily from the environment when omitted
     * (`window.requestAnimationFrame`, then `globalThis.requestAnimationFrame`).
     */
    requestFrame?:
        | ((callback: (timestamp: number) => void) => number)
        | undefined
    /**
     * Cancels a frame requested with `requestFrame`.
     */
    cancelFrame?: ((id: number) => void) | undefined
    /**
     * Time source in milliseconds, same time domain as the frame timestamps.
     * @default performance.now
     */
    now?: (() => number) | undefined
    /**
     * Receives errors thrown by subscribers. Without it, errors are rethrown
     * asynchronously (they surface as uncaught errors but never stop the
     * clock or other subscribers).
     */
    onError?: ((error: unknown) => void) | undefined
    /**
     * Treat any frame gap during which the document became hidden as a suspension
     * (advances by one ordinary frame), whatever its length. `true` uses
     * `globalThis.document` when it exists; pass an object to inject the source.
     * `false` disables it and attaches no listener.
     * @default true
     */
    visibility?: boolean | VisibilitySource | undefined
    /**
     * The user's reduced-motion preference, exposed as `clock.reducedMotion`
     * and honored by timelines. `'system'` follows
     * `(prefers-reduced-motion: reduce)` (created on first read, read live);
     * without `matchMedia` it is `false`. A boolean forces it; an object
     * with a boolean `matches` (a `MediaQueryList`) is an injected source.
     * @default 'system'
     */
    reducedMotion?: 'system' | boolean | ReducedMotionSource | undefined
}

/**
 * Live reduced-motion source. A `MediaQueryList` satisfies it.
 */
export interface ReducedMotionSource {
    readonly matches: boolean
}

/**
 * A frame clock: what `createClock`, `defaultClock` and `createManualClock`
 * hand out. It also exposes how many animatables it currently drives.
 */
export type Clock = AnimationClockInterface & {
    readonly size: number
    /**
     * Whether the user prefers reduced motion right now (see the
     * `reducedMotion` option).
     */
    readonly reducedMotion: boolean
    /**
     * Queues `fn` for the read phase of the next frame (arms the loop when
     * idle). Runs once; a no-op without a frame source.
     */
    read(fn: () => void): void
    /**
     * Whether the clock is running a frame right now: its read callbacks,
     * read, update and commit phases. Read-only.
     */
    readonly inFrame: boolean
    /**
     * Multiplier of every delta handed to `update` (finite, >= 0, default 1).
     * `0` freezes animation time while frames keep running. Takes effect from
     * the next frame; an invalid value throws a `RangeError` and changes
     * nothing.
     */
    timeScale: number
    /**
     * Whether the frame loop is paused with `pause()`.
     */
    readonly paused: boolean
    /**
     * Whether the clock's time is the document timeline's right now: the
     * window's frames and `performance.now()` (nothing injected), `timeScale`
     * 1, not paused and no `maxDeltaTime`. A sheet-based engine plays natively
     * only then (core ARCHITECTURE C-5.8).
     */
    readonly onDocumentTimeline: boolean
    /**
     * Runs `fn` once a frame, after every value of this clock moved and drew:
     * draw a canvas or a scene there. It never keeps the loop running by
     * itself; while one is given, a change made between frames (`set()`, an
     * instant `to()`) asks for one frame. Returns what removes it.
     */
    onFrame(fn: () => void): () => void
    /**
     * The clock's time in milliseconds, in the same domain as its frame
     * timestamps: the injected `now` option, else `performance.now()`. An
     * animation stamps its time origin with it.
     */
    now(): number
    /**
     * Seconds a time that starts at `origin` (milliseconds, the `now()`
     * domain) advances by on its first update: the time from `origin` to the
     * frame being run (to `now()` outside a frame), at most one ordinary
     * frame, capped by `maxDeltaTime` and scaled by `timeScale` like `dt`.
     * A main-thread block between the origin and the frame therefore delays
     * the motion by the block instead of skipping it. `0` when `origin` is at
     * or after that instant; a non-finite `origin` throws a `RangeError`.
     */
    startDelta(origin: number): number
    /**
     * Reconfigure frame timing (`lagThreshold` / `maxDeltaTime`). Atomic:
     * every field is validated first, and an invalid one throws and changes
     * nothing.
     */
    configure(timing: ClockTimingOptions): void
    /**
     * Stops the frame loop but keeps every subscriber and queued read.
     * Idempotent.
     */
    pause(): void
    /**
     * Restarts a paused loop with a fresh time base, so the paused gap is
     * never applied. Idempotent; a no-op when not paused.
     */
    resume(): void
    /**
     * Stops the frame loop and drops every subscriber and queued read.
     */
    dispose(): void
}

/** @private Internal: what draws by the document's time while a clock's is the same. */
export interface Guest {
    /** The clock's time is another from now on: it has to draw again. */
    reclaim(): void
}

/**
 * A clock that measures time: what a time origin needs (`now()` to stamp it,
 * `startDelta()` for its first update). Every Ani clock is one; a bare
 * {@link AnimationClockInterface} is not, and keeps its own first delta.
 */
export type TimedClock = AnimationClockInterface &
    Pick<Clock, 'now' | 'startDelta'>

/**
 * A clock the application gives frames to: `createClock({ frames: 'manual' })`.
 * Its `now()` is the time of the last frame. It does not shorten long gaps
 * (`lagThreshold` Infinity) and does not watch the page's visibility, unless
 * told to: an export at 1 frame a second gets 1 second a frame.
 */
export type DrivenClock = Clock & {
    /**
     * One frame at `timestamp` (ms, on the application's own timeline, never
     * going back). Returns whether the clock ran anything. Called inside a
     * frame of this clock, it does nothing.
     */
    frame(timestamp: number): boolean
}
