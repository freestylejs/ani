// @vitest-environment jsdom
/**
 * What Pinch and Rotation share (G-3, G-4.4, G-4.5): the two-pointer helper's
 * states and terminals, its pointer budget, the press phase, coincident fingers,
 * option validation, `touch-action` and retention. The values and criteria of
 * each live in `pinch.test.ts` and `rotation.test.ts`.
 *
 * Geometry: finger A down at (100, 100), finger B at (200, 100): base distance
 * 100, base angle 0. `spread` moves B to meet Pinch's criteria (distance +10),
 * `turn` to meet Rotation's (about 0.1 rad across 100 px: 10 px of travel).
 */
import { describe, expect, it } from 'vitest'
import type { GestureRangeError } from '../errors'
import { Pan, Pinch, Rotation } from '../index'
import { PointerTracker } from '../tracker/tracker'
import { alive, collect, type Refs } from './gc'
import { Finger, installDomCleanup, ManualClock, mount, use } from './harness'
import { stubPointerCapture } from './pointer'
import { observe } from './two_finger'
import type { TwoPointerKind } from './two_finger_model'

stubPointerCapture()
installDomCleanup(() => PointerTracker.for(document).setDiagnostic(null))

interface Case {
    readonly name: 'Pinch' | 'Rotation'
    readonly kind: TwoPointerKind
    /** B moves so that the criteria are met (from B at (200, 100)). */
    meet(b: Finger, el: Element, t: number): void
    /** B moves on (after `meet`). */
    more(b: Finger, el: Element, t: number): void
}

const CASES: readonly Case[] = [
    {
        name: 'Pinch',
        kind: 'pinch',
        meet: (b, el, t) => void b.move(el, 210, 100, t),
        more: (b, el, t) => void b.move(el, 220, 100, t),
    },
    {
        name: 'Rotation',
        kind: 'rotation',
        meet: (b, el, t) => void b.move(el, 200, 110, t),
        more: (b, el, t) => void b.move(el, 200, 120, t),
    },
]

/** The window 'error' events a throwing handler reaches the host as. */
function errors(): { thrown: unknown[]; stop: () => void } {
    const thrown: unknown[] = []
    const onError = (event: ErrorEvent) => {
        event.preventDefault()
        thrown.push(event.error)
    }
    window.addEventListener('error', onError)
    return { thrown, stop: () => window.removeEventListener('error', onError) }
}

const a = () => new Finger('touch', 1, true)
const b = () => new Finger('touch', 2, false)

