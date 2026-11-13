import { describe, expect, it } from 'vitest'
import { ManualClock } from '~/ani/core/__tests__/manual_clock'
import { rafTimeline } from '~/ani/raf/timeline'
import { ani } from '~/nodes'
import { type BezierTimingFunction, timing } from '~/timing'
import { verticalTangentDeviation } from './bezier_tangent'
import { snapshot } from './helpers'

/**
 * Regression case of the `engine_agreement` seed 10771392 (nightly
 * `ANI_PROPERTY_RUNS=500`): the engines were right, the oracle's left-limit
 * bound was not. A bezier with `p3.x = 1` ends with a vertical tangent, so its
 * value one gap before the end is square-root far from `to`.
 */

const GAP = 1e-7
// the oracle's chord-based bound (engine_agreement.test.ts)
const BASELINES = [1e-6, 1e-5, 1e-4]
const SLOPE_MARGIN = 2
const KEYFRAME_TOLERANCE = 1e-6
const BEZIER_PROGRESS_ERROR = 1e-6

function rafX(
    node: Parameters<typeof rafTimeline>[0],
    from: number,
    time: number
): number {
    const line = rafTimeline(node, { clock: new ManualClock() })
    line.play({ from: { x: from } })
    line.seek(time)
    return snapshot(line.value!).x!
}

describe('engine_agreement seeds: vertical bezier tangents (seed 10771392)', () => {
    const DURATION = 0.232
    const DISTANCE = 240
    const endNode = ani({
        to: { x: DISTANCE },
        duration: DURATION,
        timing: timing.bezier({
            p2: { x: 0.172, y: 0.348 },
            p3: { x: 1, y: 0.372 },
        }),
    })
    const endTiming = endNode.props.timing as BezierTimingFunction

    it('RAF is continuous at the end: the value is `to` there', () => {
        expect(rafX(endNode, 0, DURATION)).toBe(DISTANCE)
    })

    it('the oracle bound with the vertical-tangent slack accepts the engine', () => {
        const before = rafX(endNode, 0, DURATION - GAP)
        let slope = 0
        for (const span of BASELINES) {
            slope = Math.max(
                slope,
                Math.abs(before - rafX(endNode, 0, DURATION - span)) /
                    (span - GAP)
            )
        }
        const chordBound =
            SLOPE_MARGIN * slope * GAP +
            BEZIER_PROGRESS_ERROR * DISTANCE +
            KEYFRAME_TOLERANCE
        const deviation = Math.abs(before - DISTANCE)
        // the chord estimate alone rejects a correct engine (0.188 > 0.0906) ...
        expect(deviation).toBeGreaterThan(chordBound)
        // ... and the analytic bound accepts it, tightly (within 2x)
        const allowed =
            chordBound +
            verticalTangentDeviation(endTiming, 'end', DISTANCE, DURATION, GAP)
        expect(deviation).toBeLessThanOrEqual(allowed)
        expect(deviation).toBeGreaterThan(allowed / 3)
    })

    it('mirrors at the start (p2.x = 0)', () => {
        const node = ani({
            to: { x: DISTANCE },
            duration: DURATION,
            timing: timing.bezier({
                p2: { x: 0, y: 0.6 },
                p3: { x: 0.4, y: 0.8 },
            }),
        })
        const start = node.props.timing as BezierTimingFunction
        const deviation = Math.abs(rafX(node, 0, GAP))
        const bound = verticalTangentDeviation(
            start,
            'start',
            DISTANCE,
            DURATION,
            GAP
        )
        expect(deviation).toBeLessThanOrEqual(bound)
        expect(deviation).toBeGreaterThan(bound / 3)
    })

    it('is 0 where the tangent is not vertical', () => {
        const ease = timing.ease() as BezierTimingFunction
        expect(verticalTangentDeviation(ease, 'end', 100, 1, GAP)).toBe(0)
        expect(verticalTangentDeviation(ease, 'start', 100, 1, GAP)).toBe(0)
    })
})
