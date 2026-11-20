// @vitest-environment jsdom
/**
 * Rotation (G-4.5): `rotation` is in radians, unwrapped across ±π, measured from
 * the second pointer's join; it begins when the fingers have travelled `slop` px
 * relative to each other across their line (`distance · |rotation|`, D-G43).
 * On a screen (y down) a finger moving from the right of the other to below it
 * turns the pair by a positive angle.
 */
import { describe, expect, it } from 'vitest'
import type { Rotation } from '../index'
import { PointerTracker } from '../tracker/tracker'
import { Finger, installDomCleanup, mount, seeded } from './harness'
import { stubPointerCapture } from './pointer'
import { expectModel, observe, randomTwoFingerRows, run } from './two_finger'
import { row, twoPointerModel } from './two_finger_model'

stubPointerCapture()
installDomCleanup(() => PointerTracker.for(document).setDiagnostic(null))

/** B orbits A (at (100, 100)) at `radius`, starting at angle `from`, by `step` rad per move. */
function orbit(
    radius: number,
    from: number,
    step: number,
    count: number,
    every = 8
) {
    const point = (angle: number) => ({
        x: 100 + radius * Math.cos(angle),
        y: 100 + radius * Math.sin(angle),
    })
    const start = point(from)
    const rows = [row.d(1, 100, 100, 0), row.d(2, start.x, start.y, 0)]
    for (let k = 1; k <= count; k++) {
        const p = point(from + k * step)
        rows.push(row.m(2, p.x, p.y, k * every))
    }
    const last = point(from + count * step)
    rows.push(row.u(2, last.x, last.y, (count + 1) * every))
    return rows
}

function pair(radius: number, options: Record<string, unknown> = {}) {
    const el = mount()
    const { recognizer, seen } = observe('rotation', options)
    recognizer.attach(el)
    const A = new Finger('touch', 1, true)
    const B = new Finger('touch', 2, false)
    A.down(el, 100, 100, 0)
    B.down(el, 100 + radius, 100, 0)
    return { el, recognizer, seen, A, B, radius }
}

/** B on its circle at `angle`. */
const onCircle = (s: { radius: number }, angle: number) => ({
    x: 100 + s.radius * Math.cos(angle),
    y: 100 + s.radius * Math.sin(angle),
})

describe('rotation is unwrapped across ±π and accumulates over turns (G-4.5)', () => {
    for (const [name, step] of [
        ['counter-clockwise (positive), 30° steps', Math.PI / 6],
        ['clockwise (negative), 30° steps', -Math.PI / 6],
        [
            'counter-clockwise, 11° steps (crossing π off the grid)',
            (11 * Math.PI) / 180,
        ],
        ['clockwise, 11° steps', (-11 * Math.PI) / 180],
    ] as const)
        it(`three full turns ${name}: the value is the cumulative angle at every event`, () => {
            const turns = Math.ceil((3 * 2 * Math.PI) / Math.abs(step))
            const rows = orbit(100, 0, step, turns)
            const { seen } = run('rotation', rows)
            const moving = seen.filter(
                (s) => s.kind === 'begin' || s.kind === 'change'
            )
            expect(moving).toHaveLength(turns)
            moving.forEach((event, i) => {
                expect(event.rotation!, `step ${i + 1}`).toBeCloseTo(
                    (i + 1) * step,
                    9
                )
            })
            expect(Math.abs(moving.at(-1)!.rotation!)).toBeGreaterThan(
                3 * 2 * Math.PI - Math.abs(step)
            )
            // and the independent model agrees event by event (it unwraps with atan2(sin, cos))
            expectModel(
                'rotation',
                seen,
                twoPointerModel(rows, 'rotation').events
            )
        })

    it('a reversal through the same angle returns the value; it does not jump by 2π at ±π', () => {
        // out to 170° and 190° (across π), then back to 0
        const angles = [0, 80, 170, 190, 200, 190, 170, 80, 0].map(
            (d) => (d * Math.PI) / 180
        )
        const rows = [row.d(1, 100, 100, 0), row.d(2, 200, 100, 0)]
        angles.slice(1).forEach((angle, i) => {
            rows.push(
                row.m(
                    2,
                    100 + 100 * Math.cos(angle),
                    100 + 100 * Math.sin(angle),
                    (i + 1) * 8
                )
            )
        })
        const { seen } = run('rotation', rows)
        const values = seen
            .filter((s) => s.kind === 'begin' || s.kind === 'change')
            .map((s) => s.rotation!)
        expect(values).toHaveLength(8)
        values.forEach((value, i) =>
            expect(value).toBeCloseTo(angles[i + 1]!, 9)
        )
        expect(values.at(-1)).toBeCloseTo(0, 9)
    })

    it('named mutation "wrap removed": a raw atan2 difference would step by about −2π at the crossing of π', () => {
        // 30° steps from 0: the 7th angle is 210°, atan2 reads −150°. Unwrapped it is 210°.
        const rows = orbit(100, 0, Math.PI / 6, 7)
        const { seen } = run('rotation', rows)
        expect(
            seen
                .filter((s) => s.kind === 'begin' || s.kind === 'change')
                .at(-1)!.rotation
        ).toBeCloseTo((7 * Math.PI) / 6, 9)
    })

    it('both fingers moving: the angle between them, about their midpoint', () => {
        const rows = [row.d(1, 100, 100, 0), row.d(2, 200, 100, 0)]
        // A and B swing a quarter turn about (150, 100): A goes up, B goes down, 15° per step
        for (let k = 1; k <= 6; k++) {
            const angle = (k * Math.PI) / 12
            rows.push(
                row.m(
                    1,
                    150 - 50 * Math.cos(angle),
                    100 - 50 * Math.sin(angle),
                    k * 16
                )
            )
            rows.push(
                row.m(
                    2,
                    150 + 50 * Math.cos(angle),
                    100 + 50 * Math.sin(angle),
                    k * 16
                )
            )
        }
        const { seen } = run('rotation', rows)
        expectModel('rotation', seen, twoPointerModel(rows, 'rotation').events)
        const last = seen.filter((s) => s.kind === 'change').at(-1)!
        expect(last.rotation).toBeCloseTo(Math.PI / 2, 9)
        expect(last.focal!.x).toBeCloseTo(150, 9)
        expect(last.focal!.y).toBeCloseTo(100, 9)
    })

    it('the sign: B moving below A (y down) is positive, above is negative', () => {
        const down = pair(100)
        down.B.move(down.el, 200, 120, 8)
        expect(
            down.seen.find((s) => s.kind === 'begin')!.rotation!
        ).toBeGreaterThan(0)
        const up = pair(100)
        up.B.move(up.el, 200, 80, 8)
        expect(up.seen.find((s) => s.kind === 'begin')!.rotation!).toBeLessThan(
            0
        )
    })
})

