// @vitest-environment jsdom
/**
 * Pinch, Rotation and Pan in the arena (G-5.1, G-5.2, G-5.3): exclusive by
 * default (the first whose criteria are met wins, ties go in participation
 * order), simultaneous by declaration (one grant each, no arbitration, no lost
 * event), and waiting for failure.
 *
 * Geometry: finger A at (100, 100), finger B at (200, 100). Moves of B:
 * - `drift`   B -> (200, 110): the centroid moves 5 px, the distance 0.5 px, and B
 *             turns about 0.1 rad (10 px of travel);
 * - `spread`  B -> (210, 100): the distance +10, the centroid +5, no turn;
 * - `swirl`   B -> (230, 130): the distance +34, a turn of 0.4 rad: both criteria.
 */
import { describe, expect, it } from 'vitest'
import { Pan, Pinch, Rotation } from '../index'
import { PointerTracker } from '../tracker/tracker'
import { Finger, handlers, installDomCleanup, mount, use } from './harness'
import { stubPointerCapture } from './pointer'

stubPointerCapture()
installDomCleanup(() => PointerTracker.for(document).setDiagnostic(null))

const drift = (b: Finger, el: Element, t: number) =>
    void b.move(el, 200, 110, t)
const spread = (b: Finger, el: Element, t: number) =>
    void b.move(el, 210, 100, t)
const swirl = (b: Finger, el: Element, t: number) =>
    void b.move(el, 230, 130, t)

function fingers(el: Element) {
    const A = new Finger('touch', 1, true)
    const B = new Finger('touch', 2, false)
    A.down(el, 100, 100, 0)
    B.down(el, 200, 100, 0)
    return { A, B }
}

/** The terminals of one log: exactly one per press. */
const terminals = (log: string[], name: string) =>
    log.filter((l) => new RegExp(`^${name}\\.(end|cancel|fail)`).test(l))

describe('Pinch and Rotation together (G-5.2)', () => {
    it('declared simultaneous (on one side only): one motion begins both, one grant each, no arbitration', () => {
        for (const declared of ['pinch', 'rotation'] as const) {
            const el = mount()
            const log: string[] = []
            const pinch = new Pinch({ ...handlers(log, 'pinch') })
            const rotation = new Rotation({ ...handlers(log, 'rotation') })
            if (declared === 'pinch')
                pinch.update({ simultaneousWith: [rotation] })
            else rotation.update({ simultaneousWith: [pinch] })
            use(pinch).attach(el)
            use(rotation).attach(el)
            const { A, B } = fingers(el)
            swirl(B, el, 8)
            expect(pinch.state).toBe('began')
            expect(rotation.state).toBe('began')
            A.up(el, 100, 100, 16)
            B.up(el, 230, 130, 24)
            expect(log.filter((l) => /begin/.test(l))).toHaveLength(2)
            expect(log.join('|')).not.toMatch(/arbitration/)
            expect(terminals(log, 'pinch')).toHaveLength(1)
            expect(terminals(log, 'rotation')).toHaveLength(1)
            expect(log.join('|')).toMatch(/pinch\.end/)
            expect(log.join('|')).toMatch(/rotation\.end/)
        }
    })

    it('without a relation they exclude each other: the first in participation order takes the tie, the other fails with arbitration', () => {
        for (const first of ['pinch', 'rotation'] as const) {
            const el = mount()
            const log: string[] = []
            const pinch = use(new Pinch({ ...handlers(log, 'pinch') }))
            const rotation = use(new Rotation({ ...handlers(log, 'rotation') }))
            const order =
                first === 'pinch' ? [pinch, rotation] : [rotation, pinch]
            for (const r of order) r.attach(el)
            const { A, B } = fingers(el)
            swirl(B, el, 8)
            const loser = first === 'pinch' ? 'rotation' : 'pinch'
            expect(log.filter((l) => l.startsWith(`${loser}.fail`))).toEqual([
                `${loser}.fail arbitration`,
            ])
            expect(log.some((l) => l.startsWith(`${first}.begin`))).toBe(true)
            A.up(el, 100, 100, 16)
            B.up(el, 230, 130, 24)
            expect(terminals(log, loser)).toHaveLength(1)
            expect(terminals(log, first)).toHaveLength(1)
        }
    })

    it('the first whose criteria are met wins, whatever the attach order', () => {
        for (const order of ['pinch first', 'rotation first'] as const) {
            // a pure turn (B on a circle): only Rotation's criteria are met
            const el = mount()
            const log: string[] = []
            const pinch = use(new Pinch({ ...handlers(log, 'pinch') }))
            const rotation = use(new Rotation({ ...handlers(log, 'rotation') }))
            for (const r of order === 'pinch first'
                ? [pinch, rotation]
                : [rotation, pinch])
                r.attach(el)
            const { B } = fingers(el)
            for (let k = 1; k <= 6; k++) {
                const angle = k * 0.03
                B.move(
                    el,
                    100 + 100 * Math.cos(angle),
                    100 + 100 * Math.sin(angle),
                    k * 8
                )
            }
            expect(rotation.state).not.toBe('possible')
            expect(log.filter((l) => l.startsWith('pinch.fail'))).toEqual([
                'pinch.fail arbitration',
            ])
        }
    })
})

