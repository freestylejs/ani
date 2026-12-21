import { createAniError } from '~/error'
import { numericError } from '~/error/numeric'
import {
    BezierTimingFunction,
    LinearTimingFunction,
    TimingFunction,
    type TimingFunctionContext,
} from '~/timing'
import { intoStep, STEP_IO, stepInto } from '~/timing/step_into'
import { defineAt } from '~/utils/array'
import { END_TOLERANCE, INSTANT_TOLERANCE } from '~/utils/time'
import type {
    ExecutionPlan,
    ExecutionSegment,
    Groupable,
} from './interface/core_types'
import { loopEnd, loopEnds, planLoops } from './plan_state'

declare const __ANI_DEV__: boolean

/**
 * Evaluation core of the raf engine.
 *
 * `compilePlan` flattens an execution plan into per-property "lanes" once.
 * A lane lists, in start order, every segment that writes the property.
 * `PlanRuntime` evaluates a compiled plan at a point in time:
 *
 * - Overlap rule: at time `t` a property is produced by the most recently
 *   started segment touching it (ties: later declaration wins). Its `from` is
 *   the property's resolved value at that segment's start (a fixed snapshot),
 *   computed once when the runtime is created.
 * - Per frame, work is O(properties): a monotonic cursor per lane tracks the
 *   winning segment, finished segments are never re-evaluated (value = `to`).
 * - Stateful timings (physics) get a private state object per
 *   (segment, property) owned by the runtime, never by the timing instance.
 * - Loops: a loop with more than three iterations lists its first three
 *   (`PlanLoop`). From the third iteration on every iteration starts from the
 *   same end state, so the time of the lanes the loop writes is folded into
 *   the third one ("fold"): evaluation is O(1) in the iteration index.
 */

// a bundler may drop it with the runtime (C-1.4)
const LINEAR = /*@__PURE__*/ new LinearTimingFunction()

/**
 * Stride of `CompiledPlan.eNum`: entry `e` holds its start at `ENTRY * e`,
 * then its duration, its `to` and its flags (`E_STATEFUL`, kind above it).
 */
export const ENTRY = 4
export const E_START = 0
export const E_DUR = 1
export const E_TO = 2
export const E_FLAGS = 3
/** Flag bit of an entry driven by a stateful timing. */
const E_STATEFUL = 1
/** Stride of `CompiledPlan.fNum`: start, end, period, origin, count. */
const FOLD = 5

export interface CompiledPlan {
    /** The key layout this plan was compiled for (its cache key). */
    readonly sig: string
    readonly laneCount: number
    /** lane -> property name (record timelines), `null` for array timelines */
    readonly keys: readonly string[] | null
    /** lane `k` owns entries `[laneOff[k], laneOff[k + 1])` in start order */
    readonly laneOff: readonly number[]
    /**
     * Per entry, `ENTRY` numbers: start, duration, `to`, and flags (bit 0:
     * stateful; above it the kind, 0 = generic `step`, 1 = built-in linear,
     * 2 = built-in bezier).
     */
    readonly eNum: readonly number[]
    readonly eTiming: TimingFunction[]
    /**
     * Latest end of every segment that can not finish early. Only segments
     * driven exclusively by stateful timings (settling springs) may end before
     * their nominal duration.
     */
    readonly hardEnd: number
    /**
     * Folds of lane `k` are `[foldOff[k], foldOff[k + 1])`, ordered by start.
     * Per fold, `FOLD` numbers: times in `[start, end)` map into
     * `[start, start + period)`; the loop starts at `origin` (iteration `i`
     * at `origin + i * period`) and runs `count` iterations (`Infinity` when
     * endless).
     */
    readonly foldOff: readonly number[]
    readonly fNum: readonly number[]
    /** Enclosing fold of the same lane, `-1` for none. */
    readonly fParent: readonly number[]
    /** End of the first iteration of the endless loop on lane `k`, else `NaN`. */
    readonly firstEnd: readonly number[]
    /** Latest end of everything that is not an endless loop. */
    readonly finiteEnd: number
}

