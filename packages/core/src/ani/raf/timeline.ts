import type { AniGroup, Groupable, RunResult } from '~/ani/core'
import {
    normalizeRepeatCount,
    prefersReducedMotion,
    type ReducedMotionPolicy,
    resolveReducedMotionPolicy,
    TimelineBase,
    type TimelineCommonConfig,
} from '~/ani/core'
import { compilePlan, PlanRuntime } from '~/ani/core/plan_runtime'
import { resolveGroup } from '~/ani/core/resolver'
import { createAniError } from '~/error'
import { numericError } from '~/error/numeric'
import {
    type Animatable,
    type AnimationClockInterface,
    defaultClock,
    isTimedClock,
    type TimedClock,
} from '~/loop'
import type { AnimationNode } from '~/nodes'
import {
    createStyleSheet,
    createValueStylePlan,
    type Resolver,
    type ValueStylePlan,
} from '~/style/create_sheet'
import { createStyleWriter, type StyleWriter } from '~/style/writer'
import { END_TOLERANCE } from '~/utils/time'
import { Bindings } from './bindings'
import { warnDisposed } from './guards'
import { motionSpeed, scaleVelocitySeed, shouldJump } from './motion_policy'
import {
    addNotifier,
    clearNotifier,
    createNotifier,
    emitNotifier,
    invalidateNotifier,
    type Notifier,
    notifierSize,
} from './notifier'
import { RunTracker } from './run'
import { isFiniteNumber, reportAsync } from './shared'
import { readVelocitySeed } from './velocity_seed'

declare const __ANI_DEV__: boolean

export interface RafTimelineConfig<G extends Groupable>
    extends TimelineCommonConfig<G> {
    /**
     * Initial velocity per value, in units per second (same shape as `from`;
     * record velocities may be partial). Seeds stateful timings such as
     * `timing.spring`; ignored by stateless timings.
     *
     * Playing over a running animation without this option continues from
     * the current `velocity` automatically.
     */
    velocity?: Partial<G>
    /**
     * Whether this `play()` may replace a `PLAYING` run. With `false` it does
     * nothing and resolves `'skipped'`.
     * @default true
     */
    interrupt?: boolean
}

/** Options of {@link rafTimeline}. */
export interface RafTimelineOptions {
    /**
     * Clock that drives the timeline. Defaults to the shared `defaultClock`.
     */
    clock?: AnimationClockInterface | undefined
    /**
     * What a `play()` does while the clock reports `reducedMotion`. The
     * preference is read once at the start of each `play()`.
     * @default 'jump'
     */
    reducedMotion?: ReducedMotionPolicy | undefined
}

export type TimelineStatus = 'IDLE' | 'PLAYING' | 'PAUSED' | 'ENDED'

export type OnUpdateCallback<G extends Groupable> = (current: {
    /**
     * Current animation state. Shared (same object) by every callback of one
     * notification: treat it as read-only.
     */
    state: AniGroup<G>
    /**
     * Current animation status
     */
    status: TimelineStatus
}) => void

export interface BindOptions {
    /**
     * Maps animated values to style declarations.
     */
    resolver?: Resolver<Record<string, number>> | undefined
}

/** V2 public surface of the RAF timeline. */
export interface RafTimeline<G extends Groupable> {
    /** Current lifecycle status. */
    readonly status: TimelineStatus
    /**
     * Total duration in seconds of the current plan; `Infinity` when the tree
     * contains `loop(child, Infinity)` (such a run never ends).
     */
    readonly duration: number
    /** Config of the current run, or `null`. */
    readonly config: RafTimelineConfig<G> | null
    /** Frozen snapshot of the latest value, or `null`. */
    readonly value: AniGroup<G> | null
    /** Per-value velocity in units per second, or `null`. */
    readonly velocity: AniGroup<G> | null
    /**
     * Starts (or interrupts) the animation. The promise never rejects and
     * resolves once per run with how it ended.
     */
    play(config: RafTimelineConfig<G>): Promise<RunResult>
    /**
     * Links the time of the timeline to an external progress value (scroll,
     * a scrubbed gesture) instead of the clock. Returns a stop function.
     */
    drive(progress: () => number, config: RafTimelineConfig<G>): () => void
    /** Pauses a `PLAYING` timeline. */
    pause(): void
    /** Resumes a `PAUSED` timeline. */
    resume(): void
    /** Jumps to `targetTime` seconds and pauses. */
    seek(targetTime: number): void
    /** Back to `IDLE`. */
    reset(): void
    /** Stops the timeline for good and releases everything. */
    dispose(): void
    /** `true` once `dispose()` ran. */
    readonly disposed: boolean
    /** Writes the value to `target.style` on every notification. */
    bind(
        target: { style: CSSStyleDeclaration } | HTMLElement,
        options?: BindOptions
    ): () => void
    /** Subscribes to `{ state, status }` notifications. */
    onUpdate(callback: OnUpdateCallback<G>): () => void
}

interface Binding {
    readonly writer: StyleWriter
    readonly resolver: Resolver<Record<string, number>> | undefined
}

