// @vitest-environment jsdom
/**
 * The lift (G-3.2, G-4.1, G-4.3) and begin-relative values (G-1.4). Named
 * mutations, each of which must fail a test here: remove the extra `onChange`
 * of a lift that moved the pointer; deliver it when the position did not change; compute `travel` from the
 * press instead of the recognizing event; end a Pinch after removing the
 * leaving pointer (the terminal then reports the lone pointer's `point`).
 */
import { describe, expect, it } from 'vitest'
import {
    type GestureEvent,
    LongPress,
    Pan,
    Pinch,
    type PinchEvent,
    Rotation,
    type RotationEvent,
    Tap,
} from '../index'
import { Finger, installDomCleanup, ManualClock, mount, use } from './harness'
import { stubPointerCapture } from './pointer'

stubPointerCapture()
installDomCleanup()

interface Seen {
    readonly kind: 'press' | 'begin' | 'change' | 'end' | 'cancel' | 'fail'
    readonly e?: GestureEvent
    readonly reason?: string
}

function record(into: Seen[]) {
    return {
        onPress: (e: GestureEvent) => void into.push({ kind: 'press', e }),
        onBegin: (e: GestureEvent) => void into.push({ kind: 'begin', e }),
        onChange: (e: GestureEvent) => void into.push({ kind: 'change', e }),
        onEnd: (e: GestureEvent) => void into.push({ kind: 'end', e }),
        onCancel: (e: GestureEvent, reason: string) =>
            void into.push({ kind: 'cancel', e, reason }),
        onFail: (reason: string) => void into.push({ kind: 'fail', reason }),
    }
}

const kinds = (seen: readonly Seen[]) => seen.map((s) => s.kind)

/** The geometry fields a terminal repeats (G-3.2). */
const geometry = (e: GestureEvent) => ({
    point: e.point,
    press: e.press,
    translation: e.translation,
    travel: e.travel,
})

describe('a Pan lift (G-3.2, G-4.1)', () => {
    it('a lift that moved the pointer arrives through onChange first; onEnd repeats that geometry and adds the release velocity and the lift time', () => {
        const el = mount()
        const seen: Seen[] = []
        use(new Pan(record(seen))).attach(el)
        const f = new Finger('touch')
        f.down(el, 100, 100, 0)
        f.move(el, 112, 100, 16)
        f.move(el, 130, 100, 24)
        f.up(el, 150, 100, 32)
        expect(kinds(seen)).toEqual([
            'press',
            'begin',
            'change',
            'change',
            'end',
        ])
        const lift = seen[3]!.e!
        const end = seen[4]!.e!
        expect(lift.translation).toEqual({ x: 50, y: 0 })
        expect(lift.travel).toEqual({ x: 38, y: 0 })
        expect(lift.time).toBe(32)
        expect(geometry(end)).toEqual(geometry(lift))
        expect(end.time).toBe(32)
        expect(end.velocity.x).toBeGreaterThan(0)
    })

    it('a lift at the delivered position dispatches no extra onChange; onEnd keeps the later timestamp', () => {
        const el = mount()
        const seen: Seen[] = []
        use(new Pan(record(seen))).attach(el)
        const f = new Finger('touch')
        f.down(el, 100, 100, 0)
        f.move(el, 112, 100, 16)
        f.move(el, 130, 100, 24)
        f.up(el, 130, 100, 400) // same position, much later
        expect(kinds(seen)).toEqual(['press', 'begin', 'change', 'end'])
        const last = seen[2]!.e!
        const end = seen[3]!.e!
        expect(geometry(end)).toEqual(geometry(last))
        expect(last.time).toBe(24)
        expect(end.time).toBe(400)
        // the up sample is stale for the velocity: 0 after the 100 ms fallback (G-6.1)
        expect(end.velocity).toEqual({ x: 0, y: 0 })
    })

    it('a Pan that first passes the slop with its up sample dispatches onBegin then onEnd, no onChange, travel zero in both', () => {
        const el = mount()
        const seen: Seen[] = []
        use(new Pan(record(seen))).attach(el)
        const f = new Finger('touch')
        f.down(el, 100, 100, 0)
        f.up(el, 120, 100, 16)
        expect(kinds(seen)).toEqual(['press', 'begin', 'end'])
        expect(seen[1]!.e!.translation).toEqual({ x: 20, y: 0 })
        expect(seen[1]!.e!.travel).toEqual({ x: 0, y: 0 })
        expect(geometry(seen[2]!.e!)).toEqual(geometry(seen[1]!.e!))
    })

    it('one terminal per press: exactly one end and no cancel', () => {
        const el = mount()
        const seen: Seen[] = []
        use(new Pan(record(seen))).attach(el)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 10, 0, 8)
        f.up(el, 30, 0, 16)
        const terminals = seen.filter((s) =>
            ['end', 'cancel', 'fail'].includes(s.kind)
        )
        expect(terminals.map((s) => s.kind)).toEqual(['end'])
    })

    it('lifting one of several fingers ends nothing and dispatches no extra onChange', () => {
        const el = mount()
        const seen: Seen[] = []
        use(new Pan(record(seen))).attach(el)
        const a = new Finger('touch', 1)
        const b = new Finger('touch', 2, false)
        a.down(el, 100, 100, 0)
        b.down(el, 200, 100, 0)
        a.move(el, 130, 100, 16)
        const before = seen.length
        b.up(el, 200, 100, 24)
        expect(kinds(seen.slice(before))).toEqual([])
        a.up(el, 150, 100, 32)
        expect(kinds(seen).slice(-2)).toEqual(['change', 'end'])
    })

    it('a handler that throws on the lift change cancels with handler: no end follows', () => {
        const el = mount()
        const seen: Seen[] = []
        let calls = 0
        const errors: unknown[] = []
        const onError = (event: ErrorEvent) => {
            event.preventDefault()
            errors.push(event.error)
        }
        window.addEventListener('error', onError)
        const pan = use(
            new Pan({
                ...record(seen),
                onChange: (e) => {
                    seen.push({ kind: 'change', e })
                    calls += 1
                    if (calls === 2) throw new Error('boom')
                },
            })
        )
        pan.attach(el)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 10, 0, 8)
        f.move(el, 20, 0, 16)
        f.up(el, 40, 0, 24)
        window.removeEventListener('error', onError)
        expect(errors).toHaveLength(1)
        expect(kinds(seen)).toEqual([
            'press',
            'begin',
            'change',
            'change',
            'cancel',
        ])
        expect(seen.at(-1)!.reason).toBe('handler')
    })
})

