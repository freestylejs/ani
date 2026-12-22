import type { ExecutionPlan, Groupable } from '~/ani/core'
import {
    prefersReducedMotion,
    type ReducedMotionPolicy,
    type RunResult,
    resolveReducedMotionPolicy,
    TimelineBase,
    toIterationCount,
} from '~/ani/core'
import { devKey, devWarn } from '~/dev'

declare const __ANI_DEV__: boolean

export type { RunResult }

import { compilePlan, PlanRuntime } from '~/ani/core/plan_runtime'
import { reportAsync } from '~/ani/raf/shared'
import type { TimelineStatus } from '~/ani/raf/timeline'
import { createAniError } from '~/error'
import { numericError } from '~/error/numeric'
import { defaultClock } from '~/loop'
import { type AnimationNode, LoopNode } from '~/nodes'
import type { Resolver } from '~/style'
import {
    type CompileKeyframesOptions,
    compileToKeyframes,
    type WebAniKeyframe,
} from './compiler'

interface CachedKeyframes {
    keys: string[]
    values: number[]
    resolver: Resolver<Record<string, number>> | undefined
    sampling: Sampling
    keyframes: WebAniKeyframe[]
}

type Sampling = NonNullable<CompileKeyframesOptions['sampling']>

/**
 * Timelines made with `sampling: 'linear'`, kept off the instance so a
 * timeline's own properties stay what they were (the parity API snapshot).
 */
const LINEAR_SAMPLING = /*@__PURE__*/ new WeakSet<object>()

const MAX_CACHE_ENTRIES = 8
// Compiled keyframes depend only on (plan, from, resolver, sampling) and the plan is a
// pure function of the root node, so every timeline built over the same node
// (e.g. one per element) shares the work. Plans with runtime overrides are not
// cached.
const keyframeCache = new WeakMap<object, CachedKeyframes[]>()

interface EffectTemplate {
    duration: number
    iterations: number
    effect: KeyframeEffect
}

const MAX_TEMPLATES = 4
// One parsed effect per (keyframes, duration, iterations): a browser parses a
// keyframe list again for every `new KeyframeEffect(element, keyframes, ...)`,
// a cost per element that grows with the list (a sampled spring holds dozens
// of keyframes). A copy (`new KeyframeEffect(template)`) takes the parsed
// keyframes, composite and timing as they are. The templates are never
// handed out, and the keyframe lists they were parsed from are never changed
// after they are compiled.
const effectTemplates = new WeakMap<WebAniKeyframe[], EffectTemplate[]>()

// The platform's constructor as the module found it: a copy is made only
// while `KeyframeEffect` is still that function and it is native (a polyfill
// or a stub may not copy an effect it is given).
const PLATFORM_EFFECT: typeof KeyframeEffect | undefined =
    typeof KeyframeEffect === 'function' ? KeyframeEffect : undefined
const FUNCTION_TO_STRING = Function.prototype.toString
// 0 not checked yet, 1 native, -1 not
let platformEffectNative = 0

/**
 * The effect `new KeyframeEffect(element, keyframes, {duration, iterations,
 * delay, fill: 'forwards'})` builds, copied from a template, or `null` when
 * the element is not one (`null` lets the constructor throw its own error).
 * Reads nothing a user wrote: the template's options are a literal, the
 * keyframes are compiled, and the target setter only checks the element's
 * brand.
 */
