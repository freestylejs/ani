import { describe, expect, it } from 'vitest'
import type { ExecutionPlan } from '~/ani/core'
import { ManualClock } from '~/ani/core/__tests__/manual_clock'
import { planLoops } from '~/ani/core/plan_state'
import { type RafTimeline, rafTimeline } from '~/ani/raf/timeline'
import { compileToKeyframes, type WebAniKeyframe } from '~/ani/waapi/compiler'
import { SAMPLE_RATE } from '~/ani/waapi/sampling'
import { ani, sequence } from '~/nodes'
import {
    BezierTimingFunction,
    LinearTimingFunction,
    SpringTimingFunction,
    TimingFunction,
    timing,
} from '~/timing'
import { END_TOLERANCE } from '~/utils/time'
import { verticalTangentDeviation } from './bezier_tangent'
import type { AnimationRecord } from './gen'
import {
    caseMessage,
    generateTree,
    mulberry32,
    NUMBER_KEYS,
    type TreeOptions,
} from './gen'
import {
    announceSeeds,
    expectShare,
    planDuration,
    propertyRuns,
    snapshot,
    sortedPlan,
} from './helpers'
import { numericValue, referenceValueAt } from './waapi_reference'

/**
 * P4: RAF/WAAPI agreement (core C-7.1). Keyframes sharing an offset follow
 * the Web Animations rule: the last of them is the value at and after that
 * offset and must equal `seek` there to 1e-9 (the compiler samples the same
 * evaluation at the same times); the first is the value interpolation reaches
 * from the previous offset and must equal the RAF value just before it (a
 * capped spring's state just before its cap, read at the compiler's time, to
 * 1e-9). Between offsets the reference WAAPI interpolant (linear chords with
 * the keyframe easing applied to the progress) must track the RAF value: 1e-6
 * where the compiler delegates the interval to one exactly represented easing
 * (plus, at a left-hand keyframe, the driver's own movement over the
 * compiler's left-limit offset), and within the chord error of the RAF curve
 * itself everywhere else.
 */

const CASES = propertyRuns(100)
const BASE_SEED = 0xa44001
announceSeeds('engine_agreement', BASE_SEED, CASES)
const KEYFRAME_TOLERANCE = 1e-9
const EXACT_EASING_TOLERANCE = 1e-6
const TIME_EPSILON = 1e-9
/** How far before a keyframe time the left-hand limit is read from RAF. */
const LEFT_LIMIT_GAP = 1e-7
/** The compiler's left-limit offset at a jump (inside the end tolerance). */
const JUMP_LIMIT_READ = END_TOLERANCE / 2
/** The compiler's left-limit offset at a stateful timing's cap (outside it). */
const CAP_LIMIT_READ = 2 * END_TOLERANCE
/**
 * Left-hand limit slack, in multiples of the local slope times the gap: the
 * compiler reads the limit ~5e-10 s before the keyframe, the test reads it
 * `LEFT_LIMIT_GAP` before, so they differ by the slope times that gap. The
 * slope is measured from RAF itself, as the steepest chord to a few earlier
 * reads (`SLOPE_BASELINES`): the bezier solver is only accurate to ~1e-7 in
 * progress, so a 1e-7 baseline reads flat plateaus, while a bezier with
 * `p3.x` near 1 gets steeper towards its end, so the shortest baseline that
 * the solver noise allows bounds it best. The factor 2 absorbs what is left.
 */
const LEFT_LIMIT_SLOPE_MARGIN = 2
/**
 * Accuracy of `BezierTimingFunction`'s eased progress (its solver stops at
 * `SUBDIVISION_PRECISION` = 1e-7); measured error stays below ~1e-7 of the
 * travelled distance except for beziers with `p3.x` ~ 1, hence the margin.
 */
const BEZIER_PROGRESS_ERROR = 1e-6
/** Default settling tolerance of `timing.spring`. */
const SPRING_SETTLE_SNAP = 1e-3
const SLOPE_BASELINES = [1e-6, 1e-5, 1e-4]
/** Spacing of the compiler's samples (C-7.1). */
const SAMPLE_SPACING = SAMPLE_RATE
/**
 * The curvature behind the sampled-interval bound is read from RAF on a grid
 * this many times finer than `SAMPLE_SPACING`, so a spring wiggling inside one
 * sample cell is still resolved.
 */