/*
 * Every table here is a plain array made at its exact size, never a typed
 * array (a typed array costs a buffer object besides its elements). The
 * typed arrays converted what was stored (ToNumber, ToInt32, ToUint8): each
 * store of a value that may not be a number converts it with unary `+` at
 * the point the typed array did (same ToNumber, same `valueOf` call, same
 * error for a BigInt or a Symbol); every other store is a small integer or
 * a number already. The tables are only read below their length, never hold
 * a hole (an array made at its size is filled at once, by definition, see
 * `defineAt`), and are never written after the compile: a plan whose lanes
 * have no fold shares read-only fold tables with every plan of its lane
 * count. Arrays of doubles are defined as `-0` first, so they hold doubles
 * from the start (see `filledArray`), each kind at its own allocation site.
 */
const ArrayOf = Array

/** `length` doubles, each `value`. */
function doubleTable(length: number, value: number): number[] {
    const table: number[] = new ArrayOf(length)
    for (let i = 0; i < length; i++) defineAt(table, i, -0)
    for (let i = 0; i < length; i++) table[i] = value
    return table
}

/** `length` small integers, each `value`. */
function intTable(length: number, value: number): number[] {
    const table: number[] = new ArrayOf(length)
    for (let i = 0; i < length; i++) defineAt(table, i, value)
    return table
}

const EMPTY_TABLE: readonly number[] = []
/** Lane counts up to this share their fold tables. */
const SHARED_LANES = 64
// by lane count; no prototype, so an index-like key reads nothing inherited
type TablesByLanes = Record<number, readonly number[]>
const NO_FOLDS = /*@__PURE__*/ Object.create(null) as TablesByLanes
const NO_FIRST_END = /*@__PURE__*/ Object.create(null) as TablesByLanes

/** `foldOff` of a plan without folds: `laneCount + 1` zeros. */
function noFolds(laneCount: number): readonly number[] {
    if (laneCount > SHARED_LANES) return intTable(laneCount + 1, 0)
    return (NO_FOLDS[laneCount] ??= intTable(laneCount + 1, 0))
}

/** `firstEnd` of a plan without an endless loop: `laneCount` NaNs. */
function noFirstEnd(laneCount: number): readonly number[] {
    if (laneCount > SHARED_LANES) return doubleTable(laneCount, Number.NaN)
    return (NO_FIRST_END[laneCount] ??= doubleTable(laneCount, Number.NaN))
}

/*
 * Compiled plans by plan identity, then by key layout (at most 4 layouts per
 * plan, all dropped when a fifth comes). The first layout is held alone, a
 * map is made for a second one.
 */
type Layouts = Map<string, CompiledPlan>
const compiledOne = /*@__PURE__*/ new WeakMap<object, CompiledPlan>()
const compiledMany = /*@__PURE__*/ new WeakMap<object, Layouts>()

function isTimingFunction(value: unknown): value is TimingFunction {
    return (
        value instanceof TimingFunction ||
        typeof (value as TimingFunction | undefined)?.step === 'function'
    )
}

function describe(keys: readonly string[] | null, lane: number): string {
    return keys ? `"${keys[lane]}"` : `[${lane}]`
}

function pickTiming(
    timing: unknown,
    isRecord: boolean,
    key: string | undefined,
    index: number,
    segmentIndex: number
): TimingFunction {
    if (timing === undefined || timing === null) return LINEAR
    if (isTimingFunction(timing)) return timing
    if (isRecord) {
        const t = (timing as Record<string, unknown>)[key!]
        if (!isTimingFunction(t)) {
            throw createAniError(
                TypeError,
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `[Timeline] segment #${segmentIndex}: \`timing\` has no TimingFunction for animated property "${key}".`
                    : ''
            )
        }
        return t
    }
    const t = Array.isArray(timing) ? timing[index] : undefined
    if (!isTimingFunction(t)) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? `[Timeline] segment #${segmentIndex}: \`timing\` has no TimingFunction for animated value [${index}].`
                : ''
        )
    }
    return t
}

function isSortedByStart(plan: ExecutionPlan<any>): boolean {
    for (let i = 1; i < plan.length; i++) {
        if (plan[i]!.startTime < plan[i - 1]!.startTime) return false
    }
    return true
}

interface Fold {
    start: number
    end: number
    period: number
    origin: number
    count: number
}

type FoldTables = Pick<
    CompiledPlan,
    'foldOff' | 'fNum' | 'fParent' | 'firstEnd'
