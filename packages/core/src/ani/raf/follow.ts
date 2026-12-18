import { prefersReducedMotion, type RunResult } from '~/ani/core'
import {
    type FollowSetOptions,
    type FollowStatus,
    type FollowTolerance,
    parseFollowInitial,
    readFollowRecord,
    resolveFollowReducedMotion,
    resolveFollowSpring,
    resolveFollowTolerance,
} from '~/ani/core/follow_input'
import { devKey, devWarn } from '~/dev'
import {
    type Channel,
    type ChannelMotion,
    internalChannel,
    lazyTolerance,
} from '~/engine/channel'
import {
    type Animatable,
    type AnimationClockInterface,
    defaultClock,
    isTimedClock,
    type TimedClock,
} from '~/loop'
import type { Spring, SpringOptions } from '~/physics/spring'
import {
    createStyleSheet,
    createValueStylePlan,
    type Resolver,
    type ValueStylePlan,
} from '~/style/create_sheet'
import { createStyleWriter, type StyleWriter } from '~/style/writer'
import { Bindings } from './bindings'
import {
    addNotifier,
    clearNotifier,
    createNotifier,
    emitNotifier,
    notifierSize,
} from './notifier'
import { reportAsync } from './shared'

declare const __ANI_DEV__: boolean

export type {
    FollowSetOptions,
    FollowStatus,
    FollowTolerance,
} from '~/ani/core/follow_input'

export interface FollowOptions {
    /**
     * The spring that pulls each key toward its target: `{ duration, bounce }`
     * (ARCHITECTURE C-3.1) or a `Spring` from `physics.spring`.
     * @default { duration: 0.5, bounce: 0 }
     */
    spring?: SpringOptions | Spring | undefined
    /** When the follower counts as settled. */
    tolerance?: FollowTolerance | undefined
    /**
     * Clock that drives the follower. Defaults to the shared clock.
     */
    clock?: AnimationClockInterface | undefined
    /**
     * What the follower does while the clock reports `reducedMotion`.
     * @default 'jump'
     */
    reducedMotion?: 'jump' | 'ignore' | undefined
}

export interface FollowFrame<G extends Record<string, number>> {
    /** Current value. Shared by every listener of one notification: read-only. */
    state: Readonly<G>
    status: FollowStatus
}

export interface Follower<G extends Record<string, number>> {
    /** Frozen current value; the initial value before any motion. */
    readonly value: Readonly<G>
    /** Velocity in units per second, zeros when idle. */
    readonly velocity: Readonly<G>
    /** Where the motion is heading; equals `value` when idle. */
    readonly target: Readonly<G>
    /** `PLAYING` while moving, `IDLE` before any motion and once settled. */
    readonly status: FollowStatus
    /**
     * Merges `target` into the current target (immediately) and springs the
     * value toward it, keeping the current velocity. The promise resolves
     * `'ended'` once settled, `'interrupted'` when a later `set` / `jump`
     * replaces the motion and `'disposed'` after `dispose()`. Invalid input
     * throws synchronously and changes nothing.
     */
    set(target: Partial<G>, options?: FollowSetOptions<G>): Promise<RunResult>
    /**
     * Merges `value` into the current value and target at once: velocity 0,
     * `IDLE`, bound targets written and listeners notified synchronously.
     */
    jump(value: Partial<G>): void
    /**
     * Writes the value to `target.style` (commit phase, changed declarations
     * only). Writes the current value immediately.
     * @returns Unbind (idempotent).
     */
    bind(
        target: { style: CSSStyleDeclaration } | HTMLElement,
        options?: { resolver?: Resolver<Record<string, number>> }
    ): () => void
    /**
     * Subscribes to one frame per clock frame while moving, plus the
     * synchronous notification of `jump`.
     * @returns Unsubscribe.
     */
    onUpdate(listener: (frame: FollowFrame<G>) => void): () => void
    /** Stops the motion and drops bindings and listeners. Idempotent. */
    dispose(): void
    /** `true` once `dispose()` ran. */
    readonly disposed: boolean
}

/**
 * Creates a value that chases a target with a spring. Setting a new target
 * keeps the current velocity, so repeated input builds on where the motion is
 * heading (`target`) instead of where it currently is.
 *
 * @param initial Initial value; its keys are fixed for the follower's life.
 * @param options Spring, tolerance, clock and reduced-motion policy.
 */
export function follow<G extends Record<string, number>>(
    initial: G,
    options: FollowOptions = {}
): Follower<G> {
    return new FollowerImpl<G>(initial, options)
}

interface Binding {
    readonly writer: StyleWriter
    readonly resolver: Resolver<Record<string, number>> | undefined
}

/** What the next frame does with the commands given since the last one. */
const NO_COMMAND = 0
/** Launch every key whose target or velocity a command changed (C-6.2). */
const LAUNCH = 1
/** Reduced motion: land on the target at the next commit (C-6.4). */
const LAND = 2

