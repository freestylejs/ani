/**
 * The abstract base of a numbers-first renderer on an Ani clock
 * (ARCHITECTURE §5, C-5.x): subscribes only while something moves or a
 * scheduled callback is pending, computes in `step`, writes in `draw`, and
 * keeps its own time so a manual clock replays it exactly.
 */
import { devKey, devWarn } from '../dev'
import { type Animatable, type Clock, defaultClock } from '../loop'
import { type ChannelMotion, JUMP } from './channel'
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

    protected readonly clock: Clock

    constructor(clock?: Clock) {
        this.clock = clock ?? defaultClock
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
        now: () => this.clock.now(),
        setTimeout: (callback: () => void, ms: number): unknown =>
            this.schedule(this.now + ms / 1000, () => callback()),
        clearTimeout: (handle: unknown): void => {
            if (typeof handle === 'number') this.cancel(handle)
        },
    }

    /**
     * The engine's time in seconds (C-5.2). Asleep, it stands still; awake
     * between frames, it is the last frame's time plus the time since it.
     */
    protected get now(): number {
        const at = this.#frameAt
        if (!this.#subscribed || at === null || this.clock.inFrame)
            return this.#time
        return this.#time + this.clock.startDelta(at)
    }

    /** Whether the clock asks for reduced motion. */
    protected get reduced(): boolean {
        return this.clock.reducedMotion
    }

    /** `motion` for the current preference: its `reduced` substitute, else a jump (C-5.5). */
    protected motion(motion: ChannelMotion): ChannelMotion {
        if (!this.clock.reducedMotion) return motion
        return (motion.kind === 'spring' ? motion.reduced : undefined) ?? JUMP
    }

    /**
     * Subscribes to the clock (idempotent). `origin` (ms, the clock's `now()`
     * domain) is when the state just started was true: the time from it to
     * now, at most one frame, is applied at once (C-5.2).
     */
    protected wake(origin?: number): void {
        if (this.#disposed) {
            if (__ANI_DEV__) {
                devWarn(
                    'ANI_DEV_DISPOSED_USE',
                    `[FrameEngine] ${this.constructor.name} was used after dispose(): it draws nothing. Own an engine with useTimeline (React) so StrictMode replays keep one instance.`,
                    devKey(this, 'wake')
                )
            }
            return
        }
        if (this.#subscribed) return
        const now = this.clock.now()
        if (origin !== undefined && Number.isFinite(origin) && origin < now)
            this.#time += this.clock.startDelta(origin)
        this.#subscribed = true
        this.#frameAt = now
        this.clock.subscribe(this)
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

    #sleep(): void {
        if (!this.#subscribed) return
        this.#subscribed = false
        this.clock.unsubscribe(this)
    }

    /** @internal The clock's update phase. */
    update(dt: number): void {
        if (this.#disposed) return
        this.#frameAt = this.clock.now()
        this.#time += dt
        const time = this.#time
        while (this.#scheduled.length > 0 && this.#scheduled[0]!.at <= time) {
            const entry = this.#scheduled.shift()!
            entry.run(entry.at)
            if (this.#disposed) return
        }
        this.step(time)
        if (this.#scheduled.length === 0 && !this.moving(time)) this.#sleep()
    }

    /** @internal The clock's commit phase. */
    commit(): void {
        if (!this.#disposed) this.draw(this.#time)
    }

    /** Stops for good: nothing scheduled runs and nothing is drawn after it (C-5.6). */
    dispose(): void {
        this.#disposed = true
        this.#scheduled = []
        this.#sleep()
    }

    /** Per-frame computation after scheduled callbacks ran (no DOM). */
    protected abstract step(time: number): void
    /** Whether anything still moves at `time`. */
    protected abstract moving(time: number): boolean
    /** Writes the frame at `time` (the commit phase, or at once from a command). */
    protected abstract draw(time: number): void
}