>

/** The folds of the plan's loops, per lane, and what they do to the ends. */
function compileLoops(
    plan: ExecutionPlan<Groupable>,
    segments: readonly ExecutionSegment<Groupable>[],
    segLanes: readonly number[][],
    segHard: readonly boolean[],
    laneCount: number
): { folds: FoldTables; hardEnd: number; finiteEnd: number } {
    const loops = planLoops(plan)
    const byLane: Fold[][] = Array.from({ length: laneCount }, () => [])
    // made by the first endless loop
    let firstEnd: number[] | null = null
    const endless = new Uint8Array(segments.length)
    let hardEnd = 0
    let finiteEnd = 0

    if (loops.length > 0) {
        const index = new Map<ExecutionSegment<Groupable>, number>()
        segments.forEach((segment, s) => {
            index.set(segment, s)
        })
        const real = loopEnds(loops)
        for (const loop of loops) {
            const end = loopEnd(loop)
            const lanes = new Set<number>()
            let hard = end === Infinity
            for (const iteration of loop.iterations) {
                for (const segment of iteration) {
                    const s = index.get(segment)
                    if (s === undefined) continue
                    if (end === Infinity) endless[s] = 1
                    if (segHard[s]) hard = true
                    for (const lane of segLanes[s]!) lanes.add(lane)
                }
            }
            // the range the fold covers is `end`; the loop itself may end sooner
            if (hard && real.get(loop)! > hardEnd) hardEnd = real.get(loop)!
            const fold: Fold = {
                start: loop.startTime + 2 * loop.period,
                end,
                period: loop.period,
                origin: loop.startTime,
                count: loop.count,
            }
            for (const lane of lanes) {
                byLane[lane]!.push(fold)
                if (end === Infinity) {
                    firstEnd ??= doubleTable(laneCount, Number.NaN)
                    firstEnd[lane] = +(loop.startTime + loop.period)
                }
            }
        }
        // a finite loop inside an endless one ends with each iteration of it
        for (const loop of loops) {
            const end = real.get(loop)!
            const first = loop.iterations[0][0]
            const s = first === undefined ? undefined : index.get(first)
            if (end !== Infinity && (s === undefined || !endless[s])) {
                if (end > finiteEnd) finiteEnd = end
            }
        }
    }
    for (let s = 0; s < segments.length; s++) {
        if (!endless[s] && segments[s]!.endTime > finiteEnd) {
            finiteEnd = segments[s]!.endTime
        }
    }

    let total = 0
    for (const folds of byLane) total += folds.length
    // without a fold every table is the shared one of the lane count
    const shared = total === 0
    const foldOff = shared ? noFolds(laneCount) : intTable(laneCount + 1, 0)
    // written only when not shared: a shared table holds no fold
    const fNum = (
        shared ? EMPTY_TABLE : doubleTable(FOLD * total, 0)
    ) as number[]
    const fParent = (shared ? EMPTY_TABLE : intTable(total, -1)) as number[]
    let next = 0
    for (let k = 0; k < laneCount; k++) {
        const folds = byLane[k]!.sort(
            (a, b) => a.start - b.start || b.end - a.end
        )
        const open: number[] = []
        for (const fold of folds) {
            const f = next++
            const at = FOLD * f
            fNum[at] = +fold.start
            fNum[at + 1] = +fold.end
            fNum[at + 2] = +fold.period
            fNum[at + 3] = +fold.origin
            fNum[at + 4] = +fold.count
            // folds of one lane nest or follow each other, they never cross
            while (open.length > 0) {
                const top = FOLD * open[open.length - 1]!
                if (fold.start >= fNum[top]! && fold.end <= fNum[top + 1]!)
                    break
                open.pop()
            }
            fParent[f] = open.length > 0 ? open[open.length - 1]! : -1
            open.push(f)
        }
        if (!shared) (foldOff as number[])[k + 1] = next
    }

    return {
        folds: {
            foldOff,
            fNum,
            fParent,
            firstEnd: firstEnd ?? noFirstEnd(laneCount),
        },
        hardEnd,
        finiteEnd,
    }
}

