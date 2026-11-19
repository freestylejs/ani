import {
    type Animatable,
    type Clock,
    defaultClock,
} from '@freestylejs/ani-core'
import type { Timers as TimerClock } from '@freestylejs/ani-gesture'

/** A bed's clock: the one it was given, else Ani's shared default. */
export const clockOf = (clock: Clock | undefined): Clock =>
    clock ?? defaultClock

/**
 * A numbers-first renderer on an Ani clock: the shared frame discipline of the
 * beds that draw their own geometry (the island, the notification stack).
 *
 * Time is the clock's: frames advance it by `dt` (seconds, lag-smoothed and
 * time-scaled by the clock), so a manual clock replays exactly. The renderer
 * subscribes only while something moves or a timer is pending, computes in
 * `update` and writes in `commit` (`draw`), and reads no layout in a frame.
 * Timers run on this time too, and `timerClock` hands them to gesture
 * recognizers, so a press decision lands on the same frames as the motion it
 * decides.
 */
export abstract class ClockDriven implements Animatable {
    protected disposed = false
    private time = 0
    /** The clock's `now()` at the last frame, or at the wake before the first one. */
    private frameAt: number | null = null
    private subscribed = false
    private timers: { id: number; at: number; run: (at: number) => void }[] = []
    private timerId = 0

    constructor(protected readonly clock: Clock) {}

    /**
     * The renderer's time in seconds. Asleep, time stands still: a motion
     * started then begins at that instant, and the first frame after the wake
     * advances it by the time since the wake (the clock's rule for a joining
     * subscriber, as Ani's own tracks start from rest). Awake, outside a frame,
     * it is the last frame's time plus the time since that frame (or since the
     * wake), so a release between frames neither stalls nor lags.
     */
    get now(): number {
        const at = this.frameAt
        if (!this.subscribed || at === null || this.clock.inFrame)
            return this.time
        return this.time + this.clock.startDelta(at)
    }

    /** Whether the clock asks for reduced motion. */
    protected get reduced(): boolean {
        return this.clock.reducedMotion
    }

    /**
     * A recognizer clock (`@freestylejs/ani-gesture`'s `Clock`) on this time.
     * `now()` is the Ani clock's (the pointer events' time base in a browser).
     */
    readonly timerClock: TimerClock = {
        now: () => this.clock.now(),
        setTimeout: (callback: () => void, ms: number): unknown =>
            this.schedule(this.now + ms / 1000, () => callback()),
        clearTimeout: (handle: unknown): void => this.cancel(handle as number),
    }

    /** Runs `run(at)` on the first frame at or after `at` (seconds); returns a handle. */
    protected schedule(at: number, run: (at: number) => void): number {
        const id = ++this.timerId
        this.timers.push({ id, at, run })
        this.wake()
        return id
    }

    protected cancel(id: number): void {
        this.timers = this.timers.filter((timer) => timer.id !== id)
    }

    /** Subscribes to the clock (idempotent). */
    protected wake(): void {
        if (this.subscribed || this.disposed) return
        this.subscribed = true
        this.frameAt = this.clock.now()
        this.clock.subscribe(this)
    }

    private sleep(): void {
        if (!this.subscribed) return
        this.subscribed = false
        this.clock.unsubscribe(this)
    }

    update(dt: number): void {
        if (this.disposed) return
        this.frameAt = this.clock.now()
        this.time += dt
        const due = this.timers.filter((timer) => timer.at <= this.time)
        if (due.length) {
            this.timers = this.timers.filter((timer) => timer.at > this.time)
            due.sort((a, b) => a.at - b.at)
            for (const timer of due) timer.run(timer.at)
        }
        this.step(this.time)
        if (!this.timers.length && !this.moving(this.time)) this.sleep()
    }

    commit(): void {
        if (!this.disposed) this.draw(this.time)
    }

    /** Stops for good: no timer runs and nothing is drawn after it. */
    dispose(): void {
        this.disposed = true
        this.timers = []
        this.sleep()
    }

    /** Per-frame bookkeeping after timers ran (compute only, no DOM). */
    protected abstract step(time: number): void
    /** Whether anything still moves at `time`. */
    protected abstract moving(time: number): boolean
    /** Writes the frame at `time` (the commit phase, or at once from a change). */
    protected abstract draw(time: number): void
}
