import type { RunResult } from '~/ani/core'
import {
    type Channel,
    type ChannelMotion,
    type ChannelState,
    type ChannelTolerance,
    channel,
} from '~/engine/channel'
import type { FollowBinding } from './follow_binding'
import { type SampledRun, sampleRun } from './sampler'

/**
 * The most a run's first frame advances, in ms: one 60 Hz frame. The
 * document timeline has no measured ordinary frame (layout §10, C-11.7).
 */
const FIRST_FRAME_MS = 1000 / 60

type Sheet = Readonly<Record<string, string | number>>

/** A timeline time in ms, or `null` while unresolved. */
function msOf(time: CSSNumberish | null | undefined): number | null {
    return typeof time === 'number' ? time : null
}

/**
 * The pure part of a run (ARCHITECTURE C-11.4): one Channel per key launched
 * at τ = 0 from the current state toward the target, and their samples.
 */
export interface RunPlan {
    readonly channels: readonly Channel[]
    readonly sampled: SampledRun
}

/**
 * Plans a run; throws on an invalid command or horizon and changes nothing
 * (C-4.6, C-11.6). With no delay, a fresh launch from the current state is
 * the trajectory `retarget` would give (C-4.3).
 */
export function planRun(
    keys: readonly string[],
    from: readonly ChannelState[],
    target: Readonly<Record<string, number>>,
    motion: ChannelMotion,
    tolerance: ChannelTolerance
): RunPlan {
    const channels = keys.map((key, i) => {
        const c = channel(from[i]!.value, tolerance)
        c.launch(target[key]!, 0, motion, from[i]!)
        return c
    })
    return { channels, sampled: sampleRun(channels) }
}

/** What a run calls back into: its follower, which owns the landing. */
export interface RunHost {
    land(run: FollowRun): void
}

/** A run's lifecycle: built and paused, played in its first frame, then over. */
const PREPARED = 0
const PLAYED = 1
const OVER = 2

/**
 * One FLYING motion of a native follower (ARCHITECTURE C-11.4 to C-11.8):
 * its Channels, one animation per bound element and a targetless run clock
 * that maps wall time to the run's local time τ.
 */
export class FollowRun {
    readonly target: Readonly<Record<string, number>>
    readonly promise: Promise<RunResult>
    readonly #keys: readonly string[]
    readonly #plan: RunPlan
    /** `performance.now()` at the command: the first frame's origin (C-11.7). */
    readonly #origin: number
    readonly #clock: Animation
    readonly #animations = new Map<FollowBinding, Animation>()
    /** Per binding, the inline declarations of the target (written at landing). */
    readonly #finals = new Map<FollowBinding, Sheet>()
    #phase = PREPARED
    #frame: number | null = null
    #host: RunHost | null = null
    #resolve: ((result: RunResult) => void) | null = null

