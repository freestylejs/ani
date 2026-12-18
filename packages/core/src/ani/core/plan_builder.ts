import { type AniErrorCode, createAniError } from '~/error'
import type { AnimationNode } from '~/nodes'
import { propertiesOf } from '~/nodes/footprint'
import { defineAt } from '~/utils/array'
import { END_TOLERANCE } from '~/utils/time'
import type {
    ExecutionPlan,
    ExecutionSegment,
    Groupable,
} from './interface/core_types'
import {
    loopEnd,
    type PlanLoop,
    type PlanState,
    planStateOf,
} from './plan_state'

declare const __ANI_DEV__: boolean

/** A plan plus how its segment slots are ordered for overrides. */
export interface BuiltPlan<G extends Groupable> {
    /** Chronological, stable for equal start times. */
    readonly plan: ExecutionPlan<G>
    readonly loops: readonly PlanLoop[]
    /** Number of `keyframes` / `durations` entries an override must provide. */
    readonly slotCount: number
    /** Slot -> position of the slot in an override array. */
    readonly rankOf: readonly number[]
}

export interface BuildOptions {
    /** Write every finite loop out (reference path, WAAPI keyframes). */
    expandAll?: boolean
    /** Finite loops (by node and start time) to write out. */
    expand?: ReadonlyMap<object, ReadonlySet<number>>
}

/** Property names an overlap check cares about, per segment. */
function propertiesOfSegment(segment: ExecutionSegment<Groupable>): string[] {
    return propertiesOf(segment.node.props.to)
}

interface Writer {
    start: number
    end: number
    segment: ExecutionSegment<Groupable>
}

interface PropertyIndex {
    /** Writers of one property by start time, with the running latest end. */
    readonly writers: Writer[]
    readonly latest: number[]
}

function indexProperties(
    plan: readonly ExecutionSegment<Groupable>[]
): Map<string, PropertyIndex> {
    const index = new Map<string, PropertyIndex>()
    plan.forEach((segment) => {
        for (const name of propertiesOfSegment(segment)) {
            let entry = index.get(name)
            if (entry === undefined) {
                entry = { writers: [], latest: [] }
                index.set(name, entry)
            }
            entry.writers.push({
                start: segment.startTime,
                end: segment.endTime,
                segment,
            })
        }
    })
    for (const entry of index.values()) {
        entry.writers.sort((a, b) => a.start - b.start)
        let latest = -Infinity
        for (const writer of entry.writers) {
            if (writer.end > latest) latest = writer.end
            entry.latest.push(latest)
        }
    }
    return index
}

/** Names of the properties written by the segments of `loop`. */
function loopProperties(loop: PlanLoop): Set<string> {
    const names = new Set<string>()
    for (const iteration of loop.iterations) {
        for (const segment of iteration) {
            for (const name of propertiesOfSegment(segment)) names.add(name)
        }
    }
    return names
}

/**
 * Whether another segment writes a property of the loop while the loop runs.
 * The loop's own segments (nested loops included) do not count.
 */
function overlapsOutside(
    loop: PlanLoop,
    index: Map<string, PropertyIndex>
): string | null {
    const start = loop.startTime
    const end = loopEnd(loop)
    const own = new Set<object>(loop.iterations.flat())
    for (const name of loopProperties(loop)) {
        const { writers, latest } = index.get(name)!
        // writers starting before the loop ends, latest first
        let lo = 0
        let hi = writers.length
        while (lo < hi) {
            const mid = (lo + hi) >> 1
            if (writers[mid]!.start < end - END_TOLERANCE) lo = mid + 1
            else hi = mid
        }
        // sums of durations differ by an ulp: touching is not overlapping
        const after = start + END_TOLERANCE
        for (let i = lo - 1; i >= 0 && latest[i]! > after; i--) {
            const writer = writers[i]!
            if (writer.end > after && !own.has(writer.segment)) return name
        }
    }
    return null
}

/**
 * Whether a segment of the loop runs past the iteration it belongs to. The
 * next iteration would then start from a partial value, which the repeated
 * iteration can not reproduce.
 */
export function overruns(loop: PlanLoop): boolean {
    for (let i = 0; i < loop.iterations.length; i++) {
        const limit = loop.startTime + (i + 1) * loop.period + END_TOLERANCE
        for (const segment of loop.iterations[i]!) {
            if (
                segment.endTime > limit &&
                propertiesOfSegment(segment).length > 0
            ) {
                return true
            }
        }
    }
    return false
}

function endlessError(code: AniErrorCode, reason: string): RangeError {
    return createAniError(
        RangeError,
        code,
        __ANI_DEV__
            ? `[Timeline] An endless loop ${reason}. Give the loop a finite count, or animate the property elsewhere.`
            : ''
    )
}