/**
 * The follower: one closed-form `Channel` per key (ARCHITECTURE C-6.2) on the
 * follower's own time, which advances only by the clock's frames. A `set`
 * between frames starts at the last frame's time, as a timeline's run does;
 * from idle with a velocity it starts at the instant the value became true
 * (C-6.3, D9).
 *
 * The state is numbers in lanes, one per key: what a frame computes and
 * writes allocates nothing (C-12). A command validates at once and records
 * what changed; the next update launches it, so the commands of one frame make
 * one launch. The records `value`, `target` and `velocity` hand out are built
 * on read.
 */
class FollowerImpl<G extends Record<string, number>>
    implements Follower<G>, Animatable
{
    private readonly _clock: AnimationClockInterface
    /** The clock when it measures time, else `null`: no time origin (D9). */
    private readonly _timed: TimedClock | null
    private readonly _reducedMotion: 'jump' | 'ignore'
    private readonly _keys: readonly string[]
    /** The value path of the keys (C-12.1), compiled once: they are fixed for life. */
    private readonly _plan: ValueStylePlan
    private readonly _zeros: Readonly<G>
    private readonly _channels: readonly Channel[]
    private readonly _motion: ChannelMotion
    private readonly _notifier = createNotifier<FollowFrame<G>>()
    private readonly _bindings = new Bindings<Binding>()
    /** The value per key: of the last frame, landing or jump. */
    private readonly _values: Float64Array
    /** Where each key is heading. */
    private readonly _targets: Float64Array
    /** The velocity the commands since the last launch gave, where `_given` is 1. */
    private readonly _velocities: Float64Array
    private readonly _given: Uint8Array
    /** Scratch of the command being read: nothing changes until it is whole. */
    private readonly _input: Float64Array
    private readonly _inputVelocities: Float64Array
    private readonly _inputGiven: Uint8Array
    /** The start state handed to `Channel.launch`, which copies it. */
    private readonly _from = { value: 0, velocity: 0 }
    /** Frozen views of `_values` and `_targets`, built on first read. */
    private _valueRecord: Readonly<G> | null
    private _targetRecord: Readonly<G> | null
    private _command = NO_COMMAND
    /** The follower's time (seconds): advanced only by frames. */
    private _time = 0
    private _subscribed = false
    /** Time origin (ms) the first update of a velocity-seeded run consumes. */
    private _origin: number | null = null
    /** Settled during the last update: the commit lands and resolves. */
    private _settling = false
    private _run: ((result: RunResult) => void) | null = null
    private _disposed = false
    /**
     * When the current value became true (the clock's `now()` domain):
     * construction, a `jump()` or landing, or the frame that advanced it.
     * `null` on a clock that does not measure time.
     */
    private _valueAt: number | null

    constructor(initial: G, options: FollowOptions) {
        const parsed = parseFollowInitial<G>(initial, 'follow')
        const spring = resolveFollowSpring(options.spring, 'follow')
        const tolerance = resolveFollowTolerance(options.tolerance, 'follow')
        this._reducedMotion = resolveFollowReducedMotion(
            options.reducedMotion,
            'follow'
        )
        this._clock = options.clock ?? defaultClock
        this._timed = isTimedClock(this._clock) ? this._clock : null
        this._valueAt = this._timed ? this._timed.now() : null
        const keys = parsed.keys
        const count = keys.length
        this._keys = keys
        this._plan = createValueStylePlan(keys)
        this._motion = { kind: 'spring', spring }
        const snapshot = lazyTolerance(tolerance)
        this._channels = keys.map((key) =>
            internalChannel(parsed.value[key]!, tolerance, snapshot)
        )
        this._values = new Float64Array(count)
        for (let i = 0; i < count; i++)
            this._values[i] = parsed.value[keys[i]!]!
        this._targets = this._values.slice()
        this._velocities = new Float64Array(count)
        this._given = new Uint8Array(count)
        this._input = new Float64Array(count)
        this._inputVelocities = new Float64Array(count)
        this._inputGiven = new Uint8Array(count)
        this._valueRecord = parsed.value
        this._targetRecord = parsed.value
        this._zeros = parsed.zeros
    }

    get value(): Readonly<G> {
        return (this._valueRecord ??= this._record(this._values))
    }

    get velocity(): Readonly<G> {
        if (this.status === 'IDLE' || this._command === LAND) return this._zeros
        // a command not launched yet starts at this time with its velocity
        const velocity: Record<string, number> = {}
        for (let i = 0; i < this._keys.length; i++)
            velocity[this._keys[i]!] =
                this._given[i] === 0
                    ? this._channels[i]!.velocityAt(this._time)
                    : this._velocities[i]!
        return Object.freeze(velocity) as Readonly<G>
    }

    get target(): Readonly<G> {
        return (this._targetRecord ??= this._record(this._targets))
    }

    get status(): FollowStatus {
        if (this._disposed) return 'IDLE'
        return this._subscribed ? 'PLAYING' : 'IDLE'
    }

    get disposed(): boolean {
        return this._disposed
    }

    set(target: Partial<G>, options?: FollowSetOptions<G>): Promise<RunResult> {
        const input = this._input
        input.set(this._targets)
        readFollowRecord(
            target,
            this._keys,
            'set',
            'value',
            'follow',
            input,
            null
        )
        const velocity = options?.velocity
        const inputGiven = this._inputGiven
        inputGiven.fill(0)
        if (velocity !== undefined) {
            readFollowRecord(
                velocity,
                this._keys,
                'set',
                'velocity',
                'follow',
                this._inputVelocities,
                inputGiven
            )
        }
        if (this._disposed) {
            if (__ANI_DEV__) {
                devWarn(
                    'ANI_DEV_DISPOSED_USE',
                    '[follow] `set()` on a disposed follower is a no-op.',
                    devKey(this, 'set')
                )
            }
            return Promise.resolve('disposed')
        }
        // from idle every key rests: the given velocities are the whole seed
        const fromIdle = this.status === 'IDLE'
        const seeded = this._inputSeeded()
        if (fromIdle && !seeded && sameLanes(input, this._targets)) {
            return Promise.resolve('ended')
        }
        this._targets.set(input)
        this._targetRecord = null
        this._interrupt()
        const promise = new Promise<RunResult>((resolve) => {
            this._run = resolve
        })
        this._settling = false
        if (
            this._reducedMotion === 'jump' &&
            prefersReducedMotion(this._clock)
        ) {
            // the running spring stops where it is; the next commit lands
            for (let i = 0; i < this._keys.length; i++)
                this._channels[i]!.jump(this._values[i]!)
            this._command = LAND
            this._given.fill(0)
            this._subscribe()
            return promise
        }
        for (let i = 0; i < inputGiven.length; i++) {
            if (inputGiven[i] === 0) continue
            this._velocities[i] = this._inputVelocities[i]!
            this._given[i] = 1
        }
        this._command = LAUNCH
        // D9: a velocity from idle is the motion the value had when it became
        // true, so the run continues from that instant (at most one frame back)
        this._origin = fromIdle && this._timed && seeded ? this._valueAt : null
        this._subscribe()
        return promise
    }

    jump(value: Partial<G>): void {
        const input = this._input
        input.set(this._values)
        readFollowRecord(
            value,
            this._keys,
            'jump',
            'value',
            'follow',
            input,
            null
        )
        if (this._disposed) {
            if (__ANI_DEV__) {
                devWarn(
                    'ANI_DEV_DISPOSED_USE',
                    '[follow] `jump()` on a disposed follower is a no-op.',
                    devKey(this, 'jump')
                )
            }
            return
        }
        this._interrupt()
        this._command = NO_COMMAND
        this._given.fill(0)
        this._settling = false
        this._origin = null
        this._targets.set(input)
        this._targetRecord = null
        this._unsubscribe()
        this._land(input)
    }

    bind(
        target: { style: CSSStyleDeclaration } | HTMLElement,
        options?: { resolver?: Resolver<Record<string, number>> }
    ): () => void {
        if (this._disposed) {
            if (__ANI_DEV__) {
                devWarn(
                    'ANI_DEV_DISPOSED_USE',
                    '[follow] `bind()` on a disposed follower is a no-op.',
                    devKey(this, 'bind')
                )
            }
            return () => undefined
        }
        const binding: Binding = {
            writer: createStyleWriter(target),
            resolver: options?.resolver,
        }
        this._bindings.add(binding)
        this._write(binding)
        return () => {
            if (!this._bindings.delete(binding)) return
            binding.writer.release()
        }
    }

    onUpdate(listener: (frame: FollowFrame<G>) => void): () => void {
        if (this._disposed) {
            if (__ANI_DEV__) {
                devWarn(
                    'ANI_DEV_DISPOSED_USE',
                    '[follow] `onUpdate()` on a disposed follower is a no-op.',
                    devKey(this, 'onUpdate')
                )
            }
            return () => undefined
        }
        return addNotifier(this._notifier, listener)
    }

    dispose(): void {
        if (this._disposed) return
        this._disposed = true
        this._unsubscribe()
        this._command = NO_COMMAND
        this._given.fill(0)
        this._bindings.forEach(releaseBinding, null, null)
        this._bindings.clear()
        clearNotifier(this._notifier)
        const run = this._run
        this._run = null
        run?.('disposed')
    }

    /** @private The clock's update phase: launch the frame's commands, advance. */
    update(dt: number): void {
        if (this._disposed || !this._subscribed || this._command === LAND)
            return
        if (this._command === LAUNCH) this._launch()
        let delta = dt
        if (this._origin !== null && this._timed) {
            delta = this._timed.startDelta(this._origin)
        }
        this._origin = null
        this._time += delta
        const time = this._time
        const channels = this._channels
        const values = this._values
        let settled = true
        for (let i = 0; i < channels.length; i++) {
            const c = channels[i]!
            values[i] = c.valueAt(time)
            if (!c.settledAt(time)) settled = false
        }
        this._valueRecord = null
        if (this._timed) this._valueAt = this._timed.now()
        this._settling = settled
    }

    /** @private The clock's commit phase: land, write and notify. */
    commit(): void {
        if (this._disposed || !this._subscribed) return
        if (this._command === LAND) {
            this._command = NO_COMMAND
            this._unsubscribe()
            this._land(this._targets)
            this._resolve('ended')
            return
        }
        if (this._settling) {
            this._settling = false
            this._unsubscribe()
            for (let i = 0; i < this._channels.length; i++)
                this._channels[i]!.jump(this._values[i]!)
        }
        this._bindings.forEach(writeBinding, this, null)
        this._notify()
        if (!this._subscribed) this._resolve('ended')
    }

    /**
     * Launches, at the follower's current time, every key whose target
     * changed or whose velocity a command gave, from its current value and
     * velocity (C-6.2). A key with neither keeps its leg: a spring is
     * time-invariant, so the same target from the same state is the same
     * trajectory, and relaunching it would only re-round it.
     */
    private _launch(): void {
        this._command = NO_COMMAND
        const time = this._time
        const from = this._from
        for (let i = 0; i < this._channels.length; i++) {
            const c = this._channels[i]!
            const given = this._given[i] !== 0
            const to = this._targets[i]!
            if (!given && to === c.target) continue
            from.value = c.valueAt(time)
            from.velocity = given ? this._velocities[i]! : c.velocityAt(time)
            c.launch(to, time, this._motion, from)
        }
        this._given.fill(0)
    }

    private _subscribe(): void {
        if (this._subscribed) return
        this._subscribed = true
        this._clock.subscribe(this)
    }

    private _unsubscribe(): void {
        if (!this._subscribed) return
        this._subscribed = false
        this._clock.unsubscribe(this)
    }

    /** Resolves the running `set` as `interrupted`, if any. */
    private _interrupt(): void {
        const run = this._run
        this._run = null
        run?.('interrupted')
    }

    private _resolve(result: RunResult): void {
        const run = this._run
        this._run = null
        run?.(result)
    }

    /** Puts every key at `lanes` now: written and notified at once. */
    private _land(lanes: Float64Array): void {
        for (let i = 0; i < this._channels.length; i++)
            this._channels[i]!.jump(lanes[i]!)
        this._values.set(lanes)
        this._valueRecord = null
        if (this._timed) this._valueAt = this._timed.now()
        this._bindings.forEach(writeBinding, this, null)
        this._notify()
    }

    /**
     * Writes one binding. Without a resolver it takes the frame-clock value
     * path (C-12.1); a resolver maps a value to any declaration and text, so
     * it keeps the sheet path.
     */
    private _write(binding: Binding): void {
        try {
            if (binding.resolver === undefined) {
                binding.writer.writeValues(this._plan, this._values)
            } else {
                binding.writer.write(
                    createStyleSheet(
                        this.value as Record<string, number>,
                        binding.resolver
                    )
                )
            }
        } catch (error) {
            reportAsync(error)
        }
    }

    private _notify(): void {
        if (notifierSize(this._notifier) === 0) return
        emitNotifier(this._notifier, {
            state: this.value,
            status: this.status,
        })
    }

    /** Whether the command being read gives a non-zero velocity. */
    private _inputSeeded(): boolean {
        for (let i = 0; i < this._inputGiven.length; i++) {
            if (this._inputGiven[i] !== 0 && this._inputVelocities[i] !== 0)
                return true
        }
        return false
    }

    /** A frozen record of `lanes` by key. */
    private _record(lanes: Float64Array): Readonly<G> {
        const record: Record<string, number> = {}
        for (let i = 0; i < this._keys.length; i++)
            record[this._keys[i]!] = lanes[i]!
        return Object.freeze(record) as Readonly<G>
    }
}

/** Writes `binding` (a `forEach` callback, so a pass allocates no closure). */
function writeBinding<G extends Record<string, number>>(
    owner: FollowerImpl<G>,
    binding: Binding
): void {
    owner['_write'](binding)
}

function releaseBinding(_: null, binding: Binding): void {
    binding.writer.release()
}

function sameLanes(a: Float64Array, b: Float64Array): boolean {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
    return true
}