function cloneEffect(
    keyframes: WebAniKeyframe[],
    duration: number,
    iterations: number,
    delay: number,
    element: Element
): KeyframeEffect | null {
    const Effect = PLATFORM_EFFECT!
    if (platformEffectNative === 0) {
        platformEffectNative = /\{\s*\[native code\]\s*\}\s*$/.test(
            FUNCTION_TO_STRING.call(Effect)
        )
            ? 1
            : -1
    }
    if (platformEffectNative < 0) return null
    // any failure (a value the constructor rejects, an element that is not
    // one) leaves it to the constructor, which throws its own error
    try {
        let templates = effectTemplates.get(keyframes)
        let template: KeyframeEffect | undefined
        if (templates) {
            for (const entry of templates) {
                if (
                    Object.is(entry.duration, duration) &&
                    Object.is(entry.iterations, iterations)
                ) {
                    template = entry.effect
                    break
                }
            }
        }
        if (!template) {
            template = new Effect(null, keyframes, {
                duration,
                iterations,
                delay: 0,
                fill: 'forwards',
            })
            if (!templates) effectTemplates.set(keyframes, (templates = []))
            if (templates.length >= MAX_TEMPLATES) templates.shift()
            templates.push({ duration, iterations, effect: template })
        }
        const effect = new Effect(template)
        effect.target = element
        if (!Object.is(delay, 0)) effect.updateTiming({ delay })
        return effect
    } catch {
        return null
    }
}

function sameFrom(entry: CachedKeyframes, from: Record<string, number>) {
    const keys = Object.keys(from)
    if (keys.length !== entry.keys.length) return false
    for (let i = 0; i < keys.length; i++) {
        if (keys[i] !== entry.keys[i] || from[keys[i]!] !== entry.values[i]) {
            return false
        }
    }
    return true
}

/** Options of {@link waapiTimeline}. */
export interface WaapiTimelineOptions {
    /**
     * What a `play()` does while the user prefers reduced motion. `'jump'`
     * finishes the animations at once, `{ maxDuration }` raises their
     * `playbackRate` so a longer run takes `maxDuration`.
     * @default 'jump'
     */
    reducedMotion?: ReducedMotionPolicy
    /**
     * Only provides the reduced-motion preference (`clock.reducedMotion`);
     * WAAPI animations are not driven by it.
     * @default defaultClock
     */
    clock?: { readonly reducedMotion: boolean }
    /**
     * How a sampled interval (a spring) is written to the keyframes:
     * `'keyframes'`, a keyframe per sample, or `'linear'`, one keyframe with
     * a CSS `linear()` easing through the same samples where the platform
     * supports it ({@link CompileKeyframesOptions.sampling}). `'linear'`
     * starts many elements several times faster; some engines do not run a
     * `linear()` easing on their compositor (WebKit capped it at 60 Hz on
     * 120 Hz displays), so it is opt-in.
     * @default 'keyframes'
     */
    sampling?: 'keyframes' | 'linear'
}

export interface WaapiPlayConfig<G extends Groupable> {
    /**
     * Starting value (record of CSS properties), or a function returning the
     * starting value of target `index`. Targets with equal values share the
     * compiled keyframes.
     */
    from: G | ((index: number) => G)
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
     * Additional runs after the first one. `Infinity` is allowed.
     */
    repeat?: number
    /**
     * Initial delay before the animation starts (seconds).
     */
    delay?: number
    /**
     * Start offset per target (seconds): a fixed step between neighbours, or a
     * function of the target index and the target count.
     */
    stagger?: number | ((index: number, count: number) => number)
    /**
     * Custom style property resolver.
     */
    resolver?: Resolver<Record<string, number>>
    /**
     * Web Animations API config.
     *
     * @see {@link https://developer.mozilla.org/en-US/docs/Web/API/KeyframeEffect/KeyframeEffect#options KeyframeEffect Options}.
     */
    effect?: Omit<KeyframeEffectOptions, 'duration' | 'iterations' | 'delay'>
    /**
     * Whether a new `play()` may interrupt a running one. When `false`, it
     * resolves `'skipped'` instead. Defaults to `true`.
     */
    interrupt?: boolean
}

interface Variant {
    readonly keys: string[]
    readonly values: number[]
    readonly keyframes: WebAniKeyframe[]
    runtime: PlanRuntime | null
}