describe('Pan and Pinch without a relation: exclusive (G-5.2)', () => {
    it('the Pan that meets its criteria first wins; the Pinch fails with arbitration, one terminal', () => {
        for (const order of ['pan first', 'pinch first'] as const) {
            const el = mount()
            const log: string[] = []
            const pan = use(new Pan({ ...handlers(log, 'pan') }))
            const pinch = use(new Pinch({ ...handlers(log, 'pinch') }))
            for (const r of order === 'pan first' ? [pan, pinch] : [pinch, pan])
                r.attach(el)
            const { A, B } = fingers(el)
            // the centroid moves 5 px, the distance only 0.5 px: Pan's criteria, not Pinch's
            B.move(el, 200, 110, 8)
            expect(pan.state, order).toBe('began')
            expect(log.filter((l) => l.startsWith('pinch.fail'))).toEqual([
                'pinch.fail arbitration',
            ])
            A.up(el, 100, 100, 16)
            B.up(el, 200, 110, 24)
            expect(terminals(log, 'pinch')).toHaveLength(1)
            expect(terminals(log, 'pan')).toHaveLength(1)
            expect(pinch.state).toBe('possible')
            expect(pan.state).toBe('possible')
        }
    })

    it('the Pinch that meets its criteria first wins; the Pan fails with arbitration, one terminal', () => {
        for (const order of ['pan first', 'pinch first'] as const) {
            const el = mount()
            const log: string[] = []
            // a wide Pan slop: the 10 px spread moves the centroid 5 px, under 20
            const pan = use(new Pan({ ...handlers(log, 'pan'), slop: 20 }))
            const pinch = use(new Pinch({ ...handlers(log, 'pinch') }))
            for (const r of order === 'pan first' ? [pan, pinch] : [pinch, pan])
                r.attach(el)
            const { A, B } = fingers(el)
            spread(B, el, 8)
            expect(pinch.state, order).toBe('began')
            expect(log.filter((l) => l.startsWith('pan.fail'))).toEqual([
                'pan.fail arbitration',
            ])
            A.up(el, 100, 100, 16)
            B.up(el, 210, 100, 24)
            expect(terminals(log, 'pan')).toHaveLength(1)
            expect(terminals(log, 'pinch')).toHaveLength(1)
        }
    })

    it('a tie in one event goes to the first in participation order', () => {
        for (const order of ['pan first', 'pinch first'] as const) {
            const el = mount()
            const log: string[] = []
            const pan = use(new Pan({ ...handlers(log, 'pan') }))
            const pinch = use(new Pinch({ ...handlers(log, 'pinch') }))
            for (const r of order === 'pan first' ? [pan, pinch] : [pinch, pan])
                r.attach(el)
            const { B } = fingers(el)
            spread(B, el, 8) // centroid +5 (Pan met) and distance +10 (Pinch met)
            const winner = order === 'pan first' ? 'pan' : 'pinch'
            const loser = winner === 'pan' ? 'pinch' : 'pan'
            expect(log.some((l) => l.startsWith(`${winner}.begin`))).toBe(true)
            expect(log.filter((l) => l.startsWith(`${loser}.fail`))).toEqual([
                `${loser}.fail arbitration`,
            ])
        }
    })

    it('a Pan that already began blocks a later Pinch: it fails with arbitration when its own criteria come', () => {
        const el = mount()
        const log: string[] = []
        const pan = use(new Pan({ ...handlers(log, 'pan') }))
        const pinch = use(new Pinch({ ...handlers(log, 'pinch') }))
        pan.attach(el)
        pinch.attach(el)
        const { A, B } = fingers(el)
        drift(B, el, 8) // Pan begins; the Pinch is excluded at the grant
        expect(log.filter((l) => l.startsWith('pinch'))).toEqual([
            'pinch.press',
            'pinch.fail arbitration',
        ])
        spread(B, el, 16)
        spread(B, el, 24)
        // the excluded Pinch stays quiet for the rest of the press
        expect(log.filter((l) => l.startsWith('pinch'))).toHaveLength(2)
        A.up(el, 100, 100, 32)
        B.up(el, 210, 110, 40)
        expect(pan.state).toBe('possible')
    })
})

