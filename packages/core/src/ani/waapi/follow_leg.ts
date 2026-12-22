import {
    type Channel,
    type ChannelMotion,
    type ChannelState,
    type ChannelTolerance,
    channel,
} from '~/engine/channel'
import type { FollowBinding } from './follow_binding'
import { type SampledRun, sampleRun, thinRun } from './sampler'
import type { SlotFormat } from './slot_format'
import type { Slot, StatefulLeg } from './slots'

/**
 * The most a run's first frame advances, in ms: one 60 Hz frame. The
 * document timeline has no measured ordinary frame (layout §10, C-11.7).
 */
const FIRST_FRAME_MS = 1000 / 60

/** A timeline time in ms, or `null` while unresolved. */
function msOf(time: CSSNumberish | null | undefined): number | null {
    return typeof time === 'number' ? time : null
}

/**
 * The pure part of a leg (ARCHITECTURE C-11.4, C-11.16): one Channel per key
 * launched at τ = 0 from `from` toward `to`, and their samples.
 */
export interface LegPlan {
    readonly channels: readonly Channel[]
    readonly sampled: SampledRun
}

/**
 * Plans a leg; throws on an invalid command or horizon and changes nothing
 * (C-4.6, C-11.6). A launch leg starts from the composed state, its velocity
 * carried (with no delay, the trajectory `retarget` would give, C-4.3); a step
 * leg starts from rest at its slot's held value (C-11.16).
 */
export function planLeg(
    from: readonly ChannelState[],
    to: readonly number[],
    motion: ChannelMotion,
    tolerance: ChannelTolerance,
    limits?: readonly number[] | null
): LegPlan {
    const channels = from.map((state, i) => {
        const c = channel(state.value, tolerance)
        c.launch(to[i]!, 0, motion, state)
        return c
    })
    const sampled = sampleRun(channels)
    return { channels, sampled: limits ? thinRun(sampled, limits) : sampled }
}

/**
 * Plans a step leg (C-11.16): from rest at the slot's `held` value to
 * `held + delta`, per key. By linearity (C-3.2) the flying legs plus this one
 * draw the velocity-carrying retarget of C-4.3 (C-11.15).
 */
export function planStep(
    held: readonly number[],
    delta: readonly number[],
    motion: ChannelMotion,
    tolerance: ChannelTolerance,
    limits?: readonly number[] | null
): LegPlan {
    return planLeg(
        held.map((value) => ({ value, velocity: 0 })),
        held.map((value, i) => value + delta[i]!),
        motion,
        tolerance,
        limits
    )
}

/** What a leg calls back into: its composition, which owns the landing. */
export interface LegHost {
    finished(leg: FollowLeg): void
}

/**
 * How a leg starts (C-11.7, C-11.17): `'frame'` holds its first frame at the
 * time since the command (at most one 60 Hz frame) in a rAF callback;
 * `'rest'` plays at τ = 0, with no hold, in the first rAF callback whose frame
 * time is after the command and not more than one 60 Hz frame old when the
 * callback runs (one stale frame is let pass per leg), so the browser stamps
 * it with a frame time that a main-thread block after the command is not in.
 */
export type LegStart = 'frame' | 'rest'

/** A leg's lifecycle: built and paused, played, finished, then over. */
const PREPARED = 0
const PLAYED = 1
const FINISHED = 2
const OVER = 3

/**
 * One leg of a native follower's composition (ARCHITECTURE C-11.4 to C-11.8,
 * C-11.16): its Channels on one slot, one animation per bound element and a
 * targetless clock that maps wall time to the leg's local time τ.
 */
export class FollowLeg<S extends Slot = Slot> implements StatefulLeg {
    readonly slot: S
    readonly target: readonly number[]
    readonly #plan: LegPlan
    readonly #start: LegStart
    readonly #format: (binding: FollowBinding) => SlotFormat
    /**
     * `performance.now()` at the command: the first frame's origin (C-11.7);
     * a `'rest'` leg moves it once past a stale frame (C-11.17).
     */
    #origin: number
    /** Whether a `'rest'` leg already let one stale frame pass (C-11.17). */
    #passedStale = false
    readonly #clock: Animation
    readonly #animations = new Map<FollowBinding, Animation>()
    #phase = PREPARED
    #frame: number | null = null
    #host: LegHost | null = null

    /**
     * Constructs every effect and animation of the leg, the clock included,
     * and touches nothing that is playing: a throw (a resolver, construction)
     * leaves the follower as it was (C-11.4).
     */
    constructor(
        slot: S,
        start: LegStart,
        plan: LegPlan,
        format: (binding: FollowBinding) => SlotFormat,
        bindings: Iterable<FollowBinding>,
        origin: number
    ) {
        this.slot = slot
        this.target = plan.channels.map((c) => c.target)
        this.#plan = plan
        this.#start = start
        this.#format = format
        this.#origin = origin
        for (const binding of bindings)
            this.#animations.set(binding, this.#animate(binding))
        this.#clock = new Animation(
            new KeyframeEffect(null, null, { duration: this.#durationMs }),
            document.timeline
        )
    }

    get #durationMs(): number {
        return this.#plan.sampled.horizon * 1000
    }

    /** `true` once the clock finished, or the first frame was already past the end (C-11.7). */
    get finishedPlaying(): boolean {
        return this.#phase === FINISHED
    }