const GRID_REFINEMENT = 16
/**
 * A chord of a curve with `|f''| <= M` over a cell of width `h` deviates from
 * it by at most `h^2 / 8 * M`. `M` is estimated from second differences of the
 * RAF values, which can underestimate the true maximum between grid points, so
 * the bound is doubled. The mutation tests below show it is tight enough to
 * reject samples taken from the wrong place.
 */
const CURVATURE_MARGIN = 2

type Plan = ExecutionPlan<AnimationRecord>
type Segment = Plan[number]
type Line = RafTimeline<AnimationRecord>

type IntervalKind = 'exact' | 'sampled'

interface OffsetGroup {
    offset: number
    /** Offset of the last keyframe: later than `offset` within a group of near offsets. */
    lastOffset: number
    first: WebAniKeyframe
    last: WebAniKeyframe
}

interface Case {
    seed: number
    keys: readonly string[]
    from: AnimationRecord
    plan: Plan
    duration: number
    keyframes: WebAniKeyframe[]
    line: Line
    timeOf: (offset: number) => number
    isBoundary: (time: number) => boolean
}

/**
 * Keyframes bucketed by offset, in order. Offsets less than `TIME_EPSILON`
 * seconds apart are one time: the end of an iteration and the start of the
 * next are sums an ulp apart.
 */
function groupByOffset(
    keyframes: readonly WebAniKeyframe[],
    duration: number
): OffsetGroup[] {
    const groups: OffsetGroup[] = []
    for (const keyframe of keyframes) {
        const tail = groups[groups.length - 1]
        if (
            tail !== undefined &&
            (tail.offset === keyframe.offset ||
                (duration > TIME_EPSILON &&
                    Math.abs(tail.offset - keyframe.offset) * duration <=
                        TIME_EPSILON))
        ) {
            tail.last = keyframe
            tail.lastOffset = keyframe.offset
        } else {
            groups.push({
                offset: keyframe.offset,
                lastOffset: keyframe.offset,
                first: keyframe,
                last: keyframe,
            })
        }
    }
    return groups
}

/**
 * Maps a keyframe offset back to seconds. `offset * duration` can land a few
 * ulp before the plan time it came from, on the other side of a jump, so
 * times within `TIME_EPSILON` of a segment boundary snap to the boundary. The
 * end of one iteration and the start of the next are different sums, an ulp
 * apart: the nearest boundary is the one the keyframe came from.
 */
function planTimes(
    plan: Plan,
    duration: number
): Pick<Case, 'timeOf' | 'isBoundary'> {
    const boundaries = new Set<number>([0, duration])
    for (const segment of plan) {
        boundaries.add(segment.startTime)
        boundaries.add(segment.endTime)
    }
    const nearest = (time: number): number | undefined => {
        let found: number | undefined
        for (const boundary of boundaries) {
            const gap = Math.abs(boundary - time)
            if (
                gap <= TIME_EPSILON &&
                (found === undefined || gap < Math.abs(found - time))
            ) {
                found = boundary
            }
        }
        return found
    }
    return {
        timeOf: (offset) => {
            const time = offset * duration
            return nearest(time) ?? time
        },
        isBoundary: (time) => nearest(time) !== undefined,
    }
}

/** The default cases include loops the RAF engine represents once. */
const DEFAULT_TREES: TreeOptions = { keys: NUMBER_KEYS }

function buildCase(seed: number, options: TreeOptions = DEFAULT_TREES): Case {
    const rng = mulberry32(seed)
    const { node, keys, from } = generateTree(rng, options)
    const plan = sortedPlan(node)
    const duration = planDuration(plan)
    const line = rafTimeline(node, { clock: new ManualClock() })
    line.play({ from })
    return {
        seed,
        keys,
        from,
        plan,
        duration,
        keyframes: compileToKeyframes(plan, from),
        line,
        ...planTimes(plan, duration),
    }
}

function valuesAt(line: Line, time: number): AnimationRecord {
    line.seek(time)
    return snapshot(line.value!)
}

/**
 * True when the segment driving `key` just before `time` is spring-timed and
 * ends there: a spring still moving at its segment's cap lands on `to` there,
 * so RAF has no continuous left-hand limit, and the compiler writes the state
 * just before the cap as a left-hand keyframe (C-7.1).
 */
