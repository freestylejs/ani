import type {
    Animatable,
    AnimationClockInterface,
    Clock,
} from '@freestylejs/ani-core'

interface Alarm {
    readonly id: number
    /** When it rings, in seconds of this clock. */
    readonly at: number
    readonly ring: () => void
}

/**
 * The island's own clock, inside the bed's: the frames are the bed's, and an
 * alarm between two of them rings at its own instant. The values that move on
 * it are taken there first, so what the alarm sends off leaves from where they
 * are then, and the frame shows the rest of the way: a long press expands
 * 216 ms after the touch, whatever the display's rate. It asks for frames only
 * while something moves on it or an alarm is set.
 */
export class IslandClock implements AnimationClockInterface, Animatable {
    /** What moves on it, and since when, where that is after the last frame. */
    private readonly members = new Map<Animatable, number | null>()
    /** What moved in this frame: it draws, though it may have come to rest. */
    private readonly moved = new Set<Animatable>()
    /** By when they ring. */
    private alarms: Alarm[] = []
    private nextId = 0
    private time = 0
    /** The bed's `now()` at the last frame, or as it woke before the first one. */
    private frameAt = 0
    private awake = false
    private ended = false

    constructor(private readonly base: Clock) {}

    get reducedMotion(): boolean {
        return this.base.reducedMotion
    }

    /** Its time in seconds: asleep it stands still. */
    get now(): number {
        if (!this.awake || this.base.inFrame) return this.time
        return this.time + this.base.startDelta(this.frameAt)
    }

    /**
     * Gesture-shaped timers on this time: a recognizer given them decides on
     * the same frames as the motion it drives.
     */
    readonly timers = {
        now: () => this.base.now(),
        setTimeout: (callback: () => void, ms: number): unknown =>
            this.at(this.now + ms / 1000, callback),
        clearTimeout: (handle: unknown): void => this.off(handle),
    }

    /** Rings once at `at` (seconds of this clock). Returns what `off` takes. */
    at(at: number, ring: () => void): number {
        const alarm = { id: ++this.nextId, at, ring }
        const later = this.alarms.findIndex((one) => one.at > at)
        this.alarms.splice(later < 0 ? this.alarms.length : later, 0, alarm)
        this.wake()
        return alarm.id
    }

    off(id: unknown) {
        this.alarms = this.alarms.filter((alarm) => alarm.id !== id)
    }

    subscribe(member: Animatable) {
        if (this.members.has(member)) return
        // one that joins between two frames has not moved since the last one
        const joins = this.awake && !this.base.inFrame
        this.members.set(member, joins ? this.base.now() : null)
        this.wake()
    }

    unsubscribe(member: Animatable) {
        this.members.delete(member)
        if (!this.base.inFrame) this.rest()
    }

    private wake() {
        if (this.awake || this.ended) return
        this.awake = true
        this.frameAt = this.base.now()
        this.base.subscribe(this)
    }

    private rest() {
        if (!this.awake || this.members.size > 0 || this.alarms.length > 0)
            return
        this.awake = false
        this.base.unsubscribe(this)
    }

    /** @internal The bed's update phase. */
    update(seconds: number) {
        const until = this.time + seconds
        /** How much of this frame had passed before each of the new ones joined. */
        const late = new Map<Animatable, number>()
        for (const [member, since] of this.members) {
            if (since === null) continue
            late.set(member, seconds - this.base.startDelta(since))
            this.members.set(member, null)
        }
        const pass = (to: number) => {
            const passed = to - this.time
            this.time = to
            if (!(passed > 0)) return
            for (const member of [...this.members.keys()]) {
                const waits = late.get(member) ?? 0
                late.set(member, Math.max(0, waits - passed))
                if (!(passed > waits)) continue
                this.moved.add(member)
                member.update(passed - waits)
            }
        }
        this.frameAt = this.base.now()
        while (this.alarms.length > 0 && this.alarms[0]!.at <= until) {
            const { at, ring } = this.alarms.shift()!
            pass(Math.max(this.time, at))
            ring()
            if (this.ended) return
        }
        pass(until)
    }

    /** @internal The bed's commit phase. */
    commit() {
        const moved = [...this.moved]
        this.moved.clear()
        for (const member of moved) member.commit?.()
        this.rest()
    }

    /** @internal The bed's clock let go of it. */
    dropped() {
        this.awake = false
        for (const member of [...this.members.keys()]) member.dropped?.()
        this.members.clear()
    }

    /** No alarm rings and nothing moves after it. */
    dispose() {
        this.ended = true
        this.alarms = []
        this.members.clear()
        this.moved.clear()
        this.rest()
    }
}