    /**
     * Commit's only step that can throw (a platform fault): every animation
     * paused at τ = 0. On a throw the activated ones are cancelled and the
     * error is rethrown (C-11.4).
     */
    activate(): void {
        const activated: Animation[] = []
        try {
            for (const animation of this.#all()) {
                animation.pause()
                activated.push(animation)
            }
        } catch (error) {
            for (const animation of activated) animation.cancel()
            throw error
        }
    }

    /** Starts the leg (C-11.7 or C-11.17) and arms its end (C-11.8). */
    schedule(host: LegHost): void {
        this.#host = host
        this.#clock.finished.then(
            () => {
                if (this.#phase === PLAYED) this.#finish()
            },
            // cancel() surfaces as a rejection; the canceller settles the run
            () => undefined
        )
        this.#request()
    }

    /** The leg's local time τ at wall instant `at` (ms, `performance.now()`), in seconds (C-11.5). */
    tauAt(at: number): number {
        if (this.#phase === FINISHED) return this.#plan.sampled.horizon
        if (this.#phase !== PLAYED) return 0
        const start = msOf(this.#clock.startTime)
        if (start === null) {
            // pending: the browser holds the time the start set
            const held = msOf(this.#clock.currentTime)
            return held === null ? 0 : held / 1000
        }
        return Math.max(0, (at - start) / 1000)
    }

    settledAt(at: number): boolean {
        return this.tauAt(at) >= this.#plan.sampled.horizon
    }

    /** Per key, the state the native timeline is scheduled to show at wall instant `at` (C-11.5). */
    stateAt(at: number): ChannelState[] {
        const tau = this.tauAt(at)
        const settled = tau >= this.#plan.sampled.horizon
        return this.#plan.channels.map((c, i) =>
            settled
                ? { value: this.target[i]!, velocity: 0 }
                : { value: c.valueAt(tau), velocity: c.velocityAt(tau) }
        )
    }

    /**
     * A binding added during the leg takes the leg's keyframes and start
     * (C-11.7), a finished leg included: it joins past its end, held by its
     * fill (C-11.18).
     */
    join(binding: FollowBinding): void {
        const animation = this.#animate(binding)
        animation.pause()
        if (this.#phase === PLAYED || this.#phase === FINISHED) {
            const start = msOf(this.#clock.startTime)
            if (start === null) {
                animation.currentTime = msOf(this.#clock.currentTime) ?? 0
                this.#clock.ready.then(
                    () => {
                        const resolved = msOf(this.#clock.startTime)
                        if (
                            this.#phase === OVER ||
                            this.#animations.get(binding) !== animation ||
                            resolved === null
                        )
                            return
                        animation.startTime = resolved
                    },
                    () => undefined
                )
            } else {
                animation.startTime = start
            }
        }
        this.#animations.set(binding, animation)
    }

    /** Cancels `binding`'s animation; the leg continues for the others (C-11.11). */
    detach(binding: FollowBinding): void {
        this.#animations.get(binding)?.cancel()
        this.#animations.delete(binding)
    }

    /** Ends the leg: no frame, no end, every animation and the clock cancelled. */
    cancel(): void {
        this.#phase = OVER
        if (this.#frame !== null) {
            cancelAnimationFrame(this.#frame)
            this.#frame = null
        }
        for (const animation of this.#all()) animation.cancel()
    }

    #finish(): void {
        this.#phase = FINISHED
        this.#host?.finished(this)
    }

    #request(): void {
        this.#frame = requestAnimationFrame((timestamp) => {
            this.#frame = null
            this.#first(timestamp)
        })
    }

    #first(timestamp: number): void {
        if (this.#phase !== PREPARED) return
        if (this.#start === 'rest') {
            if (timestamp <= this.#origin) {
                // the command ran inside this frame: the browser would stamp
                // the step with this frame's time, from before the command,
                // and a block after the command would count in τ (C-11.17)
                this.#request()
                return
            }
            const now = performance.now()
            if (!this.#passedStale && now - timestamp > FIRST_FRAME_MS) {
                // a frame delayed by a block keeps the time of a vsync from
                // inside it: the block would count in τ (C-11.17); once per
                // leg, so a main thread that is always late still starts it
                this.#passedStale = true
                this.#origin = now
                this.#request()
                return
            }
            this.#phase = PLAYED
            for (const animation of this.#all()) animation.play()
            return
        }
        const hold = Math.min(
            Math.max(0, timestamp - this.#origin),
            FIRST_FRAME_MS
        )
        if (hold >= this.#durationMs) {
            // the first frame is already past the end: play() would rewind
            // a finished animation to 0, so the leg ends here (C-11.7),
            // paused at its end while another leg of the composition flies
            // (C-11.18)
            for (const animation of this.#all())
                animation.currentTime = this.#durationMs
            this.#finish()
            return
        }
        this.#phase = PLAYED
        // one callback for all: the browser gives them one start time
        for (const animation of this.#all()) {
            animation.currentTime = hold
            animation.play()
        }
    }

    /** Builds `binding`'s animation of this leg; formats its keyframes, plays nothing. */
    #animate(binding: FollowBinding): Animation {
        const keyframes = binding.keyframes(
            this.#plan.sampled,
            this.#format(binding)
        )
        return new Animation(
            new KeyframeEffect(binding.element, keyframes, {
                duration: this.#durationMs,
                // the end is held until the landing writes it inline (C-11.8)
                fill: 'forwards',
            }),
            document.timeline
        )
    }

    #all(): Animation[] {
        return [this.#clock, ...this.#animations.values()]
    }
}
