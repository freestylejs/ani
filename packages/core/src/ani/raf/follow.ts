import { prefersReducedMotion, type RunResult } from '~/ani/core'
import { devKey, devWarn } from '~/dev'
import { type Channel, type ChannelMotion, channel } from '~/engine/channel'
import { createAniError } from '~/error'
import { numericError } from '~/error/numeric'
import {
    type Animatable,
    type AnimationClockInterface,
    defaultClock,
    isTimedClock,
    type TimedClock,
} from '~/loop'
import { type Spring, type SpringOptions, springOf } from '~/physics/spring'
import { createStyleSheet, type Resolver } from '~/style/create_sheet'
import { createStyleWriter, type StyleWriter } from '~/style/writer'

declare const __ANI_DEV__: boolean

/** When a follower counts as settled, in its keys' units (ARCHITECTURE C-6.1). */
export interface FollowTolerance {
    /** @default 1e-3 */
    readonly position?: number
    /** Units per second. @default 1e-3 */
    readonly speed?: number
}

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

export interface FollowSetOptions<G extends Record<string, number>> {
    /**
     * Velocity per key in units per second, replacing the carried velocity of
     * the given keys (the other keys keep theirs).
     */
    velocity?: Partial<G>
}

export interface FollowFrame<G extends Record<string, number>> {
    /** Current value. Shared by every listener of one notification: read-only. */
    state: Readonly<G>
    status: FollowStatus
}

export type FollowStatus = 'IDLE' | 'PLAYING'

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

const DEFAULT_SPRING: SpringOptions = Object.freeze({
    duration: 0.5,
    bounce: 0,
})
const DEFAULT_TOLERANCE = 1e-3

function describe(value: unknown): string {
    return Array.isArray(value)
        ? 'array'
        : value === null
          ? 'null'
          : typeof value
}

function resolveFollowReducedMotion(policy: unknown): 'jump' | 'ignore' {
    if (policy === undefined || policy === 'jump') return 'jump'
    if (policy === 'ignore') return 'ignore'
    if (
        typeof policy === 'object' &&
        policy !== null &&
        'maxDuration' in policy
    ) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? `[follow] \`reducedMotion\` must be 'jump' or 'ignore'; a spring has no duration, received ${JSON.stringify(policy)}.`
                : ''
        )
    }
    throw createAniError(
        TypeError,
        'ANI_INVALID_OPTIONS',
        __ANI_DEV__
            ? `[follow] \`reducedMotion\` must be 'jump' or 'ignore', received ${String(policy)}.`
            : ''
    )
}

function resolveSpring(source: unknown): Spring {
    return springOf(source as SpringOptions | Spring, 'follow')
}

function resolveTolerance(source: unknown): {
    position: number
    speed: number
} {
    if (source === undefined)
        return { position: DEFAULT_TOLERANCE, speed: DEFAULT_TOLERANCE }
    if (typeof source !== 'object' || source === null) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? `[follow] \`tolerance\` must be { position?, speed? }, received ${describe(source)}.`
                : ''
        )
    }
    const { position = DEFAULT_TOLERANCE, speed = DEFAULT_TOLERANCE } =
        source as FollowTolerance
    for (const [name, value] of [
        ['position', position],
        ['speed', speed],
    ] as const) {
        if (
            typeof value !== 'number' ||
            !Number.isFinite(value) ||
            value <= 0
        ) {
            throw numericError(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `[follow] \`tolerance.${name}\` must be a finite number > 0, received ${String(value)}.`
                    : '',
                value
            )
        }
    }
    return { position, speed }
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

/**
 * The follower: one closed-form `Channel` per key (ARCHITECTURE C-6.2) on the
 * follower's own time, which advances only by the clock's frames. A `set`
 * between frames starts at the last frame's time, as a timeline's run does;
 * from idle with a velocity it starts at the instant the value became true
 * (C-6.3, D9).
 */