function springEndsAt(plan: Plan, key: string, time: number): boolean {
    const driver = driverBefore(plan, key, time)
    if (driver === null || Math.abs(driver.endTime - time) > TIME_EPSILON) {
        return false
    }
    const own = timingOf(driver, key)
    return own instanceof SpringTimingFunction
}

/** Last segment (ties: later declaration) writing `key` that started before `time`. */
function driverBefore(plan: Plan, key: string, time: number): Segment | null {
    let driver: Segment | null = null
    for (const segment of plan) {
        if (segment.startTime >= time - TIME_EPSILON) break
        if (key in (segment.node.props.to as AnimationRecord)) driver = segment
    }
    return driver
}

function timingOf(segment: Segment, key: string): TimingFunction | undefined {
    const timing = segment.node.props.timing as unknown
    return timing instanceof TimingFunction
        ? timing
        : (timing as Record<string, TimingFunction> | undefined)?.[key]
}

/**
 * Value noise of a bezier-driven key: `BezierTimingFunction` solves x(t) with
 * four Newton steps and `SUBDIVISION_PRECISION` 1e-7, so its eased progress is
 * only that accurate (and not monotone at that scale), scaled by the distance
 * the segment travels. A dynamic spring that settles inside its segment (both
 * `|x - to|` and `|v|` within its 1e-3 tolerance) snaps to `to`, so RAF can
 * step by up to `DYNAMIC_SPRING_SETTLE_SNAP` anywhere along it.
 */
function engineNoise(c: Case, key: string, time: number): number {
    const driver = driverBefore(c.plan, key, time)
    if (driver === null) return 0
    const timing = timingOf(driver, key)
    if (timing instanceof SpringTimingFunction) {
        return SPRING_SETTLE_SNAP
    }
    if (!(timing instanceof BezierTimingFunction)) return 0
    const start = valuesAt(c.line, driver.startTime)[key]!
    const to = (driver.node.props.to as AnimationRecord)[key]!
    return BEZIER_PROGRESS_ERROR * Math.abs(to - start)
}

/**
 * Extra left-limit slack where the driver is a bezier ending at `time` with a
 * vertical end tangent (`p3.x = 1`): its value one `LEFT_LIMIT_GAP` before the
 * end is square-root far from `to`, which no chord slope bounds (see
 * `verticalTangentDeviation`).
 */
function verticalEndSlack(c: Case, key: string, time: number): number {
    const driver = driverBefore(c.plan, key, time)
    if (driver === null || Math.abs(driver.endTime - time) > TIME_EPSILON) {
        return 0
    }
    const timing = timingOf(driver, key)
    if (!(timing instanceof BezierTimingFunction)) return 0
    const start = valuesAt(c.line, driver.startTime)[key]!
    const to = (driver.node.props.to as AnimationRecord)[key]!
    return verticalTangentDeviation(
        timing,
        'end',
        to - start,
        driver.node.duration,
        LEFT_LIMIT_GAP
    )
}

/**
 * How far `key` moves over the compiler's left-limit offset at a jump at
 * `time` (it reads the left-hand keyframe `END_TOLERANCE / 2` early), for a
 * key that jumps there (`first` differs from `last`; a key that does not jump
 * is written exactly, so nothing): its local slope just before `time` (the
 * steepest RAF secant over `SLOPE_BASELINES`) times that offset, or the
 * square-root deviation of a bezier with a vertical end tangent ending at
 * `time`. Doubled for rounding.
 */
function jumpLimitDeviation(
    c: Case,
    key: string,
    time: number,
    group: OffsetGroup
): number {
    if (numericValue(group.first[key]) === numericValue(group.last[key])) {
        return 0
    }
    const driver = driverBefore(c.plan, key, time)
    if (driver === null) return 0
    const timing = timingOf(driver, key)
    if (
        timing instanceof BezierTimingFunction &&
        timing.opt.p3.x >= 1 &&
        Math.abs(driver.endTime - time) <= TIME_EPSILON
    ) {
        const start = valuesAt(c.line, driver.startTime)[key]!
        const to = (driver.node.props.to as AnimationRecord)[key]!
        return (
            LEFT_LIMIT_SLOPE_MARGIN *
            verticalTangentDeviation(
                timing,
                'end',
                to - start,
                driver.node.duration,
                JUMP_LIMIT_READ
            )
        )
    }
    const near = valuesAt(c.line, time - LEFT_LIMIT_GAP)[key]!
    let slope = 0
    for (const span of SLOPE_BASELINES) {
        if (span >= time) continue
        const far = valuesAt(c.line, time - span)[key]!
        slope = Math.max(slope, Math.abs(near - far) / (span - LEFT_LIMIT_GAP))
    }
    return LEFT_LIMIT_SLOPE_MARGIN * slope * JUMP_LIMIT_READ
}