interface Run {
    readonly animations: Animation[]
    readonly delaysMs: number[]
    readonly variants: Variant[]
    readonly plan: ExecutionPlan<Groupable>
    readonly duration: number
    readonly iterations: number
    readonly resolve: (result: RunResult) => void
    // `valueAt` cache: last sampled `currentTime` and value per target
    readonly sampledAt: number[]
    readonly sampled: Array<Record<string, number> | null>
    settled: boolean
    finishedCount: number
}

const NO_ANIMATIONS: readonly Animation[] = []

function toElements(targets: Element | ArrayLike<Element>): Element[] {
    const list = targets as ArrayLike<Element> & { nodeType?: unknown }
    // a <form> or <select> element is array-like too: nodes are single targets
    if (typeof list.nodeType === 'number' || typeof list.length !== 'number') {
        return [targets as Element]
    }
    return Array.from(list)
}

function resolveSampling(sampling: unknown): Sampling {
    if (sampling === undefined || sampling === 'keyframes') return 'keyframes'
    if (sampling === 'linear') return 'linear'
    throw createAniError(
        TypeError,
        'ANI_INVALID_OPTIONS',
        __ANI_DEV__
            ? `[Timeline] \`sampling\` must be 'keyframes' or 'linear', received ${String(sampling)}.`
            : ''
    )
}

function validateFrom(from: unknown, name: string): Record<string, number> {
    if (typeof from !== 'object' || from === null || Array.isArray(from)) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? `[Timeline] \`${name}\` must be a record of numbers (CSS property names); the WAAPI engine does not accept arrays.`
                : ''
        )
    }
    const record = from as Record<string, unknown>
    for (const key of Object.keys(record)) {
        const value = record[key]
        if (typeof value !== 'number' || !Number.isFinite(value)) {
            throw numericError(
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[Timeline] \`${name}\` "${key}" must be a finite number, received ${String(value)}.`
                    : '',
                value
            )
        }
    }
    return record as Record<string, number>
}

function resolveOffsets(
    stagger: WaapiPlayConfig<Groupable>['stagger'],
    count: number
): number[] {
    const offsets = new Array<number>(count).fill(0)
    if (stagger === undefined) return offsets
    if (
        typeof stagger !== 'function' &&
        (typeof stagger !== 'number' || !Number.isFinite(stagger))
    ) {
        throw numericError(
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? `[Timeline] \`stagger\` must be a finite number >= 0 (seconds) or a function, received ${String(stagger)}.`
                : '',
            stagger
        )
    }
    for (let i = 0; i < count; i++) {
        const offset =
            typeof stagger === 'function' ? stagger(i, count) : i * stagger
        if (
            typeof offset !== 'number' ||
            !Number.isFinite(offset) ||
            offset < 0
        ) {
            throw numericError(
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[Timeline] \`stagger\` offset of target #${i} must be a finite number >= 0 (seconds), received ${String(offset)}.`
                    : '',
                offset
            )
        }
        offsets[i] = offset
    }
    return offsets
}

/**
 * The node one iteration of which an endless root loop repeats, `null` when
 * `root` is not such a loop (`loop(loop(child, Infinity), n)` is one too).
 */
function endlessLoopBody<G extends Groupable>(
    root: AnimationNode<G>
): AnimationNode<G> | null {
    let node = root
    while (node instanceof LoopNode) {
        const child = node.child as AnimationNode<G>
        if (Number.isFinite(child.duration)) {
            return node.count === Infinity ? child : null
        }
        node = child
    }
    return null
}