describe.each(CASES)('$name: states and terminals (G-3.1, G-3.4)', (c) => {
    function setup(options: Record<string, unknown> = {}) {
        const el = mount()
        const { recognizer, seen } = observe(c.kind, options)
        recognizer.attach(el)
        return { el, recognizer, seen, A: a(), B: b() }
    }
    const kinds = (seen: { kind: string }[]) => seen.map((s) => s.kind)
    /** Two fingers down at the base geometry. */
    const press = (s: ReturnType<typeof setup>) => {
        s.A.down(s.el, 100, 100, 0)
        s.B.down(s.el, 200, 100, 0)
    }

    it('possible with one finger, possible with two, began at the criteria, changed after, ended at the first lift', () => {
        const s = setup()
        const states: string[] = []
        s.A.down(s.el, 100, 100, 0)
        states.push(s.recognizer.state)
        s.B.down(s.el, 200, 100, 0)
        states.push(s.recognizer.state)
        c.meet(s.B, s.el, 8)
        states.push(s.recognizer.state)
        c.more(s.B, s.el, 16)
        states.push(s.recognizer.state)
        s.A.up(s.el, 100, 100, 24)
        states.push(s.recognizer.state)
        s.B.up(s.el, 200, 120, 32)
        states.push(s.recognizer.state)
        expect(states).toEqual([
            'possible',
            'possible',
            'began',
            'changed',
            'ended',
            'possible',
        ])
        expect(kinds(s.seen)).toEqual(['press', 'begin', 'change', 'end'])
    })

    it('the second finger lifting ends it too; the end carries one pointer', () => {
        const s = setup()
        press(s)
        c.meet(s.B, s.el, 8)
        s.B.up(s.el, 200, 110, 16)
        expect(kinds(s.seen)).toEqual(['press', 'begin', 'end'])
        expect(s.seen.at(-1)!.pointers).toBe(1)
        s.A.up(s.el, 100, 100, 24)
        expect(s.seen).toHaveLength(3)
    })

    it('one finger alone fails with pointers; so does a lift before began, of either finger', () => {
        const alone = setup()
        alone.A.down(alone.el, 100, 100, 0)
        alone.A.move(alone.el, 160, 100, 8)
        alone.A.up(alone.el, 160, 100, 16)
        expect(alone.seen).toEqual([
            expect.objectContaining({ kind: 'press' }),
            { kind: 'fail', reason: 'pointers' },
        ])

        for (const first of ['A', 'B'] as const) {
            const s = setup()
            press(s)
            s[first].up(s.el, first === 'A' ? 100 : 200, 100, 8)
            expect(s.seen.map((x) => x.reason ?? x.kind)).toEqual([
                'press',
                'pointers',
            ])
            // the other finger's moves and lift are nobody's business now
            const other = first === 'A' ? 'B' : 'A'
            s[other].move(s.el, 300, 300, 16)
            s[other].up(s.el, 300, 300, 24)
            expect(s.seen).toHaveLength(2)
            expect(s.recognizer.state).toBe('possible')
            s.recognizer.attach(null)
        }
    })

    const BEFORE: [string, (s: ReturnType<typeof setup>) => void, string][] = [
        ['a pointercancel', (s) => void s.B.cancel(s.el, 8), 'browser'],
        [
            'a window blur',
            () => void window.dispatchEvent(new Event('blur')),
            'blur',
        ],
        ['cancel()', (s) => void s.recognizer.cancel(), 'owner'],
        [
            'enabled: false',
            (s) => void s.recognizer.update({ enabled: false }),
            'owner',
        ],
        [
            'a non-finite move',
            (s) => void s.B.move(s.el, Number.NaN, 100, 8),
            'input',
        ],
    ]
    for (const [name, finish, reason] of BEFORE)
        it(`before began, ${name} fails with ${reason}: one terminal`, () => {
            const s = setup()
            press(s)
            finish(s)
            expect(
                s.seen.filter((x) => x.kind === 'fail' || x.kind === 'cancel')
            ).toEqual([{ kind: 'fail', reason }])
            expect(kinds(s.seen)).toEqual(['press', 'fail'])
            s.A.up(s.el, 100, 100, 16)
            s.B.up(s.el, 200, 100, 16)
            expect(s.seen).toHaveLength(2)
            expect(s.recognizer.state).toBe('possible')
        })

    it('before began, a detach fails with unmount', async () => {
        const s = setup()
        press(s)
        s.recognizer.attach(null)
        await Promise.resolve()
        expect(s.seen.map((x) => x.reason ?? x.kind)).toEqual([
            'press',
            'unmount',
        ])
        expect(s.recognizer.state).toBe('possible')
    })

    const AFTER: [string, (s: ReturnType<typeof setup>) => void, string][] = [
        ['a pointercancel', (s) => void s.B.cancel(s.el, 24), 'browser'],
        [
            'a window blur',
            () => void window.dispatchEvent(new Event('blur')),
            'blur',
        ],
        ['cancel()', (s) => void s.recognizer.cancel(), 'owner'],
        [
            'enabled: false',
            (s) => void s.recognizer.update({ enabled: false }),
            'owner',
        ],
        [
            'a non-finite move',
            (s) => void s.B.move(s.el, 200, Number.NaN, 24),
            'input',
        ],
        [
            'the loss of its own capture',
            (s) => void s.B.lostCapture(s.el),
            'lost-capture',
        ],
    ]
    for (const [name, finish, reason] of AFTER)
        it(`after began, ${name} cancels with ${reason}: one terminal`, () => {
            const s = setup()
            press(s)
            c.meet(s.B, s.el, 8)
            c.more(s.B, s.el, 16)
            finish(s)
            expect(
                s.seen.filter(
                    (x) =>
                        x.kind === 'cancel' ||
                        x.kind === 'end' ||
                        x.kind === 'fail'
                )
            ).toEqual([expect.objectContaining({ kind: 'cancel', reason })])
            s.A.up(s.el, 100, 100, 32)
            s.B.up(s.el, 200, 100, 32)
            expect(
                s.seen.filter((x) => x.kind === 'cancel' || x.kind === 'end')
            ).toHaveLength(1)
            expect(s.recognizer.state).toBe('possible')
        })

    it('after began, a detach cancels with unmount, releasing the captures', async () => {
        const s = setup()
        press(s)
        c.meet(s.B, s.el, 8)
        s.recognizer.attach(null)
        await Promise.resolve()
        expect(s.seen.at(-1)).toMatchObject({
            kind: 'cancel',
            reason: 'unmount',
        })
    })

    it('a throwing onPress fails with handler; a throwing onBegin or onChange cancels with handler', () => {
        const { thrown, stop } = errors()
        const press1 = setup({
            onPress: () => {
                throw new Error('press broke')
            },
        })
        press1.A.down(press1.el, 100, 100, 0)
        expect(press1.seen).toEqual([{ kind: 'fail', reason: 'handler' }])
        press1.A.up(press1.el, 100, 100, 8)

        for (const name of ['onBegin', 'onChange'] as const) {
            const s = setup({
                [name]: () => {
                    throw new Error(`${name} broke`)
                },
            })
            press(s)
            c.meet(s.B, s.el, 8)
            c.more(s.B, s.el, 16)
            expect(s.seen.filter((x) => x.kind === 'cancel')).toEqual([
                expect.objectContaining({ reason: 'handler' }),
            ])
            s.A.up(s.el, 100, 100, 24)
            s.B.up(s.el, 200, 100, 24)
            expect(s.recognizer.state).toBe('possible')
            s.recognizer.attach(null)
        }
        stop()
        expect(thrown.map((e) => (e as Error).message)).toEqual([
            'press broke',
            'onBegin broke',
            'onChange broke',
        ])
    })
})

