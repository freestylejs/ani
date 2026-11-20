// Task 1.H ("one instant", CP0 J-005): regressions of the nightly engine_agreement seeds.
// Seed 10764540 of `engine_agreement` (nightly ANI_PROPERTY_RUNS=500); two of its three tests fail until then.
import { describe, expect, it } from 'vitest'
import { ManualClock } from '~/ani/core/__tests__/manual_clock'
import { rafTimeline } from '~/ani/raf/timeline'
import { compileToKeyframes } from '~/ani/waapi/compiler'
import { ani, loop, sequence, stagger } from '~/nodes'
import { timing } from '~/timing'
import type { AnimationRecord } from './gen'
import { planDuration, snapshot, sortedPlan } from './helpers'
import { referenceValueAt } from './waapi_reference'

/**
 * Minimized regression case of the `engine_agreement` seed that the nightly
 * `ANI_PROPERTY_RUNS=500` run found (seed 10764540): an engine defect in the
 * plan's tie order, not an oracle one.
 */

const FROM = { x: 0 }

function rafValue(
    node: Parameters<typeof rafTimeline>[0],
    from: AnimationRecord,
    time: number
): number {
    const line = rafTimeline(node, { clock: new ManualClock() })
    line.play({ from })
    line.seek(time)
    return snapshot(line.value!).x!
}

function waapiValue(
    node: Parameters<typeof sortedPlan>[0],
    from: AnimationRecord,
    time: number
): number {
    const plan = sortedPlan(node)
    return referenceValueAt(
        compileToKeyframes(plan, from),
        planDuration(plan),
        time,
        'x'
    )
}

/**
 * `[a, b, jump]` repeated: the jump at the end of one iteration and the first
 * segment of the next one start at the same instant, and the later declaration
 * (the next `a`) must win, so it runs from the jump's value. The jump starts at
 * `(i * 0.6 + 0.1) + 0.5`, which for i = 2 is 1.8, one ulp after the next
 * iteration's `3 * 0.6` = 1.7999999999999998, so a plain `startTime` sort puts
 * the jump after `a`, and `a` ends up overridden (held at the jump's value).
 */
function pulse(iterations: number) {
    return loop(
        sequence([
            ani({ to: { x: 10 }, duration: 0.1, timing: timing.linear() }),
            ani({ to: { x: 20 }, duration: 0.5, timing: timing.linear() }),
            ani({ to: { x: -10 }, duration: 0, timing: timing.linear() }),
        ]),
        iterations
    )
}

describe('engine_agreement seeds: ordering at a loop boundary (seed 10764540)', () => {
    const BOUNDARY = 3 * (0.1 + 0.5)
    const HALF_RUN = BOUNDARY + 0.05

    it('RAF: the segment after a jump at its own start time runs from the jump', () => {
        // a runs -10 -> 10 over 0.1 s: halfway it is at 0
        expect(rafValue(pulse(4), FROM, HALF_RUN)).toBeCloseTo(0, 6)
    })

    it('WAAPI keyframes agree with RAF (loop of 4, folded by RAF)', () => {
        const raf = rafValue(pulse(4), FROM, HALF_RUN)
        const waapi = waapiValue(pulse(4), FROM, HALF_RUN)
        expect(
            Math.abs(waapi - raf),
            `raf ${raf}, waapi ${waapi}`
        ).toBeLessThan(1e-6)
    })

    it('the written-out loop (count 3, no fold) obeys the same tie rule', () => {
        // 1.4 + 0.05: next iteration's `a` after the jump at 0.4 + 0.3 sums
        const loopOf3 = loop(
            sequence([
                ani({ to: { x: 10 }, duration: 0.4, timing: timing.linear() }),
                ani({ to: { x: 20 }, duration: 0.3, timing: timing.linear() }),
                ani({ to: { x: -10 }, duration: 0, timing: timing.linear() }),
            ]),
            3
        )
        const boundary = 2 * (0.4 + 0.3)
        // a runs -10 -> 10 over 0.4 s: a quarter of the way it is at -5
        expect(rafValue(loopOf3, FROM, boundary + 0.1)).toBeCloseTo(-5, 6)
    })
})