/**
 * Compiles (and caches per plan identity) the static part of a plan for a
 * given property layout. Throws a descriptive error for malformed plans so the
 * failure happens at `play()`, never inside a clock tick.
 *
 * @param keys Property names of a record timeline (`from`'s key order), `null` for array timelines.
 * @param laneCount Number of animated values (`from.length` for arrays).
 */
export function compilePlan(
    plan: ExecutionPlan<Groupable>,
    keys: readonly string[] | null,
    laneCount: number
): CompiledPlan {
    const sig = keys ? keys.join('\u0000') : `#${laneCount}`
    // The container is captured before compiling, as a map per plan did: a
    // compile re-entered from user code during this one adds to it, and a
    // plan with nothing cached yet ends with this layout alone.
    let many = compiledMany.get(plan)
    if (many === undefined) {
        const one = compiledOne.get(plan)
        if (one !== undefined) {
            if (one.sig === sig) return one
            // a second layout of the plan: from now on in a map
            many = new Map<string, CompiledPlan>()
            many.set(one.sig, one)
            compiledOne.delete(plan)
            compiledMany.set(plan, many)
        }
    } else {
        const cached = many.get(sig)
        if (cached) return cached
    }

    const segments = isSortedByStart(plan)
        ? plan
        : [...plan].sort((a, b) => a.startTime - b.startTime)

    const laneMap = keys ? new Map(keys.map((key, i) => [key, i])) : null
    const segLanes: number[][] = []
    const segTo: number[][] = []
    const segHard: boolean[] = []
    const counts = new Int32Array(laneCount)
    let entryCount = 0

    for (let s = 0; s < segments.length; s++) {
        const node = segments[s]!.node
        const duration = node.duration
        if (!Number.isFinite(duration) || duration < 0) {
            throw createAniError(
                RangeError,
                'ANI_INVALID_NODE',
                __ANI_DEV__
                    ? `[Timeline] segment #${s}: duration must be a finite number >= 0, received ${duration}.`
                    : ''
            )
        }
        const to = node.props.to as Groupable
        const lanes: number[] = []
        const tos: number[] = []

        if (Array.isArray(to)) {
            if (keys !== null) {
                throw createAniError(
                    TypeError,
                    'ANI_INVALID_CONFIG',
                    __ANI_DEV__
                        ? `[Timeline] segment #${s}: array \`to\` can not animate a record \`from\`.`
                        : ''
                )
            }
            if (to.length !== laneCount) {
                throw createAniError(
                    TypeError,
                    'ANI_INVALID_CONFIG',
                    __ANI_DEV__
                        ? `[Timeline] segment #${s}: \`to\` has ${to.length} values but \`from\` has ${laneCount}.`
                        : ''
                )
            }
            for (let i = 0; i < to.length; i++) {
                lanes.push(i)
                tos.push(to[i] as number)
            }
        } else {
            const record = to as Record<string, number>
            const names = Object.keys(record)
            if (laneMap === null) {
                if (names.length > 0) {
                    throw createAniError(
                        TypeError,
                        'ANI_INVALID_CONFIG',
                        __ANI_DEV__
                            ? `[Timeline] segment #${s}: record \`to\` can not animate an array \`from\`.`
                            : ''
                    )
                }
            } else {
                for (const name of names) {
                    const lane = laneMap.get(name)
                    if (lane === undefined) {
                        throw createAniError(
                            TypeError,
                            'ANI_INVALID_CONFIG',
                            __ANI_DEV__
                                ? `[Timeline] segment #${s}: property "${name}" is animated but missing from \`from\`.`
                                : ''
                        )
                    }
                    lanes.push(lane)
                    tos.push(record[name] as number)
                }
            }
        }

        for (let j = 0; j < tos.length; j++) {
            if (!Number.isFinite(tos[j])) {
                throw numericError(
                    'ANI_INVALID_CONFIG',
                    __ANI_DEV__
                        ? `[Timeline] segment #${s}: \`to\` ${describe(keys, lanes[j]!)} must be a finite number, received ${tos[j]}.`
                        : '',
                    tos[j]
                )
            }
            counts[lanes[j]!]!++
        }
        entryCount += lanes.length
        segLanes.push(lanes)
        segTo.push(tos)
    }

    const laneOff = intTable(laneCount + 1, 0)
    for (let k = 0; k < laneCount; k++) {
        laneOff[k + 1] = laneOff[k]! + counts[k]!
    }
    const fill = counts
    for (let k = 0; k < laneCount; k++) fill[k] = laneOff[k]!
    const eNum = doubleTable(ENTRY * entryCount, 0)
    const eTiming = new Array<TimingFunction>(entryCount)
    let hardEnd = 0

    for (let s = 0; s < segments.length; s++) {
        const { node, startTime } = segments[s]!
        const lanes = segLanes[s]!
        const tos = segTo[s]!
        const timing = node.props.timing as unknown
        const isRecordTimeline = keys !== null
        let hard = lanes.length === 0
        for (let j = 0; j < lanes.length; j++) {
            const lane = lanes[j]!
            const e = fill[lane]!++
            const fn = pickTiming(
                timing,
                isRecordTimeline,
                keys?.[lane],
                lane,
                s
            )
            const at = ENTRY * e
            eNum[at + E_START] = +startTime
            eNum[at + E_DUR] = +node.duration
            eNum[at + E_TO] = tos[j]!
            eTiming[e] = fn
            const stateful = fn.stateful ? E_STATEFUL : 0
            // exact built-ins only: a subclass may override `step`
            const kind =
                fn.constructor === LinearTimingFunction
                    ? 1
                    : fn.constructor === BezierTimingFunction
                      ? 2
                      : 0
            eNum[at + E_FLAGS] = stateful | (kind << 1)
            if (!fn.stateful) hard = true
        }
        segHard.push(hard)
        const end = startTime + node.duration
        if (hard && end > hardEnd) hardEnd = end
    }

    const looped = compileLoops(plan, segments, segLanes, segHard, laneCount)
    if (looped.hardEnd > hardEnd) hardEnd = looped.hardEnd

    const compiled: CompiledPlan = {
        sig,
        laneCount,
        keys,
        laneOff,
        eNum,
        eTiming,
        hardEnd,
        ...looped.folds,
        finiteEnd: looped.finiteEnd,
    }
    if (many === undefined) {
        compiledMany.delete(plan)
        compiledOne.set(plan, compiled)
    } else {
        if (many.size >= 4) many.clear()
        many.set(sig, compiled)
    }
    return compiled
}