describe.each(
    CASES
)('$name: press phase, pointer budget and participation (G-3.2, G-5.1)', (c) => {
    function setup(options: Record<string, unknown> = {}) {
        const el = mount()
        const { recognizer, seen } = observe(c.kind, options)
        recognizer.attach(el)
        return { el, recognizer, seen, A: a(), B: b() }
    }

    it('onPress runs once, at the first finger, with scale 1, rotation 0 and the focal point at that finger', () => {
        const s = setup()
        s.A.down(s.el, 120, 80, 5)
        s.B.down(s.el, 200, 100, 5)
        s.B.up(s.el, 200, 100, 10)
        // Pinch reports scale, Rotation reports rotation (the other fields are not its own)
        const own =
            c.kind === 'pinch'
                ? { scale: 1, startScale: 1, scaleVelocity: 0 }
                : { rotation: 0, startRotation: 0, rotationVelocity: 0 }
        expect(s.seen[0]).toMatchObject({
            ...own,
            kind: 'press',
            pointers: 1,
            focal: { x: 120, y: 80 },
            time: 5,
        })
        expect(s.seen.filter((x) => x.kind === 'press')).toHaveLength(1)
    })

    it('startScale and startRotation are the values at the recognizing event (1 and 0 before)', () => {
        const s = setup()
        s.A.down(s.el, 100, 100, 0)
        s.B.down(s.el, 200, 100, 0)
        c.meet(s.B, s.el, 8)
        c.more(s.B, s.el, 16)
        const [, begin, change] = s.seen
        expect(begin!.kind).toBe('begin')
        // began carries its own value as the start; a later change keeps it
        expect(change!.startScale).toBe(begin!.startScale)
        expect(change!.startRotation).toBe(begin!.startRotation)
        expect(begin!.startScale).toBe(begin!.scale)
        expect(begin!.startRotation).toBe(begin!.rotation)
    })

    it('a third finger is ignored: it never joins, changes no value and ends nothing', () => {
        const s = setup()
        const third = new Finger('touch', 3, false)
        s.A.down(s.el, 100, 100, 0)
        s.B.down(s.el, 200, 100, 0)
        third.down(s.el, 150, 300, 4)
        c.meet(s.B, s.el, 8)
        third.move(s.el, 500, 500, 12)
        c.more(s.B, s.el, 16)
        third.up(s.el, 500, 500, 20)
        expect(s.seen.map((x) => x.kind)).toEqual(['press', 'begin', 'change'])
        expect(
            s.seen.every((x) => x.pointers === undefined || x.pointers <= 2)
        ).toBe(true)
        // the focal point is the centroid of the first two fingers only
        expect(s.seen.at(-1)!.focal).toEqual(
            c.kind === 'pinch'
                ? { x: (100 + 220) / 2, y: 100 }
                : { x: (100 + 200) / 2, y: (100 + 120) / 2 }
        )
        s.A.up(s.el, 100, 100, 28)
        expect(s.seen.at(-1)!.kind).toBe('end')
    })

    it('a second finger outside the element does not join: it stays possible and fails with pointers at the lift', () => {
        const parent = mount()
        const inner = mount(parent)
        const outside = mount(parent)
        const { recognizer, seen } = observe(c.kind)
        recognizer.attach(inner)
        const A = a()
        const B = b()
        A.down(inner, 100, 100, 0)
        B.down(outside, 200, 100, 0)
        B.move(outside, 260, 100, 8)
        A.move(inner, 140, 100, 16)
        expect(recognizer.state).toBe('possible')
        expect(seen.map((x) => x.kind)).toEqual(['press'])
        A.up(inner, 140, 100, 24)
        expect(seen.map((x) => x.reason ?? x.kind)).toEqual([
            'press',
            'pointers',
        ])
        B.up(outside, 260, 100, 32)
    })

    it('a second finger on a descendant of the element joins', () => {
        const parent = mount()
        const child = mount(parent)
        const { recognizer, seen } = observe(c.kind)
        recognizer.attach(parent)
        const A = a()
        const B = b()
        A.down(parent, 100, 100, 0)
        B.down(child, 200, 100, 0)
        c.meet(B, child, 8)
        expect(recognizer.state).toBe('began')
        expect(seen.map((x) => x.kind)).toEqual(['press', 'begin'])
    })

    it('a refusing shouldReceive keeps a finger out', () => {
        const s = setup({ shouldReceive: (target: Element) => target === s.el })
        const other = mount()
        s.A.down(s.el, 100, 100, 0)
        s.B.down(other, 200, 100, 0)
        expect(s.seen.map((x) => x.kind)).toEqual(['press'])
    })

    it('coincident fingers have no direction: nothing is measured until they part, then scale starts at 1', () => {
        const s = setup()
        s.A.down(s.el, 100, 100, 0)
        s.B.down(s.el, 100, 100, 0) // distance 0 at the join
        s.B.move(s.el, 100, 100, 8) // still 0
        expect(s.recognizer.state).toBe('possible')
        // they part by 10 px: that is the base (scale 1), not a pinch of 10 px
        s.B.move(s.el, 110, 100, 16)
        expect(s.recognizer.state).toBe('possible')
        // now a real change of 10 px (Pinch) or a turn of 10 px of travel (Rotation)
        if (c.kind === 'pinch') s.B.move(s.el, 120, 100, 24)
        else s.B.move(s.el, 110, 110, 24)
        expect(s.recognizer.state).toBe('began')
        for (const x of s.seen)
            for (const v of [
                x.scale,
                x.rotation,
                x.scaleVelocity,
                x.rotationVelocity,
            ])
                if (v !== undefined) expect(Number.isFinite(v)).toBe(true)
        expect(s.seen[1]!.startScale).toBe(
            c.kind === 'pinch' ? 2 : s.seen[1]!.scale
        )
    })

    it('fingers that go down together and lift without moving measure nothing: pointers, never NaN', () => {
        const s = setup()
        s.A.down(s.el, 100, 100, 0)
        s.B.down(s.el, 100, 100, 0)
        s.A.up(s.el, 100, 100, 8)
        s.B.up(s.el, 100, 100, 8)
        expect(s.seen.map((x) => x.reason ?? x.kind)).toEqual([
            'press',
            'pointers',
        ])
    })
})

