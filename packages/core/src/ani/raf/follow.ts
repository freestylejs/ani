import { prefersReducedMotion, type RunResult } from '~/ani/core'
import {
    type FollowSetOptions,
    type FollowStatus,
    type FollowTolerance,
    parseFollowInitial,
    readFollowRecord,
    resolveFollowCompletion,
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
    plainTolerance,
    quietChannel,
} from '~/engine/channel'
import {
    type Animatable,
    type AnimationClockInterface,
    defaultClock,
    endQuiet,
    isTimedClock,
    quietNow,
    type TimedClock,
    takeQuiet,
} from '~/loop'
import {
    pristineSpring,
    pureAt,
    type Spring,
    type SpringOptions,
} from '~/physics/spring'
import {
    createStyleSheet,
    createValueStylePlan,
    isPlainKey,
    type Resolver,
    type ValueStylePlan,
    writeOneDeclaration,
} from '~/style/create_sheet'
import { createStyleWriter, type StyleWriter } from '~/style/writer'
import {
    closeGuardWindow,
    filledArray,
    getterOf,
    lastGuardEpoch,
    openGuardWindow,
    storesDefine,
} from '~/utils/array'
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
    /**
     * When a motion counts as over. `'settled'` waits for the exact time
     * from which every key stays within `tolerance` for good. `'rest'` asks
     * each frame instead: once every key is within `tolerance.position` of
     * its target and slower than `tolerance.speed`, the value lands on the
     * target and the motion ends. It ends sooner (a bouncy spring can
     * still drift a little past the tolerance in its tail) and skips the
     * settle computation each `set` makes, which is cheaper when targets
     * change every frame.
     * @default 'settled'
     */
    completion?: 'settled' | 'rest' | undefined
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

/*
 * The lanes of a follower, `count` doubles each, in one block: the value of
 * each key, its target, the velocity a command gave and whether it gave one,
 * then the command being read (its values, velocities and given marks).
 */
const VALUES = 0
const TARGETS = 1
const VELOCITIES = 2
const GIVEN = 3
const INPUT = 4
const INPUT_VELOCITIES = 5
const INPUT_GIVEN = 6
const LANES = 7
/*
 * After the lanes, at `LANES * count` plus: the follower's time (whatever
 * the clock's `dt` made it, as the field it replaces held), a count of the
 * updates and launches that moved the channels or the lanes, and the count
 * at which an update whose spring evaluates purely (`pureAt`) completed the
 * value lanes (-1 if none since): while the two are equal, the value lanes
 * hold every channel's value at the follower's time. Writes to the block
 * never throw, so a frozen follower throws where it did.
 */
const TIME = 0
const EPOCH = 1
const FRESH = 2

/**
 * The typed lanes the block replaced, as a receiver that holds no block
 * meets them (a method called on `{}` or on the bare prototype): their
 * first access fails there with the error it failed with in base.
 */
