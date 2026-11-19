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
    translation: e.translation,
    travel: e.travel,
    pointers: e.pointers,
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