describe.each(
    CASES
)('$name: options (G-6.5), touch-action (G-5.4) and retention (G-2.7)', (c) => {
    const make = (options: Record<string, unknown> = {}) =>
        c.kind === 'pinch' ? new Pinch(options) : new Rotation(options)

    it('rejects an invalid slop or common option with ANI_GESTURE_INVALID_OPTIONS', () => {
        const bad: Record<string, unknown>[] = [
            { slop: -1 },
            { slop: Number.NaN },
            { slop: Infinity },
            { slop: '4' },
            { enabled: 1 },
            { touchAction: true },
            { simultaneousWith: 1 },
            { requireFailureOf: {} },
            { onChange: 'x' },
            { shouldReceive: 5 },
        ]
        for (const options of bad) {
            let error: GestureRangeError | undefined
            try {
                make(options)
            } catch (e) {
                error = e as GestureRangeError
            }
            expect(error, JSON.stringify(options)).toBeInstanceOf(RangeError)
            expect(error!.code).toBe('ANI_GESTURE_INVALID_OPTIONS')
        }
        const r = make()
        expect(() => r.update({ slop: -2 } as never)).toThrow(RangeError)
        expect(() => make({ slop: 0 })).not.toThrow()
    })

    it('derives touch-action none, writes nothing with touchAction: false, restores at detach', async () => {
        const el = mount()
        const r = use(make())
        r.attach(el)
        expect(el.style.getPropertyValue('touch-action')).toBe('none')
        r.attach(null)
        await Promise.resolve()
        expect(el.style.getPropertyValue('touch-action')).toBe('')
        const plain = mount()
        use(make({ touchAction: false })).attach(plain)
        expect(plain.style.getPropertyValue('touch-action')).toBe('')
    })

    it('after a detach, nothing is retained: element, recognizer and the events it saw', async () => {
        const refs = await (async () => {
            const clock = new ManualClock()
            const el = mount()
            const { recognizer, seen } = observe(c.kind, {}, false)
            recognizer.attach(el)
            const events: WeakRef<object>[] = []
            const A = a()
            const B = b()
            events.push(new WeakRef(A.down(el, 100, 100, 0)))
            events.push(new WeakRef(B.down(el, 200, 100, 0)))
            c.meet(B, el, 8)
            c.more(B, el, 16)
            events.push(new WeakRef(A.up(el, 100, 100, 24)))
            B.up(el, 200, 100, 32)
            recognizer.attach(null)
            await Promise.resolve()
            el.remove()
            void clock
            const out: Refs = {
                el: new WeakRef(el),
                recognizer: new WeakRef(recognizer),
            }
            events.forEach((e, i) => {
                out[`pointer event ${i}`] = e
            })
            expect(seen.length).toBeGreaterThan(2)
            return out
        })()
        await collect()
        expect(alive(refs)).toEqual([])
    })

    it('the recognizer is returned to possible and reusable after a full sequence', () => {
        const el = mount()
        const { recognizer, seen } = observe(c.kind)
        recognizer.attach(el)
        for (let round = 0; round < 3; round++) {
            const A = a()
            const B = b()
            const t = round * 100
            A.down(el, 100, 100, t)
            B.down(el, 200, 100, t)
            c.meet(B, el, t + 8)
            A.up(el, 100, 100, t + 16)
            B.up(el, 200, 100, t + 24)
            expect(recognizer.state).toBe('possible')
        }
        expect(seen.filter((x) => x.kind === 'begin')).toHaveLength(3)
        expect(seen.filter((x) => x.kind === 'end')).toHaveLength(3)
        expect(seen.filter((x) => x.kind === 'press')).toHaveLength(3)
    })
})