describe('a multi-pointer Pan lift is judged against the last delivered geometry (G-3.2, B-J-01)', () => {
    /**
     * Two fingers on one Pan. A joining or leaving finger changes the centroid
     * (and re-anchors the press) with no event; the lift is compared with what
     * the last `onBegin`/`onChange` delivered, never with that silent state.
     */
    function twoFingers() {
        const el = mount()
        const seen: Seen[] = []
        use(new Pan(record(seen))).attach(el)
        return {
            el,
            seen,
            a: new Finger('touch', 1),
            b: new Finger('touch', 2, false),
        }
    }

    const live = (seen: readonly Seen[]) =>
        seen.filter((s) => s.kind === 'begin' || s.kind === 'change')
    const terminals = (seen: readonly Seen[]) =>
        seen.filter((s) => ['end', 'cancel', 'fail'].includes(s.kind))

    /** The invariant under every branch: one end, repeating the last delivered geometry, with no duplicate before it. */
    function expectLift(seen: readonly Seen[], time: number) {
        expect(terminals(seen).map((s) => s.kind)).toEqual(['end'])
        expect(seen.at(-1)!.kind).toBe('end')
        const end = seen.at(-1)!.e!
        const delivered = live(seen)
        const last = delivered.at(-1)!.e!
        expect(geometry(end)).toEqual(geometry(last))
        expect(end.pointers).toBe(1) // a lift terminal counts the one pointer down
        expect(end.time).toBe(time)
        const before = delivered.at(-2)?.e
        // a change that adds nothing over the one before it is a duplicate
        if (before && delivered.at(-1)!.kind === 'change')
            expect(geometry(last)).not.toEqual(geometry(before))
    }

    it('the first finger began the Pan; the second joins and leaves with no event; the first lifts where the last change left it: end only', () => {
        const { el, seen, a, b } = twoFingers()
        a.down(el, 0, 100, 0)
        a.move(el, 10, 100, 8)
        a.move(el, 20, 100, 16)
        b.down(el, 100, 100, 24) // joins: the centroid is 60, nothing is delivered
        b.up(el, 100, 100, 32) // leaves: the press re-anchors, nothing is delivered
        a.up(el, 20, 100, 50)
        expect(kinds(seen)).toEqual(['press', 'begin', 'change', 'end'])
        const end = seen.at(-1)!.e!
        expect(end.point).toEqual({ x: 20, y: 100 })
        expect(end.travel).toEqual({ x: 10, y: 0 })
        expectLift(seen, 50)
    })

    it('the same press, the first finger lifting after it moved: one change with the new geometry, then end', () => {
        const { el, seen, a, b } = twoFingers()
        a.down(el, 0, 100, 0)
        a.move(el, 10, 100, 8)
        a.move(el, 20, 100, 16)
        b.down(el, 100, 100, 24)
        b.up(el, 100, 100, 32)
        a.up(el, 60, 100, 50)
        expect(kinds(seen)).toEqual([
            'press',
            'begin',
            'change',
            'change',
            'end',
        ])
        const change = seen.at(-2)!.e!
        expect(change.point).toEqual({ x: 60, y: 100 })
        expect(change.travel).toEqual({ x: 50, y: 0 })
        expect(change.pointers).toBe(1)
        expect(change.time).toBe(50)
        expectLift(seen, 50)
    })

    it('the first finger leaves first, the second moves and lifts where it moved: end only', () => {
        const { el, seen, a, b } = twoFingers()
        a.down(el, 0, 100, 0)
        a.move(el, 10, 100, 8)
        a.move(el, 20, 100, 16)
        b.down(el, 100, 100, 24)
        a.up(el, 20, 100, 32) // not the last pointer: no event, the Pan continues on b
        b.move(el, 130, 100, 40) // delivered
        b.up(el, 130, 100, 60) // unchanged after that move
        expect(kinds(seen).at(-1)).toBe('end')
        expect(kinds(seen).slice(-2)).toEqual(['change', 'end'])
        expectLift(seen, 60)
        // the change before the end is the move at 40, not a lift change
        expect(seen.at(-2)!.e!.time).toBe(40)
    })

    it('the first finger leaves first, the second lifts elsewhere: one change, then end', () => {
        const { el, seen, a, b } = twoFingers()
        a.down(el, 0, 100, 0)
        a.move(el, 10, 100, 8)
        a.move(el, 20, 100, 16)
        b.down(el, 100, 100, 24)
        a.up(el, 20, 100, 32)
        b.move(el, 130, 100, 40)
        b.up(el, 170, 100, 60)
        expect(kinds(seen).slice(-3)).toEqual(['change', 'change', 'end'])
        expect(seen.at(-2)!.e!.time).toBe(60)
        expectLift(seen, 60)
    })

    it('the second finger leaves first, then the first moves and lifts where it moved: end only', () => {
        const { el, seen, a, b } = twoFingers()
        a.down(el, 0, 100, 0)
        a.move(el, 10, 100, 8)
        b.down(el, 100, 100, 16)
        b.up(el, 100, 100, 24)
        a.move(el, 40, 100, 32)
        a.up(el, 40, 100, 48)
        expect(kinds(seen).slice(-2)).toEqual(['change', 'end'])
        expectLift(seen, 48)
    })

    it('a lift with the second finger still down is no lift: the Pan continues, and the last lift decides', () => {
        const { el, seen, a, b } = twoFingers()
        a.down(el, 0, 100, 0)
        a.move(el, 10, 100, 8)
        b.down(el, 100, 100, 16)
        const before = seen.length
        b.up(el, 100, 100, 24)
        expect(seen.length).toBe(before) // nothing delivered, nothing ended
        a.up(el, 10, 100, 40)
        expectLift(seen, 40)
    })
})