describe('Pan simultaneous with Pinch: one grant each, no arbitration, no lost event (G-5.2, G-2.5)', () => {
    function setup(declared: 'pan' | 'pinch') {
        const el = mount()
        const log: string[] = []
        const pan = new Pan({ ...handlers(log, 'pan') })
        const pinch = new Pinch({ ...handlers(log, 'pinch') })
        if (declared === 'pan') pan.update({ simultaneousWith: [pinch] })
        else pinch.update({ simultaneousWith: [pan] })
        use(pan).attach(el)
        use(pinch).attach(el)
        return { el, log, pan, pinch }
    }

    for (const declared of ['pan', 'pinch'] as const)
        it(`declared on the ${declared}: both begin on one spread, the Pinch ends at the first lift, the Pan on the last`, () => {
            const { el, log, pan, pinch } = setup(declared)
            const { A, B } = fingers(el)
            spread(B, el, 8)
            expect(pan.state).toBe('began')
            expect(pinch.state).toBe('began')
            B.move(el, 220, 100, 16)
            A.move(el, 90, 100, 24)
            A.up(el, 90, 100, 32)
            B.move(el, 230, 100, 40)
            B.up(el, 230, 100, 48)
            expect(log.join('|')).not.toMatch(/arbitration/)
            expect(log.join('|')).not.toMatch(/cancel|fail/)
            // one grant each
            expect(log.filter((l) => /\.begin/.test(l))).toHaveLength(2)
            // no lost event: every move after the begin reached each recognizer that was still live
            expect(
                log.filter((l) => l.startsWith('pinch.change'))
            ).toHaveLength(2) // B 220, A 90
            expect(log.filter((l) => l.startsWith('pan.change'))).toHaveLength(
                3
            ) // B 220, A 90, B 230
            expect(terminals(log, 'pinch')).toEqual([
                expect.stringMatching(/^pinch\.end/),
            ])
            expect(terminals(log, 'pan')).toEqual([
                expect.stringMatching(/^pan\.end/),
            ])
            expect(pan.state).toBe('possible')
            expect(pinch.state).toBe('possible')
        })

    it('all three of Pan, Pinch and Rotation declared simultaneous begin on a swirl and never arbitrate', () => {
        const el = mount()
        const log: string[] = []
        const pan = new Pan({ ...handlers(log, 'pan') })
        const pinch = new Pinch({ ...handlers(log, 'pinch') })
        const rotation = new Rotation({ ...handlers(log, 'rotation') })
        pan.update({ simultaneousWith: [pinch, rotation] })
        pinch.update({ simultaneousWith: [rotation] })
        for (const r of [pan, pinch, rotation]) use(r).attach(el)
        const { A, B } = fingers(el)
        swirl(B, el, 8)
        for (const r of [pan, pinch, rotation]) expect(r.state).toBe('began')
        A.up(el, 100, 100, 16)
        B.up(el, 230, 130, 24)
        expect(log.join('|')).not.toMatch(/arbitration/)
        expect(log.filter((l) => /\.begin/.test(l))).toHaveLength(3)
        for (const name of ['pan', 'pinch', 'rotation'])
            expect(terminals(log, name)).toHaveLength(1)
    })
})