/**
 * Loops that can not be represented once: a finite loop overlapping another
 * segment on a shared property (`overlapsOutside`) is written out instead.
 */
function unfoldable(
    plan: readonly ExecutionSegment<Groupable>[],
    loops: readonly PlanLoop[]
): PlanLoop[] {
    const index = indexProperties(plan)
    const bad: PlanLoop[] = []
    for (const loop of loops) {
        const name = overlapsOutside(loop, index)
        if (name === null) continue
        if (loop.count === Infinity) {
            throw endlessError(
                'ANI_UNREACHABLE_NODE',
                __ANI_DEV__ ? `overlaps another animation of "${name}"` : ''
            )
        }
        bad.push(loop)
    }
    return bad
}

/**
 * What `walk`'s `expand` answers once its map is final, without the
 * closure, its context and the map: every finite loop is written out
 * (`expandAll`), or none is (an empty map).
 */
const EXPAND_ALL = (): boolean => true
const EXPAND_NONE = (): boolean => false

const ArrayOf = Array
const hasOwn = Object.hasOwn

/**
 * `list` in an array of its exact size, holes where it has holes: an array
 * grown one index at a time keeps spare room. Reads only what `list` holds
 * (`hasOwn` runs nothing), so nothing inherited is read or set.
 */
function exactCopy<T>(list: readonly T[]): T[] {
    const copy: T[] = new ArrayOf(list.length)
    for (let i = 0; i < list.length; i++) {
        if (hasOwn(list, i)) defineAt(copy, i, list[i]!)
    }
    return copy
}

function walk<G extends Groupable>(
    root: AnimationNode<G>,
    expandAll: boolean,
    expand: Map<object, Set<number>>
): { plan: ExecutionPlan<G>; state: PlanState } {
    const plan: ExecutionPlan<G> = []
    const state = planStateOf(plan)
    state.expand = (node, startTime) =>
        expandAll || expand.get(node)?.has(startTime) === true
    root.construct(plan, 0)
    return { plan, state }
}

/**
 * Walks the tree into a chronological plan. Loops are represented once
 * (`planLoops`) unless they overlap other animations of a shared property, in
 * which case they are written out like `sequence` of copies.
 */
export function buildPlan<G extends Groupable>(
    root: AnimationNode<G>,
    options: BuildOptions = {}
): BuiltPlan<G> {
    const expand = new Map<object, Set<number>>()
    // whether `expand` holds an entry
    let expanding = false
    for (const [node, starts] of options.expand ?? []) {
        expand.set(node, new Set(starts))
        expanding = true
    }

    let built = walk(root, options.expandAll === true, expand)
    // expanding a loop can create loops inside its copies: settle in rounds
    while (built.state.loops.length > 0) {
        const bad = unfoldable(built.plan, built.state.loops)
        if (bad.length === 0) break
        for (const loop of bad) {
            let starts = expand.get(loop.node)
            if (starts === undefined) {
                starts = new Set()
                expand.set(loop.node, starts)
                expanding = true
            }
            starts.add(loop.startTime)
        }
        built = walk(root, options.expandAll === true, expand)
    }

    const { plan, state } = built
    // `expand` changes no more: the plan's state answers the same without
    // holding it (only a loop's `construct` asks)
    if (options.expandAll === true) state.expand = EXPAND_ALL
    else if (!expanding) state.expand = EXPAND_NONE
    const slotCount = state.slot
    const order = Array.from({ length: slotCount }, (_, slot) => slot)
    order.sort(
        (a, b) => (state.slotStart[a] ?? 0) - (state.slotStart[b] ?? 0) || a - b
    )
    const rankOf = new Array<number>(slotCount)
    order.forEach((slot, rank) => {
        rankOf[slot] = rank
    })
    // read by `expandPlanLoops` only, as a copy: at its size from now on
    state.slotStart = exactCopy(state.slotStart)

    unifyInstants(plan)
    // stable: one instant keeps its declaration order (the later one wins)
    plan.sort((a, b) => a.startTime - b.startTime)
    return { plan, loops: state.loops, slotCount, rankOf }
}

/**
 * Materializes the logical iterations represented by a plan's loop folds.
 * Each outermost loop is rebuilt through `buildPlan(..., { expandAll: true })`,
 * the same expansion used by `TimelineBase`'s `expandLoops` option. Rebuilding
 * an outer loop also expands its finite descendants; an endless loop itself
 * remains folded to its existing three-iteration representation.
 */