class FollowerImpl<G extends Record<string, number>>
    implements Follower<G>, Animatable
{
    private readonly _clock: AnimationClockInterface
    /** The clock when it measures time, else `null`: no time origin (D9). */
    private readonly _timed: TimedClock | null
    private readonly _reducedMotion: 'jump' | 'ignore'
    private readonly _keys: readonly string[]
    private readonly _zeros: Readonly<G>
    private readonly _channels: readonly Channel[]
    private readonly _motion: ChannelMotion
    private readonly _listeners = new Set<(frame: FollowFrame<G>) => void>()
    private readonly _bindings = new Set<Binding>()
    /** The follower's time (seconds): advanced only by frames. */
    private _time = 0
    private _value: Readonly<G>
    private _target: Readonly<G>
    private _subscribed = false
    /** Time origin (ms) the first update of a velocity-seeded run consumes. */
    private _origin: number | null = null
    /** Settled during the last update: the commit lands and resolves. */
    private _settling = false
    private _run: ((result: RunResult) => void) | null = null
    /** Reduced motion: the target the next commit lands on. */
    private _pendingJump: Readonly<G> | null = null
    private _disposed = false
    /**
     * When the current value became true (the clock's `now()` domain):
     * construction, a `jump()` or landing, or the frame that advanced it.
     * `null` on a clock that does not measure time.
     */
    private _valueAt: number | null

    constructor(initial: G, options: FollowOptions) {
        if (
            typeof initial !== 'object' ||
            initial === null ||
            Array.isArray(initial)
        ) {
            throw createAniError(
                TypeError,
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `[follow] \`initial\` must be a record of numbers, received ${describe(initial)}.`
                    : ''
            )
        }
        const keys = Object.keys(initial)
        const start: Record<string, number> = {}
        const zeros: Record<string, number> = {}
        for (const key of keys) {
            if (key === '__proto__') {
                throw createAniError(
                    TypeError,
                    'ANI_INVALID_OPTIONS',
                    __ANI_DEV__
                        ? '[follow] `__proto__` can not be used as a property name.'
                        : ''
                )
            }
            const value = (initial as Record<string, unknown>)[key]
            if (typeof value !== 'number' || !Number.isFinite(value)) {
                throw numericError(
                    'ANI_INVALID_OPTIONS',
                    __ANI_DEV__
                        ? `[follow] \`initial\` "${key}" must be a finite number, received ${String(value)}.`
                        : '',
                    value
                )
            }
            start[key] = value
            zeros[key] = 0
        }
        const spring = resolveSpring(options.spring ?? DEFAULT_SPRING)
        const tolerance = resolveTolerance(options.tolerance)
        this._reducedMotion = resolveFollowReducedMotion(options.reducedMotion)
        this._clock = options.clock ?? defaultClock
        this._timed = isTimedClock(this._clock) ? this._clock : null
        this._valueAt = this._timed ? this._timed.now() : null
        this._keys = keys
        this._motion = { kind: 'spring', spring }
        this._channels = keys.map((key) => channel(start[key]!, tolerance))
        this._value = Object.freeze(start) as Readonly<G>
        this._target = this._value
        this._zeros = Object.freeze(zeros) as Readonly<G>
    }

    get value(): Readonly<G> {
        return this._value
    }

    get velocity(): Readonly<G> {
        if (this.status === 'IDLE' || this._pendingJump !== null)
            return this._zeros
        const velocity: Record<string, number> = {}
        for (let i = 0; i < this._keys.length; i++)
            velocity[this._keys[i]!] = this._channels[i]!.velocityAt(this._time)
        return Object.freeze(velocity) as Readonly<G>
    }

    get target(): Readonly<G> {
        return this._target
    }

    get status(): FollowStatus {
        if (this._disposed) return 'IDLE'
        return this._subscribed ? 'PLAYING' : 'IDLE'
    }

    get disposed(): boolean {
        return this._disposed
    }

    set(target: Partial<G>, options?: FollowSetOptions<G>): Promise<RunResult> {
        const merged = this._merge(this._target, target, 'set')
        const carried = this._overrideVelocity(options?.velocity)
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
        const fromIdle = this.status === 'IDLE'
        if (
            fromIdle &&
            this._equal(merged, this._target) &&
            (carried === null || this._equal(carried, this._zeros))
        ) {
            return Promise.resolve('ended')
        }
        const seed = carried ?? this.velocity
        this._target = merged
        this._interrupt()
        const promise = new Promise<RunResult>((resolve) => {
            this._run = resolve
        })
        if (
            this._reducedMotion === 'jump' &&
            prefersReducedMotion(this._clock)
        ) {
            // the running spring stops where it is; the next commit lands
            for (let i = 0; i < this._keys.length; i++)
                this._channels[i]!.jump(this._value[this._keys[i]!]!)
            this._pendingJump = merged
            this._settling = false
            this._subscribe()
            return promise
        }
        const time = this._time
        for (let i = 0; i < this._keys.length; i++) {
            const key = this._keys[i]!
            this._channels[i]!.launch(merged[key]!, time, this._motion, {
                value: this._channels[i]!.valueAt(time),
                velocity: seed[key]!,
            })
        }
        this._settling = false
        // D9: a velocity from idle is the motion the value had when it became
        // true, so the run continues from that instant (at most one frame back)
        this._origin =
            fromIdle && this._timed && !this._equal(seed, this._zeros)
                ? this._valueAt
                : null
        this._subscribe()
        return promise
    }

    jump(value: Partial<G>): void {
        const merged = this._merge(this._value, value, 'jump')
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
        this._pendingJump = null
        this._settling = false
        this._origin = null
        this._target = merged
        this._unsubscribe()
        this._land(merged)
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
        this._listeners.add(listener)
        return () => {
            this._listeners.delete(listener)
        }
    }

    dispose(): void {
        if (this._disposed) return
        this._disposed = true
        this._unsubscribe()
        this._pendingJump = null
        for (const binding of this._bindings) binding.writer.release()
        this._bindings.clear()
        this._listeners.clear()
        const run = this._run
        this._run = null
        run?.('disposed')
    }

    /** @private The clock's update phase: advance the follower's time. */
    update(dt: number): void {
        if (this._disposed || !this._subscribed || this._pendingJump !== null)
            return
        let delta = dt
        if (this._origin !== null && this._timed) {
            delta = this._timed.startDelta(this._origin)
        }
        this._origin = null
        this._time += delta
        const time = this._time
        let settled = true
        const next: Record<string, number> = {}
        for (let i = 0; i < this._keys.length; i++) {
            const c = this._channels[i]!
            next[this._keys[i]!] = c.valueAt(time)
            if (!c.settledAt(time)) settled = false
        }
        this._value = Object.freeze(next) as Readonly<G>
        if (this._timed) this._valueAt = this._timed.now()
        this._settling = settled
    }

    /** @private The clock's commit phase: land, write and notify. */
    commit(): void {
        if (this._disposed || !this._subscribed) return
        const landing = this._pendingJump
        if (landing !== null) {
            this._pendingJump = null
            this._unsubscribe()
            this._land(landing)
            this._resolve('ended')
            return
        }
        if (this._settling) {
            this._settling = false
            this._unsubscribe()
            for (let i = 0; i < this._keys.length; i++)
                this._channels[i]!.jump(this._value[this._keys[i]!]!)
        }
        for (const binding of this._bindings) this._write(binding)
        this._notify()
        if (!this._subscribed) this._resolve('ended')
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

    /** Puts every key at `value` now: written and notified at once. */
    private _land(value: Readonly<G>): void {
        for (let i = 0; i < this._keys.length; i++)
            this._channels[i]!.jump(value[this._keys[i]!]!)
        this._value = value
        if (this._timed) this._valueAt = this._timed.now()
        for (const binding of this._bindings) this._write(binding)
        this._notify()
    }

    private _write(binding: Binding): void {
        try {
            binding.writer.write(
                createStyleSheet(
                    this._value as Record<string, number>,
                    binding.resolver
                )
            )
        } catch (error) {
            queueMicrotask(() => {
                throw error
            })
        }
    }

    private _notify(): void {
        if (this._listeners.size === 0) return
        const payload: FollowFrame<G> = {
            state: this._value,
            status: this.status,
        }
        for (const listener of [...this._listeners]) {
            if (this._disposed) return
            try {
                listener(payload)
            } catch (error) {
                queueMicrotask(() => {
                    throw error
                })
            }
        }
    }

    /** Validated copy of `base` with `partial` laid over it, frozen. */
    private _merge(
        base: Readonly<G>,
        partial: unknown,
        method: string
    ): Readonly<G> {
        const changes = this._validate(partial, method, 'value')
        const merged: Record<string, number> = {}
        for (const key of this._keys) {
            merged[key] = key in changes ? changes[key]! : base[key]!
        }
        return Object.freeze(merged) as Readonly<G>
    }

    /** Velocity of a `set` with `velocity` laid over the carried one, or `null`. */
    private _overrideVelocity(velocity: unknown): Readonly<G> | null {
        if (velocity === undefined) return null
        const changes = this._validate(velocity, 'set', 'velocity')
        const carried = this.velocity
        const merged: Record<string, number> = {}
        for (const key of this._keys) {
            merged[key] = key in changes ? changes[key]! : carried[key]!
        }
        return Object.freeze(merged) as Readonly<G>
    }

    private _validate(
        input: unknown,
        method: string,
        what: string
    ): Record<string, number> {
        if (
            typeof input !== 'object' ||
            input === null ||
            Array.isArray(input)
        ) {
            throw createAniError(
                TypeError,
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[follow] \`${method}()\` ${what} must be a record of numbers, received ${describe(input)}.`
                    : ''
            )
        }
        const changes = Object.create(null) as Record<string, number>
        const record = input as Record<string, unknown>
        for (const key of Object.keys(record)) {
            if (!this._keys.includes(key)) {
                throw createAniError(
                    TypeError,
                    'ANI_INVALID_CONFIG',
                    __ANI_DEV__
                        ? `[follow] \`${method}()\` received unknown key "${key}"; keys are fixed by \`initial\` (${this._keys.join(', ')}).`
                        : ''
                )
            }
            const entry = record[key]
            if (typeof entry !== 'number' || !Number.isFinite(entry)) {
                throw numericError(
                    'ANI_INVALID_CONFIG',
                    __ANI_DEV__
                        ? `[follow] \`${method}()\` ${what} "${key}" must be a finite number, received ${String(entry)}.`
                        : '',
                    entry
                )
            }
            changes[key] = entry
        }
        return changes
    }

    private _equal(a: Readonly<G>, b: Readonly<G>): boolean {
        for (const key of this._keys) {
            if (a[key] !== b[key]) return false
        }
        return true
    }
}