describe('the slop is the fingers travel across their line, in px (D-G43)', () => {
    /** The rotation that makes `distance · |rotation|` equal `target` on a circle of `radius`. */
    const turn = (radius: number, target: number) => target / radius

    for (const radius of [50, 100, 400])
        it(`radius ${radius}: no begin just under 4 px of travel, begin just over`, () => {
            const under = pair(radius)
            under.B.move(
                under.el,
                onCircle(under, turn(radius, 3.99)).x,
                onCircle(under, turn(radius, 3.99)).y,
                8
            )
            expect(under.recognizer.state).toBe('possible')
            const over = pair(radius)
            over.B.move(
                over.el,
                onCircle(over, turn(radius, 4.01)).x,
                onCircle(over, turn(radius, 4.01)).y,
                8
            )
            expect(over.recognizer.state).toBe('began')
        })

    it('a pure spread, with no turn, never begins; a pure turn on a circle never moves the distance', () => {
        const spread = pair(100)
        spread.B.move(spread.el, 300, 100, 8)
        expect(spread.recognizer.state).toBe('possible')
        const circle = pair(100)
        for (let k = 1; k <= 20; k++) {
            const angle = (k * Math.PI) / 40
            circle.B.move(
                circle.el,
                onCircle(circle, angle).x,
                onCircle(circle, angle).y,
                k * 8
            )
        }
        expect(circle.recognizer.state).not.toBe('possible')
    })

    it('honours a custom slop, including 0 (the first move), and update({ slop }) at the next event', () => {
        const wide = pair(100, { slop: 20 })
        wide.B.move(wide.el, onCircle(wide, 0.19).x, onCircle(wide, 0.19).y, 8)
        expect(wide.recognizer.state).toBe('possible')
        wide.B.move(wide.el, onCircle(wide, 0.21).x, onCircle(wide, 0.21).y, 16)
        expect(wide.recognizer.state).toBe('began')
        const zero = pair(100, { slop: 0 })
        zero.B.move(zero.el, 200, 100, 8)
        expect(zero.recognizer.state).toBe('began')
        const later = pair(100, { slop: 50 })
        later.B.move(
            later.el,
            onCircle(later, 0.1).x,
            onCircle(later, 0.1).y,
            8
        )
        expect(later.recognizer.state).toBe('possible')
        ;(later.recognizer as Rotation).update({ slop: 4 })
        later.B.move(
            later.el,
            onCircle(later, 0.11).x,
            onCircle(later, 0.11).y,
            16
        )
        expect(later.recognizer.state).toBe('began')
    })

    it('a coalesced sample past the slop begins it, reported at the dispatched position; one later than the event is ignored', () => {
        const s = pair(100)
        const at = (angle: number) => onCircle(s, angle)
        s.B.move(s.el, at(0.02).x, at(0.02).y, 16, {
            coalesced: [
                { x: at(0.2).x, y: at(0.2).y, time: 8 },
                { x: at(0.02).x, y: at(0.02).y, time: 16 },
            ],
        })
        expect(s.recognizer.state).toBe('began')
        const begin = s.seen.find((x) => x.kind === 'begin')!
        expect(begin.rotation).toBeCloseTo(0.02, 9)
        expect(begin.startRotation).toBeCloseTo(0.02, 9)
        expect(begin.time).toBe(16)
        const late = pair(100)
        late.B.move(
            late.el,
            onCircle(late, 0.01).x,
            onCircle(late, 0.01).y,
            8,
            {
                coalesced: [
                    {
                        x: onCircle(late, 0.5).x,
                        y: onCircle(late, 0.5).y,
                        time: 20,
                    },
                ],
            }
        )
        expect(late.recognizer.state).toBe('possible')
    })

    it('startRotation is the rotation at the recognizing event, and later events keep it', () => {
        const s = pair(100)
        const at = (angle: number) => onCircle(s, angle)
        s.B.move(s.el, at(0.03).x, at(0.03).y, 8) // 3 px: under the slop
        s.B.move(s.el, at(0.3).x, at(0.3).y, 16) // begins at 0.3 rad
        s.B.move(s.el, at(0.5).x, at(0.5).y, 24)
        const [, begin, change] = s.seen
        expect(begin!.startRotation).toBeCloseTo(0.3, 9)
        expect(change!.rotation).toBeCloseTo(0.5, 9)
        expect(change!.startRotation).toBeCloseTo(0.3, 9)
    })
})

