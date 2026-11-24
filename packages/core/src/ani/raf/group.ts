import type { AniGroup, Groupable, RunResult } from '~/ani/core'
import {
    prefersReducedMotion,
    type ReducedMotionPolicy,
    resolveReducedMotionPolicy,
    TimelineBase,
} from '~/ani/core'
import { compilePlan } from '~/ani/core/plan_runtime'
import { createAniError } from '~/error'
import { numericError } from '~/error/numeric'
import {
    type Animatable,
    type AnimationClockInterface,
    defaultClock,
} from '~/loop'
import type { AnimationNode } from '~/nodes'
import type { Resolver } from '~/style/create_sheet'
import { createStyleWriter, type StyleWriter } from '~/style/writer'
import { END_TOLERANCE } from '~/utils/time'
import { GroupBindings } from './group_bindings'
import {
    assertGroupPlayConfig,
    checkGroupOffset,
    finishGroupPreparation,
    groupDuration,
    NO_SEED,
    type Prepared,
    prepareGroupPrelude,
    type Run,
    resolveGroupCount,
    resolveGroupVelocitySeed,
    type SeedInfo,
} from './group_prepare'
import { warnDisposed } from './guards'
import { motionSpeed, shouldJump } from './motion_policy'
import {
    addNotifier,
    clearNotifier,
    createNotifier,
    emitNotifier,
    invalidateNotifier,
    notifierSize,
} from './notifier'
import { RunTracker } from './run'
import { isFiniteNumber } from './shared'
import type { TimelineStatus } from './timeline'

declare const __ANI_DEV__: boolean

export interface RafGroupOptions {
    /**
     * Clock the group subscribes to. Defaults to the shared clock.
     */
    clock?: AnimationClockInterface
    /**
     * Start offset of target `i` in seconds: a constant step (`i * stagger`) or
     * a function of the target index and the target count. Default `0`.
     */
    stagger?: number | ((index: number, count: number) => number)
    /**
     * What a `play()` does while the clock reports `reducedMotion`. The
     * preference is read once at the start of each `play()`.
     * @default 'jump'
     */
    reducedMotion?: ReducedMotionPolicy
}

export interface RafGroupPlayConfig<G extends Groupable> {
    /**
     * Starting value of every target, or a function of the target index.
     */
    from: G | ((index: number) => G)
    /**
     * Number of targets. Defaults to the length of live array bindings
     * (`bind(targets)`); `bindAt` bindings never set the count. Pass `count`
     * when you bind with `bindAt`. Required (a positive integer) when no array
     * of targets is bound.
     */
    count?: number
    /**
     * Dynamic target overrides, one per segment node as written in the tree
     * (the child of a loop counts once).
     */
    keyframes?: Array<G | 'keep'>
    /**
     * Dynamic duration overrides, one per segment node as written in the tree
     * (the child of a loop counts once).
     */
    durations?: Array<number | 'keep'>
    /**
     * Additional runs of the whole group (offsets included).
     */
    repeat?: number
    /**
     * Delay before the run starts, in seconds.
     */
    delay?: number
    /**
     * Initial velocity per value, in units per second. Seeds every target.
     * Without it, a target inherits its own current velocity when it
     * interrupts a `PLAYING` run.
     */
    velocity?: Partial<G>
}

export interface RafGroupBindOptions {
    /**
     * Maps animated values to style declarations.
     */
    resolver?: Resolver<Record<string, number>>
}

export interface RafGroupFrame<G extends Groupable> {
    /**
     * One frozen state per target. Shared (same array) by every listener of
     * one notification: treat it as read-only.
     */
    states: ReadonlyArray<Readonly<AniGroup<G>>>
    status: TimelineStatus
}