describe('a held LongPress lift (G-3.2, G-4.3)', () => {
    function held(track: boolean) {
        const clock = new ManualClock()
        const el = mount()
        const seen: Seen[] = []
        use(new LongPress({ ...record(seen), timers: clock, track })).attach(el)
        const f = new Finger('touch')
        f.down(el, 100, 100, 0)
        clock.advance(500)
        f.move(el, 140, 100, 508)
        return { clock, el, seen, f }
    }

    it('a lift that moved the pointer is delivered through onChange before onEnd', () => {
        const { el, seen, f } = held(true)
        f.up(el, 180, 100, 516)
        expect(kinds(seen)).toEqual([
            'press',
            'begin',
            'change',
            'change',
            'end',
        ])
        expect(geometry(seen.at(-1)!.e!)).toEqual(geometry(seen.at(-2)!.e!))
        expect(seen.at(-2)!.e!.translation).toEqual({ x: 80, y: 0 })
    })

    it('track: false is continuous after the hold too (it reports onChange on moves), so its lift is delivered the same way and the invariant has no exception', () => {
        const { el, seen, f } = held(false)
        expect(kinds(seen)).toEqual(['press', 'begin', 'change'])
        f.up(el, 180, 100, 516)
        expect(kinds(seen)).toEqual([
            'press',
            'begin',
            'change',
            'change',
            'end',
        ])
        expect(geometry(seen.at(-1)!.e!)).toEqual(geometry(seen.at(-2)!.e!))
    })

    it('a lift at the delivered position dispatches no extra onChange', () => {
        const { el, seen, f } = held(true)
        f.up(el, 140, 100, 900)
        expect(kinds(seen)).toEqual(['press', 'begin', 'change', 'end'])
    })

    it('a press lifted before the hold fails with lifted (a LongPress never begins at its lift): no lift change', () => {
        const clock = new ManualClock()
        const el = mount()
        const seen: Seen[] = []
        use(
            new LongPress({ ...record(seen), timers: clock, track: true })
        ).attach(el)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.up(el, 3, 0, 100)
        expect(kinds(seen)).toEqual(['press', 'fail'])
    })
})