/** `step.call(self, …)` without reading `call` (bound at load). */
const callMethod = /*@__PURE__*/ boundCall()

function boundCall(): (
    method: unknown,
    self: unknown,
    time: number,
    context: TimingFunctionContext
) => { value: number; endOfAnimation: boolean } {
    const call = Function.prototype.call
    return call.bind(call) as never
}

/** The time and frame delta of the run being started (`evaluate`). */
const RUN_AT = /*@__PURE__*/ new Float64Array(2)

export class PlanRuntime {
    /** Current value of every lane (valid after `evaluate`). */
    public values: number[]
    /**
     * Values of the previous `evaluate` call. The two buffers swap on every
     * call: read them between calls, never keep a reference.
     */
    public previous: number[]
    /**
     * Integrator velocity (units/second) of lanes currently driven by a
     * stateful timing, `NaN` for the others.
     */
    public readonly velocities: number[]
    /** True once every property reached its final value (see `hardEnd`). */
    public finished = false
    // set by `fold`: the lane is before the last iteration of a loop
    private folded = false

    private readonly c: CompiledPlan
    private readonly initial: number[]
    private readonly seed: number[]
    /**
     * The cursor of every lane (the entry it last read, `laneOff[k] - 1`
     * before its first), then the `from` of every entry: one array.
     */
    private readonly at: number[]
    private readonly eState: Array<Record<string, any> | null>
    // made by the first stepped timing that runs
    private ctx: TimingFunctionContext | null = null

    /**
     * @param initial Starting value of every lane.
     * @param velocity Optional per-lane velocity seed for stateful timings.
     */
    constructor(
        compiled: CompiledPlan,
        initial: ArrayLike<number>,
        velocity?: ArrayLike<number> | null
    ) {
        const L = compiled.laneCount
        this.c = compiled
        this.initial = Array.from(initial)
        this.values = Array.from(initial)
        this.previous = Array.from(initial)
        this.velocities = new Array<number>(L).fill(Number.NaN)
        this.seed = new Array<number>(L).fill(0)
        if (velocity) {
            for (let k = 0; k < L; k++) {
                const v = velocity[k]
                if (v !== undefined && v !== 0) this.seed[k] = v
            }
        }
        const E = compiled.eTiming.length
        this.at = doubleTable(L + E, 0)
        this.eState = new Array(E).fill(null)
        this.resolveFrom()
        this.reset()
    }

