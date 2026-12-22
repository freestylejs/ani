import type {
    ExecutionPlan,
    ExecutionSegment,
    Groupable,
} from '~/ani/core/interface/core_types'
import { expandPlanLoops } from '~/ani/core/plan_builder'
import {
    compilePlan,
    E_DUR,
    E_START,
    E_TO,
    ENTRY,
    PlanRuntime,
} from '~/ani/core/plan_runtime'
import { createAniError } from '~/error'
import { createStyleSheet, type Resolver } from '~/style'
import {
    BezierTimingFunction,
    LinearTimingFunction,
    SpringTimingFunction,
    TimingFunction,
} from '~/timing'
import { END_TOLERANCE } from '~/utils/time/is_end'
import { SAMPLE_RATE } from '../sampling'
import { compileTiming } from './timing_compiler'

declare const __ANI_DEV__: boolean

// Optional native keyframe fields must also fit the index signature when a
// consumer enables strictNullChecks without exactOptionalPropertyTypes.
export interface WebAniKeyframe
    extends Record<string, string | number | null | undefined> {
    offset: number
    easing?: string
}

// inside the runtime's end tolerance: segments ending here count as finished
const LIMIT_OFFSET = END_TOLERANCE / 2
// outside the runtime's end tolerance: a segment ending here still runs, so a
// stateful timing's state just before its cap is read (C-7.1)
const CAP_LIMIT_OFFSET = 2 * END_TOLERANCE
// Rounding allowance for custom stateful timings, which have no spring cap read.
const CAP_NOISE = 5e-14

type Interval = 'linear' | string | null

function sameBezier(a: BezierTimingFunction, b: BezierTimingFunction): boolean {
    return (
        a === b ||
        (a.opt.p2.x === b.opt.p2.x &&
            a.opt.p2.y === b.opt.p2.y &&
            a.opt.p3.x === b.opt.p3.x &&
            a.opt.p3.y === b.opt.p3.y)
    )
}

function sameDeclarations(
    left: Record<string, unknown>,
    right: Record<string, unknown>
): boolean {
    const leftKeys = Object.keys(left)
    const rightKeys = Object.keys(right)
    if (leftKeys.length !== rightKeys.length) return false
    return leftKeys.every(
        (key) => Object.hasOwn(right, key) && Object.is(left[key], right[key])
    )
}

/**
 * Easing for the keyframe interval `[t, nextT]` shared by all `active`
 * segments, or `null` when it has to be sampled.
 *
 * A missing `timing` is linear (parity with the raf engine). Segments that
 * animate nothing (`delay`) never influence the curve.
 */
function easingForInterval(
    active: ExecutionSegment<Groupable>[],
    t: number,
    nextT: number
): Interval {
    let relevant = 0
    let linear = 0
    let bezierCount = 0
    let bezier: BezierTimingFunction | null = null
    let tilesExactly = true

    for (const segment of active) {
        const to = segment.node.props.to
        if (!Array.isArray(to) && Object.keys(to).length === 0) continue
        relevant++

        const timing = segment.node.props.timing as unknown
        const timingConstructor = (timing as TimingFunction | null)?.constructor
        if (
            timing === undefined ||
            timingConstructor === LinearTimingFunction
        ) {
            linear++
            continue
        }
        if (timingConstructor === BezierTimingFunction) {
            const bezierTiming = timing as BezierTimingFunction
            if (bezier !== null && !sameBezier(bezier, bezierTiming)) {
                return null
            }
            bezier = bezierTiming
            bezierCount++
            // A bezier curve can only be delegated when a single keyframe
            // interval exactly tiles the segment; otherwise the curve would
            // restart at every split point and diverge from the RAF engine.
            if (segment.startTime !== t || segment.endTime !== nextT) {
                tilesExactly = false
            }
            continue
        }
        // per-property timings / physics: must sample
        return null
    }

    // gap or key-less segments only: state is held, linear maintains it
    if (relevant === linear) return 'linear'
    // a bezier mixed with linear segments is not expressible as one easing
    if (bezier !== null && bezierCount === relevant && tilesExactly) {
        return compileTiming(bezier)
    }
    return null
}

// A sample may stray this far (in its own unit: px, deg, opacity) from the
// line its interval's easing draws through it; the style grid is 1e-3 px.
const LINEAR_SLACK = 1e-3
const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi

let linearSupport: boolean | null = null