export interface RafGroup<G extends Groupable> {
    /** Lifecycle status; `PLAYING` until the last target finished. */
    readonly status: TimelineStatus
    /** Plan duration plus the largest offset, in seconds (one run). */
    readonly duration: number
    /** Targets of the current run, `0` before `play()`. */
    readonly count: number
    /**
     * Starts a run, interrupting the current one. Invalid input throws
     * synchronously and leaves the group untouched.
     */
    play(config: RafGroupPlayConfig<G>): Promise<RunResult>
    /** Pauses a `PLAYING` group. */
    pause(): void
    /** Resumes a `PAUSED` group. */
    resume(): void
    /** Jumps to a group time (clamped to `[0, duration]`), pauses and notifies once. */
    seek(time: number): void
    /** Back to `IDLE`: stops the run and clears every value. */
    reset(): void
    /** Stops the group for good: leaves the clock and drops bindings and listeners. */
    dispose(): void
    /** `true` once `dispose()` ran. */
    readonly disposed: boolean
    /** Frozen snapshot of one target, `null` out of range or before `play()`. */
    valueAt(index: number): Readonly<AniGroup<G>> | null
    /**
     * Writes element `i` of `targets` with target `i`, changed declarations
     * only. Returns an unbind function (idempotent, written styles are kept).
     */
    bind(
        targets: ArrayLike<{ style: CSSStyleDeclaration }>,
        options?: RafGroupBindOptions
    ): () => void
    /**
     * Writes `target` with the value of target `index`, changed declarations
     * only. Returns an unbind function (idempotent, written styles are kept).
     */
    bindAt(
        index: number,
        target: { style: CSSStyleDeclaration } | HTMLElement,
        options?: RafGroupBindOptions
    ): () => void
    /**
     * Subscribes to updates: once per frame in the commit phase (after the
     * bound styles are written) and synchronously on `play`, `seek`, `reset`.
     * @returns Unsubscribe.
     */
    onUpdate(listener: (frame: RafGroupFrame<G>) => void): () => void
}

type Listener<G extends Groupable> = (frame: RafGroupFrame<G>) => void
/** Largest array index: `bindAt` keeps its writer at that position of a sparse array. */
const MAX_INDEX = 2 ** 32 - 2