function writesValues(segment: Segment): boolean {
    return Object.keys(segment.node.props.to as AnimationRecord).length > 0
}

function sameBezier(a: BezierTimingFunction, b: BezierTimingFunction): boolean {
    return (
        a === b ||
        (a.opt.p2.x === b.opt.p2.x &&
            a.opt.p2.y === b.opt.p2.y &&
            a.opt.p3.x === b.opt.p3.x &&
            a.opt.p3.y === b.opt.p3.y)
    )
}

/**
 * `'exact'` when one easing explains the whole interval `[ta, tb]`: every
 * writer active in it shares a linear or an exactly tiling bezier easing.
 */
function intervalKind(plan: Plan, ta: number, tb: number): IntervalKind {
    const mid = (ta + tb) / 2
    const writing = plan.filter(
        (segment) =>
            writesValues(segment) &&
            segment.startTime <= mid + TIME_EPSILON &&
            segment.endTime >= mid - TIME_EPSILON
    )

    if (
        writing.every((segment) => {
            const timing = segment.node.props.timing
            return (
                timing === undefined ||
                timing === null ||
                timing instanceof LinearTimingFunction
            )
        })
    ) {
        return 'exact'
    }
    if (
        writing.every(
            (segment) =>
                segment.node.props.timing instanceof BezierTimingFunction
        )
    ) {
        const first = writing[0]!.node.props.timing as BezierTimingFunction
        const same = writing.every((segment) =>
            sameBezier(first, segment.node.props.timing as BezierTimingFunction)
        )
        const tiles = writing.every(
            (segment) =>
                Math.abs(segment.startTime - ta) <= TIME_EPSILON &&
                Math.abs(segment.endTime - tb) <= TIME_EPSILON
        )
        if (same && tiles) return 'exact'
    }
    return 'sampled'
}

/** Keyframe times and left-hand limits: how they compare with RAF. */
function checkKeyframes(c: Case, groups: readonly OffsetGroup[]): void {
    const { seed, keys, from, plan, line } = c
    for (const group of groups) {
        const time = c.timeOf(group.offset)
        const after = c.timeOf(group.lastOffset)
        const at = valuesAt(line, after)
        for (const key of keys) {
            expect(
                Math.abs(at[key]! - numericValue(group.last[key])),
                caseMessage(seed, `value at t=${after} key "${key}"`)
            ).toBeLessThanOrEqual(KEYFRAME_TOLERANCE)
        }

        // the first keyframe is the value just before the offset; nothing
        // precedes t=0, where only a jump has a left-hand keyframe and it
        // holds the opening state
        if (time === 0 && group.first === group.last) continue
        let before: AnimationRecord = from
        let capped: AnimationRecord = from
        const earlier: { span: number; values: AnimationRecord }[] = []
        if (time > 0) {
            before = valuesAt(line, time - LEFT_LIMIT_GAP)
            capped = valuesAt(line, time - CAP_LIMIT_READ)
            for (const span of SLOPE_BASELINES) {
                if (span >= time) continue
                earlier.push({ span, values: valuesAt(line, time - span) })
            }
        }
        for (const key of keys) {
            // a spring lands on `to` at its cap: the left-hand keyframe is its
            // state just before, read where the compiler reads it, however
            // small the landing (C-7.1); a settled spring has none
            if (springEndsAt(plan, key, time)) {
                expect(
                    Math.abs(capped[key]! - numericValue(group.first[key])),
                    caseMessage(
                        seed,
                        `value at the spring cap before t=${time} key "${key}"`
                    )
                ).toBeLessThanOrEqual(KEYFRAME_TOLERANCE)
                continue
            }
            let slope = 0
            for (const { span, values } of earlier) {
                slope = Math.max(
                    slope,
                    Math.abs(before[key]! - values[key]!) /
                        (span - LEFT_LIMIT_GAP)
                )
            }
            const noise =
                engineNoise(c, key, time) + verticalEndSlack(c, key, time)
            expect(
                Math.abs(before[key]! - numericValue(group.first[key])),
                caseMessage(seed, `value just before t=${time} key "${key}"`)
            ).toBeLessThanOrEqual(
                LEFT_LIMIT_SLOPE_MARGIN * slope * LEFT_LIMIT_GAP +
                    noise +
                    KEYFRAME_TOLERANCE
            )
        }
    }
}