/**
 * Seed 10764547 (nightly 500 runs): `loop(stagger([jump, jump, jump], {offset}), n)`.
 * The last jump of one iteration (`k * period + 2 * offset`) and the first jump
 * of the next (`(k + 1) * period`) are one instant, but the sums differ by an
 * ulp (1.688 vs 1.6880000000000002 in the seed), so the plan orders the two
 * jumps by float noise. The later declaration (the next iteration's first jump)
 * must win. The original tree is `loop(x8, stagger(offset 0.211, three
 * zero-length bezier jumps to -250.806 / -385.75 / 306.558))` from x = 490.295.
 */
describe('engine_agreement seeds: two jumps at one instant (seed 10764547)', () => {
    const jumps = (count: number) =>
        loop(
            stagger(
                [
                    ani({ to: { x: 1 }, duration: 0, timing: timing.linear() }),
                    ani({ to: { x: 2 }, duration: 0, timing: timing.linear() }),
                    ani({ to: { x: 3 }, duration: 0, timing: timing.linear() }),
                ],
                { offset: 0.211 }
            ),
            count
        )
    // iteration period 0.422, the boundary at 4 * 0.422 = 1.688
    const AFTER_BOUNDARY = 4 * 0.422 + 0.01

    it("RAF (folded): the next iteration's first jump wins at the boundary", () => {
        expect(rafValue(jumps(8), FROM, AFTER_BOUNDARY)).toBe(1)
    })

    it('WAAPI keyframes agree with RAF', () => {
        const raf = rafValue(jumps(8), FROM, AFTER_BOUNDARY)
        const waapi = waapiValue(jumps(8), FROM, AFTER_BOUNDARY)
        expect(waapi, `raf ${raf}, waapi ${waapi}`).toBe(raf)
    })

    it('the end of the last folded iteration shows its last jump, not a next iteration', () => {
        // 8 * 0.422 lands a few ulps either side of the plan end; the loop has
        // no ninth iteration to start there (the 500-run tier found this)
        const END = 8 * 0.422
        for (const at of [END, END - 4e-16, END - 1e-12]) {
            expect(rafValue(jumps(8), FROM, at), `t=${at}`).toBe(3)
            expect(waapiValue(jumps(8), FROM, at), `t=${at}`).toBe(3)
        }
    })
})

/**
 * Seed 10771612 (nightly 500 runs): `loop(sequence([a, jump, b]), n)` folded by
 * RAF. The plan places the jump at exactly `3 * 2.734 + 1.235 = 9.437`; RAF's
 * fold computes the iteration boundary as `origin + i * period`, a hair later,
 * so `seek(9.437)` still returns the pre-jump value, while the keyframes put
 * the jump at 9.437. At one instant the engines must give one value (the
 * post-jump one: a zero-length segment applies at its start time). The original
 * tree is `loop(x6, sequence([bezier 1.235 s to 313.228, jump to -195.753,
 * bezier 1.499 s to -338.939]))` from y = -433.877.
 */
describe('engine_agreement seeds: fold boundary against plan time (seed 10771612)', () => {
    const tree = () =>
        loop(
            sequence([
                ani({
                    to: { x: 313.228 },
                    duration: 1.235,
                    timing: timing.linear(),
                }),
                ani({
                    to: { x: -195.753 },
                    duration: 0,
                    timing: timing.linear(),
                }),
                ani({
                    to: { x: -338.939 },
                    duration: 1.499,
                    timing: timing.linear(),
                }),
            ]),
            6
        )
    const JUMP_AT = 3 * (1.235 + 1.499) + 1.235

    it('RAF (folded) is post-jump at the plan time of the jump', () => {
        expect(rafValue(tree(), FROM, JUMP_AT)).toBeCloseTo(-195.753, 6)
    })

    it('WAAPI keyframes agree with RAF at the jump', () => {
        const raf = rafValue(tree(), FROM, JUMP_AT)
        const waapi = waapiValue(tree(), FROM, JUMP_AT)
        expect(
            Math.abs(waapi - raf),
            `raf ${raf}, waapi ${waapi}`
        ).toBeLessThan(1e-6)
    })
})