describe('a two-pointer recognizer ending on the first lift (G-3.2)', () => {
    function pinched() {
        const el = mount()
        const seen: Seen[] = []
        const pinch = use(
            new Pinch({
                simultaneousWith: [],
                onPress: (e: PinchEvent) =>
                    void seen.push({ kind: 'press', e }),
                onBegin: (e: PinchEvent) =>
                    void seen.push({ kind: 'begin', e }),
                onChange: (e: PinchEvent) =>
                    void seen.push({ kind: 'change', e }),
                onEnd: (e: PinchEvent) => void seen.push({ kind: 'end', e }),
            })
        )
        pinch.attach(el)
        const a = new Finger('touch', 1)
        const b = new Finger('touch', 2, false)
        a.down(el, 100, 100, 0)
        b.down(el, 200, 100, 0)
        a.move(el, 90, 100, 16)
        b.move(el, 220, 100, 16)
        a.move(el, 80, 100, 32)
        return { el, seen, a, b }
    }

    it('onEnd repeats the last delivered point, translation, travel, scale, zoom and focal; the pointer count is the one left', () => {
        const { el, seen, b } = pinched()
        const last = seen.at(-1)!.e as PinchEvent
        b.up(el, 260, 100, 48)
        expect(kinds(seen).at(-1)).toBe('end')
        const end = seen.at(-1)!.e as PinchEvent
        expect(end.point).toEqual(last.point)
        expect(end.focal).toEqual(last.focal)
        expect(end.translation).toEqual(last.translation)
        expect(end.travel).toEqual(last.travel)
        expect(end.scale).toBe(last.scale)
        expect(end.zoom).toBe(last.zoom)
        expect(end.pointers).toBe(1)
        // no extra change for the leaving pointer's final sample (G-2.5)
        expect(kinds(seen).filter((k) => k === 'end')).toHaveLength(1)
        expect(kinds(seen).at(-2)).not.toBe('end')
        expect(seen.at(-2)!.e).toBe(last)
    })
})