describe('the two share one helper, and differ only in their criteria', () => {
    it('a pure spread begins a Pinch and not a Rotation; a pure turn begins a Rotation and not a Pinch', () => {
        const el = mount()
        const pinch = observe('pinch')
        const rotation = observe('rotation')
        pinch.recognizer.attach(el)
        rotation.recognizer.attach(el)
        // simultaneous, so that neither excludes the other
        ;(pinch.recognizer as Pinch).update({
            simultaneousWith: [rotation.recognizer],
        })
        const A = a()
        const B = b()
        A.down(el, 100, 100, 0)
        B.down(el, 200, 100, 0)
        B.move(el, 250, 100, 8) // spread: distance 150, no turn
        expect(pinch.recognizer.state).toBe('began')
        expect(rotation.recognizer.state).toBe('possible')
        A.up(el, 100, 100, 16)
        B.up(el, 250, 100, 24)
        const el2 = mount()
        const pinch2 = observe('pinch')
        const rotation2 = observe('rotation')
        pinch2.recognizer.attach(el2)
        rotation2.recognizer.attach(el2)
        ;(pinch2.recognizer as Pinch).update({
            simultaneousWith: [rotation2.recognizer],
        })
        const C = new Finger('touch', 5, true)
        const D = new Finger('touch', 6, false)
        C.down(el2, 100, 100, 100)
        D.down(el2, 200, 100, 100)
        // a quarter turn on a circle of radius 100: the distance never changes
        for (let i = 1; i <= 9; i++) {
            const angle = (i * Math.PI) / 18
            D.move(
                el2,
                100 + 100 * Math.cos(angle),
                100 + 100 * Math.sin(angle),
                100 + i * 8
            )
        }
        expect(rotation2.recognizer.state).not.toBe('possible')
        expect(pinch2.recognizer.state).toBe('possible')
    })

    it('Pan is the control: it needs neither a second finger nor a distance', () => {
        const el = mount()
        const log: string[] = []
        use(new Pan({ onBegin: () => void log.push('pan') })).attach(el)
        const A = a()
        A.down(el, 0, 0, 0)
        A.move(el, 20, 0, 8)
        expect(log).toEqual(['pan'])
    })
})