/** Whether the platform parses a `linear()` easing (CSS Easing Level 2). */
function supportsLinearEasing(): boolean {
    if (linearSupport === null) {
        const css = (globalThis as { CSS?: { supports?: unknown } }).CSS
        linearSupport =
            typeof css?.supports === 'function' &&
            (css.supports as (p: string, v: string) => boolean).call(
                css,
                'animation-timing-function',
                'linear(0, 0.5 50%, 1)'
            ) === true
    }
    return linearSupport
}

/** The numbers of a declaration and its text with each number blanked. */
function numbersOf(value: unknown, into: number[]): string {
    return String(value).replace(NUMBER, (token) => {
        into.push(Number(token))
        return '#'
    })
}

/**
 * The `linear()` easing that draws `samples` between `start` and `end`, or
 * `null` when they do not lie on one curve.
 *
 * A sampled interval of one stateful timing moves every number of every
 * declaration along the same progress curve, so its keyframes can be one
 * opening keyframe whose easing holds that curve: the browser then draws
 * `from + (to - from) * p` through each sample, the value the keyframe held.
 * Every declaration must keep its shape (the same text between its numbers)
 * and every number must sit within `LINEAR_SLACK` of that line; anything
 * else (two timings in one interval, a resolver that is not linear) keeps
 * its samples.
 */
function linearEasing(
    start: WebAniKeyframe,
    samples: WebAniKeyframe[],
    end: Record<string, unknown>,
    from: number,
    until: number,
    duration: number
): string | null {
    if (!supportsLinearEasing()) return null
    const keys: string[] = []
    for (const key in start) {
        if (key !== 'offset' && key !== 'easing') keys.push(key)
    }
    for (const key in end) {
        if (key !== 'offset' && key !== 'easing' && !Object.hasOwn(start, key))
            return null
    }
    if (keys.length === 0) return null
    const first: number[] = []
    const last: number[] = []
    const shapes: string[] = []
    for (const key of keys) {
        if (!Object.hasOwn(end, key)) return null
        const shape = numbersOf(start[key], first)
        if (numbersOf(end[key], last) !== shape) return null
        shapes.push(shape)
    }
    if (first.length !== last.length) return null
    // the number that moves most sets the progress
    let lead = -1
    let span = 0
    for (let j = 0; j < first.length; j++) {
        const delta = Math.abs(last[j]! - first[j]!)
        if (delta > span) {
            span = delta
            lead = j
        }
    }
    const length = until - from
    let stops = '0 0%'
    const row: number[] = []
    for (const sample of samples) {
        row.length = 0
        for (let k = 0; k < keys.length; k++) {
            if (numbersOf(sample[keys[k]!], row) !== shapes[k]) return null
        }
        if (row.length !== first.length) return null
        const progress =
            lead === -1
                ? 0
                : (row[lead]! - first[lead]!) / (last[lead]! - first[lead]!)
        if (!Number.isFinite(progress)) return null
        for (let j = 0; j < row.length; j++) {
            const drawn = first[j]! + (last[j]! - first[j]!) * progress
            if (!(Math.abs(drawn - row[j]!) <= LINEAR_SLACK)) return null
        }
        const at = ((sample.offset * duration - from) / length) * 100
        stops += `, ${progress} ${at}%`
    }
    return lead === -1 ? 'linear' : `linear(${stops}, 1 100%)`
}

/** Options of {@link compileToKeyframes}. */
export interface CompileKeyframesOptions {
    /**
     * How an interval the compiler samples (a spring, or another timing
     * that no keyframe easing draws exactly) is written. `'keyframes'`
     * writes a keyframe per sample on `linear` easing. `'linear'` writes one
     * opening keyframe whose easing is a CSS `linear()` through the same
     * samples, where the platform parses `linear()` and every number of the
     * interval follows one progress curve; otherwise it keeps the samples.
     * The browser draws `linear()` within 1e-3 of the samples, and parses
     * and resolves fewer keyframes per element. Some engines do not run a
     * `linear()` easing on their compositor (WebKit before threaded
     * animation resolution capped it at 60 Hz on 120 Hz displays), so it is
     * not the default.
     * @default 'keyframes'
     */
    sampling?: 'keyframes' | 'linear'
}

/**
 * Compiles an ExecutionPlan into WAAPI Keyframes.
 *
 * Cost is O(critical points + samples) evaluations of O(animated properties)
 * each, regardless of how many segments the plan has.
 *
 * @param plan The resolved execution plan (from TimelineBase).
 * @param initialFrom The initial state (values).
 * @param options How a sampled interval is written (`sampling`).
 */
