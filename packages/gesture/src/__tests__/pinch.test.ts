// @vitest-environment jsdom
/**
 * Pinch (G-4.4): `scale` is the distance of the first two pointers over their
 * distance when the second joined; it begins when the distance has changed by
 * `slop` px (4 by default, in px: never in scale). Values are compared with the
 * independent model of `two_finger_model.ts` and with hand-derived numbers.
 */
import { describe, expect, it } from 'vitest'
import type { Pinch } from '../index'
import { PointerTracker } from '../tracker/tracker'
import { Finger, installDomCleanup, mount, seeded } from './harness'
import { stubPointerCapture } from './pointer'
import { expectModel, observe, randomTwoFingerRows, run } from './two_finger'
import { row, twoPointerModel } from './two_finger_model'

stubPointerCapture()
installDomCleanup(() => PointerTracker.for(document).setDiagnostic(null))

/** Fingers A and B on a fresh element at `distance` apart (A at x = 100). */
function pair(distance: number, options: Record<string, unknown> = {}) {
    const el = mount()
    const { recognizer, seen } = observe('pinch', options)
    recognizer.attach(el)
    const A = new Finger('touch', 1, true)
    const B = new Finger('touch', 2, false)
    A.down(el, 100, 100, 0)
    B.down(el, 100 + distance, 100, 0)
    return { el, recognizer, seen, A, B }
}

describe('the slop is a distance in px (G-4.4)', () => {
    it('begins exactly at 4 px of change, spreading or pinching in; not a hair before', () => {
        for (const [to, begins] of [
            [204, true],
            [203.999, false],
            [196, true],
            [196.001, false],
            [300, true],
        ] as const) {
            const { el, recognizer, B } = pair(100)
            B.move(el, to, 100, 8)
            expect(recognizer.state, `B at ${to}`).toBe(
                begins ? 'began' : 'possible'
            )
        }
    })

    it('is not a ratio: 4 px begins a pinch of two fingers 1000 px apart and 3.9 px does not begin one 20 px apart', () => {
        // Compared with the scale (1.004), 4 would never be reached; compared with px it is.
        const far = pair(1000)
        far.B.move(far.el, 1104, 100, 8)
        expect(far.recognizer.state).toBe('began')
        expect(far.seen.find((s) => s.kind === 'begin')!.scale).toBeCloseTo(
            1.004,
            12
        )
        const near = pair(20)
        near.B.move(near.el, 123.9, 100, 8) // 3.9 px: scale 1.195
        expect(near.recognizer.state).toBe('possible')
        near.B.move(near.el, 124, 100, 16) // 4 px: scale 1.2
        expect(near.recognizer.state).toBe('began')
    })

    it('honours a custom slop, including 0 (the first move), and update({ slop }) at the next event', () => {
        const wide = pair(100, { slop: 10 })
        wide.B.move(wide.el, 209.99, 100, 8)
        expect(wide.recognizer.state).toBe('possible')
        wide.B.move(wide.el, 210, 100, 16)
        expect(wide.recognizer.state).toBe('began')
        const zero = pair(100, { slop: 0 })
        zero.B.move(zero.el, 100 + 100, 100, 8) // no change at all, still the first sample
        expect(zero.recognizer.state).toBe('began')
        const later = pair(100, { slop: 50 })
        later.B.move(later.el, 220, 100, 8)
        expect(later.recognizer.state).toBe('possible')
        ;(later.recognizer as Pinch).update({ slop: 4 })
        later.B.move(later.el, 225, 100, 16)
        expect(later.recognizer.state).toBe('began')
    })

    it('a move of both fingers in one direction (a pan) does not change the distance and never begins', () => {
        const { el, recognizer, A, B } = pair(100)
        for (let t = 8; t <= 80; t += 8) {
            // one px per step each: the distance never strays more than 1 px from its base
            A.move(el, 100 + t / 8, 100, t)
            B.move(el, 200 + t / 8, 100, t)
        }
        expect(recognizer.state).toBe('possible')
    })

    it('either finger can pinch: the first finger moving away counts', () => {
        const { el, recognizer, A } = pair(100)
        A.move(el, 90, 100, 8)
        expect(recognizer.state).toBe('began')
    })
})

describe('criteria use every coalesced position, the event reports the dispatched one (G-2.4)', () => {
    it('a coalesced sample past the slop begins it even when the dispatched position is back inside', () => {
        const { el, recognizer, seen, B } = pair(100)
        B.move(el, 202, 100, 16, {
            coalesced: [
                { x: 206, y: 100, time: 8 },
                { x: 202, y: 100, time: 16 },
            ],
        })
        expect(recognizer.state).toBe('began')
        const begin = seen.find((s) => s.kind === 'begin')!
        // the event is the dispatched position: scale 1.02, and that is also startScale
        expect(begin.scale).toBeCloseTo(1.02, 12)
        expect(begin.startScale).toBeCloseTo(1.02, 12)
        expect(begin.time).toBe(16)
    })

    it('a coalesced sample later than the event is not a sample', () => {
        const { el, recognizer, B } = pair(100)
        B.move(el, 201, 100, 8, { coalesced: [{ x: 250, y: 100, time: 20 }] })
        expect(recognizer.state).toBe('possible')
    })

    it('the scale history takes the coalesced samples too: the velocity differs from a history of dispatched ones', () => {
        const rows = [
            row.d(1, 100, 100, 0),
            row.d(2, 200, 100, 0),
            row.m(2, 220, 100, 32, [
                { x: 205, y: 100, t: 8 },
                { x: 210, y: 100, t: 16 },
                { x: 215, y: 100, t: 24 },
            ]),
        ]
        const { seen } = run('pinch', rows)
        const model = twoPointerModel(rows, 'pinch')
        expectModel('pinch', seen, model.events)
        // base: the oldest sample 8..32 ms older than t = 32 is t = 0 (span 32): 0.2 / 0.032
        expect(seen.find((s) => s.kind === 'begin')!.scaleVelocity).toBeCloseTo(
            0.2 / 0.032,
            9
        )
    })
})