export function expandPlanLoops<G extends Groupable>(
    plan: ExecutionPlan<G>
): ExecutionPlan<G> {
    const loops = planStateOf(plan).loops
    if (loops.length === 0) return plan

    const segmentsOf = new Map<PlanLoop, Set<object>>()
    for (const loop of loops) {
        const segments = new Set<object>()
        for (const iteration of loop.iterations) {
            for (const segment of iteration) segments.add(segment)
        }
        segmentsOf.set(loop, segments)
    }

    // A loop's first segment is also in every enclosing loop's iteration
    // arrays. Rebuild only outermost folds so nested loops are interpreted by
    // the existing tree walker exactly once.
    const roots = loops.filter((loop) => {
        const own = segmentsOf.get(loop)!
        return !loops.some((parent) => {
            if (parent === loop) return false
            const enclosing = segmentsOf.get(parent)!
            if (enclosing.size <= own.size) return false
            for (const segment of own) {
                if (!enclosing.has(segment)) return false
            }
            return true
        })
    })

    const replaced = new Set<object>()
    const insertions = new Map<object, ExecutionSegment<G>[]>()
    const expandedLoops: PlanLoop[] = []

    for (const loop of roots) {
        const built = buildPlan(loop.node as AnimationNode<G>, {
            expandAll: true,
        })
        const first = loop.iterations[0][0]
        const slotOffset = first?.slot ?? 0
        const expandedBySource = new Map<object, ExecutionSegment<G>>()
        const expandedSegments = built.plan.map((segment) => {
            const expanded: ExecutionSegment<G> = {
                node: segment.node,
                startTime: segment.startTime + loop.startTime,
                endTime: segment.endTime + loop.startTime,
                ...(segment.slot !== undefined && {
                    slot: segment.slot + slotOffset,
                }),
            }
            expandedBySource.set(segment, expanded)
            return expanded
        })

        if (first !== undefined) insertions.set(first, expandedSegments)
        for (const iteration of loop.iterations) {
            for (const segment of iteration) replaced.add(segment)
        }

        for (const nested of built.loops) {
            const iterations = nested.iterations.map((iteration) =>
                iteration.map((segment) => expandedBySource.get(segment)!)
            )
            expandedLoops.push({
                ...nested,
                startTime: nested.startTime + loop.startTime,
                iterations: iterations as unknown as PlanLoop['iterations'],
            })
        }
    }

    const expanded: ExecutionPlan<G> = []
    for (const segment of plan) {
        const additions = insertions.get(segment)
        if (additions) expanded.push(...additions)
        if (!replaced.has(segment)) expanded.push(segment)
    }

    const sourceState = planStateOf(plan)
    const expandedState = planStateOf(expanded)
    expandedState.slot = sourceState.slot
    expandedState.slotStart = sourceState.slotStart.slice()
    expandedState.loops = expandedLoops
    expandedState.expand = sourceState.expand
    return expanded
}

/**
 * One instant, one number (API.md, "Same-property overlap"). Sums taken in
 * different orders (`loop` adds `i * period`, `sequence` adds durations one by
 * one) leave the same instant a few ulps apart, which would order two
 * simultaneous segments by float noise instead of by declaration. Every start
 * and end within `END_TOLERANCE` of the earliest time of its instant becomes
 * that time, so the plan order, the runtime and the keyframe compiler see
 * one value per instant. The walk emits the plan in declaration order, so a
 * stable sort afterwards keeps it within an instant.
 */
function unifyInstants(plan: ExecutionPlan<Groupable>): void {
    const times: number[] = []
    for (const segment of plan) times.push(segment.startTime, segment.endTime)
    times.sort((a, b) => a - b)
    const instant = new Map<number, number>()
    let anchor = Number.NaN
    for (const time of times) {
        if (!(time - anchor <= END_TOLERANCE)) anchor = time
        instant.set(time, anchor)
    }
    for (const segment of plan) {
        segment.startTime = instant.get(segment.startTime) ?? segment.startTime
        segment.endTime = instant.get(segment.endTime) ?? segment.endTime
    }
}

/**
 * Loops of a plan that overrides turned into something the runtime can not
 * repeat: a `durations` entry that runs past the iteration, or (with
 * `keyframes`) a property that another segment writes while the loop runs.
 * An endless one is a mistake of the caller.
 * @param plan The overridden plan.
 * @param keys Whether `keyframes` may have changed the animated properties.
 */
export function unstableLoops(
    plan: ExecutionPlan<Groupable>,
    loops: readonly PlanLoop[],
    keys: boolean
): PlanLoop[] {
    const bad = new Set<PlanLoop>()
    for (const loop of loops) {
        if (!overruns(loop)) continue
        if (loop.count === Infinity) {
            throw endlessError(
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? 'would overrun its iteration with the given `durations`: an iteration must end by the time the next one starts'
                    : ''
            )
        }
        bad.add(loop)
    }
    if (keys) {
        for (const loop of unfoldable(plan, loops)) bad.add(loop)
    }
    return [...bad]
}