/** Public surface of the WAAPI timeline. */
export interface WaapiTimeline<G extends Groupable> {
    /** Current lifecycle status. */
    readonly status: TimelineStatus
    /**
     * Total duration in seconds of the current plan; `Infinity` for an
     * endless root loop.
     */
    readonly duration: number
    /** Native animations of the current run, one per target (in order). */
    readonly animations: readonly Animation[]
    /** Value of the first target, `null` when there is no run. */
    readonly value: Readonly<Record<string, number>> | null
    /**
     * Value of target `index`, computed from the plan at that animation's
     * `currentTime`. `null` without a run or out of range.
     */
    valueAt(index: number): Readonly<Record<string, number>> | null
    /** Subscribes to status changes. Returns unsubscribe. */
    onStatus(listener: (status: TimelineStatus) => void): () => void
    /**
     * Plays the animation on one or several targets, one native animation per
     * target. The promise never rejects and resolves once per run with how it
     * ended.
     */
    play(
        targets: Element | ArrayLike<Element>,
        config: WaapiPlayConfig<G>
    ): Promise<RunResult>
    /** Pauses a `PLAYING` timeline. */
    pause(): void
    /** Resumes a `PAUSED` timeline. */
    resume(): void
    /** Jumps every target to `targetTime` seconds. */
    seek(targetTime: number): void
    /** Jumps a running timeline to its end. */
    finish(): void
    /** Cancels the native animations and returns to `IDLE`. */
    cancel(): void
    /** Alias of `cancel()` for parity with the RAF engine. */
    reset(): void
    /** Cancels the run, drops every listener; later `play()` is a no-op. */
    dispose(): void
    /** `true` once `dispose()` ran. */
    readonly disposed: boolean
}

const WAAPI_FUNCTIONS = [
    'play',
    'pause',
    'resume',
    'seek',
    'finish',
    'cancel',
    'reset',
    'dispose',
    'valueAt',
    'onStatus',
] as const

const WAAPI_MEMBERS = ['status', 'duration', 'animations', 'value']

/**
 * Whether `value` is a WAAPI timeline: one made by {@link waapiTimeline} or an
 * object with the same public surface.
 */
export function isWaapiTimeline(
    value: unknown
): value is WaapiTimeline<Groupable> {
    if (value instanceof WebAniTimeline) return true
    if (typeof value !== 'object' || value === null) return false
    const candidate = value as Record<string, unknown>
    return (
        WAAPI_FUNCTIONS.every((key) => typeof candidate[key] === 'function') &&
        WAAPI_MEMBERS.every((key) => key in candidate)
    )
}

/**
 * @private The class behind {@link waapiTimeline}; the public type is
 * {@link WaapiTimeline}.
 */