interface TypedLanes {
    readonly _input: { set(lanes: unknown): void }
    readonly _values: unknown
    readonly _targets: unknown
    readonly _given: { fill(value: number): void }
}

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
    /** The rest tolerance when `completion` is `'rest'`, else `null`. */
    private readonly _rest: {
        readonly position: number
        readonly speed: number
    } | null
    private readonly _keys: readonly string[]
    /** The value path of the keys (C-12.1), compiled once: they are fixed for life. */
    private readonly _plan: ValueStylePlan
    private readonly _zeros: Readonly<G>
    private readonly _channels: readonly Channel[]
    private readonly _motion: ChannelMotion
    private readonly _notifier = createNotifier<FollowFrame<G>>()
    // a `Set`: a follower held in reactive state (a Vue `reactive()`) binds
    // and unbinds through the proxy, whose collection handlers keep the raw
    // entries
    private readonly _bindings = new Set<Binding>()
    /**
     * The lanes, `count` each (`VALUES` ... `INPUT_GIVEN`): the value per key
     * (of the last frame, landing or jump), where each key is heading, the
     * velocity the commands since the last launch gave where given is 1,
     * and the scratch of the command being read (nothing changes until it
     * is whole). Then the follower's time (seconds, advanced only by
     * frames) and the two counts that mark the value lanes fresh (`EPOCH`,
     * `FRESH`). One plain array: the lanes of a follower sit together, and
     * the writer reads the value lanes from its start.
     */
    private readonly _block: number[]
    /** The start state handed to `Channel.launch`, which copies it. */
    private readonly _from = { value: 0, velocity: 0 }
    /** Frozen views of the value and target lanes, built on first read. */
    private _valueRecord: Readonly<G> | null
    private _targetRecord: Readonly<G> | null
    private _command = NO_COMMAND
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
        const rest = resolveFollowCompletion(options.completion, 'follow')
        this._timed = isTimedClock(this._clock) ? this._clock : null
        this._valueAt = this._timed ? this._timed.now() : null
        const keys = parsed.keys
        const count = keys.length
        this._keys = keys
        this._plan = createValueStylePlan(keys)
        this._motion = { kind: 'spring', spring }
        const snapshot = lazyTolerance(tolerance)
        this._rest = rest ? snapshot : null
        this._channels = keys.map((key) =>
            internalChannel(parsed.value[key]!, tolerance, snapshot, rest)
        )
        // defined, not assigned (see `filledArray`): TIME and EPOCH 0
        const block = blockOf(LANES * count + 3)
        for (let i = 0; i < count; i++) {
            const value = parsed.value[keys[i]!]!
            block[VALUES * count + i] = value
            block[TARGETS * count + i] = value
        }
        block[LANES * count + FRESH] = -1
        this._block = block
        this._valueRecord = parsed.value
        this._targetRecord = parsed.value
        this._zeros = parsed.zeros
    }

    get value(): Readonly<G> {
        return (this._valueRecord ??= this._record(VALUES))
    }

    get velocity(): Readonly<G> {
        if (this.status === 'IDLE' || this._command === LAND) return this._zeros
        // a command not launched yet starts at this time with its velocity
        const velocity: Record<string, number> = {}
        const block = this._block
        const count = this._keys.length
        for (let i = 0; i < count; i++)
            velocity[this._keys[i]!] =
                block[GIVEN * count + i] === 0
                    ? this._channels[i]!.velocityAt(
                          block[LANES * count + TIME]!
                      )
                    : block[VELOCITIES * count + i]!
        return Object.freeze(velocity) as Readonly<G>
    }

    get target(): Readonly<G> {
        return (this._targetRecord ??= this._record(TARGETS))
    }

    get status(): FollowStatus {
        if (this._disposed) return 'IDLE'
        return this._subscribed ? 'PLAYING' : 'IDLE'
    }

    get disposed(): boolean {
        return this._disposed
    }

    set(target: Partial<G>, options?: FollowSetOptions<G>): Promise<RunResult> {
        const block = this._block
        if (block === undefined) {
            const lanes = this as unknown as TypedLanes
            lanes._input.set(lanes._targets)
        }
        const count = this._keys.length
        const input = INPUT * count
        const targets = TARGETS * count
        for (let i = 0; i < count; i++) block[input + i] = block[targets + i]!
        readFollowRecord(
            target,
            this._keys,
            'set',
            'value',
            'follow',
            block,
            input,
            -1
        )
        const velocity = options?.velocity
        const inputGiven = INPUT_GIVEN * count
        for (let i = 0; i < count; i++) block[inputGiven + i] = 0
        if (velocity !== undefined) {
            readFollowRecord(
                velocity,
                this._keys,
                'set',
                'velocity',
                'follow',
                block,
                INPUT_VELOCITIES * count,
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
        if (fromIdle && !seeded && sameLanes(block, input, targets, count)) {
            return Promise.resolve('ended')
        }
        for (let i = 0; i < count; i++) block[targets + i] = block[input + i]!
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
            for (let i = 0; i < count; i++)
                this._channels[i]!.jump(block[VALUES * count + i]!)
            this._command = LAND
            for (let i = 0; i < count; i++) block[GIVEN * count + i] = 0
            this._subscribe()
            return promise
        }
        for (let i = 0; i < count; i++) {
            if (block[inputGiven + i] === 0) continue
            block[VELOCITIES * count + i] = block[INPUT_VELOCITIES * count + i]!
            block[GIVEN * count + i] = 1
        }
        this._command = LAUNCH
        // D9: a velocity from idle is the motion the value had when it became
        // true, so the run continues from that instant (at most one frame back)
        this._origin = fromIdle && this._timed && seeded ? this._valueAt : null
        this._subscribe()
        return promise
    }

    jump(value: Partial<G>): void {
        const block = this._block
        if (block === undefined) {
            const lanes = this as unknown as TypedLanes
            lanes._input.set(lanes._values)
        }
        const count = this._keys.length
        const input = INPUT * count
        for (let i = 0; i < count; i++)
            block[input + i] = block[VALUES * count + i]!
        readFollowRecord(
            value,
            this._keys,
            'jump',
            'value',
            'follow',
            block,
            input,
            -1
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
        for (let i = 0; i < count; i++) block[GIVEN * count + i] = 0
        this._settling = false
        this._origin = null
        for (let i = 0; i < count; i++)
            block[TARGETS * count + i] = block[input + i]!
        this._targetRecord = null
        this._unsubscribe()
        this._land(INPUT)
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
        const block = this._block
        if (block === undefined) (this as unknown as TypedLanes)._given.fill(0)
        const count = this._keys.length
        for (let i = 0; i < count; i++) block[GIVEN * count + i] = 0
        for (const binding of this._bindings) binding.writer.release()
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
        // No user code has run since the last window opened when the clock
        // passed this follower the turn from one that ended quiet, and the
        // update it called is this one (utils/array: quiet turns). Each step
        // below that may run user code ends the stretch.
        let quiet = takeQuiet(this) && genuineUpdate(this)
        if (this._command === LAUNCH) quiet = this._launch(quiet)
        const block = this._block
        const channels = this._channels
        const count = channels.length
        const scalars = LANES * count
        let delta = dt
        if (this._origin !== null && this._timed) {
            delta = this._timed.startDelta(this._origin)
            quiet = false
        }
        this._origin = null
        // the lanes move from here: no longer the values of a pure update
        block[scalars + EPOCH] = block[scalars + EPOCH]! + 1
        const time = block[scalars + TIME]! + delta
        block[scalars + TIME] = time
        // with a pure spring and quiet channels no other code runs until
        // the loop ends, so the lanes it completes are every channel's value
        // at `time`; a user spring may update this follower from `at`, so
        // each lane it writes takes back the mark such an update left
        // A pure update runs no user code from this check to the loop's
        // end, so it runs in a guard window: the index and purity guards
        // its channels ask are answered once (utils/array). Otherwise the
        // window closes before the loop, whose springs may run user code.
        openGuardWindow(quiet)
        let pure = false
        try {
            pure =
                pureAt((this._motion as { spring: Spring }).spring) &&
                quietChannels(channels)
        } finally {
            if (!pure) closeGuardWindow()
        }
        let settled = true
        const rest = this._rest
        // whether the clock read below runs no user code, asked in the window
        let nowQuiet = false
        try {
            for (let i = 0; i < count; i++) {
                const c = channels[i]!
                // as the typed lane did: a user spring's `at` may give a string
                const value = +c.valueAt(time)
                block[VALUES * count + i] = value
                if (!pure) block[scalars + FRESH] = -1
                if (rest === null) {
                    if (!c.settledAt(time)) settled = false
                } else if (
                    settled &&
                    !(
                        Math.abs(value - block[TARGETS * count + i]!) <
                            rest.position &&
                        Math.abs(c.velocityAt(time)) < rest.speed
                    )
                )
                    settled = false
            }
            if (pure) nowQuiet = this._timed === null || quietNow(this._timed)
        } finally {
            if (pure) closeGuardWindow()
        }
        if (pure) block[scalars + FRESH] = block[scalars + EPOCH]!
        // at rest the value lands on the target (no longer each channel's
        // value at `time` until the commit lands the channels there too)
        if (rest !== null && settled) {
            for (let i = 0; i < count; i++)
                block[VALUES * count + i] = block[TARGETS * count + i]!
            block[scalars + FRESH] = -1
        }
        this._valueRecord = null
        if (this._timed) this._valueAt = this._timed.now()
        this._settling = settled
        if (nowQuiet) endQuiet(this)
    }

    /** @private The clock's commit phase: land, write and notify. */
    commit(): void {
        if (this._disposed || !this._subscribed) return
        if (this._command === LAND) {
            this._command = NO_COMMAND
            this._unsubscribe()
            this._land(TARGETS)
            this._resolve('ended')
            return
        }
        if (this._settling) {
            this._settling = false
            this._unsubscribe()
            const block = this._block
            const count = this._channels.length
            for (let i = 0; i < count; i++)
                this._channels[i]!.jump(block[VALUES * count + i]!)
        }
        for (const binding of this._bindings) this._write(binding)
        this._notify()
        if (!this._subscribed) this._resolve('ended')
    }

    /**
     * Launches, at the follower's current time, every key whose target
     * changed or whose velocity a command gave, from its current value and
     * velocity (C-6.2). A key with neither keeps its leg: a spring is
     * time-invariant, so the same target from the same state is the same
     * trajectory, and relaunching it would only re-round it.
     *
     * The value of a key is its lane when the last update computed every
     * lane at this time with a spring that evaluates purely, nothing has
     * moved a channel or a lane since (`FRESH`, the epoch unchanged) and the
     * spring still evaluates purely (user code this loop runs may patch it):
     * the call it saves would run no user code and return the lane. After a
     * throw in that update, or with a user spring, it is computed as ever.
     */
    private _launch(carry: boolean): boolean {
        this._command = NO_COMMAND
        const block = this._block
        const channels = this._channels
        const count = channels.length
        const scalars = LANES * count
        const fresh = block[scalars + FRESH] === block[scalars + EPOCH]
        const spring = (this._motion as { spring: Spring }).spring
        // this launch moves the channels: a later update recomputes the lanes
        const epoch = block[scalars + EPOCH]! + 1
        block[scalars + EPOCH] = epoch
        const time = block[scalars + TIME]!
        const from = this._from
        // With a pristine spring, a tolerance of plain data and a motion
        // without a delay to read, a launch runs no user code (C-4.6's
        // validation reads only these), so the loop runs in a guard window.
        // The checks run no user code, so they are asked in the window
        // (continuing the last one when `carry`), which closes before the
        // keys if they fail.
        const tolerance = (channels[0] as unknown as { tolerance?: unknown })
            ?.tolerance as Parameters<typeof plainTolerance>[0] | undefined
        openGuardWindow(carry)
        let sealed = false
        try {
            sealed =
                count > 0 &&
                pristineSpring(spring) &&
                tolerance !== undefined &&
                plainTolerance(tolerance) &&
                !('delay' in this._motion)
        } finally {
            if (!sealed) closeGuardWindow()
        }
        try {
            this._launchKeys(
                block,
                channels,
                count,
                scalars,
                fresh,
                spring,
                epoch,
                time,
                from
            )
        } finally {
            if (sealed) closeGuardWindow()
        }
        for (let i = 0; i < count; i++) block[GIVEN * count + i] = 0
        return sealed
    }

    private _launchKeys(
        block: number[],
        channels: readonly Channel[],
        count: number,
        scalars: number,
        fresh: boolean,
        spring: Spring,
        epoch: number,
        time: number,
        from: { value: number; velocity: number }
    ): void {
        for (let i = 0; i < count; i++) {
            const c = channels[i]!
            const given = block[GIVEN * count + i] !== 0
            const to = block[TARGETS * count + i]!
            if (!given && to === c.target) continue
            from.value =
                fresh &&
                block[scalars + EPOCH] === epoch &&
                pureAt(spring) &&
                quietChannel(c)
                    ? block[VALUES * count + i]!
                    : c.valueAt(time)
            from.velocity = given
                ? block[VELOCITIES * count + i]!
                : c.velocityAt(time)
            c.launch(to, time, this._motion, from)
            // the channel moved once its user code had run: an update that
            // code ran no longer holds this lane
            block[scalars + FRESH] = -1
        }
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

    /** Puts every key at its `lanes` lane now: written and notified at once. */
    private _land(lanes: number): void {
        const block = this._block
        const count = this._channels.length
        const at = lanes * count
        for (let i = 0; i < count; i++) this._channels[i]!.jump(block[at + i]!)
        for (let i = 0; i < count; i++)
            block[VALUES * count + i] = block[at + i]!
        this._valueRecord = null
        if (this._timed) this._valueAt = this._timed.now()
        for (const binding of this._bindings) this._write(binding)
        this._notify()
    }

    /** A brand: `#isFollower in x` holds for an instance, not a Proxy. */
    #isFollower(): void {
        // a brand only: never called
    }

    /**
     * Writes one binding. Without a resolver it takes the frame-clock value
     * path (C-12.1); a resolver maps a value to any declaration and text, so
     * it keeps the sheet path. The record is read as before (`value` makes
     * it once a frame); with one own plain key, its one declaration is
     * written without the sheet. A Proxy of the follower, or a `value` that
     * is not the follower's own record, takes the sheet as before.
     */
    private _write(binding: Binding): void {
        try {
            if (binding.resolver === undefined) {
                // the value lanes come first in the block
                binding.writer.writeValues(this._plan, this._block)
            } else {
                const record = this.value as Record<string, number>
                // one own plain key of the follower's own record: the sheet
                // would hold one declaration, so it is written without it
                const key =
                    #isFollower in this &&
                    record === this._valueRecord &&
                    this._keys.length === 1
                        ? this._keys[0]!
                        : null
                if (
                    key !== null &&
                    isPlainKey(key) &&
                    Object.hasOwn(record, key)
                ) {
                    writeOneDeclaration(
                        binding.writer,
                        key,
                        record[key]!,
                        binding.resolver
                    )
                } else {
                    binding.writer.write(
                        createStyleSheet(record, binding.resolver)
                    )
                }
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
        const block = this._block
        const count = this._keys.length
        for (let i = 0; i < count; i++) {
            if (
                block[INPUT_GIVEN * count + i] !== 0 &&
                block[INPUT_VELOCITIES * count + i] !== 0
            )
                return true
        }
        return false
    }

    /** A frozen record of the `lanes` lane by key. */
    private _record(lanes: number): Readonly<G> {
        const record: Record<string, number> = {}
        const block = this._block
        const count = this._keys.length
        for (let i = 0; i < count; i++)
            record[this._keys[i]!] = block[lanes * count + i]!
        return Object.freeze(record) as Readonly<G>
    }
}

/** Whether every channel is quiet (`quietChannel`). */
function quietChannels(channels: readonly Channel[]): boolean {
    for (let i = 0; i < channels.length; i++)
        if (!quietChannel(channels[i]!)) return false
    return true
}

/** Whether `count` lanes at `a` and at `b` of `block` are equal. */
function sameLanes(
    block: number[],
    a: number,
    b: number,
    count: number
): boolean {
    for (let i = 0; i < count; i++)
        if (block[a + i] !== block[b + i]) return false
    return true
}

/** The lane block: `length` zeros, stored (fast) where a store defines. */
function blockOf(length: number): number[] {
    if (!storesDefine(length)) return filledArray(length, 0)
    const block: number[] = new Array(length)
    for (let i = 0; i < length; i++) block[i] = -0
    for (let i = 0; i < length; i++) block[i] = 0
    return block
}

const hasOwn = Object.hasOwn
const prototypeOf = Object.getPrototypeOf
const ORIGINAL_UPDATE = /*@__PURE__*/ ownUpdate()

function ownUpdate(): unknown {
    return FollowerImpl.prototype.update
}

// `genuineUpdate`'s answer for the prototype, kept for one epoch
let updateEpoch = -1
let updateKept = false

/**
 * Whether the clock's `follower.update(dt)` ran this module's `update` and
 * nothing before it: no own `update`, the exact prototype, which holds the
 * original as a data property (looked at without running a getter). Asked
 * only on a quiet turn, when no user code has run since the last window
 * opened, so the prototype's answer stands for that window's epoch.
 */
function genuineUpdate(f: object): boolean {
    if (hasOwn(f, 'update') || prototypeOf(f) !== FollowerImpl.prototype)
        return false
    const epoch = lastGuardEpoch()
    if (epoch !== updateEpoch) {
        const p = FollowerImpl.prototype as unknown as Record<string, unknown>
        updateKept =
            hasOwn(p, 'update') &&
            getterOf(p, 'update') === undefined &&
            p.update === ORIGINAL_UPDATE
        updateEpoch = epoch
    }
    return updateKept
}
