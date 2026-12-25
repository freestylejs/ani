import {
    type Channel,
    type ChannelMotion,
    type ChannelState,
    type ChannelTolerance,
    channel,
} from '~/engine/channel'
import type { FollowBinding } from './follow_binding'
import { fitRun, type SampledRun, sampleRun } from './sampler'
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
    const key = runKey(from, to, motion, tolerance, limits)
    const shared = key === null ? undefined : sampledRuns?.get(key)
    if (shared !== undefined) return { channels, sampled: shared }
    const full = sampleRun(channels)
    const sampled = limits ? fitRun(full, limits, channels) : full
    if (key !== null) {
        let runs = sampledRuns
        if (runs === null) {
            runs = sampledRuns = new Map()
            queueMicrotask(() => {
                sampledRuns = null
            })
        }
        if (runs.size < MAX_SHARED_RUNS) runs.set(key, sampled)
    }
    return { channels, sampled }
}

// Sampled runs of this task, by everything a run is a pure function of: legs
// launched together with the same start, target, spring and limits (a group
// set at once) sample once. A run is never changed after it is sampled.
let sampledRuns: Map<string, SampledRun> | null = null
const MAX_SHARED_RUNS = 8
const springIds = new WeakMap<object, number>()
let nextSpringId = 1

/** The key of a leg's sampled run, or `null` for a motion it does not cover. */
function runKey(
    from: readonly ChannelState[],
    to: readonly number[],
    motion: ChannelMotion,
    tolerance: ChannelTolerance,
    limits: readonly number[] | null | undefined
): string | null {
    // a spring leg with no delay and no substitute: a shared spring of the
    // registry (C-3.4) or a user's Spring, told apart by identity
    if (
        motion.kind !== 'spring' ||
        motion.delay !== undefined ||
        motion.reduced !== undefined ||
        typeof motion.spring !== 'object' ||
        motion.spring === null
    )
        return null
    let id = springIds.get(motion.spring)
    if (id === undefined) {
        id = nextSpringId++
        springIds.set(motion.spring, id)
    }
    let key = `${id}|${tolerance.position}|${tolerance.speed}|${limits ? limits.join(',') : ''}`
    for (let i = 0; i < from.length; i++)
        key += `|${from[i]!.value},${from[i]!.velocity},${to[i]!}`
    return key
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

// One parsed effect per keyframe content within a task: a browser parses a
// keyframe list again for every `new KeyframeEffect(element, keyframes, ...)`,
// a cost per element that grows with the list, while a copy
// (`new KeyframeEffect(template)`) takes the parsed keyframes and timing as
// they are. Followers that start the same run in one task (a group set
// together) format the same keyframes; measured for 150 elements of 54
// keyframes, the copies took 3.9 ms against 10.5 ms parsed (Chromium 140) and
// 6 ms against 14 ms (WebKitGTK 2.52). The templates are never handed out and
// are dropped at the end of the task.
const PLATFORM_EFFECT: typeof KeyframeEffect | undefined =
    typeof KeyframeEffect === 'function' ? KeyframeEffect : undefined
// 0 not checked yet, 1 native, -1 not (a polyfill or a stub may not copy)
let platformEffectNative = 0
let effectTemplates: Map<string, KeyframeEffect> | null = null
const MAX_TEMPLATES = 8

/**
 * The effect `new KeyframeEffect(element, keyframes, {duration, fill:
 * 'forwards'})` builds; a copy of the first one built from the same content
 * in this task when the platform's native constructor can copy one. The
 * leg's effects are never changed after they are built (their animations
 * are), so a copy takes exactly what the constructor would parse.
 */
function legEffect(
    element: Element,
    keyframes: PropertyIndexedKeyframes,
    duration: number
): KeyframeEffect {
    const build = () =>
        new KeyframeEffect(element, keyframes, {
            duration,
            // the end is held until the landing writes it inline (C-11.8)
            fill: 'forwards',
        })
    const Effect = PLATFORM_EFFECT
    if (Effect === undefined || KeyframeEffect !== Effect) return build()
    if (platformEffectNative === 0) {
        platformEffectNative = /\{\s*\[native code\]\s*\}\s*$/.test(
            Function.prototype.toString.call(Effect)
        )
            ? 1
            : -1
    }
    if (platformEffectNative < 0) return build()
    let key = String(duration)
    for (const property in keyframes) {
        const list = keyframes[property]
        key += `\n${property}:${Array.isArray(list) ? list.join(';') : String(list)}`
    }
    const template = effectTemplates?.get(key)
    if (template !== undefined) {
        try {
            const effect = new Effect(template)
            effect.target = element
            return effect
        } catch {
            // any failure leaves it to the constructor, which reports its own
        }
    }
    const effect = build()
    let templates = effectTemplates
    if (templates === null) {
        templates = effectTemplates = new Map()
        queueMicrotask(() => {
            effectTemplates = null
        })
    }
    if (templates.size < MAX_TEMPLATES) templates.set(key, effect)
    return effect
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
 * C-11.16): its Channels on one slot, one animation per bound element, and a
 * timer that maps wall time to the leg's local time τ. The timer is the first
 * bound element's animation; a targetless clock exists only while no element
 * animation can be the timer (no binding, or the timer was cancelled by
 * someone else), because a running animation that is not composited makes
 * the compositor wait for a blocked main thread (Chromium drops a frame at
 * the start of every main-thread block while one runs).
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
    /** The targetless clock; `null` while an element animation is the timer. */
    #clock: Animation | null = null
    readonly #animations = new Map<FollowBinding, Animation>()
    /** Whether `activate()` paused the leg's animations. */
    #activated = false
    /** The timer's start time once the browser resolved it (ms, timeline). */
    #startMs: number | null = null
    /** The timeline time when the leg played and the time it held then (ms). */
    #playedAt: number | null = null
    #hold = 0
    /** The timers whose end is armed. */
    readonly #armed = new WeakSet<Animation>()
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
        if (this.#animations.size === 0) this.#clock = this.#newClock()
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
            this.#activated = true
        } catch (error) {
            for (const animation of activated) animation.cancel()
            throw error
        }
    }

    /** Starts the leg (C-11.7 or C-11.17) and arms its end (C-11.8). */
    schedule(host: LegHost): void {
        this.#host = host
        this.#arm(this.#timer())
        this.#request()
    }

    /** The leg's local time τ at wall instant `at` (ms, `performance.now()`), in seconds (C-11.5). */
    tauAt(at: number): number {
        if (this.#phase === FINISHED) return this.#plan.sampled.horizon
        if (this.#phase !== PLAYED) return 0
        const timer = this.#timer()
        const start = msOf(timer.startTime)
        if (start === null) {
            // pending: the browser holds the time the start set
            const held = msOf(timer.currentTime)
            return held === null ? 0 : held / 1000
        }
        this.#startMs = start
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
            const timer = this.#timer()
            const start = msOf(timer.startTime)
            if (start === null) {
                animation.currentTime = msOf(timer.currentTime) ?? 0
                timer.ready.then(
                    () => {
                        const resolved = msOf(timer.startTime)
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
        const animation = this.#animations.get(binding)
        if (animation === undefined) return
        if (
            this.#clock === null &&
            this.#animations.size === 1 &&
            this.#phase !== OVER
        ) {
            // the last element animation was the timer: a clock takes its
            // time over before it goes
            this.#clock = this.#clockAt(animation)
            if (this.#host !== null) this.#arm(this.#clock)
        }
        this.#animations.delete(binding)
        animation.cancel()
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
            this.#keepStart(0)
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
        this.#keepStart(hold)
    }

    /** Builds `binding`'s animation of this leg; formats its keyframes, plays nothing. */
    #animate(binding: FollowBinding): Animation {
        const keyframes = binding.keyframes(
            this.#plan.sampled,
            this.#format(binding)
        )
        return new Animation(
            legEffect(binding.element, keyframes, this.#durationMs),
            document.timeline
        )
    }

    #all(): Animation[] {
        const all = [...this.#animations.values()]
        if (this.#clock !== null) all.unshift(this.#clock)
        return all
    }

    /**
     * What maps wall time to τ: the clock while there is one, else the first
     * element animation that nobody else cancelled; with none, a clock made
     * now in the leg's state.
     */
    #timer(): Animation {
        if (this.#clock !== null) return this.#clock
        for (const animation of this.#animations.values())
            if (animation.playState !== 'idle') return animation
        this.#clock = this.#clockAt(null)
        return this.#clock
    }

    #newClock(): Animation {
        return new Animation(
            new KeyframeEffect(null, null, { duration: this.#durationMs }),
            document.timeline
        )
    }

    /**
     * A clock in the leg's state: paused at 0 before the first frame, at its
     * end once finished, else running from the start of `timer` (still live)
     * or the start the browser resolved for the leg.
     */
    #clockAt(timer: Animation | null): Animation {
        const clock = this.#newClock()
        if (this.#phase === PREPARED) {
            if (this.#activated) clock.pause()
            return clock
        }
        if (this.#phase === FINISHED) {
            clock.pause()
            clock.currentTime = this.#durationMs
            return clock
        }
        const start =
            (timer && msOf(timer.startTime)) ??
            this.#startMs ??
            // the browser had not resolved the start: it starts a pending
            // play at the next frame's time, from the time it held
            (this.#playedAt === null ? null : this.#playedAt - this.#hold)
        if (start === null) {
            // the start is still pending: hold at the leg's time and play
            clock.currentTime = (timer && msOf(timer.currentTime)) ?? 0
            clock.play()
        } else {
            clock.startTime = start
        }
        return clock
    }

    /** Keeps the start the browser resolves for the leg once it plays. */
    #keepStart(hold: number): void {
        this.#playedAt = msOf(document.timeline.currentTime)
        this.#hold = hold
        const timer = this.#timer()
        timer.ready.then(
            () => {
                const start = msOf(timer.startTime)
                if (start !== null) this.#startMs = start
            },
            () => undefined
        )
    }

    /**
     * Arms the leg's end on `timer` (C-11.8). When `timer` is cancelled by
     * a detach or by someone else, the next timer (another element animation,
     * or a clock at the same start) is armed in its place.
     */
    #arm(timer: Animation): void {
        if (this.#armed.has(timer)) return
        this.#armed.add(timer)
        timer.finished.then(
            () => {
                if (this.#phase === PLAYED && this.#timer() === timer)
                    this.#finish()
            },
            // cancel() surfaces as a rejection; the canceller settles the run
            () => {
                if (this.#phase !== OVER) this.#arm(this.#timer())
            }
        )
    }
}