export class WebAniTimeline<G extends Groupable>
    extends TimelineBase<G>
    implements WaapiTimeline<G>
{
    private _status: TimelineStatus = 'IDLE'
    private _disposed = false
    private _run: Run | null = null
    private readonly _statusListeners = new Set<
        (status: TimelineStatus) => void
    >()

    private readonly _reducedMotion: ReducedMotionPolicy
    private readonly _preference: { readonly reducedMotion: boolean }
    // the tree never ends / the engine can run it (an endless root loop)
    private readonly _endless: boolean
    private readonly _endlessBody: boolean

    constructor(
        rootNode: AnimationNode<G>,
        options: WaapiTimelineOptions = {}
    ) {
        const body = Number.isFinite(rootNode.duration)
            ? null
            : endlessLoopBody(rootNode)
        // keyframes are sampled per segment: loops are written out, and an
        // endless root loop is compiled for one iteration
        super(rootNode, {
            expandLoops: true,
            ...(body !== null && { planRoot: body }),
        })
        this._endless = !Number.isFinite(rootNode.duration)
        this._endlessBody = body !== null
        this._reducedMotion = resolveReducedMotionPolicy(options.reducedMotion)
        this._preference = options.clock ?? defaultClock
        if (resolveSampling(options.sampling) === 'linear')
            LINEAR_SAMPLING.add(this)

        this.play = this.play.bind(this)
        this.cancel = this.cancel.bind(this)
        this.finish = this.finish.bind(this)
        this.dispose = this.dispose.bind(this)
    }

    /** Current lifecycle status. */
    public get status(): TimelineStatus {
        return this._status
    }

    /** Native animations of the current run, one per target (in order). */
    public get animations(): readonly Animation[] {
        return this._run?.animations ?? NO_ANIMATIONS
    }

    /**
     * Value of the first target, `null` when there is no run.
     * @see {@link WaapiTimeline.valueAt}
     */
    public get value(): Readonly<Record<string, number>> | null {
        return this.valueAt(0)
    }

    /**
     * Value of target `index`, computed from the plan at that animation's
     * `currentTime` (minus its delay, wrapped per repeat, clamped to the run).
     * Computed styles are never read. `null` without a run or out of range.
     *
     * The plan is evaluated with its own timings: `effect` options that change
     * the playhead mapping (`direction`, `easing`, `iterationStart`) are not
     * reflected.
     */
    public valueAt(index: number): Readonly<Record<string, number>> | null {
        const run = this._run
        if (!run || !Number.isInteger(index) || index < 0) return null
        const animation = run.animations[index]
        if (!animation) return null

        const current = animation.currentTime
        const time = typeof current === 'number' ? current : 0
        const cached = run.sampled[index]
        if (cached && run.sampledAt[index] === time) return cached

        const { duration, iterations } = run
        const local = Math.max(0, time - run.delaysMs[index]!) / 1000
        let at = 0
        if (duration > 0) {
            at = local >= duration * iterations ? duration : local % duration
        }

        const variant = run.variants[index]!
        const runtime = (variant.runtime ??= new PlanRuntime(
            compilePlan(run.plan, variant.keys, variant.keys.length),
            variant.values
        ))
        runtime.evaluate(at, 0)
        const value: Record<string, number> = {}
        for (let i = 0; i < variant.keys.length; i++) {
            value[variant.keys[i]!] = runtime.values[i]!
        }
        Object.freeze(value)
        run.sampledAt[index] = time
        run.sampled[index] = value
        return value
    }

    /**
     * Subscribes to status changes.
     *
     * A throwing listener does not affect the others nor the timeline; its
     * error is rethrown asynchronously.
     * @returns Unsubscribe.
     */
    public onStatus(listener: (status: TimelineStatus) => void): () => void {
        if (this._disposed) return () => undefined
        this._statusListeners.add(listener)
        return () => {
            this._statusListeners.delete(listener)
        }
    }

    private _setStatus(status: TimelineStatus): void {
        if (this._status === status) return
        this._status = status
        for (const listener of [...this._statusListeners]) {
            try {
                listener(status)
            } catch (error) {
                reportAsync(error)
            }
        }
    }

    private _isRunning(): boolean {
        return this._status === 'PLAYING' || this._status === 'PAUSED'
    }

    private _settle(run: Run, result: RunResult): void {
        if (run.settled) return
        run.settled = true
        run.resolve(result)
    }

    /**
     * Commits the current styles of a run's animations (best effort: it throws
     * for elements that are not rendered), then cancels them.
     */
    private _release(run: Run, commit: boolean): void {
        for (const animation of run.animations) {
            if (commit) {
                try {
                    animation.commitStyles()
                } catch {
                    // not rendered: nothing to commit
                }
            }
            animation.cancel()
        }
    }

    /**
     * Plays the animation on one or several targets, one native animation per
     * target.
     *
     * Playing over a running animation commits its current styles to the
     * elements and cancels it (the previous promise resolves `'interrupted'`),
     * so there is no visual jump. Velocity is not continuous on WAAPI.
     *
     * @param targets Target element(s).
     * @param config {@link https://developer.mozilla.org/en-US/docs/Web/API/Web_Animations_API Web Animations API} based config.
     * @returns The result of this run. It never rejects.
     */
    public play(
        targets: Element | ArrayLike<Element>,
        config: WaapiPlayConfig<G>
    ): Promise<RunResult> {
        if (this._disposed) {
            if (__ANI_DEV__) {
                devWarn(
                    'ANI_DEV_DISPOSED_USE',
                    '[Timeline] `play()` on a disposed timeline is a no-op.',
                    devKey(this, 'play')
                )
            }
            return Promise.resolve('disposed')
        }

        // ---- validate & prepare (no state is touched until this succeeds)
        if (this._endless && !this._endlessBody) {
            throw createAniError(
                RangeError,
                'ANI_UNREACHABLE_NODE',
                __ANI_DEV__
                    ? '[Timeline] The WAAPI engine can only play an endless loop (`loop(child, Infinity)`) as the root node. Use the RAF engine (`rafTimeline`) for other trees with an endless loop.'
                    : ''
            )
        }
        const elements = toElements(targets)
        const count = elements.length
        if (count === 0) {
            throw createAniError(
                RangeError,
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? '[Timeline] `play` needs at least one target.'
                    : ''
            )
        }
        const delay = config.delay ?? 0
        if (typeof delay !== 'number' || !Number.isFinite(delay) || delay < 0) {
            throw numericError(
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[Timeline] \`delay\` must be a finite number >= 0 (seconds), received ${String(delay)}.`
                    : '',
                delay
            )
        }
        const offsets = resolveOffsets(config.stagger, count)
        const fromOf = config.from as unknown
        const fromIsFunction = typeof fromOf === 'function'
        const froms: Array<Record<string, number>> = []
        for (let i = 0; i < count; i++) {
            if (!fromIsFunction && i > 0) {
                froms.push(froms[0]!)
                continue
            }
            froms.push(
                fromIsFunction
                    ? validateFrom(
                          (fromOf as (index: number) => unknown)(i),
                          `from(${i})`
                      )
                    : validateFrom(fromOf, 'from')
            )
        }

        if (this._isRunning() && config.interrupt === false) {
            return Promise.resolve('skipped')
        }

        const { plan, duration } = this._buildExecutionPlan(
            config.keyframes,
            config.durations
        )
        const cacheable = !config.keyframes && !config.durations
        const variants: Variant[] = []
        const bySignature = new Map<string, Variant>()
        for (const from of froms) {
            const signature = JSON.stringify(Object.entries(from))
            let variant = bySignature.get(signature)
            if (!variant) {
                variant = {
                    keys: Object.keys(from),
                    values: Object.values(from),
                    keyframes: this._compile(
                        plan,
                        from,
                        config.resolver,
                        cacheable
                    ),
                    runtime: null,
                }
                bySignature.set(signature, variant)
            }
            variants.push(variant)
        }

        const policy = this._reducedMotion
        const reduced =
            policy !== 'ignore' && prefersReducedMotion(this._preference)
        const jump = reduced && policy === 'jump'
        // an endless run has no length to shorten: it plays unchanged
        const playbackRate =
            reduced &&
            !this._endless &&
            typeof policy === 'object' &&
            duration > policy.maxDuration
                ? duration / policy.maxDuration
                : 1

        const durationMs = duration * 1000
        const requested = this._endless
            ? Infinity
            : toIterationCount(config.repeat)
        const iterations =
            // Infinite iterations require a positive duration per spec; a
            // jump ends at the end of one run (an endless run can not finish).
            requested === Infinity && (durationMs === 0 || jump) ? 1 : requested
        const delaysMs = offsets.map((offset) => (delay + offset) * 1000)
        // built before the old run is touched: a throwing option keeps it alive
        const animations = elements.map((element, i) => {
            // read in the order `new KeyframeEffect(element, keyframes,
            // {..., ...config.effect})` reads them
            const Effect = KeyframeEffect
            const keyframes = variants[i]!.keyframes
            const extra = config.effect
            const effect =
                (extra === undefined &&
                    Effect === PLATFORM_EFFECT &&
                    Effect !== undefined &&
                    cloneEffect(
                        keyframes,
                        durationMs,
                        iterations,
                        delaysMs[i]!,
                        element
                    )) ||
                new Effect(element, keyframes, {
                    duration: durationMs,
                    iterations,
                    delay: delaysMs[i]!,
                    fill: 'forwards',
                    ...extra,
                })
            return new Animation(effect, document.timeline)
        })

        // ---- commit
        this._commitDuration(this._endless ? Infinity : duration)
        this._currentExecutionPlan = plan
        const previous = this._run
        if (previous) {
            this._release(previous, true)
            this._settle(previous, 'interrupted')
        }

        let resolve!: (result: RunResult) => void
        const promise = new Promise<RunResult>((done) => {
            resolve = done
        })
        const run: Run = {
            animations,
            delaysMs,
            variants,
            plan: plan as ExecutionPlan<Groupable>,
            duration,
            iterations,
            resolve,
            sampledAt: new Array<number>(count).fill(Number.NaN),
            sampled: new Array<Record<string, number> | null>(count).fill(null),
            settled: false,
            finishedCount: 0,
        }
        this._run = run

        if (jump) {
            for (const animation of animations) animation.finish()
            if (this._endless) {
                // an endless timeline never ends: hold the settled state, as
                // the RAF engine does
                this._setStatus('PAUSED')
                return promise
            }
            this._settle(run, 'ended')
            this._setStatus('ENDED')
            return promise
        }

        for (const animation of animations) {
            if (playbackRate !== 1) animation.playbackRate = playbackRate
            animation.play()
            animation.finished.then(
                () => {
                    if (this._run !== run || run.settled) return
                    if (++run.finishedCount === animations.length) {
                        this._settle(run, 'ended')
                        this._setStatus('ENDED')
                    }
                },
                // cancel() surfaces as a rejection; the canceller settles the run
                () => undefined
            )
        }
        this._setStatus('PLAYING')
        return promise
    }

    private _compile(
        plan: ExecutionPlan<G>,
        from: Record<string, number>,
        resolver: Resolver<Record<string, number>> | undefined,
        cacheable: boolean
    ): WebAniKeyframe[] {
        const sampling: Sampling = LINEAR_SAMPLING.has(this)
            ? 'linear'
            : 'keyframes'
        if (cacheable) {
            const entries = keyframeCache.get(this.rootNode)
            const hit = entries?.find(
                (entry) =>
                    entry.resolver === resolver &&
                    entry.sampling === sampling &&
                    sameFrom(entry, from)
            )
            if (hit) return hit.keyframes
        }

        const keyframes = compileToKeyframes(plan, from as G, resolver, {
            sampling,
        })

        if (cacheable) {
            const entries = keyframeCache.get(this.rootNode) ?? []
            if (entries.length >= MAX_CACHE_ENTRIES) entries.shift()
            entries.push({
                keys: Object.keys(from),
                values: Object.values(from),
                resolver,
                sampling,
                keyframes,
            })
            keyframeCache.set(this.rootNode, entries)
        }
        return keyframes
    }

    /**
     * Pauses a `PLAYING` timeline (no-op in any other status).
     */
    public pause(): void {
        if (this._disposed) {
            if (__ANI_DEV__) {
                devWarn(
                    'ANI_DEV_DISPOSED_USE',
                    '[Timeline] `pause()` on a disposed timeline is a no-op.',
                    devKey(this, 'pause')
                )
            }
            return
        }
        const run = this._run
        if (!run || this._status !== 'PLAYING') return
        for (const animation of run.animations) {
            // a finished target keeps its forwards-filled end state
            if (animation.playState !== 'finished') animation.pause()
        }
        this._setStatus('PAUSED')
    }

    /**
     * Resumes a `PAUSED` timeline (no-op in any other status).
     */
    public resume(): void {
        if (this._disposed) {
            if (__ANI_DEV__) {
                devWarn(
                    'ANI_DEV_DISPOSED_USE',
                    '[Timeline] `resume()` on a disposed timeline is a no-op.',
                    devKey(this, 'resume')
                )
            }
            return
        }
        const run = this._run
        if (!run || this._status !== 'PAUSED') return
        for (const animation of run.animations) {
            // play() on a finished animation would rewind it to the start
            if (animation.playState !== 'finished') animation.play()
        }
        this._setStatus('PLAYING')
    }

    /**
     * Jumps every target to `targetTime` (seconds, clamped to one run). Each
     * target keeps its own delay offset. No-op without a run.
     */
    public seek(targetTime: number): void {
        if (this._disposed) {
            if (__ANI_DEV__) {
                devWarn(
                    'ANI_DEV_DISPOSED_USE',
                    '[Timeline] `seek()` on a disposed timeline is a no-op.',
                    devKey(this, 'seek')
                )
            }
            return
        }
        const run = this._run
        if (!run) return
        if (typeof targetTime !== 'number' || Number.isNaN(targetTime)) {
            throw numericError(
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[Timeline] seek time must be a number, received ${targetTime}.`
                    : '',
                targetTime
            )
        }
        // a tree with an endless loop has no end to clamp to (a finite tree
        // with `repeat: Infinity` still clamps to one run)
        const endless = this._endless && run.iterations === Infinity
        if (endless && targetTime === Infinity) {
            throw createAniError(
                RangeError,
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? '[Timeline] seek time must be finite: an endless run has no end to seek to.'
                    : ''
            )
        }
        const seekTime = Math.max(
            0,
            endless ? targetTime : Math.min(targetTime, run.duration)
        )
        const paused = this._status === 'PAUSED'
        run.animations.forEach((animation, i) => {
            animation.currentTime = seekTime * 1000 + run.delaysMs[i]!
            // Moving a finished animation back into its active interval makes
            // it running again. A paused timeline must keep that target paused.
            if (paused && animation.playState === 'running') animation.pause()
        })
    }

    /**
     * Jumps a `PLAYING` or `PAUSED` timeline to its end: status `ENDED`, the
     * run resolves `'ended'` (no-op in any other status). Throws for an endless
     * run (`repeat: Infinity`), which has no end.
     */
    public finish(): void {
        const run = this._run
        if (!run || !this._isRunning()) return
        if (run.iterations === Infinity || this._endless) {
            throw createAniError(
                RangeError,
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? '[Timeline] `finish()` is not available for an endless run (`repeat: Infinity` or an endless loop); use `cancel()`.'
                    : ''
            )
        }
        for (const animation of run.animations) animation.finish()
        this._settle(run, 'ended')
        this._setStatus('ENDED')
    }

    /**
     * Cancels the native animations and returns to `IDLE`: the run resolves
     * `'reset'`, the elements go back to their own styles and `durations`
     * overrides are dropped.
     */
    public cancel(): void {
        const run = this._run
        if (run) {
            this._run = null
            this._release(run, false)
            this._settle(run, 'reset')
        }
        this._currentExecutionPlan = null
        this._restoreDuration()
        this._setStatus('IDLE')
    }

    /**
     * Alias of cancel() for parity with the RAF engine.
     */
    public reset(): void {
        this.cancel()
    }

    /** `true` once `dispose()` ran. */
    public get disposed(): boolean {
        return this._disposed
    }

    /**
     * Cancels the run, drops every listener and turns further `play()` calls
     * into a `'disposed'` result. Idempotent.
     */
    public dispose(): void {
        if (this._disposed) return
        this._disposed = true
        this.cancel()
        this._statusListeners.clear()
    }
}

/**
 * Create web timeline. {@link https://developer.mozilla.org/en-US/docs/Web/API/Web_Animations_API Web Animations API} based.
 * @param rootNode Root animation node.
 * @param options Reduced-motion policy and the clock providing the preference.
 */
export function waapiTimeline<G extends Groupable>(
    rootNode: AnimationNode<G>,
    options?: WaapiTimelineOptions
): WaapiTimeline<G> {
    return new WebAniTimeline(rootNode, options)
}