    /** The context handed to stepped timings, made once. */
    private context(): TimingFunctionContext {
        return (this.ctx ??= { dt: 0, from: 0, to: 0, duration: 0 })
    }

    /** Back to time zero: forgets integrator state and cursors. */
    public reset(): void {
        const { laneCount, laneOff, eNum } = this.c
        const at = this.at
        for (let k = 0; k < laneCount; k++) {
            at[k] = laneOff[k]! - 1
            this.values[k] = this.initial[k]!
            this.previous[k] = this.initial[k]!
            this.velocities[k] = Number.NaN
        }
        const E = this.c.eTiming.length
        for (let e = 0; e < E; e++) {
            this.eState[e] = eNum[ENTRY * e + E_FLAGS]! & E_STATEFUL ? {} : null
        }
        this.finished = false
    }

    /**
     * `from` of every lane entry = the lane's value at the entry's own start
     * (fixed snapshot). Entries finished by then simply hold their `to`.
     * Stored as a number, as the typed array it once was converted it.
     */
    private resolveFrom(): void {
        const { laneCount, laneOff, eNum } = this.c
        const from = this.at
        const F = laneCount
        for (let k = 0; k < laneCount; k++) {
            for (let e = laneOff[k]!; e < laneOff[k + 1]!; e++) {
                if (e === laneOff[k]) {
                    from[F + e] = +this.initial[k]!
                    continue
                }
                const p = e - 1
                const local =
                    eNum[ENTRY * e + E_START]! - eNum[ENTRY * p + E_START]!
                from[F + e] = +(local >=
                eNum[ENTRY * p + E_DUR]! - END_TOLERANCE
                    ? eNum[ENTRY * p + E_TO]!
                    : this.sampleDetached(p, local, k))
            }
        }
    }

    /** Value of entry `e` at `local` without touching the live state. */
    sampleDetached(
        e: number,
        local: number,
        lane: number,
        duration = this.c.eNum[ENTRY * e + E_DUR]!
    ): number {
        const { eNum, eTiming, laneCount } = this.c
        const fn = eTiming[e]!
        const flags = eNum[ENTRY * e + E_FLAGS]!
        if (flags >> 1 === 2) {
            // same easing as `run`, so a snapshot continues the segment
            const dur = eNum[ENTRY * e + E_DUR]!
            const from = this.at[laneCount + e]!
            const to = eNum[ENTRY * e + E_TO]!
            if (!(local < dur)) return to
            const x = local < 0 ? 0 : local / dur
            return from + (to - from) * (fn as BezierTimingFunction).ease(x)
        }
        const ctx = this.context()
        ctx.dt = 0
        ctx.from = this.at[laneCount + e]!
        ctx.to = eNum[ENTRY * e + E_TO]!
        ctx.duration = duration
        ctx.state = flags & E_STATEFUL ? {} : undefined
        ctx.velocity = this.seedFor(e, lane)
        const r = fn.step(local, ctx)
        return r.endOfAnimation ? ctx.to : r.value
    }

    /**
     * Velocity seeds apply to every opening segment of a lane (start at
     * t = 0), so whichever of them wins receives the seed. Segments starting
     * later begin from rest.
     */
    private seedFor(e: number, lane: number): number {
        return this.c.eNum[ENTRY * e + E_START]! <= END_TOLERANCE
            ? this.seed[lane]!
            : 0
    }

    /**
     * Evaluates every lane at `time` (seconds from timeline start).
     * Any `time` is valid (seek in both directions is deterministic).
     * @param dt Frame delta handed to each stepped timing as `TimingFunctionContext.dt`.
     */
    public evaluate(time: number, dt: number): void {
        // the run reads both from RUN_AT: a double argument to a call that
        // is not inlined is boxed at each call (two heap numbers a frame)
        RUN_AT[0] = time
        RUN_AT[1] = dt
        this.run(false)
    }

