// 5.C core findings: tests that state the documented behaviour and FAIL on
// feat/ani-pg-p5 9457aa2. Kept outside the tree on purpose (no engine fix).
// Repro: copy to packages/core/src/__tests__/zz_core_findings.test.ts in
// ../ani-wt/p5 and run `npx vitest run packages/core/src/__tests__/zz_core_findings.test.ts`.
import { describe, expect, it } from 'vitest'
import { ManualClock } from '~/ani/core/__tests__/manual_clock'
import * as a from '~/index'
import { createManualClock } from '~/testing'

function thrown(run: () => unknown): { kind: string; code?: string } | null {
    try {
        run()
    } catch (error) {
        return {
            kind: (error as Error).constructor.name,
            code: (error as { code?: string }).code,
        }
    }
    return null
}

const lin = a.timing.linear()

// F1. API.md "Errors": "Errors stay native: a wrong type is a `TypeError`, a
// value out of range a `RangeError`."
describe('F1: a wrong-typed argument throws RangeError instead of TypeError', () => {
    it('rafTimeline.seek("1")', () => {
        const t = a.rafTimeline(a.ani({ to: { x: 1 }, duration: 1, timing: lin }), {
            clock: createManualClock().clock,
        })
        t.play({ from: { x: 0 } })
        expect(thrown(() => t.seek('1' as never))).toEqual({
            kind: 'TypeError',
            code: 'ANI_INVALID_CONFIG',
        })
    })

    it('rafGroup.seek("1")', () => {
        const g = a.rafGroup(a.ani({ to: { x: 1 }, duration: 1, timing: lin }), {
            clock: new ManualClock(),
        })
        g.play({ from: { x: 0 }, count: 1 })
        expect(thrown(() => g.seek('1' as never))).toEqual({
            kind: 'TypeError',
            code: 'ANI_INVALID_CONFIG',
        })
    })

    it('spring.settleTime(x0, v0, 5): tolerance not an object', () => {
        const s = a.physics.spring({ duration: 0.5, bounce: 0 })
        expect(thrown(() => s.settleTime(1, 0, 5 as never))?.kind).toBe(
            'TypeError'
        )
    })

    it('physics.settleTime({}, x0, v0): not a Spring', () => {
        expect(
            thrown(() => a.physics.settleTime({} as never, 1, 0))?.kind
        ).toBe('TypeError')
    })
})

// F2. API.md errors table: `ANI_INVALID_CONFIG` is "A wrong `play` ... config
// or argument (`from`, shape, non-finite number, `delay`, `count`,
// `keyframes`, `durations`, `velocity`, seek time)"; `ANI_INVALID_NODE` is for
// "building a node". A bad override in play() is a play config.
describe('F2: bad play() keyframes / durations overrides carry ANI_INVALID_NODE', () => {
    const make = () =>
        a.rafTimeline(a.ani({ to: { x: 1 }, duration: 1, timing: lin }), {
            clock: createManualClock().clock,
        })

    it.each([
        ['durations: [-1]', { durations: [-1] }],
        ['durations: [NaN]', { durations: [Number.NaN] }],
        ['keyframes: [{ x: NaN }]', { keyframes: [{ x: Number.NaN }] }],
    ])('play({ %s })', (_, override) => {
        const t = make()
        const result = thrown(() => t.play({ from: { x: 0 }, ...override }))
        expect(result?.code).toBe('ANI_INVALID_CONFIG')
        expect(t.status).toBe('IDLE')
    })
})