/** Largest |second difference| / step^2 of RAF over `[ta, tEnd]` per key. */
function maxCurvature(
    c: Case,
    ta: number,
    tEnd: number
): { curvature: AnimationRecord; end: AnimationRecord } {
    // short cells (before a segment end) get the same resolution per cell
    const cells = Math.max(
        GRID_REFINEMENT,
        Math.ceil((tEnd - ta) / (SAMPLE_SPACING / GRID_REFINEMENT))
    )
    const step = (tEnd - ta) / cells
    const samples: AnimationRecord[] = []
    for (let n = 0; n <= cells; n++) {
        samples.push(valuesAt(c.line, n === cells ? tEnd : ta + n * step))
    }
    const curvature: AnimationRecord = {}
    for (const key of c.keys) {
        let max = 0
        for (let n = 1; n < cells; n++) {
            const second =
                samples[n - 1]![key]! -
                2 * samples[n]![key]! +
                samples[n + 1]![key]!
            max = Math.max(max, Math.abs(second) / (step * step))
        }
        curvature[key] = max
    }
    return { curvature, end: samples[cells]! }
}

/**
 * Worst `error / bound` over every interval between neighbouring offsets, at
 * 25%, 50% and 75% of the way, and where it happened. The bound is 1e-6 for
 * delegated intervals and the chord error of the RAF curve otherwise.
 */
function worstIntervalRatio(
    c: Case,
    keyframes: readonly WebAniKeyframe[]
): { ratio: number; detail: string } {
    const groups = groupByOffset(keyframes, c.duration)
    let worst = { ratio: 0, detail: 'no interval' }
    for (let g = 0; g < groups.length - 1; g++) {
        const ta = c.timeOf(groups[g]!.offset)
        const tb = c.timeOf(groups[g + 1]!.offset)
        const kind = intervalKind(c.plan, ta, tb)
        const bounds: AnimationRecord = {}
        const next = groups[g + 1]!
        const leftKeyframe = next.first !== next.last
        for (const key of c.keys) {
            bounds[key] =
                EXACT_EASING_TOLERANCE +
                (leftKeyframe ? jumpLimitDeviation(c, key, tb, next) : 0)
        }
        if (kind === 'sampled') {
            const { curvature } = maxCurvature(c, ta, tb - LEFT_LIMIT_GAP)
            for (const key of c.keys) {
                const h = tb - ta
                // a capped spring's landing is a left-hand keyframe the last
                // cell reaches, written whatever its size
                bounds[key] =
                    (h * h * CURVATURE_MARGIN * curvature[key]!) / 8 +
                    engineNoise(c, key, tb) +
                    EXACT_EASING_TOLERANCE
            }
        }
        for (const fraction of [0.25, 0.5, 0.75]) {
            const time = ta + (tb - ta) * fraction
            const actual = valuesAt(c.line, time)
            for (const key of c.keys) {
                const expected = referenceValueAt(
                    keyframes,
                    c.duration,
                    time,
                    key
                )
                const ratio =
                    Math.abs(actual[key]! - expected) /
                    (bounds[key]! + TIME_EPSILON)
                if (ratio > worst.ratio) {
                    worst = {
                        ratio,
                        detail: `key "${key}" at t=${time} (${kind}, error ${Math.abs(
                            actual[key]! - expected
                        )}, bound ${bounds[key]})`,
                    }
                }
            }
        }
    }
    return worst
}

/** How a deliberately broken compiler writes its sampled keyframes. */
type Mutation = 'hold-previous' | 'take-next'

/** Rewrites the samples between plan boundaries; boundaries stay intact. */
function mutateSamples(
    c: Case,
    keyframes: readonly WebAniKeyframe[],
    mutation: Mutation
): WebAniKeyframe[] {
    return keyframes.map((keyframe, index) => {
        if (c.isBoundary(c.timeOf(keyframe.offset))) return keyframe
        const donor =
            mutation === 'hold-previous'
                ? keyframes[index - 1]!
                : keyframes[index + 1]!
        const copy: WebAniKeyframe = { ...keyframe }
        for (const key of c.keys) copy[key] = donor[key]!
        return copy
    })
}