    /**
     * Constructs every effect and animation of the run, the clock included,
     * and touches nothing that is playing: a throw (a resolver, construction)
     * leaves the follower as it was (C-11.4).
     */
    constructor(
        keys: readonly string[],
        plan: RunPlan,
        target: Readonly<Record<string, number>>,
        bindings: Iterable<FollowBinding>,
        origin: number
    ) {
        this.target = target
        this.#keys = keys
        this.#plan = plan
        this.#origin = origin
        for (const binding of bindings)
            this.#add(binding, this.#animate(binding))
        this.#clock = new Animation(
            new KeyframeEffect(null, null, { duration: this.#durationMs }),
            document.timeline
        )
        this.promise = new Promise<RunResult>((resolve) => {
            this.#resolve = resolve
        })
    }

    get #durationMs(): number {
        return this.#plan.sampled.horizon * 1000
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

    /** Arms the first frame (C-11.7) and the landing (C-11.8). */
    schedule(host: RunHost): void {
        this.#host = host
        this.#frame = requestAnimationFrame((timestamp) => {
            this.#frame = null
            this.#start(timestamp)
        })
        this.#clock.finished.then(
            () => {
                if (this.#phase === PLAYED) host.land(this)
            },
            // cancel() surfaces as a rejection; the canceller settles the run
            () => undefined
        )
    }

    /** The run's local time τ at wall instant `at` (ms, `performance.now()`), in seconds (C-11.5). */
    tauAt(at: number): number {
        if (this.#phase !== PLAYED) return 0
        const start = msOf(this.#clock.startTime)
        if (start === null) {
            // pending: the browser holds the time the first frame set
            const held = msOf(this.#clock.currentTime)
            return held === null ? 0 : held / 1000
        }
        return Math.max(0, (at - start) / 1000)
    }

    /** The state the native timeline is scheduled to show at wall instant `at` (C-11.5). */
    stateAt(at: number): ChannelState[] {
        const tau = this.tauAt(at)
        const settled = tau >= this.#plan.sampled.horizon
        return this.#plan.channels.map((c, i) =>
            settled
                ? { value: this.target[this.#keys[i]!]!, velocity: 0 }
                : { value: c.valueAt(tau), velocity: c.velocityAt(tau) }
        )
    }

    /** A binding added during the run takes the run's keyframes and start (C-11.7). */
    join(binding: FollowBinding): void {
        const made = this.#animate(binding)
        const animation = made.animation
        animation.pause()
        if (this.#phase === PLAYED) {
            const start = msOf(this.#clock.startTime)
            if (start === null) {
                animation.currentTime = msOf(this.#clock.currentTime) ?? 0
                this.#clock.ready.then(
                    () => {
                        const resolved = msOf(this.#clock.startTime)
                        if (
                            this.#phase !== PLAYED ||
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
        this.#add(binding, made)
    }

    /** The target's declarations of `binding`, resolved when it joined the run. */
    final(binding: FollowBinding): Sheet | undefined {
        return this.#finals.get(binding)
    }

    /** Cancels `binding`'s animation; the run continues for the others (C-11.11). */
    detach(binding: FollowBinding): void {
        this.#animations.get(binding)?.cancel()
        this.#animations.delete(binding)
        this.#finals.delete(binding)
    }

    /** Ends the run: no frame, no landing, every animation and the clock cancelled. */
    cancel(): void {
        this.#phase = OVER
        if (this.#frame !== null) {
            cancelAnimationFrame(this.#frame)
            this.#frame = null
        }
        for (const animation of this.#all()) animation.cancel()
    }

    /** Resolves the run's promise once. */
    settle(result: RunResult): void {
        const resolve = this.#resolve
        this.#resolve = null
        resolve?.(result)
    }

    #start(timestamp: number): void {
        if (this.#phase !== PREPARED) return
        const hold = Math.min(
            Math.max(0, timestamp - this.#origin),
            FIRST_FRAME_MS
        )
        this.#phase = PLAYED
        if (hold >= this.#durationMs) {
            // the first frame is already past the end: play() would rewind
            // a finished animation to 0, so the run lands here (C-11.7)
            this.#host?.land(this)
            return
        }
        // one callback for all: the browser gives them one start time
        for (const animation of this.#all()) {
            animation.currentTime = hold
            animation.play()
        }
    }

    /** Builds `binding`'s animation of this run; runs its resolver, plays nothing. */
    #animate(binding: FollowBinding): {
        readonly animation: Animation
        readonly final: Sheet
    } {
        const keyframes = binding.keyframes(this.#plan.sampled)
        const final = binding.sheet(this.target)
        const animation = new Animation(
            new KeyframeEffect(binding.element, keyframes, {
                duration: this.#durationMs,
                // the end is held until the landing writes it inline (C-11.8)
                fill: 'forwards',
            }),
            document.timeline
        )
        return { animation, final }
    }

    #add(
        binding: FollowBinding,
        made: { readonly animation: Animation; readonly final: Sheet }
    ): void {
        this.#animations.set(binding, made.animation)
        this.#finals.set(binding, made.final)
    }

    #all(): Animation[] {
        return [this.#clock, ...this.#animations.values()]
    }
}