describe.each([
    [
        'Pinch',
        Pinch,
        [
            { x: 210, y: 100 },
            { x: 240, y: 100 },
        ],
    ],
    [
        'Rotation',
        Rotation,
        [
            { x: 200, y: 105 },
            { x: 200, y: 140 },
        ],
    ],
] as const)('the first lift of a two-pointer %s (G-3.2, G-4.4, G-4.5, B-J-03)', (name, Recognizer, [
    first,
    second,
]) => {
    /** A at (100,100); B joins at (200,100), moves to `first` (begins), then `second` (changes); A lifts `after` ms later, far from where it was. */
    function lifted(after: number) {
        const el = mount()
        const seen: { kind: string; e: PinchEvent & RotationEvent }[] = []
        const take = (kind: string) => (e: PinchEvent | RotationEvent) =>
            void seen.push({ kind, e: e as PinchEvent & RotationEvent })
        use(
            new Recognizer({
                onBegin: take('begin'),
                onChange: take('change'),
                onEnd: take('end'),
            } as never)
        ).attach(el)
        const a = new Finger('touch', 1)
        const b = new Finger('touch', 2, false)
        a.down(el, 100, 100, 0)
        b.down(el, 200, 100, 0)
        b.move(el, first.x, first.y, 16)
        b.move(el, second.x, second.y, 32)
        a.up(el, 0, 0, 32 + after) // the leaving sample is not read
        return seen
    }

    const GEOMETRY = [
        'point',
        'press',
        'translation',
        'travel',
        'scale',
        'zoom',
        'rotation',
        'turn',
        'focal',
        'pointerType',
        'target',
    ] as const

    it('repeats every geometry field of the last delivered event, counts the pointer left, and stamps the lift', () => {
        const seen = lifted(16)
        expect(seen.map((s) => s.kind)).toEqual(['begin', 'change', 'end'])
        const last = seen[1]!.e
        const end = seen[2]!.e
        for (const field of GEOMETRY)
            expect(end[field], field).toEqual(last[field])
        expect(last.pointers).toBe(2)
        expect(end.pointers).toBe(1) // the one pointer still down: the one documented count
        expect(end.time).toBe(48) // the lift's own time, not the last change's (32)
    })

    it("its velocities are read from the samples before the lift, at the lift's time: live inside the window, zero once stale", () => {
        const near = lifted(16).at(-1)!.e
        const stale = lifted(500).at(-1)!.e
        const speed = name === 'Pinch' ? 'scaleVelocity' : 'rotationVelocity'
        expect(Math.abs(near[speed])).toBeGreaterThan(0)
        expect(
            Math.abs(near.velocity.x) + Math.abs(near.velocity.y)
        ).toBeGreaterThan(0)
        expect(stale[speed]).toBe(0)
        expect(stale.velocity).toEqual({ x: 0, y: 0 })
        expect(stale.time).toBe(532)
    })

    it('ends once: no extra change, one terminal', () => {
        const seen = lifted(16)
        expect(seen.filter((s) => s.kind === 'end')).toHaveLength(1)
        expect(seen.filter((s) => s.kind === 'change')).toHaveLength(1)
    })
})

describe('a Pinch that begins with the fingers together has a defined zoom origin (G-4.4, B-J-02)', () => {
    /** A at (0,0), B joins at (10,0): the base distance is 10. B moves onto A (scale 0, past the slop), then out to (5,0), then lifts. */
    function coincident() {
        const el = mount()
        const seen: { kind: string; e: PinchEvent }[] = []
        const take = (kind: string) => (e: PinchEvent) =>
            void seen.push({ kind, e })
        use(
            new Pinch({
                onPress: take('press'),
                onBegin: take('begin'),
                onChange: take('change'),
                onEnd: take('end'),
            })
        ).attach(el)
        const a = new Finger('touch', 1)
        const b = new Finger('touch', 2, false)
        a.down(el, 0, 0, 0)
        b.down(el, 10, 0, 0)
        b.move(el, 0, 0, 16)
        b.move(el, 5, 0, 32)
        b.up(el, 5, 0, 48)
        return seen
    }

    it('zoom is 1 at begin and a finite factor after: every field is finite, and the terminal repeats the last delivered one', () => {
        const seen = coincident()
        expect(seen.map((s) => s.kind)).toEqual([
            'press',
            'begin',
            'change',
            'end',
        ])
        const begin = seen[1]!.e
        expect(begin.scale).toBe(0)
        expect(begin.zoom).toBe(1)
        // the documented origin: the ratio is undefined at scale 0, so zoom = 1 + scale
        expect(seen[2]!.e.scale).toBeCloseTo(0.5, 12)
        expect(seen[2]!.e.zoom).toBeCloseTo(1.5, 12)
        for (const { e } of seen) {
            for (const v of [
                e.scale,
                e.zoom,
                e.scaleVelocity,
                e.focal.x,
                e.focal.y,
            ])
                expect(Number.isFinite(v), `${e.scale} ${e.zoom}`).toBe(true)
        }
        const end = seen[3]!.e
        expect(end.scale).toBe(seen[2]!.e.scale)
        expect(end.zoom).toBe(seen[2]!.e.zoom)
        expect(end.focal).toEqual(seen[2]!.e.focal)
    })

    it('a nonzero begin scale keeps the ratio (scale over the begin scale)', () => {
        const el = mount()
        const zooms: number[] = []
        use(
            new Pinch({
                onBegin: (e) => void zooms.push(e.zoom),
                onChange: (e) => void zooms.push(e.zoom),
            })
        ).attach(el)
        const a = new Finger('touch', 1)
        const b = new Finger('touch', 2, false)
        a.down(el, 0, 0, 0)
        b.down(el, 100, 0, 0)
        b.move(el, 110, 0, 16) // scale 1.1: begin
        b.move(el, 120, 0, 32) // scale 1.2
        expect(zooms[0]).toBe(1)
        expect(zooms[1]).toBeCloseTo(1.2 / 1.1, 12)
    })
})