    /** The winning entry for a lane at the last evaluated time. */
    entryAtLastRead(lane: number): number {
        return this.at[lane]! | 0
    }

    /**
     * Shows every lane in its final state: finite parts completed, an endless
     * loop at the end of its first iteration.
     */
    public settle(): void {
        RUN_AT[0] = 0
        RUN_AT[1] = 0
        this.run(true)
    }

    /** The time up to which `settle()` plays everything. */
    public get settledAt(): number {
        const { firstEnd, finiteEnd } = this.c
        let at = finiteEnd
        for (let k = 0; k < firstEnd.length; k++) {
            if (firstEnd[k]! > at) at = firstEnd[k]!
        }
        return at
    }

    /**
     * Maps `time` through the folds of a lane (see the header): an iteration
     * of a loop beyond the third is shown as the third. `folded` tells that
     * the time lies before the last iteration of a fold.
     */
    private fold(lo: number, hi: number, time: number): number {
        const { fNum, fParent } = this.c
        let t = time
        let applied = -1
        this.folded = false
        for (;;) {
            // the last fold starting at or before `t`, or the fold around it
            let a = lo - 1
            let b = hi
            while (b - a > 1) {
                const mid = (a + b) >> 1
                if (fNum[FOLD * mid]! <= t) a = mid
                else b = mid
            }
            let f = a < lo ? -1 : a
            while (f >= 0 && fNum[FOLD * f + 1]! <= t) f = fParent[f]!
            if (f < 0 || f === applied) return t
            // the iteration `t` is in, by the same sums the plan was built with
            const origin = fNum[FOLD * f + 3]!
            const period = fNum[FOLD * f + 2]!
            const count = fNum[FOLD * f + 4]!
            let i = Math.floor((t - origin) / period)
            let local: number
            if (Number.isSafeInteger(i)) {
                // rounding moves the estimate by an iteration or two at most;
                // a boundary within INSTANT_TOLERANCE after `t` is that
                // instant, and the next iteration starts at it (one instant,
                // API.md); the end of the last iteration starts none
                for (
                    let n = 0;
                    n < 4 && origin + i * period > t + INSTANT_TOLERANCE;
                    n++
                ) {
                    i--
                }
                for (
                    let n = 0;
                    n < 4 && origin + (i + 1) * period <= t + INSTANT_TOLERANCE;
                    n++
                ) {
                    i++
                }
                if (i > count - 1) i = count - 1
                local = Math.min(Math.max(t - (origin + i * period), 0), period)
            } else {
                // beyond 2^53 iterations neighbouring indices are not
                // distinct: the remainder is all that is left to compute
                local = (t - origin) % period
            }
            if (i < count - 1) this.folded = true
            t = fNum[FOLD * f]! + local
            applied = f
        }
    }