describe('rotation values and velocity against the independent model', () => {
    it('matches the model over 300 seeded random two-finger scripts', () => {
        const rng = seeded(777)
        let begun = 0
        for (let n = 0; n < 300; n++) {
            const rows = randomTwoFingerRows(rng)
            const { seen, recognizer } = run('rotation', rows)
            expectModel(
                'rotation',
                seen,
                twoPointerModel(rows, 'rotation').events,
                `script ${n}`
            )
            if (seen.some((s) => s.kind === 'begin')) begun += 1
            expect(recognizer.state).toBe('possible')
            recognizer.attach(null)
        }
        expect(begun).toBeGreaterThan(60)
    })

    it('the end after a lift repeats the last two-finger rotation and focal point; one pointer is left (G-3.2)', () => {
        const rows = orbit(100, 0, 0.1, 4)
        rows.splice(rows.length - 1, 1, row.u(1, 100, 100, 100))
        const { seen } = run('rotation', rows)
        const end = seen.at(-1)!
        expect(end.kind).toBe('end')
        expect(end.rotation).toBeCloseTo(0.4, 9)
        expect(end.pointers).toBe(1)
        const model = twoPointerModel(rows, 'rotation')
        expectModel('rotation', seen, model.events)
        // the terminal repeats the last delivered geometry (G-3.2), the focal included
        expect(end.focal).toEqual(seen.at(-2)!.focal)
    })
})

describe('rotationVelocity under the §6.1 window and fallback (G-4.5, G-6.1)', () => {
    it('inside the 32 ms window: 0.1 rad per 16 ms is 6.25 rad/s', () => {
        const { seen } = run('rotation', orbit(100, 0, 0.1, 8, 16))
        const moving = seen.filter(
            (s) => s.kind === 'begin' || s.kind === 'change' || s.kind === 'end'
        )
        expect(moving.length).toBeGreaterThan(5)
        for (const s of moving) expect(s.rotationVelocity).toBeCloseTo(6.25, 9)
    })

    it('with samples further apart than the window, the nearest sample up to 100 ms older (the fallback): 0.1 rad per 40 ms is 2.5 rad/s', () => {
        const { seen } = run('rotation', orbit(100, 0, 0.1, 6, 40))
        for (const s of seen.filter(
            (x) => x.kind === 'begin' || x.kind === 'change'
        ))
            expect(s.rotationVelocity).toBeCloseTo(2.5, 9)
    })

    it('with no sample within 100 ms, the velocity is 0 although the rotation moved', () => {
        const { seen } = run('rotation', orbit(100, 0, 0.1, 3, 150))
        const begin = seen.find((x) => x.kind === 'begin')!
        expect(begin.rotation).toBeCloseTo(0.1, 9)
        expect(begin.rotationVelocity).toBe(0)
    })

    it('a clockwise turn reads the same rate with the other sign', () => {
        const { seen } = run('rotation', orbit(100, 0, -0.1, 8, 16))
        for (const s of seen.filter(
            (x) => x.kind === 'begin' || x.kind === 'change'
        ))
            expect(s.rotationVelocity).toBeCloseTo(-6.25, 9)
    })

    it('the velocity is measured through ±π: no spike where the angle wraps', () => {
        // 0.1 rad per 16 ms from 2.5 rad: the angle passes π at the 7th step; the rate is 6.25 all along
        const { seen } = run('rotation', orbit(100, 2.5, 0.1, 12, 16))
        for (const s of seen.filter(
            (x) => x.kind === 'begin' || x.kind === 'change'
        ))
            expect(s.rotationVelocity).toBeCloseTo(6.25, 9)
        expect(
            seen.filter((x) => x.kind === 'change').at(-1)!.rotation
        ).toBeCloseTo(1.2, 9)
    })
})