/**
 * Bits of a timeline's boolean state that no method reads first (those stay
 * fields of their own, so a call on a foreign receiver fails naming the same
 * private member as before). Read through private getters, set by bit
 * operations in place: a private setter is a call that an instrumented build
 * (coverage) does not inline, and its frame allocates.
 */
const DISPOSED = 1
const ADVANCED = 2
const MOVED = 4
const SNAPSHOT_DIRTY = 8

/** The empty sheet slot: no resolver is this value. */
const NO_SHEET: unique symbol = /*@__PURE__*/ Symbol('no sheet')

function clamp01(value: number): number {
    return value < 0 ? 0 : value > 1 ? 1 : value
}

function badProgressError(value: unknown): TypeError | RangeError {
    return numericError(
        'ANI_INVALID_CONFIG',
        __ANI_DEV__
            ? `[Timeline] \`drive\` progress must be a finite number, received ${String(value)}.`
            : '',
        value
    )
}

const FACADE_FUNCTIONS = [
    'play',
    'drive',
    'pause',
    'resume',
    'seek',
    'reset',
    'dispose',
    'bind',
    'onUpdate',
] as const

const FACADE_MEMBERS = ['status', 'duration', 'config', 'value', 'velocity']

/**
 * Whether `value` is a RAF timeline: one made by {@link rafTimeline} or a
 * facade with the same public surface (e.g. from `createTimelineController`).
 */
export function isRafTimeline(value: unknown): value is RafTimeline<Groupable> {
    if (value instanceof RafAniTimeline) return true
    if (typeof value !== 'object' || value === null) return false
    const candidate = value as Record<string, unknown>
    return (
        FACADE_FUNCTIONS.every((key) => typeof candidate[key] === 'function') &&
        FACADE_MEMBERS.every((key) => key in candidate)
    )
}

/** Config keys of 1.x that no longer exist: they would be silently ignored. */
export function assertConfigKeys(config: object): void {
    const keys = config as { context?: unknown; propertyResolver?: unknown }
    if (keys.context !== undefined) {
        throw createAniError(
            TypeError,
            'ANI_REMOVED_API',
            __ANI_DEV__
                ? '[Timeline] `context` was removed: it was never read. Pass values through the timeline or its nodes.'
                : ''
        )
    }
    if (keys.propertyResolver !== undefined) {
        throw createAniError(
            TypeError,
            'ANI_REMOVED_API',
            __ANI_DEV__
                ? '[Timeline] `propertyResolver` was removed from the play config. Pass it to `bind`: `timeline.bind(element, { resolver })`.'
                : ''
        )
    }
}

/**
 * @private The class behind {@link rafTimeline}; the public type is
 * {@link RafTimeline}.
 */