describe('scale, startScale and focal against the independent model', () => {
    it('a pinch out, a change, then a lift: end repeats the last two-finger scale and focal point; one pointer is left (G-3.2)', () => {
        const rows = [
            row.d(1, 100, 100, 0),
            row.d(2, 200, 100, 0),
            row.m(2, 203, 100, 8),
            row.m(2, 210, 100, 16),
            row.m(1, 90, 100, 24),
            row.u(1, 90, 100, 32),
            row.m(2, 250, 100, 40),
            row.u(2, 250, 100, 48),
        ]
        const { seen } = run('pinch', rows)
        const model = twoPointerModel(rows, 'pinch')
        expectModel('pinch', seen, model.events)
        expect(seen.map((s) => s.kind)).toEqual([
            'press',
            'begin',
            'change',
            'end',
        ])
        expect(seen[1]!.scale).toBeCloseTo(1.1, 12)
        expect(seen[2]!.scale).toBeCloseTo(1.2, 12)
        // the terminal repeats the last delivered geometry: both fingers' focal, not the lone one's
        expect(seen[3]).toMatchObject({
            pointers: 1,
            focal: seen[2]!.focal,
        })
        expect(seen[3]!.focal).toEqual({ x: 150, y: 100 })
        expect(seen[3]!.scale).toBeCloseTo(1.2, 12)
        expect(seen[3]!.startScale).toBeCloseTo(1.1, 12)
    })

    it('pinching in reports a scale under 1 and a negative velocity', () => {
        const rows = [
            row.d(1, 100, 100, 0),
            row.d(2, 300, 100, 0),
            ...[1, 2, 3, 4].map((k) => row.m(2, 300 - k * 10, 100, k * 16)),
            row.u(2, 260, 100, 80),
        ]
        const { seen } = run('pinch', rows)
        expectModel('pinch', seen, twoPointerModel(rows, 'pinch').events)
        const last = seen.filter((s) => s.kind === 'change').at(-1)!
        expect(last.scale).toBeCloseTo(160 / 200, 12)
        expect(last.scaleVelocity!).toBeLessThan(0)
    })

    it('matches the model over 300 seeded random two-finger scripts (coalesced samples, equal and stale times, third fingers, coincident joins)', () => {
        const rng = seeded(4242)
        let begun = 0
        for (let n = 0; n < 300; n++) {
            const rows = randomTwoFingerRows(rng)
            const { seen, recognizer } = run('pinch', rows)
            const model = twoPointerModel(rows, 'pinch')
            expectModel('pinch', seen, model.events, `script ${n}`)
            if (seen.some((s) => s.kind === 'begin')) begun += 1
            expect(recognizer.state).toBe('possible')
            recognizer.attach(null)
        }
        // the scripts are not vacuous
        expect(begun).toBeGreaterThan(60)
    })
})

describe('scaleVelocity under the §6.1 window and fallback (G-4.4, G-6.1)', () => {
    /** B spreads by `step` px per `every` ms on a base of 100 px. */
    function spread(step: number, every: number, count = 8) {
        const rows = [row.d(1, 100, 100, 0), row.d(2, 200, 100, 0)]
        for (let k = 1; k <= count; k++)
            rows.push(row.m(2, 200 + k * step, 100, k * every))
        rows.push(row.u(1, 100, 100, (count + 1) * every))
        return { rows, ...run('pinch', rows) }
    }

    it('inside the 32 ms window: 2 px per 16 ms on 100 px is 0.02 per 16 ms, 1.25 per second', () => {
        const { seen } = spread(2, 16)
        const moving = seen.filter(
            (s) => s.kind === 'begin' || s.kind === 'change' || s.kind === 'end'
        )
        expect(moving.length).toBeGreaterThan(4)
        for (const s of moving) expect(s.scaleVelocity).toBeCloseTo(1.25, 9)
    })

    it('with samples further apart than the window, the nearest sample up to 100 ms older (the fallback)', () => {
        // 4 px per 40 ms: 0.04 / 0.040 s = 1 per second from the previous sample
        const { seen } = spread(4, 40)
        for (const s of seen.filter(
            (x) => x.kind === 'begin' || x.kind === 'change'
        ))
            expect(s.scaleVelocity).toBeCloseTo(1, 9)
    })

    it('with no sample within 100 ms, the velocity is 0 although the scale moved', () => {
        const { seen } = spread(10, 150, 3)
        const begin = seen.find((s) => s.kind === 'begin')!
        expect(begin.scale).toBeCloseTo(1.1, 12)
        expect(begin.scaleVelocity).toBe(0)
    })

    it('a pinch in reads the same rate with the other sign', () => {
        const { seen } = spread(-2, 16)
        for (const s of seen.filter(
            (x) => x.kind === 'begin' || x.kind === 'change'
        ))
            expect(s.scaleVelocity).toBeCloseTo(-1.25, 9)
    })

    it('two samples closer than 8 ms measure nothing yet; the first span of 8 ms or more does', () => {
        const rows = [
            row.d(1, 100, 100, 0),
            row.d(2, 200, 100, 0),
            row.m(2, 205, 100, 4), // begins (5 px), history span 4 ms: no base
            row.m(2, 210, 100, 8),
        ]
        const { seen } = run('pinch', rows)
        expect(seen[1]).toMatchObject({ kind: 'begin', scaleVelocity: 0 })
        expect(seen[2]!.scaleVelocity).toBeCloseTo(0.1 / 0.008, 9)
    })
})
