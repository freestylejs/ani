/**
 * The abstract base of a numbers-first renderer on an Ani clock
 * (ARCHITECTURE §5, C-5.x): subscribes only while something moves or a
 * scheduled callback is pending, computes in `step`, writes in `draw`, and
 * keeps its own time so a manual clock replays it exactly.
 */
import { devKey, devWarn } from '../dev'
import { type Animatable, type Clock, defaultClock } from '../loop'
import { type ChannelMotion, JUMP } from './channel'
import { NativeRun, type NativeRunHost, nativePlatform } from './native_run'
import { type Sheet, SheetWriter } from './sheet'
import type { Timers } from './timers'

declare const __ANI_DEV__: boolean

interface Scheduled {
    readonly id: number
    readonly at: number
    readonly run: (at: number) => void
}

export abstract class FrameEngine implements Animatable {
    // ES private fields: a subclass's own members can never collide with them
    #disposed = false
    #time = 0
    /** `clock.now()` at the last frame, or at the wake before the first one. */
    #frameAt: number | null = null
    #subscribed = false
    /** Sorted by (at, insertion). */
    #scheduled: Scheduled[] = []
    #nextId = 0

    readonly #clock: Clock
    /** The run playing the engine's sheet natively, if any (C-5.8). */
    #native: NativeRun | null = null
    /** Engine time a native motion runs to (past one run's horizon, C-5.8). */
    #nativeUntil = 0
    #writer: SheetWriter | null = null
    readonly #host: NativeRunHost = {
        landed: (run) => this.#landed(run),
    }

    constructor(clock?: Clock) {
        this.#clock = clock ?? defaultClock
    }

    /** `true` once `dispose()` ran. */
    get disposed(): boolean {
        return this.#disposed
    }

    /**
     * Gesture-shaped timers on this engine's time (C-5.3): a recognizer given
     * them decides on the same frames as the motion it drives.
     */
    readonly timers: Timers = {
        now: () => this.#clock.now(),
        setTimeout: (callback: () => void, ms: number): unknown =>
            this.schedule(this.now + ms / 1000, () => callback()),
        clearTimeout: (handle: unknown): void => {
            if (typeof handle === 'number') this.cancel(handle)
        },
    }

    /**
     * The engine's time in seconds (C-5.2), read-only. Asleep, it stands
     * still; awake between frames, it is the last frame's time plus the time
     * since it.
     */
    get now(): number {
        // a native run is the time base while it plays (C-5.8)
        if (this.#native) return this.#native.time()
        const at = this.#frameAt
        if (!this.#subscribed || at === null || this.#clock.inFrame)
            return this.#time
        return this.#time + this.#clock.startDelta(at)
    }

    /** Whether the clock asks for reduced motion. */
    protected get reduced(): boolean {
        return this.#clock.reducedMotion
    }

    /**
     * `motion` for the current preference (C-5.5): under reduced motion a
     * spring becomes its `reduced` substitute, `JUMP` without one; a tween or
     * a jump is kept (it is already a substitute's shape).
     */
    protected motion(motion: ChannelMotion): ChannelMotion {
        if (motion.kind !== 'spring' || !this.#clock.reducedMotion)
            return motion
        return motion.reduced ?? JUMP
    }

    /**
     * Subscribes to the clock (idempotent). The first update then advances by
     * the clock's delta for a joining subscriber: the time since this wake
     * (C-5.2).
     */
    protected wake(): void {
        if (this.#disposed) {
            if (__ANI_DEV__) {
                devWarn(
                    'ANI_DEV_DISPOSED_USE',
                    `[FrameEngine] ${this.constructor.name} was used after dispose(): it draws nothing. In a component, useAniEngine owns one.`,
                    devKey(this, 'wake')
                )
            }
            return
        }
        if (this.#subscribed) return
        this.#subscribed = true
        this.#frameAt = this.#clock.now()
        this.#clock.subscribe(this)
    }

    /** Runs `run(at)` on the first frame at or after `at` (seconds, engine time). */
    protected schedule(at: number, run: (at: number) => void): number {
        const id = ++this.#nextId
        const entry: Scheduled = { id, at, run }
        let i = this.#scheduled.length
        while (i > 0 && this.#scheduled[i - 1]!.at > at) i--
        this.#scheduled.splice(i, 0, entry)
        this.wake()
        return id
    }

    protected cancel(id: number): void {
        const i = this.#scheduled.findIndex((entry) => entry.id === id)
        if (i >= 0) this.#scheduled.splice(i, 1)
    }

    /** @internal The clock let go of it: its next `wake()` subscribes again. */
    dropped(): void {
        this.#subscribed = false
    }

    #sleep(): void {
        if (!this.#subscribed) return
        this.#subscribed = false
        this.#clock.unsubscribe(this)
    }

    /** @internal The clock's update phase. */
    update(dt: number): void {
        if (this.#disposed) return
        this.#frameAt = this.#clock.now()
        if (this.#native) this.#time = this.#native.time()
        else this.#time += dt
        const time = this.#time
        while (this.#scheduled.length > 0 && this.#scheduled[0]!.at <= time) {
            const entry = this.#scheduled.shift()!
            entry.run(entry.at)
            if (this.#disposed) return
        }
        this.step(time)
        if (
            this.#scheduled.length === 0 &&
            (this.#native !== null || !this.moving(time))
        )
            this.#sleep()
    }

    /** @internal The clock's commit phase. */
    commit(): void {
        // a native run draws its own frames (C-5.8)
        if (!this.#disposed && this.#native === null) this.draw(this.#time)
    }

    /* ───────────────────── sheets and native runs ───────────────────── */

    /**
     * What the engine draws at `time` (C-5.7): pure, every time the same
     * elements in the same order. An engine that has a sheet draws it with
     * `drawSheet` and can play it natively with `playNative`.
     */
    protected sheet?(time: number): Sheet

    /** Writes `sheet(time)` inline, each declaration only when it changes (C-5.7). */
    protected drawSheet(time: number): void {
        if (!this.sheet) return
        this.#writer ??= new SheetWriter()
        this.#writer.write(this.sheet(time))
    }

    /** Whether a native run is drawing the engine's sheet now (C-5.8). */
    protected get nativePlaying(): boolean {
        return this.#native !== null
    }

    /**
     * Plays the sheet from now until `until` (engine seconds) on the
     * browser's animation engine (C-5.8): a command's motion, which then
     * needs no frame of the clock. Where the clock's time is not the
     * document timeline's or the platform has no Web Animations, it wakes
     * the engine instead and the same sheet is drawn frame by frame; returns
     * whether it plays natively. A playing run is replaced from the state it
     * shows now. A sheet a run cannot play (one that changes its elements or
     * its declarations, or leaves a declaration absent between two values)
     * throws: the playing run is held where it is drawn and the engine draws
     * on frame by frame, so nothing freezes.
     */
    protected playNative(until: number): boolean {
        if (this.#disposed || !this.sheet) return false
        if (!this.#clock.onDocumentTimeline || !nativePlatform()) {
            this.holdNative()
            this.wake()
            return false
        }
        return this.#play(until, this.now)
    }

    #play(until: number, from: number, continues?: number): boolean {
        this.#writer ??= new SheetWriter()
        if (!(until > from)) {
            this.holdNative()
            this.#writer.write(this.sheet!(from))
            // one ordinary frame lets `step` see the motion settled
            this.wake()
            return true
        }
        let run: NativeRun
        try {
            run = new NativeRun(
                this.sheet!.bind(this),
                from,
                until,
                this.#writer,
                continues
            )
            run.activate()
        } catch (error) {
            try {
                this.holdNative()
            } finally {
                this.wake()
            }
            throw error
        }
        // the new run covers every animated declaration before the old one goes
        this.#native?.cancel()
        this.#native = run
        this.#nativeUntil = until
        this.#time = from
        this.#frameAt = this.#clock.now()
        run.start(this.#host)
        return true
    }

    /**
     * Ends a native run where it is drawn now (C-5.8): the sheet at the
     * run's time is written inline, then the run is cancelled, and the
     * engine's time carries on from there. A finger that catches the motion
     * holds it this way. Does nothing without a run.
     */
    protected holdNative(): void {
        const run = this.#native
        if (!run) return
        const time = run.time()
        this.#native = null
        this.#time = time
        this.#frameAt = this.#clock.now()
        try {
            this.#writer?.write(this.sheet!(time))
        } finally {
            run.cancel()
        }
    }

    #landed(run: NativeRun): void {
        if (this.#disposed || this.#native !== run) return
        this.#native = null
        this.#time = run.until
        this.#frameAt = this.#clock.now()
        const endsAt = run.endsAt ?? undefined
        try {
            this.#writer?.write(this.sheet!(run.until))
        } catch (error) {
            // the run goes and the engine draws on frame by frame
            run.cancel()
            this.wake()
            throw error
        }
        run.cancel()
        if (this.#nativeUntil > run.until && this.#clock.onDocumentTimeline) {
            // a motion longer than one run plays on in the next, on the same
            // time base: its τ = 0 is the instant this one ended (C-5.8)
            try {
                this.#play(this.#nativeUntil, run.until, endsAt)
            } catch (error) {
                // drawn on frame by frame by #play; the throw has no caller here
                setTimeout(() => {
                    throw error
                })
            }
            return
        }
        // otherwise one ordinary frame lets `step` see the motion settled
        this.wake()
    }

    /** Stops for good: nothing scheduled runs and nothing is drawn after it (C-5.6). */
    dispose(): void {
        // a native run leaves its elements where it drew them
        try {
            this.holdNative()
        } finally {
            this.#disposed = true
            this.#scheduled = []
            this.#sleep()
        }
    }

    /** Per-frame computation after scheduled callbacks ran (no DOM). */
    protected abstract step(time: number): void
    /** Whether anything still moves at `time`. */
    protected abstract moving(time: number): boolean
    /** Writes the frame at `time` (the commit phase, or at once from a command). */
    protected abstract draw(time: number): void
}