class RafAniGroup<G extends Groupable>
    extends TimelineBase<G>
    implements RafGroup<G>, Animatable
{
    private readonly _clock: AnimationClockInterface
    private readonly _reducedMotion: ReducedMotionPolicy
    private readonly _stagger:
        | number
        | ((index: number, count: number) => number)
    private readonly _planDuration: number
    private _speed = 1

    private _status: TimelineStatus = 'IDLE'
    private _disposed = false
    private _run: Run | null = null
    private _groupTime = 0
    private _delay = 0
    private _remainingRepeats = 0
    private _advanced = false
    readonly #runTracker = new RunTracker()

    readonly #notifier = createNotifier<RafGroupFrame<G>>()
    readonly #binder = new GroupBindings()
    /** Array bindings (`bind`): the binder's exact Set, kept for the hot guard. */
    private readonly _bindings: ReadonlySet<GroupBindings['atBindings'][number]>
    /** `bindAt` bindings: the binder's exact insertion-order array. */
    private readonly _atBindings: readonly GroupBindings['atBindings'][number][]
    /** Dense `bindAt` writers: the binder's exact writer array. */
    private readonly _atWriters: ReadonlyArray<StyleWriter | undefined>

    constructor(rootNode: AnimationNode<G>, options: RafGroupOptions = {}) {
        super(rootNode)
        const stagger = options.stagger ?? 0
        if (typeof stagger !== 'function') checkGroupOffset(stagger, 0)
        this._stagger = stagger
        this._clock = options.clock ?? defaultClock
        this._reducedMotion = resolveReducedMotionPolicy(options.reducedMotion)
        this._planDuration = this._buildExecutionPlan().duration
        this._bindings = this.#binder.bindings
        this._atBindings = this.#binder.atBindings
        this._atWriters = this.#binder.atWriters

        this.play = this.play.bind(this)
        this.pause = this.pause.bind(this)
        this.resume = this.resume.bind(this)
        this.seek = this.seek.bind(this)
        this.reset = this.reset.bind(this)
        this.dispose = this.dispose.bind(this)
        this.valueAt = this.valueAt.bind(this)
        this.bind = this.bind.bind(this)
        this.bindAt = this.bindAt.bind(this)
        this.onUpdate = this.onUpdate.bind(this)
    }

    public get status(): TimelineStatus {
        return this._status
    }

    public override get duration(): number {
        return this._run ? this._run.duration : this._planDuration
    }

    public get count(): number {
        return this._run ? this._run.count : 0
    }

    // ---- run preparation (no state is touched)

    /** Current velocity of every lane of one runtime of `run` (0 when idle). */
    private _runtimeVelocity(run: Run, index: number): number[] {
        const runtime = run.runtimes[index]!
        const out = new Array<number>(run.laneCount).fill(0)
        const dt = run.lastDt[index]!
        if (run.done[index] || dt <= 0) return out
        for (let k = 0; k < run.laneCount; k++) {
            const v = runtime.velocities[k]!
            const perPlanSecond = Number.isNaN(v)
                ? (runtime.values[k]! - runtime.previous[k]!) / dt
                : v
            out[k] = perPlanSecond * this._speed
        }
        return out
    }

    /**
     * Interrupt seeds: each target's current velocity re-expressed in the new
     * `from` layout. `null` when there is nothing to inherit.
     */
    private _inheritor(
        keys: readonly string[] | null,
        laneCount: number
    ): ((index: number) => SeedInfo) | null {
        const old = this._run
        if (!old || this._status !== 'PLAYING' || !this._advanced) return null
        if ((keys === null) !== (old.keys === null)) return null
        const oldLane = old.keys
            ? new Map(old.keys.map((key, i) => [key, i]))
            : null
        const cache = new Array<SeedInfo | undefined>(old.runtimes.length)
        return (index) => {
            if (index >= old.count) return NO_SEED
            const r = old.runtimeOf[index]!
            let info = cache[r]
            if (info === undefined) {
                const velocity = this._runtimeVelocity(old, r)
                const seed = new Array<number>(laneCount).fill(0)
                let moving = false
                for (let k = 0; k < laneCount; k++) {
                    const lane = oldLane ? oldLane.get(keys![k]!) : k
                    const v = lane === undefined ? undefined : velocity[lane]
                    if (isFiniteNumber(v) && v !== 0) {
                        seed[k] = v
                        moving = true
                    }
                }
                info = moving ? { seed, key: seed.join(',') } : NO_SEED
                cache[r] = info
            }
            return info
        }
    }

    private _prepare(
        config: RafGroupPlayConfig<G>,
        policy: ReducedMotionPolicy,
        reduced: boolean
    ): Prepared {
        assertGroupPlayConfig(config)
        const requestedCount = config.count
        const count = resolveGroupCount(
            requestedCount,
            requestedCount === undefined ? this.#binder.boundCount() : 0
        )
        const prelude = prepareGroupPrelude(config, count, this._stagger)

        const { plan, duration: planDuration } = this._buildExecutionPlan(
            config.keyframes,
            config.durations
        )
        const compiled = compilePlan(plan, prelude.keys, prelude.laneCount)
        const fixed =
            config.velocity === undefined
                ? null
                : resolveGroupVelocitySeed(
                      config.velocity,
                      prelude.keys,
                      prelude.laneCount
                  )
        const inherit =
            fixed === null
                ? this._inheritor(prelude.keys, prelude.laneCount)
                : null
        const duration = groupDuration(planDuration, prelude.offsets)
        const speed = motionSpeed(policy, reduced, duration)

        return finishGroupPreparation(
            prelude,
            compiled,
            planDuration,
            duration,
            fixed,
            inherit,
            speed,
            config.repeat
        )
    }

    // ---- evaluation

    private _touch(run: Run, runtime: number): void {
        run.rev[runtime]!++
        run.snapshots[runtime] = null
        if (run.dirty[runtime]) return
        run.dirty[runtime] = 1
        run.changed.push(runtime)
    }

    /**
     * Evaluates the runtimes at group `time`. Incremental (a frame): targets
     * that have not started or are done are skipped. `full` (seek, wrapped
     * repeats): every runtime is evaluated or reset.
     */
    private _evaluate(run: Run, time: number, dt: number, full: boolean): void {
        const { runtimes, offsets, done, planDuration } = run
        let doneCount = full ? 0 : run.doneCount
        for (let r = 0; r < runtimes.length; r++) {
            if (!full && done[r]) continue
            const runtime = runtimes[r]!
            let local = time - offsets[r]!
            if (local < 0) {
                if (full) {
                    runtime.reset()
                    done[r] = 0
                    run.lastDt[r] = 0
                    this._touch(run, r)
                }
                continue
            }
            const atEnd = local >= planDuration - END_TOLERANCE
            if (atEnd) local = planDuration
            const step = dt < local ? dt : local
            runtime.evaluate(local, step)
            run.lastDt[r] = step
            this._touch(run, r)
            if (atEnd || runtime.finished) {
                done[r] = 1
                doneCount++
            } else {
                done[r] = 0
            }
        }
        run.doneCount = doneCount
    }

    /** Back to group time zero: every target shows its `from` again. */
    private _restart(run: Run): void {
        for (let r = 0; r < run.runtimes.length; r++) {
            run.runtimes[r]!.reset()
            run.done[r] = 0
            run.lastDt[r] = 0
            this._touch(run, r)
        }
        run.doneCount = 0
        this._groupTime = 0
        this._advanced = false
    }

    /**
     * @private Internal clock subscription callback. Computes only: bound
     * targets are written and listeners called in `commit()`.
     */
    update(dt: number): void {
        const run = this._run
        if (this._status !== 'PLAYING' || !run) return

        if (this._delay > 0) {
            this._delay -= dt
            if (this._delay <= 0) {
                dt = -this._delay
                this._delay = 0
            } else {
                return
            }
        }

        this._advance(run, dt * this._speed)
    }

    /**
     * @private Internal clock commit callback. Writes the bound targets, then
     * notifies the listeners once with the frame's final state, unless the run
     * was replaced since the update.
     */
    commit(): void {
        if (!this.#runTracker.takePending()) return
        this._notify()
    }

    private _advance(run: Run, dt: number): void {
        const duration = run.duration
        let time = this._groupTime + dt
        let overshoot = 0
        if (time >= duration - END_TOLERANCE) {
            overshoot = time > duration ? time - duration : 0
            time = duration
        }
        this._groupTime = time

        this._evaluate(run, time, dt, false)
        if (dt > 0) this._advanced = true
        this.#runTracker.markPending()

        const reachedEnd = time >= duration - END_TOLERANCE
        if (reachedEnd || run.doneCount === run.runtimes.length) {
            this._completeRun(run, reachedEnd ? overshoot : 0)
        }
    }

    /**
     * A run reached its end: start the next repeat (carrying the frame
     * overshoot over, so repeats do not drift) or finish exactly once.
     */
    private _completeRun(run: Run, overshoot: number): void {
        const duration = run.duration
        let carry = overshoot

        for (;;) {
            if (
                this._remainingRepeats !== Infinity &&
                this._remainingRepeats <= 0
            ) {
                this._status = 'ENDED'
                this._clock.unsubscribe(this)
                this.#runTracker.settle('ended')
                return
            }
            if (this._remainingRepeats !== Infinity) this._remainingRepeats -= 1

            this._restart(run)

            if (carry <= 0 || duration <= 0) return
            if (carry >= duration) {
                // the whole repeat elapsed within this single frame
                carry -= duration
                this._groupTime = duration
                this._evaluate(run, duration, 0, true)
                continue
            }
            this._groupTime = carry
            this._evaluate(run, carry, carry, false)
            return
        }
    }

    // ---- values, styles, listeners

    private _snapshot(run: Run, runtime: number): Readonly<Groupable> {
        let snapshot = run.snapshots[runtime]
        if (snapshot === null || snapshot === undefined) {
            const values = run.runtimes[runtime]!.values
            const keys = run.keys
            if (keys === null) {
                snapshot = Object.freeze(values.slice())
            } else {
                const group: Record<string, number> = {}
                for (let i = 0; i < keys.length; i++) {
                    group[keys[i]!] = values[i]!
                }
                snapshot = Object.freeze(group)
            }
            run.snapshots[runtime] = snapshot
        }
        return snapshot
    }

    private _states(run: Run | null): Array<Readonly<AniGroup<G>>> {
        if (!run) return []
        const states = new Array<Readonly<AniGroup<G>>>(run.count)
        for (let i = 0; i < run.count; i++) {
            states[i] = this._snapshot(run, run.runtimeOf[i]!) as Readonly<
                AniGroup<G>
            >
        }
        return states
    }

    /** Writes the bound targets, then calls the listeners. */
    private _notify(): void {
        const run = this._run
        if (run) {
            if (this._bindings.size > 0 || this._atBindings.length > 0) {
                this.#binder.writeChanged(run)
            }
            for (let c = 0; c < run.changed.length; c++) {
                run.dirty[run.changed[c]!] = 0
            }
            run.changed.length = 0
        }
        const notifier = this.#notifier
        if (notifierSize(notifier) === 0) return
        const frame: RafGroupFrame<G> = {
            states: this._states(run),
            status: this._status,
        }
        emitNotifier(notifier, frame)
    }

    // ---- public API

    /**
     * Plays the group. Malformed input throws synchronously from here and
     * leaves the group untouched. Resolves once per run: `'ended'` after the
     * last target finished (after repeats), `'interrupted'` when another
     * `play()` replaces the run, `'reset'` or `'disposed'`.
     */
    public play(config: RafGroupPlayConfig<G>): Promise<RunResult> {
        if (this._disposed) {
            if (__ANI_DEV__) warnDisposed(this, 'Group', 'play')
            return Promise.resolve('disposed')
        }

        // ---- validate & prepare (no state is touched until this succeeds)
        const policy = this._reducedMotion
        const reduced = policy !== 'ignore' && prefersReducedMotion(this._clock)
        const jump = shouldJump(policy, reduced)
        const { run, delay, repeat, speed } = this._prepare(
            config,
            policy,
            reduced
        )

        // ---- commit
        this.#runTracker.settle('interrupted')
        const promise = this.#runTracker.begin()
        this.#runTracker.bump()
        invalidateNotifier(this.#notifier)
        this._run = run
        this._remainingRepeats = repeat
        this._delay = delay
        this._groupTime = 0
        this._advanced = false
        this.#runTracker.clearPending()
        this._speed = speed
        if (jump) {
            this._jumpToEnd(run)
            return promise
        }
        this._status = 'PLAYING'
        for (let r = 0; r < run.runtimes.length; r++) this._touch(run, r)
        this._clock.subscribe(this)
        this._notify()
        return promise
    }

    private _jumpToEnd(run: Run): void {
        this._clock.unsubscribe(this)
        this._remainingRepeats = 0
        if (!Number.isFinite(run.duration)) {
            let maxSettled = 0
            for (let r = 0; r < run.runtimes.length; r++) {
                const rt = run.runtimes[r]!
                rt.settle()
                if (rt.settledAt > maxSettled) maxSettled = rt.settledAt
                this._touch(run, r)
            }
            this._groupTime = maxSettled
            this.#runTracker.clearPending()
            this._status = 'PAUSED'
            this._notify()
            return
        }
        for (let r = 0; r < run.runtimes.length; r++) {
            run.runtimes[r]!.evaluate(run.planDuration, 0)
            run.done[r] = 1
            this._touch(run, r)
        }
        run.doneCount = run.runtimes.length
        this._groupTime = run.duration
        this.#runTracker.clearPending()
        this._status = 'ENDED'
        this.#runTracker.settle('ended')
        this._notify()
    }

    /**
     * Pauses a `PLAYING` group (no-op in any other status).
     */
    public pause(): void {
        if (this._disposed) {
            if (__ANI_DEV__) warnDisposed(this, 'Group', 'pause')
            return
        }
        if (this._status !== 'PLAYING') return
        this._status = 'PAUSED'
        this._clock.unsubscribe(this)
    }

    /**
     * Resumes a `PAUSED` group (no-op in any other status).
     */
    public resume(): void {
        if (this._disposed) {
            if (__ANI_DEV__) warnDisposed(this, 'Group', 'resume')
            return
        }
        if (this._status !== 'PAUSED' || !this._run) return
        this._status = 'PLAYING'
        this._clock.subscribe(this)
    }

    /**
     * Back to `IDLE`: stops the run and clears every value. The pending
     * promise resolves `'reset'`; listeners get one `IDLE` notification.
     */
    public reset(): void {
        if (this._disposed) return
        this._clear()
        this.#runTracker.settle('reset')
        this._notify()
    }

    private _clear(): void {
        this.#runTracker.bump()
        invalidateNotifier(this.#notifier)
        this._status = 'IDLE'
        this._run = null
        this._groupTime = 0
        this._delay = 0
        this._remainingRepeats = 0
        this._advanced = false
        this.#runTracker.clearPending()
        this._speed = 1
        this._clock.unsubscribe(this)
    }

    /** `true` once `dispose()` ran. */
    public get disposed(): boolean {
        return this._disposed
    }

    /**
     * Stops the group for good: leaves the clock, drops every binding and
     * listener and turns `play()` / `resume()` into no-ops. Idempotent.
     */
    public dispose(): void {
        if (this._disposed) return
        this._disposed = true
        this._clear()
        this.#runTracker.settle('disposed')
        clearNotifier(this.#notifier)
        this.#binder.dispose()
    }

    /**
     * Jumps to `time` (seconds, clamped to `[0, duration]`): a `PLAYING` or
     * `ENDED` group becomes `PAUSED` there, any start `delay` is dropped and
     * listeners are notified once. No-op before the first `play()`.
     */
    public seek(time: number): void {
        if (this._disposed) {
            if (__ANI_DEV__) warnDisposed(this, 'Group', 'seek')
            return
        }
        const run = this._run
        if (!run) return
        if (typeof time !== 'number' || Number.isNaN(time)) {
            throw numericError(
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[Group] seek time must be a number, received ${time}.`
                    : '',
                time
            )
        }
        if (time === Infinity && !Number.isFinite(run.duration)) {
            throw createAniError(
                RangeError,
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? '[Group] seek time must be finite: an endless group has no end to seek to.'
                    : ''
            )
        }
        if (this._status === 'PLAYING' || this._status === 'ENDED') {
            this._status = 'PAUSED'
            this._clock.unsubscribe(this)
        }
        this.#runTracker.bump()
        invalidateNotifier(this.#notifier)
        const target = Math.max(0, Math.min(time, run.duration))
        this._delay = 0
        this._groupTime = target
        this._evaluate(run, target, 0, true)
        this._advanced = false
        this._notify()
    }

    /**
     * Frozen snapshot of target `index`, `null` out of range and before `play()`.
     */
    public valueAt(index: number): Readonly<AniGroup<G>> | null {
        const run = this._run
        if (
            !run ||
            !Number.isInteger(index) ||
            index < 0 ||
            index >= run.count
        ) {
            return null
        }
        return this._snapshot(run, run.runtimeOf[index]!) as Readonly<
            AniGroup<G>
        >
    }

    /**
     * Writes element `i` of `targets` with target `i` on every notification
     * (changed declarations only, one style per distinct runtime and frame).
     * Elements beyond `count` are left alone; missing elements are not
     * written. A group that already has a value writes immediately. Positional
     * (array) values cannot be styled: the first write reports a `TypeError`
     * asynchronously and drops the binding. An invalid element throws a
     * `TypeError` synchronously.
     * @returns Unbind (idempotent; written styles are kept).
     */
    public bind(
        targets: ArrayLike<{ style: CSSStyleDeclaration }>,
        options?: RafGroupBindOptions
    ): () => void {
        if (this._disposed) {
            if (__ANI_DEV__) warnDisposed(this, 'Group', 'bind')
            return () => undefined
        }
        const writers: StyleWriter[] = []
        for (let i = 0; i < targets.length; i++) {
            writers.push(createStyleWriter(targets[i]!))
        }
        return this.#binder.attachAll(writers, options?.resolver, this._run)
    }

    /**
     * Writes `target` with the value of target `index` on every notification
     * (changed declarations only). If `index` is beyond `count`, writes
     * nothing until a later run has enough targets. A group that already has a
     * value writes immediately. An invalid index or target throws a `TypeError`
     * synchronously.
     * @returns Unbind (idempotent; written styles are kept).
     */
    public bindAt(
        index: number,
        target: { style: CSSStyleDeclaration } | HTMLElement,
        options?: RafGroupBindOptions
    ): () => void {
        if (!Number.isInteger(index) || index < 0 || index > MAX_INDEX) {
            throw numericError(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `[Group] \`index\` must be a non-negative integer, received ${index}.`
                    : '',
                index
            )
        }
        const writer = createStyleWriter(target)
        if (this._disposed) {
            if (__ANI_DEV__) warnDisposed(this, 'Group', 'bindAt')
            return () => undefined
        }
        return this.#binder.attachAt(
            index,
            writer,
            options?.resolver,
            this._run
        )
    }

    /**
     * Subscribes to updates. Called once per frame in the commit phase (after
     * bound styles are written) and synchronously by `play()`, `seek()` and
     * `reset()`. A throwing listener does not affect the others nor the group;
     * its error is rethrown asynchronously.
     * @returns Unsubscribe.
     */
    public onUpdate(listener: Listener<G>): () => void {
        if (this._disposed) {
            if (__ANI_DEV__) warnDisposed(this, 'Group', 'onUpdate')
            return () => undefined
        }
        return addNotifier(this.#notifier, listener)
    }
}

/**
 * Create a group: one plan drives N targets through one clock subscription.
 * Targets with the same offset and `from` share one evaluation.
 * @param node Root animation node.
 * @param options Clock and per-target start offset.
 */
export function rafGroup<G extends Groupable>(
    node: AnimationNode<G>,
    options?: RafGroupOptions
): RafGroup<G> {
    return new RafAniGroup<G>(node, options)
}