export class RafAniTimeline<G extends Groupable>
    extends TimelineBase<G>
    // Raf clock
    implements Animatable, RafTimeline<G>
{
    readonly #clock: AnimationClockInterface
    /** The clock when it measures time, else `null` (see {@link playFrom}). */
    readonly #timed: TimedClock | null
    readonly #reducedMotion: ReducedMotionPolicy
    // plan seconds per clock second: above 1 for a run sped up by `maxDuration`
    #speed = 1
    /**
     * Time origin of a run started by {@link playFrom} (the clock's `now()`
     * domain) until its first update consumes it; `null` otherwise.
     */
    #origin: number | null = null

    #masterTime = 0
    #delay = 0
    #status: TimelineStatus = 'IDLE'
    // Flags: DISPOSED, ADVANCED, MOVED, SNAPSHOT_DIRTY. Named for its first
    // reader, so a foreign receiver fails naming `#disposed`, as it did.
    #disposed = SNAPSHOT_DIRTY
    readonly #runTracker = new RunTracker()
    #currentConfig: RafTimelineConfig<G> | null = null

    /** Config of the current run, or `null`. */
    public get config(): RafTimelineConfig<G> | null {
        return this.#currentConfig
    }

    /**
     * Latest value, `null` before the first `play()` (and after `reset()`).
     * The returned object is a frozen snapshot, stable until the next frame;
     * it never aliases engine internals or the `from` passed to `play()`.
     */
    public get value(): AniGroup<G> | null {
        const runtime = this.#runtime
        if (!runtime || runtime.values.length === 0) return null
        if (this.#snapshotDirty || this.#snapshot === null) {
            this.#snapshot = Object.freeze(
                this._buildGroup(runtime.values)
            ) as AniGroup<G>
            this.#disposed &= ~SNAPSHOT_DIRTY
        }
        return this.#snapshot
    }

    /**
     * Per-value velocity in units/second: the integrator velocity for stateful
     * timings (dynamic springs), else the finite difference of the last
     * advanced frame. Zero unless the timeline is `PLAYING`. `null` until a
     * frame has advanced since `play()` / `seek()`.
     */
    public get velocity(): AniGroup<G> | null {
        const runtime = this.#runtime
        if (!runtime || !this.#advanced) return null
        const count = runtime.values.length
        const out = new Array<number>(count)
        const moving =
            this.#status === 'PLAYING' &&
            (this.#progress === null || this.#moved)
        for (let i = 0; i < count; i++) {
            if (!moving) {
                out[i] = 0
                continue
            }
            const v = runtime.velocities[i]!
            const perPlanSecond = Number.isNaN(v)
                ? this.#lastDt > 0
                    ? (runtime.values[i]! - runtime.previous[i]!) / this.#lastDt
                    : 0
                : v
            out[i] = perPlanSecond * this.#speed
        }
        return this._buildGroup(out) as AniGroup<G>
    }

    /** Current lifecycle status. */
    public get status(): TimelineStatus {
        return this.#status
    }

    #runtime: PlanRuntime | null = null
    #keys: readonly string[] | null = null
    // the value path of #keys (C-12.1), compiled once per run; `null` for
    // positional values, which have no style property
    #valuePlan: ValueStylePlan | null = null
    #remainingRepeats: number = 0
    // both created on first use: a timeline nobody binds or listens to
    // holds neither
    #notifier: Notifier<{
        state: AniGroup<G>
        status: TimelineStatus
    }> | null = null

    #bindings: Bindings<Binding> | null = null
    // sheets of the notification being written, shared by the bindings of
    // one resolver: the first resolver's in a slot, others in a map made
    // for a second one. Dropped after each write pass (`#dropSheets`); a
    // sheet built across a drop (a re-entered pass) is not kept, as base's
    // map then held it in a map no longer in use.
    #sheetResolver: unknown = NO_SHEET
    #sheet: Record<string, unknown> | null = null
    #resolvedSheets: Map<unknown, Record<string, unknown>> | null = null
    #sheetPass = 0

    #lastDt = 0
    get #advanced(): boolean {
        return (this.#disposed & ADVANCED) !== 0
    }

    // progress source of a driven run, `null` when not driven
    #progress: (() => number) | null = null
    #driveId = 0
    // progress sampled in the read phase, consumed by the next update
    #sample = 0
    #badProgress = false
    // the driven time changed in the last frame
    get #moved(): boolean {
        return (this.#disposed & MOVED) !== 0
    }

    // Cached group, shared with the onUpdate subscribers of one notification
    // and referentially stable for `value` until the next frame.
    #cachedGroup: AniGroup<G> | null = null
    #groupDirty = true
    // frozen copy handed out by `value`
    #snapshot: AniGroup<G> | null = null
    get #snapshotDirty(): boolean {
        return (this.#disposed & SNAPSHOT_DIRTY) !== 0
    }

    constructor(rootNode: AnimationNode<G>, options?: RafTimelineOptions) {
        super(rootNode)
        if (options !== undefined) {
            if (typeof options !== 'object' || options === null) {
                throw createAniError(
                    TypeError,
                    'ANI_REMOVED_API',
                    __ANI_DEV__
                        ? `[rafTimeline] Expected an options object, received ${typeof options}. Use \`rafTimeline(node, { clock })\`.`
                        : ''
                )
            }
            if ('subscribe' in options) {
                throw createAniError(
                    TypeError,
                    'ANI_REMOVED_API',
                    __ANI_DEV__
                        ? '[rafTimeline] The second argument is an options object, not a clock. Use `rafTimeline(node, { clock })`.'
                        : ''
                )
            }
        }
        this.#reducedMotion = resolveReducedMotionPolicy(options?.reducedMotion)
        this.#clock = options?.clock ?? defaultClock
        this.#timed = isTimedClock(this.#clock) ? this.#clock : null

        this.play = this.play.bind(this)
        this.drive = this.drive.bind(this)
        this.pause = this.pause.bind(this)
        this.seek = this.seek.bind(this)
        this.resume = this.resume.bind(this)
        this.reset = this.reset.bind(this)
        this.dispose = this.dispose.bind(this)
        this.bind = this.bind.bind(this)
    }

    private _buildGroup(values: readonly number[]): Groupable {
        const keys = this.#keys
        if (!keys) return values.slice()
        // A plain keyed-store loop benchmarked as fast as every CSP-safe
        // template/clone alternative (and as code generation, which is banned).
        const group: Record<string, number> = {}
        for (let i = 0; i < keys.length; i++) {
            group[keys[i]!] = values[i]!
        }
        return group
    }

    private _group(): AniGroup<G> {
        if (!this.#groupDirty && this.#cachedGroup !== null) {
            return this.#cachedGroup
        }
        const runtime = this.#runtime
        this.#cachedGroup = (
            runtime ? this._buildGroup(runtime.values) : []
        ) as AniGroup<G>
        this.#groupDirty = false
        return this.#cachedGroup
    }

    /** The key layout of a run: its keys and their value plan, set together. */
    private _useKeys(keys: readonly string[] | null): void {
        this.#keys = keys
        this.#valuePlan = keys === null ? null : createValueStylePlan(keys)
    }

    private _resolvedSheet(
        resolver: Resolver<Record<string, number>>
    ): Record<string, unknown> {
        // `#resolvedSheets` first, as base read it: a foreign receiver
        // (a Proxy, `{}`) fails naming it
        const sheets = this.#resolvedSheets
        const held = this.#sheetResolver
        // SameValueZero, as a map's keys
        if (held === resolver || (held !== held && resolver !== resolver))
            return this.#sheet!
        if (sheets !== null) {
            const found = sheets.get(resolver)
            if (found !== undefined) return found
        }
        const pass = this.#sheetPass
        const sheet = createStyleSheet(
            this._group() as Record<string, number>,
            resolver
        )
        if (this.#sheetPass === pass) {
            if (this.#sheetResolver === NO_SHEET) {
                this.#sheetResolver = resolver
                this.#sheet = sheet
            } else {
                ;(this.#resolvedSheets ??= new Map()).set(resolver, sheet)
            }
        }
        return sheet
    }

    /** Drops the sheets of the write pass that ends. */
    #dropSheets(): void {
        this.#sheetResolver = NO_SHEET
        this.#sheet = null
        this.#resolvedSheets = null
        this.#sheetPass++
    }

    /**
     * Writes one binding. Without a resolver it takes the frame-clock value
     * path (C-12.1). A resolver maps a value to any declaration and text, so
     * it cannot be compiled into lanes: it keeps the sheet path, its sheet
     * shared by the bindings of one notification.
     */
    private _writeBinding(binding: Binding, runtime: PlanRuntime): void {
        try {
            const plan = this.#valuePlan
            if (plan === null) {
                this.#bindings!.delete(binding)
                binding.writer.release()
                throw createAniError(
                    TypeError,
                    'ANI_INVALID_OPTIONS',
                    __ANI_DEV__
                        ? '[Timeline] `bind()` can only style record values; positional (array) values have no style property.'
                        : ''
                )
            }
            const resolver = binding.resolver
            if (resolver === undefined) {
                binding.writer.writeValues(plan, runtime.values)
            } else {
                binding.writer.write(this._resolvedSheet(resolver))
            }
        } catch (error) {
            reportAsync(error)
        }
    }

    private _writeBindings(): void {
        const runtime = this.#runtime
        if (!runtime || runtime.values.length === 0) return
        // the pass of `Bindings.forEach`, in place: a method call per
        // binding, not a callback through a helper, so an instrumented
        // build (coverage) that does not inline the helper boxes nothing
        const bindings = this.#bindings!
        let list = bindings.list
        if (list !== null) {
            bindings.depth++
            try {
                let start = 0
                if (!Array.isArray(list)) {
                    this._writeBinding(list, runtime)
                    list = bindings.list
                    start = 1
                }
                if (Array.isArray(list)) {
                    for (let i = start; i < list.length; i++) {
                        const binding = list[i]
                        if (binding !== null)
                            this._writeBinding(binding!, runtime)
                    }
                }
            } finally {
                bindings.leave()
            }
        }
        this.#dropSheets()
    }

    /** Writes the bound targets, then calls the listeners. */
    private _notify(): void {
        // `#notifier` first, as base read it: a foreign receiver (a Proxy,
        // `{}`) fails naming it
        let notifier = this.#notifier
        const bindings = this.#bindings
        if (bindings !== null && bindings.size > 0) {
            this._writeBindings()
            // read again after the writes: a style setter may have made it
            // (the one notifier, created once, is the one base held from
            // the start)
            notifier = this.#notifier
        }
        if (notifier === null || notifierSize(notifier) === 0) return
        const payload = { state: this._group(), status: this.#status }
        emitNotifier(notifier, payload)
    }

    /**
     * @private Internal clock read callback. Samples the progress source of a
     * driven run, once per frame, before any subscriber updates.
     */
    read(): void {
        const progress = this.#progress
        if (progress === null || this.#status !== 'PLAYING') return
        try {
            this.#sample = progress()
        } catch (error) {
            this.#sample = Number.NaN
            this._reportBadProgress(error)
        }
    }

    // a source that stays invalid is reported once, not once per frame
    private _reportBadProgress(error: unknown): void {
        if (this.#badProgress) return
        this.#badProgress = true
        reportAsync(error)
    }

    /**
     * @private Internal clock subscription callback. Computes only: bound
     * targets are written and listeners called in `commit()`.
     */
    update(dt: number): void {
        if (this.#status !== 'PLAYING' || !this.#runtime) return
        const origin = this.#origin
        if (origin !== null) {
            this.#origin = null
            if (this.#timed) dt = this.#timed.startDelta(origin)
        }
        if (this.#progress !== null) {
            this._follow(dt)
            return
        }

        if (this.#delay > 0) {
            this.#delay -= dt
            if (this.#delay <= 0) {
                dt = -this.#delay
                this.#delay = 0
            } else {
                return
            }
        }

        this._advance(dt * this.#speed)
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

    /** Driven run: the time is the sampled progress mapped onto the duration. */
    private _follow(dt: number): void {
        const p = this.#sample
        if (!isFiniteNumber(p)) {
            this._reportBadProgress(badProgressError(p))
            this.#disposed &= ~MOVED
            this.#disposed |= ADVANCED
            return
        }
        this.#badProgress = false
        const time = clamp01(p) * this.duration
        this.#lastDt = dt
        this.#disposed |= ADVANCED
        if (time === this.#masterTime) {
            this.#disposed &= ~MOVED
            return
        }
        this.#disposed |= MOVED
        this.#masterTime = time
        this.#runtime!.evaluate(time, dt)
        this.#groupDirty = true
        this.#disposed |= SNAPSHOT_DIRTY
        this.#runTracker.markPending()
    }

    private _advance(dt: number): void {
        const runtime = this.#runtime!
        const duration = this.duration
        let time = this.#masterTime + dt
        let overshoot = 0
        if (time >= duration - END_TOLERANCE) {
            overshoot = time > duration ? time - duration : 0
            time = duration
        }
        this.#masterTime = time

        runtime.evaluate(time, dt)
        this.#lastDt = dt
        if (dt > 0) this.#disposed |= ADVANCED
        this.#groupDirty = true
        this.#disposed |= SNAPSHOT_DIRTY
        this.#runTracker.markPending()

        const reachedEnd = time >= duration - END_TOLERANCE
        if (reachedEnd || runtime.finished) {
            this._completeRun(reachedEnd ? overshoot : 0)
        }
    }

    /**
     * A run reached its end: start the next repeat (carrying the frame
     * overshoot over, so repeats do not drift) or finish exactly once.
     */
    private _completeRun(overshoot: number): void {
        const runtime = this.#runtime!
        const duration = this.duration
        let carry = overshoot

        for (;;) {
            if (
                this.#remainingRepeats !== Infinity &&
                this.#remainingRepeats <= 0
            ) {
                this.#status = 'ENDED'
                this.#clock.unsubscribe(this)
                this.#runTracker.settle('ended')
                this.#groupDirty = true
                this.#disposed |= SNAPSHOT_DIRTY
                return
            }
            if (this.#remainingRepeats !== Infinity) this.#remainingRepeats -= 1

            runtime.reset()
            this.#masterTime = 0
            this.#disposed &= ~ADVANCED
            this.#groupDirty = true
            this.#disposed |= SNAPSHOT_DIRTY

            if (carry <= 0 || duration <= 0) return
            if (carry >= duration) {
                // the whole repeat elapsed within this single frame
                carry -= duration
                this.#masterTime = duration
                runtime.evaluate(duration, 0)
                continue
            }
            this.#masterTime = carry
            runtime.evaluate(carry, carry)
            return
        }
    }

    /**
     * Interrupt seed: current velocity re-expressed in the new `from` layout.
     */
    private _inheritVelocity(
        keys: readonly string[] | null,
        count: number
    ): number[] | null {
        if (this.#status !== 'PLAYING') return null
        const current = this.velocity as
            | Record<string, number>
            | number[]
            | null
        if (current === null) return null
        if ((keys === null) !== Array.isArray(current)) return null
        const seed = new Array<number>(count).fill(0)
        for (let i = 0; i < count; i++) {
            const value = (current as Record<string | number, number>)[
                keys ? keys[i]! : i
            ]
            if (isFiniteNumber(value)) seed[i] = value
        }
        return seed
    }

    /** Validates `config` and builds its plan; touches no state. */
    private _prepare(config: RafTimelineConfig<G>) {
        const from = config.from as unknown
        if (typeof from !== 'object' || from === null) {
            throw createAniError(
                TypeError,
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? '[Timeline] `from` must be an array or a record of numbers.'
                    : ''
            )
        }
        const { keyMap, values } = resolveGroup(config.from)
        for (let i = 0; i < values.length; i++) {
            if (!isFiniteNumber(values[i])) {
                const name = keyMap ? [...keyMap.keys()][i] : `[${i}]`
                throw numericError(
                    'ANI_INVALID_CONFIG',
                    __ANI_DEV__
                        ? `[Timeline] \`from\` ${keyMap ? `"${name}"` : name} must be a finite number, received ${values[i]}.`
                        : '',
                    values[i]
                )
            }
        }
        const delay = config.delay ?? 0
        if (!Number.isFinite(delay) || delay < 0) {
            throw numericError(
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[Timeline] \`delay\` must be a finite number >= 0 (seconds), received ${delay}.`
                    : '',
                delay
            )
        }

        const keys = keyMap ? [...keyMap.keys()] : null
        if (keys?.includes('__proto__')) {
            throw createAniError(
                TypeError,
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? '[Timeline] `__proto__` can not be used as an animated property name.'
                    : ''
            )
        }
        const { plan, duration } = this._buildExecutionPlan(
            config.keyframes,
            config.durations
        )
        const compiled = compilePlan(plan, keys, values.length)
        return { keys, values, delay, plan, duration, compiled }
    }

    /**
     * Plays animation.
     *
     * Malformed input (shape mismatches between `from` / segments / `timing`,
     * non-finite numbers, bad overrides) throws synchronously from here and
     * leaves the timeline untouched; nothing can throw later inside the clock.
     *
     * Playing over a `PLAYING` timeline interrupts it. Velocity carries over
     * (see `velocity`), so stateful springs retarget without a visible kink.
     *
     * The run ends at `duration`, or earlier once every value is held by
     * dynamic springs that have settled (segments with a non-physics timing,
     * and `delay()`, always run to their scheduled end).
     *
     * Throws a `TypeError` for more than one argument, or for a `context` /
     * `propertyResolver` in the config (removed), before anything changes.
     *
     * @param config {@link https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame RequestAnimationFrame API} based config.
     * @returns Never rejects. Resolves once per run: `'ended'`, `'interrupted'`
     * (replaced by another `play()`), `'skipped'` (`interrupt: false`),
     * `'reset'` or `'disposed'`.
     */
    public play(
        config: RafTimelineConfig<G>,
        ...extra: unknown[]
    ): Promise<RunResult> {
        if (extra.length > 0) {
            throw createAniError(
                TypeError,
                'ANI_REMOVED_API',
                __ANI_DEV__
                    ? '[Timeline] `play()` takes one argument. Pass `interrupt` in the config: `play({ ...config, interrupt })`.'
                    : ''
            )
        }
        assertConfigKeys(config)
        if (this.#disposed & DISPOSED) {
            if (__ANI_DEV__) warnDisposed(this, 'Timeline', 'play')
            return Promise.resolve('disposed')
        }
        if (this.#status === 'PLAYING' && !(config.interrupt ?? true)) {
            return Promise.resolve('skipped')
        }

        // ---- validate & prepare (no state is touched until this succeeds)
        const { keys, values, delay, plan, duration, compiled } =
            this._prepare(config)
        const policy = this.#reducedMotion
        const reduced = policy !== 'ignore' && prefersReducedMotion(this.#clock)
        const jump = shouldJump(policy, reduced)
        const speed = motionSpeed(policy, reduced, duration)
        const seed =
            config.velocity === undefined
                ? this._inheritVelocity(keys, values.length)
                : config.velocity === null
                  ? null
                  : readVelocitySeed(
                        config.velocity,
                        keys,
                        values.length,
                        'Timeline'
                    )
        // seeds are units per clock second, the runtime counts plan seconds
        if (seed !== null && speed !== 1) {
            scaleVelocitySeed(seed, speed, false)
        }
        const runtime = new PlanRuntime(compiled, values as number[], seed)

        // ---- commit
        this.#runTracker.settle('interrupted')
        this.#progress = null
        const promise = this.#runTracker.begin()
        this.#runTracker.bump()
        this.#currentConfig = config
        this._currentExecutionPlan = plan
        this._commitDuration(duration)
        this.#remainingRepeats = normalizeRepeatCount(config.repeat)
        this.#delay = delay
        this._useKeys(keys)
        this.#runtime = runtime
        this.#lastDt = 0
        this.#disposed &= ~ADVANCED
        this.#masterTime = 0
        this.#origin = null
        this.#groupDirty = true
        this.#disposed |= SNAPSHOT_DIRTY
        this.#speed = speed
        if (jump) {
            this._jumpToEnd(duration)
            return promise
        }
        this.#status = 'PLAYING'
        this.#clock.subscribe(this)
        this._notify()
        return promise
    }

    /**
     * @private (the follower, D9) A `play()` whose start state (`from` and
     * `velocity`) became true at `origin`, in the clock's `now()` domain: the
     * run's first update advances by `clock.startDelta(origin)`, the time since
     * then, at most one ordinary frame, instead of the time since this call. On
     * a clock that does not measure time it is a plain `play()`.
     */
    public playFrom(
        config: RafTimelineConfig<G>,
        origin: number
    ): Promise<RunResult> {
        const run = this.#runTracker.id
        const result = this.play(config)
        if (
            this.#timed !== null &&
            this.#runTracker.id !== run &&
            this.#status === 'PLAYING'
        ) {
            this.#origin = origin
        }
        return result
    }

    /**
     * Links the time of the timeline to an external progress value (scroll,
     * a scrubbed gesture) instead of the clock.
     *
     * Starts a run from `config.from` and replaces the current one (a pending
     * `play()` resolves `'interrupted'`); `repeat`, `delay` and `velocity` are
     * ignored. `progress` is called once synchronously for the first value,
     * then once per frame in the clock's read phase. The time is
     * `clamp(progress(), 0, 1) * duration`; bound targets are written and
     * listeners notified only in frames where it changed. The status stays
     * `PLAYING` and the run never ends by itself. A non-finite progress keeps
     * the previous time and is reported once, asynchronously. Reduced motion
     * does not apply: the user controls the motion.
     *
     * `config` is validated like in `play()`; invalid input, or a `progress`
     * that is not a function, throws synchronously and changes nothing.
     * `play()`, `seek()`, `reset()` and `dispose()` also stop driving.
     * @returns Stop (idempotent): leaves the clock and pauses at the current
     * time; `resume()` then plays forward from there.
     */
    public drive(
        progress: () => number,
        config: RafTimelineConfig<G>
    ): () => void {
        assertConfigKeys(config)
        if (typeof progress !== 'function') {
            throw createAniError(
                TypeError,
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[Timeline] \`progress\` must be a function, received ${typeof progress}.`
                    : ''
            )
        }
        const { keys, values, plan, duration, compiled } = this._prepare(config)
        if (!Number.isFinite(duration)) {
            throw createAniError(
                RangeError,
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? '[Timeline] `drive` maps progress onto the duration, which is endless for a tree with `loop(child, Infinity)`.'
                    : ''
            )
        }
        // ignored by a driven run, but validated like in `play()`
        if (config.velocity !== undefined && config.velocity !== null) {
            readVelocitySeed(config.velocity, keys, values.length, 'Timeline')
        }
        if (this.#disposed & DISPOSED) {
            if (__ANI_DEV__) warnDisposed(this, 'Timeline', 'drive')
            return () => undefined
        }
        // sampled before any state changes: a throwing source changes nothing
        let first = progress()
        const runtime = new PlanRuntime(compiled, values as number[], null)

        this.#runTracker.settle('interrupted')
        this.#runTracker.bump()
        this.#currentConfig = config
        this._currentExecutionPlan = plan
        this._commitDuration(duration)
        this.#remainingRepeats = 0
        this.#delay = 0
        this._useKeys(keys)
        this.#runtime = runtime
        this.#lastDt = 0
        this.#disposed &= ~ADVANCED
        this.#speed = 1
        this.#disposed &= ~MOVED
        this.#badProgress = false
        if (!isFiniteNumber(first)) {
            this._reportBadProgress(badProgressError(first))
            first = 0
        }
        this.#sample = first
        this.#masterTime = clamp01(first) * duration
        runtime.evaluate(this.#masterTime, 0)
        this.#groupDirty = true
        this.#disposed |= SNAPSHOT_DIRTY
        this.#progress = progress
        this.#origin = null
        const id = ++this.#driveId
        this.#status = 'PLAYING'
        this.#clock.subscribe(this)
        this._notify()

        return () => {
            if (this.#progress === null || this.#driveId !== id) return
            this.#progress = null
            if (this.#status === 'PLAYING') {
                this.#status = 'PAUSED'
                this.#clock.unsubscribe(this)
            }
        }
    }

    /**
     * Reduced motion: the run completes at once in the end state of its last
     * repeat (an endless run ends after one), with a single `ENDED`
     * notification and no clock subscription.
     *
     * A run of endless duration never ends: every finite part completes and
     * each endless loop shows the end of its first iteration, then the
     * timeline holds that state `PAUSED`.
     */
    private _jumpToEnd(duration: number): void {
        this.#clock.unsubscribe(this)
        this.#remainingRepeats = 0
        if (!Number.isFinite(duration)) {
            const runtime = this.#runtime!
            runtime.settle()
            this.#masterTime = runtime.settledAt
            this.#runTracker.clearPending()
            this.#status = 'PAUSED'
            this._notify()
            return
        }
        this.#masterTime = duration
        this.#runtime!.evaluate(duration, 0)
        this.#runTracker.clearPending()
        this.#status = 'ENDED'
        // settle first, as a run ending on a frame does: a listener that
        // replays from the notification must not interrupt this run
        this.#runTracker.settle('ended')
        this._notify()
    }

    /**
     * Pauses a `PLAYING` timeline (no-op in any other status).
     */
    public pause(): void {
        if (this.#disposed & DISPOSED) {
            if (__ANI_DEV__) warnDisposed(this, 'Timeline', 'pause')
            return
        }
        if (this.#status !== 'PLAYING') return
        this.#status = 'PAUSED'
        this.#origin = null
        this.#clock.unsubscribe(this)
    }

    /**
     * Resumes a `PAUSED` timeline (no-op in any other status).
     */
    public resume(): void {
        if (this.#disposed & DISPOSED) {
            if (__ANI_DEV__) warnDisposed(this, 'Timeline', 'resume')
            return
        }
        if (this.#status !== 'PAUSED' || !this.#runtime) {
            return
        }
        this.#status = 'PLAYING'
        this.#clock.subscribe(this)
    }

    /**
     * Back to `IDLE`: stops the run, clears the value and drops `durations`
     * overrides (`duration` returns to the node's own). Throws a `TypeError`
     * when given an argument.
     */
    public reset(...extra: unknown[]): void {
        if (extra.length > 0) {
            throw createAniError(
                TypeError,
                'ANI_REMOVED_API',
                __ANI_DEV__
                    ? '[Timeline] `reset()` takes no arguments. To drop the subscribers too, use `dispose()`.'
                    : ''
            )
        }
        this._reset(true)
    }

    private _reset(notify: boolean): void {
        this.#runTracker.settle(
            this.#disposed & DISPOSED ? 'disposed' : 'reset'
        )
        this.#progress = null
        this.#runTracker.bump()
        // no notifier, no emit in progress to invalidate
        if (this.#notifier !== null) invalidateNotifier(this.#notifier)
        this.#status = 'IDLE'
        this.#currentConfig = null
        this.#masterTime = 0
        this.#origin = null
        this.#delay = 0
        this.#runtime = null
        this._useKeys(null)
        this._currentExecutionPlan = null
        this._restoreDuration()
        this.#lastDt = 0
        this.#disposed &= ~ADVANCED
        this.#cachedGroup = null
        this.#groupDirty = true
        this.#disposed |= SNAPSHOT_DIRTY
        this.#clock.unsubscribe(this)
        this.#remainingRepeats = 0
        if (notify) this._notify()
    }

    /** `true` once `dispose()` ran. */
    public get disposed(): boolean {
        return (this.#disposed & DISPOSED) !== 0
    }

    /**
     * Stops the timeline for good: leaves the clock, drops every `onUpdate`
     * callback and turns `play()` / `resume()` into no-ops. Idempotent.
     */
    public dispose(): void {
        if (this.#disposed & DISPOSED) return
        this.#disposed |= DISPOSED
        this._reset(false)
        if (this.#notifier !== null) clearNotifier(this.#notifier)
        const bindings = this.#bindings
        if (bindings !== null) {
            bindings.forEach(releaseBinding, null, null)
            bindings.clear()
        }
    }

    /**
     * Jumps to `targetTime` (seconds, clamped to `[0, duration]`).
     *
     * Seeking is a time-domain override: a `PLAYING` or `ENDED` timeline
     * becomes `PAUSED` at the new time (call `resume()` to continue from
     * there), any pending start `delay` is dropped, and subscribers are
     * notified once. Physics timings are re-simulated from their segment start,
     * so the result is deterministic. No-op before the first `play()`.
     */
    public seek(targetTime: number): void {
        if (this.#disposed & DISPOSED) {
            if (__ANI_DEV__) warnDisposed(this, 'Timeline', 'seek')
            return
        }
        const runtime = this.#runtime
        if (!runtime) return
        if (typeof targetTime !== 'number' || Number.isNaN(targetTime)) {
            throw numericError(
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[Timeline] seek time must be a number, received ${targetTime}.`
                    : '',
                targetTime
            )
        }
        if (targetTime === Infinity && !Number.isFinite(this.duration)) {
            throw createAniError(
                RangeError,
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? '[Timeline] seek time must be finite: an endless timeline has no end to seek to.'
                    : ''
            )
        }
        if (this.#status === 'PLAYING' || this.#status === 'ENDED') {
            this.#status = 'PAUSED'
            this.#clock.unsubscribe(this)
        }
        this.#progress = null
        this.#runTracker.bump()
        // no notifier, no emit in progress to invalidate
        if (this.#notifier !== null) invalidateNotifier(this.#notifier)
        const seekTime = Math.max(0, Math.min(targetTime, this.duration))
        this.#delay = 0
        this.#origin = null
        this.#masterTime = seekTime
        runtime.evaluate(seekTime, 0)
        this.#disposed &= ~ADVANCED
        this.#groupDirty = true
        this.#disposed |= SNAPSHOT_DIRTY
        this._notify()
    }

    /**
     * Writes the timeline's value to `target.style` on every notification.
     *
     * Only declarations whose written value changed since this binding's
     * previous write are written. A timeline that already has a value writes
     * it immediately; otherwise the first write happens at the next
     * notification. Bound targets are written before the `onUpdate` listeners
     * of the same notification run. Positional (array) values cannot be
     * styled: the first write reports a `TypeError` asynchronously and drops
     * the binding. A failing write never affects other bindings.
     * @param target Element, or any object with a `style`.
     * @returns Unbind (idempotent; written styles are kept).
     */
    public bind(
        target: { style: CSSStyleDeclaration } | HTMLElement,
        options?: BindOptions
    ): () => void {
        if (this.#disposed & DISPOSED) {
            if (__ANI_DEV__) warnDisposed(this, 'Timeline', 'bind')
            return () => undefined
        }
        const binding: Binding = {
            writer: createStyleWriter(target),
            resolver: options?.resolver,
        }
        ;(this.#bindings ??= new Bindings()).add(binding)
        const runtime = this.#runtime
        if (runtime && runtime.values.length > 0) {
            this._writeBinding(binding, runtime)
            this.#dropSheets()
        }
        return () => {
            this.#bindings!.delete(binding)
            binding.writer.release()
        }
    }

    /**
     * When timeline updates, subscribes on update callback.
     *
     * Called once per frame, in the commit phase (after bound styles are
     * written), and synchronously by `play()`, `seek()` and `reset()`. Every
     * callback of one notification receives the same `state` object. A
     * throwing callback does not affect the others nor the timeline; its
     * error is rethrown asynchronously.
     * @param callback Subscription callback.
     * @returns Unsubscribe.
     */
    public onUpdate(callback: OnUpdateCallback<G>): () => void {
        if (this.#disposed & DISPOSED) {
            if (__ANI_DEV__) warnDisposed(this, 'Timeline', 'onUpdate')
            return () => undefined
        }
        return addNotifier((this.#notifier ??= createNotifier()), callback)
    }
}

function releaseBinding(_: null, binding: Binding): void {
    binding.writer.release()
}

/**
 * Create dynamic timeline. {@link https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame RequestAnimationFrame API} based.
 * @param rootNode Root animation node.
 * @param options Clock and reduced-motion policy. A clock in place of the options throws a `TypeError`: pass `{ clock }`.
 */
export function rafTimeline<G extends Groupable>(
    rootNode: AnimationNode<G>,
    options?: RafTimelineOptions
): RafTimeline<G> {
    return new RafAniTimeline<G>(rootNode, options)
}