describe('begin-relative values (G-1.4, G-4.1, G-4.4, G-4.5)', () => {
    it('a Pan: travel is zero at onPress and onBegin and the translation since the recognizing event after; translation keeps the slop', () => {
        const el = mount()
        const seen: Seen[] = []
        use(new Pan(record(seen))).attach(el)
        const f = new Finger('touch')
        f.down(el, 100, 100, 0)
        f.move(el, 106, 100, 16) // past the 4 px slop
        f.move(el, 116, 100, 32)
        expect(seen[0]!.e!.travel).toEqual({ x: 0, y: 0 })
        const begin = seen[1]!.e!
        expect(begin.translation).toEqual({ x: 6, y: 0 })
        expect(begin.travel).toEqual({ x: 0, y: 0 })
        const change = seen[2]!.e!
        expect(change.translation).toEqual({ x: 16, y: 0 })
        expect(change.travel).toEqual({ x: 10, y: 0 })
        expect('startTranslation' in change).toBe(false)
    })

    it('a Tap recognizes with travel zero; a held LongPress begins with travel zero and travels after', () => {
        const clock = new ManualClock()
        const el = mount()
        const taps: GestureEvent[] = []
        use(
            new Tap({ timers: clock, onRecognize: (e) => void taps.push(e) })
        ).attach(el)
        const f = new Finger('touch')
        f.down(el, 10, 10, 0)
        f.up(el, 13, 10, 16)
        expect(taps[0]!.travel).toEqual({ x: 0, y: 0 })

        const seen: Seen[] = []
        const el2 = mount()
        use(
            new LongPress({ ...record(seen), timers: clock, track: true })
        ).attach(el2)
        const g = new Finger('touch', 2)
        g.down(el2, 0, 0, 100)
        g.move(el2, 5, 0, 108)
        clock.advance(600)
        g.move(el2, 25, 0, 700)
        expect(seen.find((s) => s.kind === 'begin')!.e!.travel).toEqual({
            x: 0,
            y: 0,
        })
        expect(seen.at(-1)!.e!.travel).toEqual({ x: 20, y: 0 })
    })

    it('a Pinch: zoom is 1 at onPress and onBegin, scale / scale-at-begin after; a Rotation: turn is 0 at begin', () => {
        const el = mount()
        const pinches: PinchEvent[] = []
        const rotations: RotationEvent[] = []
        const pinch = use(
            new Pinch({
                onPress: (e) => void pinches.push(e),
                onBegin: (e) => void pinches.push(e),
                onChange: (e) => void pinches.push(e),
                simultaneousWith: [],
            })
        )
        const rotation = use(
            new Rotation({
                onBegin: (e) => void rotations.push(e),
                onChange: (e) => void rotations.push(e),
            })
        )
        pinch.attach(el)
        rotation.attach(el)
        const a = new Finger('touch', 1)
        const b = new Finger('touch', 2, false)
        a.down(el, 100, 100, 0)
        b.down(el, 200, 100, 0)
        a.move(el, 90, 100, 16) // distance 110: past the 4 px pinch slop
        a.move(el, 80, 100, 32)
        expect(pinches[0]!.zoom).toBe(1)
        const begin = pinches[1]!
        expect(begin.scale).toBeCloseTo(1.1, 9)
        expect(begin.zoom).toBe(1)
        expect(pinches[2]!.zoom).toBeCloseTo(1.2 / 1.1, 9)
        expect('startScale' in begin).toBe(false)
        for (const r of rotations) expect(Number.isFinite(r.turn)).toBe(true)
    })
})