    private run(settle: boolean): void {
        // read before any timing runs (one may evaluate another runtime)
        const time = RUN_AT[0]!
        const dt = RUN_AT[1]!
        const {
            laneCount,
            laneOff,
            eNum,
            eTiming,
            foldOff,
            firstEnd,
            finiteEnd,
        } = this.c
        const { velocities, eState } = this
        // the lane cursors, then the `from` of every entry (at `laneCount`)
        const cursor = this.at
        const eFrom = this.at
        const F = laneCount
        const values = this.previous
        this.previous = this.values
        this.values = values
        const now = time < 0 ? 0 : time
        let allDone = true
        // properties of one segment usually share a timing: ease once per frame
        let memoFn: TimingFunction | null = null
        let memoLocal = -1
        let memoDur = -1
        let memoEased = 0

        for (let k = 0; k < laneCount; k++) {
            const lo = laneOff[k]!
            const hi = laneOff[k + 1]!
            if (lo === hi) {
                velocities[k] = Number.NaN
                continue
            }

            let t = now
            if (settle) {
                const end = firstEnd[k]!
                // inside the end tolerance of the iteration: it counts as done
                t = Number.isNaN(end) ? finiteEnd : end - END_TOLERANCE / 2
            } else if (foldOff[k] !== foldOff[k + 1]) {
                t = this.fold(foldOff[k]!, foldOff[k + 1]!, now)
                // before the last iteration of a loop the lane is not done
                if (this.folded) allDone = false
            }

            // a segment starting within INSTANT_TOLERANCE after `t` has
            // started: one instant (API.md, "Same-property overlap"), so a
            // zero-length one applies at its start
            const reach = t + INSTANT_TOLERANCE
            // a cursor is an integer kept in a double array: `| 0` reads it
            // back as one (a float64 index costs a heap number per frame)
            let c = cursor[k]! | 0
            if (c >= lo && eNum[ENTRY * c + E_START]! > reach) {
                // seek backwards: re-locate the winner
                let a = lo - 1
                let b = c
                while (b - a > 1) {
                    const mid = (a + b) >> 1
                    if (eNum[ENTRY * mid + E_START]! <= reach) a = mid
                    else b = mid
                }
                c = a
            }
            while (c + 1 < hi && eNum[ENTRY * (c + 1) + E_START]! <= reach) c++
            cursor[k] = c

            if (c < lo) {
                values[k] = this.initial[k]!
                velocities[k] = Number.NaN
                if (allDone) allDone = false
                continue
            }

            const entry = ENTRY * c
            const local = Math.max(t - eNum[entry + E_START]!, 0)
            const dur = eNum[entry + E_DUR]!
            const flags = eNum[entry + E_FLAGS]!
            if (local >= dur - END_TOLERANCE) {
                values[k] = eNum[entry + E_TO]!
                velocities[k] = flags & E_STATEFUL ? 0 : Number.NaN
                if (c !== hi - 1) allDone = false
                continue
            }

            const kind = flags >> 1
            if (kind !== 0) {
                const fn = eTiming[c]!
                if (fn !== memoFn || local !== memoLocal || dur !== memoDur) {
                    memoFn = fn
                    memoLocal = local
                    memoDur = dur
                    const x = local / dur
                    memoEased =
                        kind === 1 ? x : (fn as BezierTimingFunction).ease(x)
                }
                const origin = eFrom[F + c]!
                values[k] = origin + (eNum[entry + E_TO]! - origin) * memoEased
                velocities[k] = Number.NaN
                allDone = false
                continue
            }

            const ctx = this.context()
            ctx.dt = dt
            ctx.from = eFrom[F + c]!
            ctx.to = eNum[entry + E_TO]!
            ctx.duration = dur
            ctx.state = eState[c] ?? undefined
            ctx.velocity = this.seedFor(c, k)
            // `eTiming[c].step(local, ctx)`: the method read once, then
            // called; the built-in spring step leaves its result in STEP_IO
            // in place of an object (timing/step_into.ts)
            const fn = eTiming[c]!
            const step = fn.step
            let ended: boolean
            let value: number
            if (step === intoStep && stepInto !== null) {
                STEP_IO[0] = local
                stepInto(fn, ctx)
                ended = STEP_IO[2] === 1
                value = STEP_IO[1]!
            } else {
                const r =
                    typeof step === 'function'
                        ? callMethod(step, fn, local, ctx)
                        : fn.step(local, ctx)
                ended = r.endOfAnimation
                value = ended ? 0 : r.value
            }
            if (ended) {
                values[k] = ctx.to
                if (flags & E_STATEFUL) {
                    velocities[k] = 0
                    if (c !== hi - 1) allDone = false
                } else {
                    velocities[k] = Number.NaN
                    allDone = false
                }
            } else {
                values[k] = value
                allDone = false
                if (flags & E_STATEFUL) {
                    const v = ctx.state?.velocity
                    velocities[k] = typeof v === 'number' ? v : Number.NaN
                } else {
                    velocities[k] = Number.NaN
                }
            }
        }

        this.finished =
            !settle && allDone && now >= this.c.hardEnd - END_TOLERANCE
    }
}

/**
 * Convenience one-shot evaluation (no caching of the runtime).
 */
export function evaluatePlanAt(
    plan: ExecutionPlan<Groupable>,
    initial: readonly number[],
    keys: readonly string[] | null,
    time: number,
    dt: number = 0
): number[] {
    const runtime = new PlanRuntime(
        compilePlan(plan, keys, initial.length),
        initial
    )
    runtime.evaluate(time, dt)
    return runtime.values.slice()
}