// no per-test timeout: the size is ANI_PROPERTY_RUNS, the global testTimeout only detects hangs
describe('P4: RAF/WAAPI agreement', () => {
    it('matches at keyframes and inside intervals (record trees)', () => {
        for (let i = 0; i < CASES; i++) {
            const c = buildCase(BASE_SEED + i)
            checkKeyframes(c, groupByOffset(c.keyframes, c.duration))
            const worst = worstIntervalRatio(c, c.keyframes)
            expect(
                worst.ratio,
                caseMessage(c.seed, worst.detail)
            ).toBeLessThanOrEqual(1)
        }
    })

    it('matches on loops the RAF engine represents once (record trees)', () => {
        let folded = 0
        for (let i = 0; i < CASES; i++) {
            const c = buildCase(BASE_SEED + 7000 + i)
            const base = (c.line as unknown as { _baseExecutionPlan: object })
                ._baseExecutionPlan
            if (planLoops(base).length > 0) {
                folded++
            }
            checkKeyframes(c, groupByOffset(c.keyframes, c.duration))
            const worst = worstIntervalRatio(c, c.keyframes)
            expect(
                worst.ratio,
                caseMessage(c.seed, worst.detail)
            ).toBeLessThanOrEqual(1)
        }
        expectShare(folded, CASES, 1 / 10, 'trees with a folded loop')
    })

    it.each<Mutation>([
        'hold-previous',
        'take-next',
    ])('rejects compiler samples that are wrong (%s)', (mutation) => {
        let sampled = 0
        let rejected = 0
        for (let i = 0; i < CASES; i++) {
            const c = buildCase(BASE_SEED + i)
            const mutated = mutateSamples(c, c.keyframes, mutation)
            if (mutated.every((kf, n) => kf === c.keyframes[n])) continue
            sampled++
            if (worstIntervalRatio(c, mutated).ratio > 1) rejected++
        }
        // most generated trees have sampled curves, and nearly all of those
        // move enough inside a cell to show a wrong sample
        expectShare(sampled, CASES, 0.3, 'cases with sampled keyframes')
        expectShare(rejected, sampled, 0.9, `${rejected}/${sampled} rejected`)
    })

    it('agrees across a zero-length jump at an interval end (seed 10764340)', () => {
        // Reduced from the first failing generated case (seed 10764340, case
        // 52/100 of the property loop): a sequence whose second child has
        // duration 0, so RAF ramps to 100 and drops to 0 exactly at t=1.
        const node = sequence([
            ani({ to: { y: 100 }, duration: 1, timing: timing.linear() }),
            ani({ to: { y: 0 }, duration: 0, timing: timing.linear() }),
        ])
        const from = { y: 0 }
        const plan = sortedPlan(node)
        const duration = planDuration(plan)
        const keyframes = compileToKeyframes(plan, from)
        const line = rafTimeline(node, { clock: new ManualClock() })
        line.play({ from })

        line.seek(0.5)
        expect(
            snapshot(line.value!).y,
            'seed=10764340 RAF holds the ramp'
        ).toBeCloseTo(50, 9)

        for (const time of [0.5, 1 - 1e-6, 1]) {
            line.seek(time)
            const raf = snapshot(line.value!).y!
            const waapi = referenceValueAt(keyframes, duration, time, 'y')
            expect(
                Math.abs(waapi - raf),
                `seed=10764340 t=${time} (waapi=${waapi}, raf=${raf})`
            ).toBeLessThanOrEqual(EXACT_EASING_TOLERANCE)
        }
    })

    it('a spring capped by its segment lands as a jump at the cap in both engines', () => {
        // the C/D tribunal's witness: 0 → 100 on a bouncy spring, capped at 0.5 s
        const node = ani({
            to: { y: 100 },
            duration: 0.5,
            timing: timing.spring({ duration: 2, bounce: 0.9 }),
        })
        const from = { y: 0 }
        const plan = sortedPlan(node)
        const duration = planDuration(plan)
        const c: Case = {
            seed: 0,
            keys: ['y'],
            from,
            plan,
            duration,
            keyframes: compileToKeyframes(plan, from),
            line: rafTimeline(node, { clock: new ManualClock() }),
            ...planTimes(plan, duration),
        }
        c.line.play({ from })
        const groups = groupByOffset(c.keyframes, duration)
        const end = groups[groups.length - 1]!
        const residual = valuesAt(c.line, 0.5 - CAP_LIMIT_READ).y!
        expect(Math.abs(100 - residual)).toBeGreaterThan(1)
        expect(numericValue(end.first.y)).toBe(residual)
        expect(numericValue(end.last.y)).toBe(100)
        // every sample is RAF at its time to 1e-9
        for (const keyframe of c.keyframes.slice(0, -2)) {
            const time = c.timeOf(keyframe.offset)
            expect(
                Math.abs(valuesAt(c.line, time).y! - numericValue(keyframe.y))
            ).toBeLessThanOrEqual(KEYFRAME_TOLERANCE)
        }
        checkKeyframes(c, groups)
        expect(worstIntervalRatio(c, c.keyframes).ratio).toBeLessThanOrEqual(1)
        // a compiler that smooths the cap (no left-hand keyframe) is rejected
        const smoothed = c.keyframes.filter((kf) => kf !== end.first)
        expect(worstIntervalRatio(c, smoothed).ratio).toBeGreaterThan(1)
    })

    /** One capped spring segment, compiled and played in both engines. */
    function cappedSpring(
        to: number,
        duration: number,
        tolerance: { position: number; speed: number },
        initial = 0
    ): { c: Case; groups: readonly OffsetGroup[] } {
        const node = ani({
            to: { y: to },
            duration,
            timing: timing.spring({ duration: 2, bounce: 0.9 }, { tolerance }),
        })
        const from = { y: initial }
        const plan = sortedPlan(node)
        const total = planDuration(plan)
        const c: Case = {
            seed: 0,
            keys: ['y'],
            from,
            plan,
            duration: total,
            keyframes: compileToKeyframes(plan, from),
            line: rafTimeline(node, { clock: new ManualClock() }),
            ...planTimes(plan, total),
        }
        c.line.play({ from })
        return { c, groups: groupByOffset(c.keyframes, total) }
    }

    it('a small capped landing is a jump too: no threshold hides it (J-CD-004 witness)', () => {
        // 0 → 5e-7 with tolerances 1e-12, capped at 0.5 s: about 4.6e-8 left
        const { c, groups } = cappedSpring(5e-7, 0.5, {
            position: 1e-12,
            speed: 1e-12,
        })
        const end = groups[groups.length - 1]!
        const residual = valuesAt(c.line, 0.5 - CAP_LIMIT_READ).y!
        expect(Math.abs(5e-7 - residual)).toBeGreaterThan(1e-8)
        expect(end.first).not.toBe(end.last)
        expect(numericValue(end.first.y)).toBe(residual)
        expect(numericValue(end.last.y)).toBe(5e-7)
        checkKeyframes(c, groups)
        expect(worstIntervalRatio(c, c.keyframes).ratio).toBeLessThanOrEqual(1)
        // a compiler that smooths this cap fails the 1e-9 left limit (the
        // interval bound alone is too loose to see 4.6e-8)
        const smoothed = c.keyframes.filter((kf) => kf !== end.first)
        expect(() =>
            checkKeyframes(c, groupByOffset(smoothed, c.duration))
        ).toThrow(/spring cap/)
    })

    it('preserves a representable hard-cap jump on a large lane baseline', () => {
        const initial = 1e8
        const to = initial + 5e-7
        const { c, groups } = cappedSpring(
            to,
            0.5,
            { position: 1e-12, speed: 1e-12 },
            initial
        )
        const end = groups[groups.length - 1]!
        const before = valuesAt(c.line, 0.5 - CAP_LIMIT_READ).y!
        expect(to - before).toBeGreaterThan(KEYFRAME_TOLERANCE)
        expect(numericValue(end.first.y)).toBe(before)
        expect(numericValue(end.last.y)).toBe(to)
    })

    it('a spring that settles before its cap has no landing keyframe', () => {
        // ζ = 0.1, ω₀ = π: 100 units settle to 1e-3 in about 37 s, inside 60 s
        const { c, groups } = cappedSpring(100, 60, {
            position: 1e-3,
            speed: 1e-3,
        })
        const end = groups[groups.length - 1]!
        expect(valuesAt(c.line, 60 - CAP_LIMIT_READ).y).toBe(100)
        expect(end.first).toBe(end.last)
        checkKeyframes(c, groups)
        expect(worstIntervalRatio(c, c.keyframes).ratio).toBeLessThanOrEqual(1)
    })
})