describe.each(CASES)('$name: one event object per dispatch (G-1.4)', (c) => {
    it('is frozen, carries the common fields and its own, and its focal is its point', () => {
        const el = mount()
        const events: Record<string, unknown>[] = []
        const take = (event: unknown) =>
            void events.push(event as Record<string, unknown>)
        const recognizer = use(
            c.kind === 'pinch'
                ? new Pinch({ onPress: take, onBegin: take, onChange: take })
                : new Rotation({ onPress: take, onBegin: take, onChange: take })
        )
        recognizer.attach(el)
        const A = a()
        const B = b()
        A.down(el, 100, 100, 0)
        B.down(el, 200, 100, 0)
        c.meet(B, el, 8)
        c.more(B, el, 16)
        const own =
            c.kind === 'pinch'
                ? ['scale', 'zoom', 'scaleVelocity', 'focal']
                : ['rotation', 'turn', 'rotationVelocity', 'focal']
        expect(events).toHaveLength(3)
        for (const event of events) {
            expect(Object.isFrozen(event)).toBe(true)
            expect(Object.keys(event)).toEqual([
                'point',
                'press',
                'translation',
                'travel',
                'velocity',
                'pointerType',
                'pointers',
                'target',
                'time',
                ...own,
            ])
            expect(event.focal).toBe(event.point)
            const point = event.point as { x: number; y: number }
            const press = event.press as { x: number; y: number }
            expect(event.translation).toEqual({
                x: point.x - press.x,
                y: point.y - press.y,
            })
            expect(event.target).toBe(el)
        }
        // the press is the first finger's; the begin and the change have both
        expect(events.map((event) => event.pointers)).toEqual([1, 2, 2])
        // travel is zero at the press and the begin, the shared object, and moves after
        expect(events[0]!.travel).toBe(events[1]!.travel)
        expect(events[2]!.travel).not.toEqual({ x: 0, y: 0 })
        A.up(el, 100, 100, 24)
        B.up(el, 200, 120, 32)
    })
})