describe('waiting for failure (G-5.3)', () => {
    it('a Pan that waits for the Pinch is held while the Pinch is possible, and fails with arbitration when the Pinch begins', () => {
        const el = mount()
        const log: string[] = []
        const pinch = use(new Pinch({ ...handlers(log, 'pinch') }))
        const pan = use(
            new Pan({ ...handlers(log, 'pan'), requireFailureOf: [pinch] })
        )
        pinch.attach(el)
        pan.attach(el)
        const { A, B } = fingers(el)
        drift(B, el, 8) // Pan's criteria are met: held
        expect(pan.state).toBe('possible')
        expect(log.filter((l) => l.startsWith('pan.begin'))).toEqual([])
        spread(B, el, 16) // the Pinch begins: the held Pan fails
        expect(pinch.state).toBe('began')
        expect(log.filter((l) => l.startsWith('pan.fail'))).toEqual([
            'pan.fail arbitration',
        ])
        A.up(el, 100, 100, 24)
        B.up(el, 210, 110, 32)
        expect(terminals(log, 'pan')).toHaveLength(1)
    })

    it('a held Pan is granted when the Pinch fails (a finger lifts before the Pinch began)', () => {
        const el = mount()
        const log: string[] = []
        const pinch = use(new Pinch({ ...handlers(log, 'pinch') }))
        const pan = use(
            new Pan({ ...handlers(log, 'pan'), requireFailureOf: [pinch] })
        )
        pinch.attach(el)
        pan.attach(el)
        const { A, B } = fingers(el)
        drift(B, el, 8)
        expect(log.filter((l) => l.startsWith('pan.begin'))).toEqual([])
        A.up(el, 100, 100, 16) // the Pinch fails with pointers; the Pan is granted
        expect(log.filter((l) => l.startsWith('pinch.fail'))).toEqual([
            'pinch.fail pointers',
        ])
        expect(log.filter((l) => l.startsWith('pan.begin'))).toHaveLength(1)
        B.up(el, 200, 110, 24)
        expect(log.filter((l) => l.startsWith('pan.end'))).toHaveLength(1)
        expect(log.join('|')).not.toMatch(/arbitration/)
    })

    it('a Pinch that waits for a Rotation: the Rotation begins, the Pinch fails; a Rotation that fails releases it', () => {
        const el = mount()
        const log: string[] = []
        const rotation = use(new Rotation({ ...handlers(log, 'rotation') }))
        const pinch = use(
            new Pinch({
                ...handlers(log, 'pinch'),
                requireFailureOf: [rotation],
            })
        )
        rotation.attach(el)
        pinch.attach(el)
        const { A, B } = fingers(el)
        spread(B, el, 8) // Pinch's criteria met, held behind the possible Rotation
        expect(pinch.state).toBe('possible')
        A.up(el, 100, 100, 16) // both fail: the Rotation with pointers releases the Pinch first
        // the Pinch loses its pointer too: whichever order, one terminal each
        expect(terminals(log, 'pinch')).toHaveLength(1)
        expect(terminals(log, 'rotation')).toHaveLength(1)
        B.up(el, 210, 100, 24)
        expect(pinch.state).toBe('possible')
        expect(rotation.state).toBe('possible')
    })

    it('a requireFailureOf cycle through the two-pointer recognizers is a programmer error', () => {
        const pinch = use(new Pinch())
        const rotation = use(new Rotation())
        pinch.update({ requireFailureOf: [rotation] })
        let error: (RangeError & { code?: string }) | undefined
        try {
            rotation.update({ requireFailureOf: [pinch] })
        } catch (e) {
            error = e as RangeError & { code?: string }
        }
        expect(error).toBeInstanceOf(RangeError)
        expect(error!.code).toBe('ANI_GESTURE_RELATION_CYCLE')
    })
})