export function compileToKeyframes<G extends Groupable>(
    plan: ExecutionPlan<G>,
    initialFrom: G,
    resolver?: Resolver<Record<string, number>>,
    options?: CompileKeyframesOptions
): WebAniKeyframe[] {
    const linearSampling = options?.sampling === 'linear'
    if (Array.isArray(initialFrom)) {
        throw createAniError(
            TypeError,
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? '[compileToKeyframes] WAAPI backend requires record-shaped values (CSS property names). Received an array; use the RAF engine for positional values.'
                : ''
        )
    }

    plan = expandPlanLoops(plan)

    if (plan.length === 0) {
        return []
    }

    const record = initialFrom as Record<string, number>
    const keys = Object.keys(record)
    const initialValues = keys.map((key) => record[key]!)
    // each compile owns its runtime: physics state never leaks between runs
    const compiled = compilePlan(
        plan as ExecutionPlan<Groupable>,
        keys,
        keys.length
    )
    const runtime = new PlanRuntime(compiled, initialValues)

    const styleOf = (values: ArrayLike<number>): Record<string, any> => {
        const state: Record<string, number> = {}
        for (let i = 0; i < keys.length; i++) {
            state[keys[i]!] = values[i]!
        }
        const style = createStyleSheet(state, resolver)
        if (Object.hasOwn(style, 'offset')) {
            throw createAniError(
                TypeError,
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? '[compileToKeyframes] resolver cannot emit CSS property "offset"; WAAPI reserves it for keyframe progress.'
                    : ''
            )
        }
        return style
    }

    const styleAt = (time: number): Record<string, any> => {
        runtime.evaluate(time, SAMPLE_RATE)
        return styleOf(runtime.values)
    }

    // Values just before `time`; the opening state when nothing precedes it.
    const valuesBefore = (time: number): number[] => {
        if (time <= 0) return initialValues.slice()
        runtime.evaluate(time - LIMIT_OFFSET, SAMPLE_RATE)
        return runtime.values.slice()
    }

    // 1. Calculate Duration from the Plan, not the Node
    let duration = 0
    for (const segment of plan) {
        if (segment.endTime > duration) duration = segment.endTime
    }

    if (duration === 0) {
        const style = styleAt(0)
        return [
            { offset: 0, ...style },
            { offset: 1, ...style },
        ]
    }

    // 2. Collect critical time points
    const timePoints = new Set<number>([0, duration])
    for (const seg of plan) {
        timePoints.add(seg.startTime)
        timePoints.add(seg.endTime)
    }
    const sortedTimes = Array.from(timePoints).sort((a, b) => a - b)

    // A zero-length segment makes its properties jump at its start time.
    const jumpTimes = new Set<number>()
    for (const seg of plan) {
        if (seg.node.duration !== 0) continue
        const to = seg.node.props.to as Groupable
        if (Array.isArray(to) || Object.keys(to).length > 0) {
            jumpTimes.add(seg.startTime)
        }
    }

    // A stateful timing (`timing.spring`) capped by its segment's duration
    // lands on `to` at the cap, a jump of whatever it had left: its lanes'
    // left-hand limit at the segment end is read while it still runs.
    const capEnds = new Map<number, number[]>()
    for (const seg of plan) {
        if (seg.node.duration === 0) continue
        const to = seg.node.props.to as Record<string, number>
        const own = seg.node.props.timing as unknown
        for (let k = 0; k < keys.length; k++) {
            const key = keys[k]!
            if (!(key in to)) continue
            const fn =
                own instanceof TimingFunction
                    ? own
                    : (own as Record<string, TimingFunction> | undefined)?.[key]
            if (!fn?.stateful) continue
            const lanes = capEnds.get(seg.endTime)
            if (lanes) lanes.push(k)
            else capEnds.set(seg.endTime, [k])
        }
    }

    // A built-in spring's cap is decided by the winning entry's own
    // evaluation (C-7.1). Use the existing left sample for the keyframe.
    const landed = new Set<number>()
    const landCaps = (time: number, lanes: number[], before: number[]) => {
        runtime.evaluate(time - CAP_LIMIT_OFFSET, SAMPLE_RATE)
        const near = runtime.values.slice()
        const customLanes: number[] = []
        for (const k of lanes) {
            const entry = runtime.entryAtLastRead(k)
            if (
                entry < compiled.laneOff[k]! ||
                compiled.eTiming[entry]!.constructor !== SpringTimingFunction
            ) {
                customLanes.push(k)
                continue
            }
            const start = compiled.eNum[ENTRY * entry + E_START]!
            const cap = compiled.eNum[ENTRY * entry + E_DUR]!
            // Plan instants can be unified within END_TOLERANCE.
            if (Math.abs(start + cap - time) > END_TOLERANCE) continue
            // Check the cap with only the duration clamp disabled. The
            // spring's own settle time still applies.
            const atCap = runtime.sampleDetached(entry, cap, k, Infinity)
            if (atCap !== compiled.eNum[ENTRY * entry + E_TO]) {
                before[k] = near[k]!
                landed.add(k)
            }
        }

        // Custom stateful timings keep the existing course comparison.
        if (customLanes.length === 0) return
        runtime.evaluate(time - 2 * CAP_LIMIT_OFFSET, SAMPLE_RATE)
        const far = runtime.values.slice()
        runtime.evaluate(time, SAMPLE_RATE)
        for (const k of customLanes) {
            const at = runtime.values[k]!
            const course = 2 * near[k]! - far[k]!
            const noise =
                CAP_NOISE * Math.max(1, Math.abs(at), Math.abs(near[k]!))
            if (Math.abs(course - at) > noise) {
                before[k] = near[k]!
                landed.add(k)
            }
        }
    }

    // Values just before `time` for a left-hand keyframe at it, or `null`.
    const leftLimit = (time: number): number[] | null => {
        const capped = time > 0 ? capEnds.get(time) : undefined
        if (!jumpTimes.has(time) && capped === undefined) return null
        let before: number[]
        landed.clear()
        if (jumpTimes.has(time)) before = valuesBefore(time)
        else {
            runtime.evaluate(time, SAMPLE_RATE)
            before = runtime.values.slice()
        }
        if (capped !== undefined) landCaps(time, capped, before)
        return before
    }

    // Segments by start, swept alongside the intervals so each interval only
    // looks at the segments that can still be active.
    const byStart = [...plan].sort(
        (a, b) => a.startTime - b.startTime
    ) as ExecutionSegment<Groupable>[]
    let nextSegment = 0
    const active: ExecutionSegment<Groupable>[] = []

    const keyframes: WebAniKeyframe[] = []

    // The sampled interval before this time point: its opening keyframe and
    // samples, kept back until its closing values are known (see `settle`).
    let open: WebAniKeyframe | null = null
    let openAt = 0
    let openUntil = 0
    let samples: WebAniKeyframe[] = []
    const settle = (closing: Record<string, unknown>) => {
        if (open === null) return
        const easing = linearSampling
            ? linearEasing(open, samples, closing, openAt, openUntil, duration)
            : null
        if (easing === null)
            for (const sample of samples) keyframes.push(sample)
        else open.easing = easing
        open = null
        samples = []
    }

    for (let i = 0; i < sortedTimes.length; i++) {
        const currT = sortedTimes[i]!
        const offset = currT / duration
        // left-hand limit first, then the post-jump value at the same offset
        const before = leftLimit(currT)
        const style = styleAt(currT)
        const keyframe: WebAniKeyframe = { offset, ...style }

        if (before !== null) {
            let jumps = false
            if (resolver === undefined) {
                // Without a resolver, exact raw equality is the fast path.
                // A cap-lane landing still forces its left-limit frame.
                for (let k = 0; k < before.length; k++) {
                    if (landed.has(k) || before[k] !== runtime.values[k]) {
                        jumps = true
                    } else {
                        before[k] = runtime.values[k]!
                    }
                }
            } else {
                // A resolver may amplify a sub-epsilon raw change into a
                // visible CSS declaration. Compare the actual output domain.
                jumps =
                    landed.size > 0 || !sameDeclarations(styleOf(before), style)
            }
            if (jumps) {
                const left: WebAniKeyframe = { offset, ...styleOf(before) }
                settle(left)
                keyframes.push(left)
            }
        }
        settle(keyframe)
        keyframes.push(keyframe)

        if (i < sortedTimes.length - 1) {
            const nextT = sortedTimes[i + 1]!

            while (
                nextSegment < byStart.length &&
                byStart[nextSegment]!.startTime <= currT
            ) {
                active.push(byStart[nextSegment]!)
                nextSegment++
            }
            // intervals only move forward: once ended, never active again
            let kept = 0
            for (const segment of active) {
                if (segment.endTime >= nextT) active[kept++] = segment
            }
            active.length = kept

            const easing = easingForInterval(active, currT, nextT)

            if (easing === null) {
                for (let n = 1; ; n++) {
                    const sampleT = currT + n * SAMPLE_RATE
                    if (sampleT >= nextT) break
                    samples.push({
                        offset: sampleT / duration,
                        ...styleAt(sampleT),
                        easing: 'linear',
                    })
                }
                keyframe.easing = 'linear'
                if (samples.length > 0) {
                    open = keyframe
                    openAt = currT
                    openUntil = nextT
                } else samples = []
            } else {
                keyframe.easing = easing
            }
        }
    }

    return keyframes
}
