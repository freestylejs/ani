// @vitest-environment jsdom
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { GestureArena } from '../arena/arena'
import { LongPress, Pan, Pinch, Rotation, Tap } from '../index'
import type { TrackedPointer } from '../tracker/pointer'
import { PointerTracker } from '../tracker/tracker'
import { PACKAGE_VERSION } from '../version'
import {
    Finger,
    handlers,
    installDomCleanup,
    ManualClock,
    mount,
    propertyRuns,
    seeded,
    use,
} from './harness'
import { captures, pointerEvent, stubPointerCapture } from './pointer'

let failCapture: 'none' | 'notfound' | 'refused' = 'none'
stubPointerCapture({ throwOnSet: () => failCapture === 'notfound' })
installDomCleanup(() => {
    failCapture = 'none'
    PointerTracker.for(document).setDiagnostic(null)
    Reflect.deleteProperty(document, 'visibilityState')
})

const reports: { code: string; detail: Readonly<Record<string, unknown>> }[] =
    []
const watch = () => {
    reports.length = 0
    PointerTracker.for(document).setDiagnostic((code, detail) =>
        reports.push({ code, detail })
    )
}

/** A Pan on a fresh element, logging every handler. */
function panOn(
    options: ConstructorParameters<typeof Pan>[0] = {},
    el: HTMLElement = mount()
) {
    const log: string[] = []
    const pan = use(new Pan({ ...handlers(log), ...options }))
    pan.attach(el)
    return { el, log, pan }
}

/** Drags 0 -> 20 px in 4 px steps from (100, 100): the Pan begins at the second step. */
function drag(f: Finger, el: Element, t0 = 0) {
    f.down(el, 100, 100, t0)
    f.move(el, 104, 100, t0 + 8)
    f.move(el, 112, 100, t0 + 16)
    f.move(el, 120, 100, t0 + 24)
}

describe('listeners (G-2.2)', () => {
    it('has none before an attach, one capture-phase set on the first, and none after the last detach', async () => {
        const add = vi.spyOn(document, 'addEventListener')
        const remove = vi.spyOn(document, 'removeEventListener')
        const winAdd = vi.spyOn(window, 'addEventListener')
        expect(add).not.toHaveBeenCalled()
        const a = panOn()
        const types = add.mock.calls.map(([type]) => type).sort()
        expect(types).toEqual([
            'lostpointercapture',
            'pointercancel',
            'pointerdown',
            'pointermove',
            'pointerup',
            'visibilitychange',
        ])
        for (const [type, , options] of add.mock.calls)
            if (type !== 'visibilitychange')
                expect(
                    options === true ||
                        (options as { capture?: boolean }).capture
                ).toBe(true)
        expect(winAdd.mock.calls.map(([type]) => type)).toContain('blur')
        // a second recognizer adds no listener of its own
        const before = add.mock.calls.length
        panOn()
        expect(add.mock.calls.length).toBe(before)
        // the click, contextmenu and selectstart listeners exist only on demand
        expect(types).not.toContain('click')
        expect(types).not.toContain('contextmenu')
        // detach both: every listener is removed
        a.pan.attach(null)
        await Promise.resolve()
        expect(remove).not.toHaveBeenCalled()
        for (const r of [...document.querySelectorAll('div')]) r.remove()
        // (the second pan is still attached; detach it through the cleanup path)
    })

    it('removes every listener it added once the last recognizer detaches', async () => {
        const add = vi.spyOn(document, 'addEventListener')
        const remove = vi.spyOn(document, 'removeEventListener')
        const { pan } = panOn()
        pan.attach(null)
        await Promise.resolve()
        expect(remove.mock.calls.map(([type]) => type).sort()).toEqual(
            add.mock.calls.map(([type]) => type).sort()
        )
    })

    it('sees pointerdown before an element handler, even one that stops propagation', () => {
        const { el, log } = panOn()
        el.addEventListener('pointerdown', (event) => event.stopPropagation())
        new Finger('touch').down(el, 1, 1, 0)
        expect(log).toEqual(['press'])
    })

    it('has no tracker work for an unattached document and PointerTracker.for is one per document', () => {
        expect(PointerTracker.for(document)).toBe(PointerTracker.for(document))
        const other = document.implementation.createHTMLDocument('')
        expect(PointerTracker.for(other)).not.toBe(PointerTracker.for(document))
    })
})

describe('press origin, translation and startTranslation (D-G18)', () => {
    it('translation is point - press at every event, including began; startTranslation is the recognizing event', () => {
        const events: {
            kind: string
            translation: number
            start: number
            press: number
        }[] = []
        const { el } = panOn({
            onBegin: (e) =>
                events.push({
                    kind: 'begin',
                    translation: e.translation.x,
                    start: e.translation.x - e.travel.x,
                    press: e.press.x,
                }),
            onChange: (e) =>
                events.push({
                    kind: 'change',
                    translation: e.translation.x,
                    start: e.translation.x - e.travel.x,
                    press: e.press.x,
                }),
        })
        const f = new Finger('touch')
        f.down(el, 100, 100, 0)
        f.move(el, 103, 100, 8) // under the 4 px slop: nothing
        expect(events).toEqual([])
        f.move(el, 110, 100, 16) // the recognizing event: 10 px from the press
        f.move(el, 120, 100, 24)
        expect(events).toEqual([
            { kind: 'begin', translation: 10, start: 10, press: 100 },
            { kind: 'change', translation: 20, start: 10, press: 100 },
        ])
    })

    it('reports the dispatched position at began, not an earlier coalesced one', () => {
        const { el, log } = panOn()
        const f = new Finger('touch')
        f.down(el, 100, 100, 0)
        f.move(el, 109, 100, 24, {
            coalesced: [
                { x: 102, y: 100, time: 8 },
                { x: 106, y: 100, time: 16 },
            ],
        })
        // the criteria met at the second coalesced sample (6 px); the event is the dispatched one
        expect(log).toEqual(['press', 'begin 9,0'])
    })

    it('ends with the up sample included: translation and velocity at the lift', () => {
        const ends: { x: number; vx: number }[] = []
        const { el } = panOn({
            onEnd: (e) => ends.push({ x: e.translation.x, vx: e.velocity.x }),
        })
        const f = new Finger('touch')
        drag(f, el)
        f.up(el, 128, 100, 32)
        // history: 100 (t0), 104, 112, 120, 128 (t32): window 32 -> base t0: 28 px / 32 ms
        expect(ends).toEqual([{ x: 28, vx: (28 / 32) * 1000 }])
    })

    it('a coalesced sample from another pointer, or later than the event, is not a sample', () => {
        const { el, log } = panOn()
        const f = new Finger('touch')
        f.down(el, 100, 100, 0)
        f.move(el, 101, 100, 10, {
            coalesced: [
                { x: 150, y: 100, time: 5, id: 99 },
                { x: 150, y: 100, time: 20 },
            ],
        })
        expect(log).toEqual(['press'])
    })

    it('survives a getCoalescedEvents that throws or is missing', () => {
        const { el, log } = panOn()
        const f = new Finger('touch')
        f.down(el, 100, 100, 0)
        f.move(el, 104, 100, 8, { failCoalesced: true })
        f.move(el, 110, 100, 16, { noCoalesced: true })
        expect(log).toEqual(['press', 'begin 4,0', 'change 10,0'])
    })

    it('a move dispatched from a handler does not overwrite the samples still being delivered (G-11.2 reuse)', () => {
        // The samples of a move live in reused buffers; a nested move (here
        // another pointer's, from inside an onChange) gets buffers of its own,
        // so the members after the handler still read the outer move's samples.
        const outer = mount()
        const other = mount()
        const second = new Finger('touch', 2, false)
        const log: string[] = []
        const a = use(
            new Pan({
                onChange: () => {
                    log.push('a')
                    if (log.length > 1) return
                    second.move(other, 900, 900, 30, {
                        coalesced: [{ x: 800, y: 800, time: 28 }],
                    })
                },
            })
        )
        const b = use(
            new Pan({
                onChange: (e) => log.push(`b ${e.point.x},${e.point.y}`),
                simultaneousWith: [a],
            })
        )
        const c = use(new Pan({ onBegin: (e) => log.push(`c ${e.point.x}`) }))
        a.attach(outer)
        b.attach(outer)
        c.attach(other)
        const first = new Finger('touch', 1)
        first.down(outer, 100, 100, 0)
        second.down(other, 0, 0, 0) // after: a primary down ends other touches
        first.move(outer, 110, 100, 8)
        first.move(outer, 130, 100, 24, {
            coalesced: [{ x: 120, y: 100, time: 16 }],
        })
        // a's handler ran the nested move (c began on it) before b read the
        // outer move's samples
        expect(log).toEqual(['a', 'c 900', 'b 130,100'])
        expect(b.state).toBe('changed')
    })
})

describe('samples: criteria use every position (G-2.4)', () => {
    it('named mutation "collapse equal-time positions in displacement": an out-and-back inside one timestamp still fails a Tap', () => {
        // The velocity history collapses equal times (the latest position wins), but the
        // recognition criteria read every dispatched and coalesced position. If the
        // displacement were read from the collapsed history, the 30 px excursion
        // below would vanish and this Tap would recognize.
        const log: string[] = []
        const tap = use(
            new Tap({ ...handlers(log), onRecognize: () => log.push('tap') })
        )
        const el = mount()
        tap.attach(el)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 0, 0, 5, { coalesced: [{ x: 30, y: 0, time: 5 }] })
        f.up(el, 0, 0, 10)
        expect(log).toEqual(['press', 'fail slop'])
    })
})

describe('pointer types and their slops (G-4.1 table)', () => {
    const cases: [string, number][] = [
        ['touch', 4],
        ['mouse', 6],
        ['pen', 4],
    ]
    for (const [kind, slop] of cases)
        it(`${kind}: no begin at ${slop - 0.01} px, begin at ${slop} px`, () => {
            const { el, log } = panOn()
            const f = new Finger(kind as 'touch')
            f.down(el, 0, 0, 0)
            f.move(el, slop - 0.01, 0, 8)
            expect(log).toEqual(['press'])
            f.move(el, slop, 0, 16)
            expect(log).toEqual(['press', `begin ${slop},0`])
        })

    it('an unknown pointerType reads as mouse (6 px), and no user agent is read', () => {
        const { el, log } = panOn()
        el.dispatchEvent(
            pointerEvent('pointerdown', 0, 0, 0, { kind: 'pencil-9000' })
        )
        el.dispatchEvent(
            pointerEvent('pointermove', 5, 0, 8, { kind: 'pencil-9000' })
        )
        expect(log).toEqual(['press'])
        el.dispatchEvent(
            pointerEvent('pointermove', 6, 0, 16, { kind: 'pencil-9000' })
        )
        expect(log).toEqual(['press', 'begin 6,0'])
    })
})

describe('capture (G-2.3)', () => {
    it('none before recognition, explicit at began on the recognizer element, released at the end', () => {
        const parent = mount()
        const child = mount(parent)
        const { log } = panOn({}, parent)
        const f = new Finger('touch')
        f.down(child, 100, 100, 0)
        expect(captures.get(parent)).toBeUndefined()
        expect(captures.get(child)).toBeUndefined()
        f.move(child, 103, 100, 8)
        expect(captures.get(parent)).toBeUndefined()
        f.move(child, 112, 100, 16)
        expect(captures.get(parent)).toBe(1)
        expect(captures.get(child)).toBeUndefined()
        f.up(child, 120, 100, 24)
        expect(captures.get(parent)).toBeUndefined()
        // the lift moved the pointer: it is delivered through onChange first (G-3.2)
        expect(log).toEqual(['press', 'begin 12,0', 'change 20,0', 'end 20,0'])
    })

    it('is released at the end whatever the reason', () => {
        for (const finish of [
            (f: Finger, el: Element) => f.cancel(el, 40),
            () => window.dispatchEvent(new Event('blur')),
        ]) {
            const { el, pan } = panOn()
            const f = new Finger('touch')
            drag(f, el)
            expect(captures.get(el)).toBe(1)
            finish(f, el)
            expect(captures.get(el)).toBeUndefined()
            pan.attach(null)
        }
    })

    it('a Tap never captures', () => {
        const set = vi.spyOn(Element.prototype, 'setPointerCapture')
        const el = mount()
        const tap = use(new Tap({ onRecognize: () => undefined }))
        tap.attach(el)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.up(el, 0, 0, 20)
        expect(set).not.toHaveBeenCalled()
    })

    it('a NotFoundError at capture ends the pointer with the browser reason', () => {
        const { el, log } = panOn()
        const f = new Finger('touch')
        f.down(el, 100, 100, 0)
        failCapture = 'notfound'
        f.move(el, 112, 100, 16)
        // Capture precedes `began`: the press fails with the browser's reason, so no
        // onCancel arrives without an onBegin.
        expect(log).toEqual(['press', 'fail browser'])
        expect(captures.get(el)).toBeUndefined()
    })

    it('a refused capture is reported and the gesture continues on the document stream', () => {
        watch()
        const { el, log } = panOn()
        vi.spyOn(Element.prototype, 'setPointerCapture').mockImplementation(
            () => {
                throw new DOMException('refused', 'InvalidStateError')
            }
        )
        const f = new Finger('pen')
        f.down(el, 100, 100, 0)
        f.move(el, 112, 100, 16)
        f.move(el, 130, 100, 24)
        f.up(el, 140, 100, 32)
        expect(log).toEqual([
            'press',
            'begin 12,0',
            'change 30,0',
            'change 40,0',
            'end 40,0',
        ])
        expect(reports).toEqual([
            {
                code: 'ANI_DEV_GESTURE_CAPTURE_REFUSED',
                detail: {
                    participant: 'div',
                    pointerType: 'pen',
                    error: 'InvalidStateError',
                },
            },
        ])
    })

    it('takes the first capture of a pointer: a second recognizer on another element does not take it', () => {
        const parent = mount()
        const child = mount(parent)
        const inner = panOn({}, child)
        const outer = panOn({ simultaneousWith: [inner.pan] }, parent)
        const f = new Finger('touch')
        drag(f, child)
        expect(captures.get(child)).toBe(1)
        expect(captures.get(parent)).toBeUndefined()
        expect(outer.log).toContain('begin 4,0')
    })
})

describe('pointer end: exactly once, never from (0, 0) (G-2.1, G-2.4)', () => {
    it('pointercancel before began fails with the browser reason', () => {
        const { el, log } = panOn()
        const f = new Finger('touch')
        f.down(el, 100, 100, 0)
        f.cancel(el)
        expect(log).toEqual(['press', 'fail browser'])
    })

    it('named mutation "read the cancel coordinates": pointercancel at (0, 0) never moves the point, nor the velocity', () => {
        // The cancel carries (0, 0) on iPadOS. If the tracker read it as a position, the
        // point would jump to (0, 0) and the velocity would read about -10 000 px/s.
        const cancelled: {
            x: number
            y: number
            vx: number
            reason: string
        }[] = []
        const { el } = panOn({
            onCancel: (e, reason) =>
                cancelled.push({
                    x: e.point.x,
                    y: e.point.y,
                    vx: e.velocity.x,
                    reason,
                }),
        })
        const f = new Finger('touch')
        // 1 px/ms to the right
        f.down(el, 100, 100, 0)
        f.move(el, 116, 100, 16)
        f.move(el, 132, 100, 32)
        f.cancel(el, 40)
        expect(cancelled).toHaveLength(1)
        expect(cancelled[0]).toMatchObject({
            x: 132,
            y: 100,
            reason: 'browser',
        })
        // velocity at the cancel time 40: newest sample t32 is within the memory; same law
        expect(cancelled[0]!.vx).toBeCloseTo(1000, 6)
    })

    it('lostpointercapture of the tracker own capture cancels with lost-capture, from the last sample', () => {
        const cancelled: { x: number; reason: string }[] = []
        const { el } = panOn({
            onCancel: (e, reason) => cancelled.push({ x: e.point.x, reason }),
        })
        const f = new Finger('touch')
        drag(f, el)
        f.lostCapture(el)
        expect(cancelled).toEqual([{ x: 120, reason: 'lost-capture' }])
    })

    it('ignores a lostpointercapture before any explicit capture (implicit touch capture)', () => {
        const { el, log } = panOn()
        const f = new Finger('touch')
        f.down(el, 100, 100, 0)
        f.lostCapture(el)
        f.move(el, 112, 100, 16)
        expect(log).toEqual(['press', 'begin 12,0'])
    })

    it('ignores a lostpointercapture whose target is not the capture element', () => {
        const parent = mount()
        const child = mount(parent)
        const { log } = panOn({}, parent)
        const f = new Finger('touch')
        drag(f, child)
        f.lostCapture(child)
        expect(log.at(-1)).toBe('change 20,0')
        f.lostCapture(parent)
        expect(log.at(-1)).toBe('cancel lost-capture')
    })

    it('its own release of the capture at the end does not end anything twice', () => {
        const { el, log } = panOn()
        const f = new Finger('touch')
        drag(f, el)
        f.up(el, 128, 100, 32)
        expect(
            log.filter((l) => l.startsWith('end') || l.startsWith('cancel'))
        ).toHaveLength(1)
    })

    it('a window blur cancels a live press and fails a waiting one, with the blur reason', () => {
        const live = panOn()
        const f = new Finger('touch')
        drag(f, live.el)
        window.dispatchEvent(new Event('blur'))
        expect(live.log.at(-1)).toBe('cancel blur')
        const waiting = panOn()
        new Finger('touch', 2).down(waiting.el, 0, 0, 100)
        window.dispatchEvent(new Event('blur'))
        expect(waiting.log).toEqual(['press', 'fail blur'])
    })

    it('a hidden document is a blur; a visible one is not', () => {
        const { el, log } = panOn()
        const f = new Finger('touch')
        drag(f, el)
        document.dispatchEvent(new Event('visibilitychange'))
        expect(log.at(-1)).toBe('change 20,0')
        Object.defineProperty(document, 'visibilityState', {
            configurable: true,
            get: () => 'hidden',
        })
        document.dispatchEvent(new Event('visibilitychange'))
        expect(log.at(-1)).toBe('cancel blur')
    })

    it('a pointerup of an unknown pointer, and a second terminal event, do nothing', () => {
        const { el, log } = panOn()
        const f = new Finger('touch')
        f.up(el, 1, 1, 0)
        f.cancel(el)
        expect(log).toEqual([])
        drag(f, el)
        f.up(el, 128, 100, 32)
        f.up(el, 128, 100, 33)
        f.cancel(el, 34)
        expect(log.filter((l) => /^(end|cancel|fail)/.test(l))).toEqual([
            'end 28,0',
        ])
    })

    it('a pointer end re-entered from a handler cannot end it twice', () => {
        const log: string[] = []
        const el = mount()
        const f = new Finger('touch')
        const pan = use(
            new Pan({
                ...handlers(log),
                onEnd: (e) => {
                    log.push(`end ${e.translation.x}`)
                    f.cancel(el, 99) // a re-entrant cancel after the terminal state is recorded
                },
            })
        )
        pan.attach(el)
        drag(f, el)
        f.up(el, 128, 100, 32)
        expect(log.filter((l) => /^(end|cancel|fail)/.test(l))).toEqual([
            'end 28',
        ])
    })
})

describe('unusable input ends the pointer with the input reason (G-2.1)', () => {
    it('a non-finite move coordinate or timestamp', () => {
        for (const bad of [
            (f: Finger, el: Element) => f.move(el, Number.NaN, 0, 16),
            (f: Finger, el: Element) => f.move(el, 0, Infinity, 16),
            (f: Finger, el: Element) => f.move(el, 0, 0, Number.NaN),
        ]) {
            const { el, log, pan } = panOn()
            const f = new Finger('touch')
            f.down(el, 100, 100, 0)
            bad(f, el)
            expect(log).toEqual(['press', 'fail input'])
            pan.attach(null)
        }
    })

    it('a non-finite coalesced sample', () => {
        const { el, log } = panOn()
        const f = new Finger('touch')
        f.down(el, 100, 100, 0)
        f.move(el, 101, 100, 16, {
            coalesced: [{ x: Number.NaN, y: 0, time: 8 }],
        })
        expect(log).toEqual(['press', 'fail input'])
    })

    it('a live Pan is cancelled with input', () => {
        const { el, log } = panOn()
        const f = new Finger('touch')
        drag(f, el)
        f.move(el, Number.NaN, 100, 40)
        expect(log.at(-1)).toBe('cancel input')
    })

    it('a non-finite pointerup ends with input; a non-finite pointerdown never starts a press', () => {
        const { el, log } = panOn()
        const f = new Finger('touch')
        f.down(el, 100, 100, 0)
        f.up(el, Number.NaN, 100, 20)
        expect(log).toEqual(['press', 'fail input'])
        f.down(el, Number.NaN, 0, 30)
        f.down(el, 0, 0, Number.NaN)
        expect(log).toEqual(['press', 'fail input'])
    })
})

describe('stale pointers and pointer types (G-2.6)', () => {
    it('a primary pointerdown ends every tracked pointer of the same type with input', () => {
        const { el, log } = panOn()
        new Finger('touch', 1).down(el, 0, 0, 0)
        new Finger('touch', 2).down(el, 5, 5, 100) // primary: the first finger's up was lost
        expect(log).toEqual(['press', 'fail input', 'press'])
    })

    it('the same pointerId going down again ends the earlier press', () => {
        const { el, log } = panOn()
        const f = new Finger('touch', 1, false)
        f.down(el, 0, 0, 0)
        f.down(el, 5, 5, 100)
        expect(log).toEqual(['press', 'fail input', 'press'])
    })

    it('a non-primary pointer reaps nothing, and a pen down does not end a finger', () => {
        const live = panOn({ maxPointers: 2 })
        new Finger('touch', 1).down(live.el, 0, 0, 0)
        new Finger('touch', 2, false).down(live.el, 50, 0, 10)
        expect(live.log).toEqual(['press'])
        const other = panOn()
        new Finger('touch', 1).down(other.el, 0, 0, 0)
        new Finger('pen', 3).down(other.el, 50, 0, 10)
        expect(other.log).toEqual(['press'])
    })
})

describe('mouse hover and buttons (G-2.1)', () => {
    it('a hover move (buttons 0) during a mouse press is not a sample', () => {
        const { el, log } = panOn()
        const f = new Finger('mouse')
        f.down(el, 100, 100, 0)
        f.move(el, 300, 300, 8, { buttons: 0 })
        expect(log).toEqual(['press'])
        f.move(el, 110, 100, 16)
        // the translation is from the press, not from the hover position
        expect(log).toEqual(['press', 'begin 10,0'])
    })

    it('a mouse move with no press starts nothing, and a non-primary button does not press', () => {
        const { el, log } = panOn()
        const f = new Finger('mouse')
        f.move(el, 5, 5, 0, { buttons: 0 })
        f.down(el, 5, 5, 8, { button: 2, buttons: 2 })
        expect(log).toEqual([])
    })

    it('a touch move with buttons 0 is still a sample', () => {
        const { el, log } = panOn()
        const f = new Finger('touch')
        f.down(el, 100, 100, 0)
        f.move(el, 112, 100, 16, { buttons: 0 })
        expect(log).toEqual(['press', 'begin 12,0'])
    })
})

describe('mouse and pen default prevention (G-5.5)', () => {
    it('is prevented for a dragging participant, for mouse and pen, never for touch', () => {
        for (const [kind, prevented] of [
            ['mouse', true],
            ['pen', true],
            ['touch', false],
        ] as const) {
            const { el, pan } = panOn()
            const down = new Finger(kind).down(el, 0, 0, 0)
            expect(down.defaultPrevented).toBe(prevented)
            pan.attach(null)
        }
    })

    it('is not prevented for a Tap, a plain LongPress, or a press no recognizer takes', () => {
        const el = mount()
        use(new Tap()).attach(el)
        expect(new Finger('mouse').down(el, 0, 0, 0).defaultPrevented).toBe(
            false
        )
        const lp = use(new LongPress({ timers: new ManualClock() }))
        const el2 = mount()
        lp.attach(el2)
        expect(new Finger('mouse', 2).down(el2, 0, 0, 0).defaultPrevented).toBe(
            false
        )
        const refusing = mount()
        use(new Pan({ shouldReceive: () => false })).attach(refusing)
        expect(
            new Finger('mouse', 3).down(refusing, 0, 0, 0).defaultPrevented
        ).toBe(false)
        const outside = mount()
        expect(
            new Finger('mouse', 4).down(outside, 0, 0, 0).defaultPrevented
        ).toBe(false)
    })

    it('is prevented for a LongPress with track', () => {
        const el = mount()
        use(new LongPress({ track: true, timers: new ManualClock() })).attach(
            el
        )
        expect(new Finger('mouse').down(el, 0, 0, 0).defaultPrevented).toBe(
            true
        )
    })
})

describe('the click after a drag (G-5.6)', () => {
    const click = (el: Element, detail = 1) => {
        const event = new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            detail,
        })
        const reached = vi.fn()
        el.addEventListener('click', reached, { once: true })
        el.dispatchEvent(event)
        return {
            prevented: event.defaultPrevented,
            reached: reached.mock.calls.length > 0,
        }
    }

    function dragAndLift(el: Element, kind: 'touch' | 'mouse' = 'mouse') {
        const f = new Finger(kind)
        drag(f, el)
        f.up(el, 128, 100, 32)
    }

    it('cancels exactly one click with detail > 0 inside the participant, and stops its propagation', () => {
        const { el } = panOn()
        dragAndLift(el)
        expect(click(el)).toEqual({ prevented: true, reached: false })
        expect(click(el)).toEqual({ prevented: false, reached: true })
    })

    it('cancels a click on a descendant of the participant element', () => {
        const { el } = panOn()
        const child = mount(el)
        dragAndLift(child)
        expect(click(child).prevented).toBe(true)
    })

    it('cancels the click of what holds the participant and the place the drag ended, as WebKit sends it', () => {
        const { el } = panOn()
        dragAndLift(el)
        expect(click(document.body)).toEqual({
            prevented: true,
            reached: false,
        })
        expect(click(document.body).prevented).toBe(false)
    })

    it('never cancels a keyboard click (detail 0), which leaves the canceller armed', () => {
        const { el } = panOn()
        dragAndLift(el)
        expect(click(el, 0)).toEqual({ prevented: false, reached: true })
        expect(click(el, 1).prevented).toBe(true)
    })

    it('does not cancel a click outside the participant elements', () => {
        const { el } = panOn()
        const outside = mount()
        dragAndLift(el)
        expect(click(outside).prevented).toBe(false)
        expect(click(el).prevented).toBe(true)
    })

    it('disarms at the next pointerdown', () => {
        const { el } = panOn()
        dragAndLift(el)
        new Finger('touch', 5).down(document.body, 0, 0, 100)
        expect(click(el).prevented).toBe(false)
    })

    it('disarms 300 ms after the arming pointerup', () => {
        vi.useFakeTimers()
        const { el } = panOn()
        dragAndLift(el)
        vi.advanceTimersByTime(299)
        expect(click(el).prevented).toBe(true)
        dragAndLift(el)
        vi.advanceTimersByTime(300)
        expect(click(el).prevented).toBe(false)
    })

    it('pointercancel arms nothing', () => {
        const { el } = panOn()
        const f = new Finger('touch')
        drag(f, el)
        f.cancel(el, 40)
        expect(click(el).prevented).toBe(false)
    })

    it('a Pan that failed before began arms nothing; a Tap arms nothing', () => {
        const { el } = panOn()
        const f = new Finger('mouse')
        f.down(el, 0, 0, 0)
        f.up(el, 1, 0, 20)
        expect(click(el).prevented).toBe(false)
        const tapEl = mount()
        use(new Tap()).attach(tapEl)
        f.down(tapEl, 0, 0, 100)
        f.up(tapEl, 0, 0, 120)
        expect(click(tapEl).prevented).toBe(false)
    })

    it('a LongPress arms after its hold, with or without track', () => {
        for (const track of [false, true]) {
            const clock = new ManualClock()
            const el = mount()
            const lp = use(new LongPress({ timers: clock, track }))
            lp.attach(el)
            const f = new Finger('mouse')
            f.down(el, 0, 0, 0)
            clock.advance(500)
            f.up(el, 0, 0, 600)
            expect(click(el).prevented).toBe(true)
        }
    })

    it('a LongPress lifted before its hold arms nothing', () => {
        const clock = new ManualClock()
        const el = mount()
        use(new LongPress({ timers: clock })).attach(el)
        const f = new Finger('mouse')
        f.down(el, 0, 0, 0)
        clock.advance(100)
        f.up(el, 0, 0, 100)
        expect(click(el).prevented).toBe(false)
    })

    it('removes the click listener when it disarms', () => {
        const remove = vi.spyOn(document, 'removeEventListener')
        const { el } = panOn()
        dragAndLift(el)
        click(el)
        expect(remove.mock.calls.some(([type]) => type === 'click')).toBe(true)
    })
})

describe('duplicate package copy (G-2.2)', () => {
    const SLOT = Symbol.for('@freestylejs/ani-gesture.tracker')

    it('is reported to a sink, with both versions, and never blocked', () => {
        const foreign = document.implementation.createHTMLDocument('')
        ;(foreign as unknown as Record<symbol, unknown>)[SLOT] = {
            version: '9.9.9',
        }
        const tracker = PointerTracker.for(foreign)
        const seen: [string, unknown][] = []
        tracker.setDiagnostic((code, detail) => seen.push([code, detail]))
        expect(seen).toEqual([
            [
                'ANI_DEV_GESTURE_DUPLICATE_COPY',
                { versions: ['9.9.9', PACKAGE_VERSION] },
            ],
        ])
        // not blocked: the other copy's slot is untouched and this copy still has its tracker
        expect(
            (foreign as unknown as Record<symbol, { version: string }>)[SLOT]!
                .version
        ).toBe('9.9.9')
        expect(PointerTracker.for(foreign)).toBe(tracker)
    })

    it('a lone copy reports nothing, and its slot carries the package version', () => {
        const fresh = document.implementation.createHTMLDocument('')
        const tracker = PointerTracker.for(fresh)
        const seen: unknown[] = []
        tracker.setDiagnostic((code) => seen.push(code))
        expect(seen).toEqual([])
        expect(
            (fresh as unknown as Record<symbol, { version: string }>)[SLOT]
        ).toEqual({
            version: PACKAGE_VERSION,
        })
    })

    it('stops reporting when the sink is removed', () => {
        const foreign = document.implementation.createHTMLDocument('')
        ;(foreign as unknown as Record<symbol, unknown>)[SLOT] = {
            version: '0.0.1',
        }
        const tracker = PointerTracker.for(foreign)
        const seen: unknown[] = []
        tracker.setDiagnostic((code) => seen.push(code))
        tracker.setDiagnostic(null)
        tracker.setDiagnostic(null)
        expect(seen).toHaveLength(1)
    })
})

describe('handler isolation (G-3.2)', () => {
    const thrown: unknown[] = []
    const onError = (event: ErrorEvent) => {
        event.preventDefault()
        thrown.push(event.error)
    }
    const collect = () => {
        thrown.length = 0
        window.addEventListener('error', onError)
        return () => window.removeEventListener('error', onError)
    }

    it('a throwing handler cancels only its recognizer with handler; the others still get their events and terminals', () => {
        const stop = collect()
        const el = mount()
        const logA: string[] = []
        const logB: string[] = []
        const b = use(new Pan({ ...handlers(logB, 'B') }))
        const a = use(
            new Pan({
                ...handlers(logA, 'A'),
                simultaneousWith: [b],
                onChange: () => {
                    logA.push('A.change')
                    throw new Error('A broke')
                },
            })
        )
        a.attach(el)
        b.attach(el)
        const f = new Finger('touch')
        drag(f, el)
        f.up(el, 128, 100, 32)
        stop()
        expect(logA).toEqual([
            'A.press',
            'A.begin 4,0',
            'A.change',
            'A.cancel handler',
        ])
        expect(logB).toEqual([
            'B.press',
            'B.begin 4,0',
            'B.change 12,0',
            'B.change 20,0',
            'B.change 28,0',
            'B.end 28,0',
        ])
        // the host got the first error exactly once
        expect(thrown).toHaveLength(1)
        expect((thrown[0] as Error).message).toBe('A broke')
        expect(a.state).toBe('possible')
        expect(b.state).toBe('possible')
    })

    it('rethrows only the first of several errors, once', () => {
        const stop = collect()
        const el = mount()
        const make = (name: string) =>
            use(
                new Pan({
                    simultaneousWith: [],
                    onBegin: () => {
                        throw new Error(name)
                    },
                })
            )
        const a = make('first')
        const b = make('second')
        a.update({ simultaneousWith: [b] })
        a.attach(el)
        b.attach(el)
        drag(new Finger('touch'), el)
        stop()
        expect(thrown.map((e) => (e as Error).message)).toEqual(['first'])
    })

    // G-3.2 one terminal per press: A fails with 'handler' at its press and is not
    // excluded again by B's grant at the lift.
    it('a throwing onPress fails its recognizer with handler and spares the others', () => {
        const stop = collect()
        const el = mount()
        const logA: string[] = []
        const logB: string[] = []
        const a = use(
            new Tap({
                onPress: () => {
                    throw new Error('press broke')
                },
                onFail: (r) => logA.push(`fail ${r}`),
            })
        )
        const b = use(
            new Tap({ ...handlers(logB), onRecognize: () => logB.push('tap') })
        )
        a.attach(el)
        b.attach(el)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.up(el, 0, 0, 20)
        stop()
        expect(logA).toEqual(['fail handler'])
        // b is exclusive with a, but a failed first: b recognizes
        expect(logB).toEqual(['press', 'tap'])
        expect(thrown).toHaveLength(1)
    })

    it('a throw from a direct call rethrows after the work finished', () => {
        const el = mount()
        const log: string[] = []
        const pan = use(
            new Pan({
                onCancel: () => {
                    log.push('cancel')
                    throw new Error('cancel broke')
                },
            })
        )
        pan.attach(el)
        drag(new Finger('touch'), el)
        expect(() => pan.cancel()).toThrow('cancel broke')
        expect(log).toEqual(['cancel'])
        // terminal until the finger lifts, then possible again
        expect(pan.state).toBe('cancelled')
        // and the next call works: no error is left pending
        expect(() => pan.cancel()).not.toThrow()
        new Finger('touch').up(el, 120, 100, 40)
        expect(pan.state).toBe('possible')
    })

    it('a throwing onBegin cancels with handler, a throwing onEnd still ends', () => {
        const stop = collect()
        const logs: string[] = []
        const el = mount()
        const pan = use(
            new Pan({
                ...handlers(logs),
                onBegin: () => {
                    logs.push('begin')
                    throw new Error('begin broke')
                },
            })
        )
        pan.attach(el)
        drag(new Finger('touch'), el)
        stop()
        expect(logs).toEqual(['press', 'begin', 'cancel handler'])
        expect(thrown).toHaveLength(1)
    })
})

describe('diagnostics never change behaviour and the package writes no raw console output (G-8.1)', () => {
    it('a full gesture with a sink, a throwing sink and no sink gives the same events and logs nothing', () => {
        const spies = (
            ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const
        ).map((k) => vi.spyOn(console, k).mockImplementation(() => undefined))
        const run = (setup: () => void) => {
            setup()
            const { el, log, pan } = panOn()
            new Tap({ slop: 1 }) // a slop-order candidate, never attached
            const f = new Finger('touch')
            drag(f, el)
            f.up(el, 128, 100, 32)
            pan.attach(null)
            return log
        }
        const none = run(() => PointerTracker.for(document).setDiagnostic(null))
        const sink = run(() => watch())
        const broken = run(() =>
            PointerTracker.for(document).setDiagnostic(() => {
                throw new Error('broken sink')
            })
        )
        expect(sink).toEqual(none)
        expect(broken).toEqual(none)
        for (const spy of spies) expect(spy).not.toHaveBeenCalled()
    })

    it('no source file of the package calls console except the one print site, which has exactly one call (G-8.1)', () => {
        const root = path.resolve(import.meta.dirname, '..')
        const files: string[] = []
        const walk = (dir: string) => {
            for (const name of readdirSync(dir)) {
                const full = path.join(dir, name)
                if (statSync(full).isDirectory()) {
                    if (name !== '__tests__') walk(full)
                } else if (/\.tsx?$/.test(name)) files.push(full)
            }
        }
        walk(root)
        expect(files.length).toBeGreaterThan(10)
        const printSite = path.join(root, 'diagnostics_console.ts')
        const CALL = /\bconsole\s*\.\s*(warn|error|log|info|debug|trace)\b/
        for (const file of files) {
            const text = readFileSync(file, 'utf8')
            if (file === printSite) {
                expect(
                    text.split('\n').filter((line) => CALL.test(line)),
                    file
                ).toHaveLength(1)
                continue
            }
            expect(text, file).not.toMatch(CALL)
        }
    })

    it('PACKAGE_VERSION equals package.json', () => {
        const manifest = JSON.parse(
            readFileSync(
                path.resolve(import.meta.dirname, '../../package.json'),
                'utf8'
            )
        ) as { version: string }
        expect(PACKAGE_VERSION).toBe(manifest.version)
    })
})

describe('property: exactly one terminal per press, in every path (seeded)', () => {
    /** The grammar of one recognizer's handler log: press, then (fail | recognize | begin change* (end | cancel)). */
    const GRAMMAR = /^(P(F|R|BC*[EX]))*$/

    function tokens(log: string[]): string {
        return log
            .map((entry) => {
                const head =
                    entry.split(/[ .]/).pop() === undefined ? entry : entry
                const name = head.replace(/^[A-Za-z]+\./, '').split(' ')[0]!
                return (
                    {
                        press: 'P',
                        begin: 'B',
                        change: 'C',
                        end: 'E',
                        cancel: 'X',
                        fail: 'F',
                        tap: 'R',
                    }[name] ?? '?'
                )
            })
            .join('')
    }

    /** How many scripts reached `began` for each recognizer: the property must not be vacuous. */
    const reached: Record<string, number> = {}

    async function script(seed: number): Promise<void> {
        const rng = seeded(seed)
        const pick = <T>(items: readonly T[]): T =>
            items[Math.floor(rng() * items.length)]!
        const clock = new ManualClock()
        const outer = mount()
        const inner = mount(outer)
        const logs = {
            pan: [] as string[],
            tap: [] as string[],
            double: [] as string[],
            hold: [] as string[],
            pinch: [] as string[],
            rotation: [] as string[],
        }
        const double = new Tap({
            ...handlers(logs.double),
            taps: 2,
            timers: clock,
            onRecognize: () => logs.double.push('tap'),
        })
        const pan = new Pan({
            ...handlers(logs.pan),
            axis: pick([null, 'x', 'y'] as const),
            maxPointers: pick([1, 2, Number.POSITIVE_INFINITY]),
        })
        const tap = new Tap({
            ...handlers(logs.tap),
            timers: clock,
            requireFailureOf: rng() < 0.5 ? [double] : [],
            onRecognize: () => logs.tap.push('tap'),
        })
        const hold = new LongPress({
            ...handlers(logs.hold),
            timers: clock,
            duration: 0.12,
            track: rng() < 0.5,
        })
        const pinch = new Pinch({ ...handlers(logs.pinch) })
        const rotation = new Rotation({ ...handlers(logs.rotation) })
        // a random relation graph, acyclic by construction (requireFailureOf only points
        // at the Pinch, and the Pinch waits for nobody)
        pan.update({
            simultaneousWith: [
                ...(rng() < 0.3 ? [double] : []),
                ...(rng() < 0.5 ? [pinch] : []),
                ...(rng() < 0.3 ? [rotation] : []),
            ],
            ...(rng() < 0.2 && { requireFailureOf: [pinch] }),
        })
        pinch.update({ simultaneousWith: rng() < 0.4 ? [rotation] : [] })
        rotation.update({ requireFailureOf: rng() < 0.25 ? [pinch] : [] })
        const all = [pan, tap, hold, double, pinch, rotation]
        pan.attach(outer)
        double.attach(outer)
        tap.attach(inner)
        hold.attach(inner)
        pinch.attach(rng() < 0.5 ? outer : inner)
        rotation.attach(rng() < 0.5 ? outer : inner)

        const arena = GestureArena.for(document)
        const taken: TrackedPointer[] = []
        const ends = new Map<TrackedPointer, number>()
        const down = arena.down.bind(arena)
        const end = arena.end.bind(arena)
        vi.spyOn(arena, 'down').mockImplementation((pointer) => {
            const result = down(pointer)
            if (result) taken.push(pointer)
            return result
        })
        vi.spyOn(arena, 'end').mockImplementation((pointer, reason, sample) => {
            ends.set(pointer, (ends.get(pointer) ?? 0) + 1)
            return end(pointer, reason, sample)
        })

        const kinds = {
            1: 'touch',
            2: 'touch',
            3: 'mouse',
            4: 'pen',
            5: 'touch',
        } as const
        const fingers = new Map<number, Finger>()
        const down_ = new Set<number>()
        const position = new Map<number, { x: number; y: number }>()
        let time = 1000
        const finger = (id: 1 | 2 | 3 | 4 | 5, primary: boolean) => {
            const key = id * 2 + (primary ? 1 : 0)
            if (!fingers.has(key))
                fingers.set(key, new Finger(kinds[id], id, primary))
            return fingers.get(key)!
        }
        const steps = 10 + Math.floor(rng() * 30)
        for (let i = 0; i < steps; i++) {
            time += Math.floor(rng() * 30)
            const id = pick([1, 1, 2, 2, 2, 3, 4, 5] as const)
            const where = pick([outer, inner])
            const f = finger(id, id === 1 || id === 3 || rng() < 0.3)
            const at = position.get(id) ?? { x: 100, y: 100 }
            switch (
                pick([
                    'down',
                    'move',
                    'move',
                    'move',
                    'up',
                    'cancel',
                    'lost',
                    'blur',
                    'hidden',
                    'wait',
                    'owner',
                    'toggle',
                    'tap',
                    'tap',
                    'pinch',
                    'pinch',
                ] as const)
            ) {
                case 'pinch': {
                    // a two-finger spread and turn, lifts in either order (ids 1 and 2)
                    const one = finger(1, true)
                    const two = finger(2, false)
                    one.down(where, 100, 100, time)
                    two.down(
                        where,
                        100 + rng() * 120,
                        100 + (rng() - 0.5) * 60,
                        time
                    )
                    for (let k = 1; k <= 4; k++) {
                        two.move(
                            where,
                            160 + k * 15,
                            100 + k * rng() * 10,
                            time + k * 8
                        )
                        if (rng() < 0.4)
                            one.move(where, 100 - k * 5, 100, time + k * 8)
                    }
                    time += 40
                    for (const f of rng() < 0.5 ? [one, two] : [two, one])
                        f.up(where, 150, 100, time)
                    down_.delete(1)
                    down_.delete(2)
                    position.set(1, { x: 100, y: 100 })
                    position.set(2, { x: 160, y: 100 })
                    break
                }
                case 'tap':
                    position.set(id, { x: 100, y: 100 })
                    f.down(where, 100, 100, time)
                    f.up(where, 100, 100, time + 5)
                    down_.delete(id)
                    break
                case 'down':
                    position.set(id, { x: 100, y: 100 })
                    f.down(where, 100, 100, time)
                    down_.add(id)
                    break
                case 'move': {
                    const x = at.x + (rng() - 0.3) * 30
                    const y = at.y + (rng() - 0.5) * 30
                    position.set(id, { x, y })
                    if (rng() < 0.03) f.move(where, Number.NaN, y, time)
                    else if (rng() < 0.1)
                        f.move(where, x, y, time, { buttons: 0 })
                    else
                        f.move(
                            where,
                            x,
                            y,
                            time,
                            rng() < 0.3
                                ? {
                                      coalesced: [
                                          { x: at.x, y: at.y, time: time - 3 },
                                      ],
                                  }
                                : {}
                        )
                    break
                }
                case 'up':
                    f.up(where, at.x, at.y, time)
                    down_.delete(id)
                    break
                case 'cancel':
                    f.cancel(where, time)
                    down_.delete(id)
                    break
                case 'lost':
                    f.lostCapture(where)
                    break
                case 'blur':
                    window.dispatchEvent(new Event('blur'))
                    down_.clear()
                    break
                case 'hidden':
                    Object.defineProperty(document, 'visibilityState', {
                        configurable: true,
                        get: () => 'hidden',
                    })
                    document.dispatchEvent(new Event('visibilitychange'))
                    Reflect.deleteProperty(document, 'visibilityState')
                    down_.clear()
                    break
                case 'wait':
                    clock.advance(Math.floor(rng() * 400))
                    break
                case 'owner':
                    pick(all).cancel()
                    break
                case 'toggle': {
                    const target = pick(all)
                    target.update({ enabled: rng() < 0.5 })
                    break
                }
                default:
                    break
            }
        }
        // release everything, then let every timer run out
        for (const id of [1, 2, 3, 4, 5] as const) {
            finger(id, true).up(inner, 100, 100, time + 1)
            finger(id, false).up(inner, 100, 100, time + 1)
        }
        clock.advance(2000)
        await Promise.resolve()

        for (const [name, log] of Object.entries(logs))
            expect(
                tokens(log),
                `seed ${seed} ${name}: ${log.join(' | ')}`
            ).toMatch(GRAMMAR)
        for (const [name, log] of Object.entries(logs))
            if (log.some((l) => l.startsWith('begin')))
                reached[name] = (reached[name] ?? 0) + 1
        for (const r of all) expect(r.state, `seed ${seed}`).toBe('possible')
        expect(clock.pending, `seed ${seed}: timers left`).toBe(0)
        for (const pointer of taken)
            expect(
                ends.get(pointer),
                `seed ${seed}: a pointer must end exactly once`
            ).toBe(1)
        expect(
            [...ends.values()].every((count) => count === 1),
            `seed ${seed}`
        ).toBe(true)
        // the native-UI guard is released: a touch/pen contextmenu is no longer cancelled
        const menu = new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
        })
        inner.dispatchEvent(menu)
        expect(menu.defaultPrevented, `seed ${seed}: native guard leaked`).toBe(
            false
        )

        for (const r of all) r.attach(null)
        await Promise.resolve()
        vi.restoreAllMocks()
        document.body.innerHTML = ''
        Reflect.deleteProperty(document, 'visibilityState')
    }

    // ARCH G-3.2 "One terminal per press", G-5.2: a recognizer that reached its
    // terminal earlier in the same pointerup is not excluded again by a later grant.
    // The scripts include Pinch and Rotation (at most two pointers each), random
    // relation graphs among Pan, Pinch and Rotation, up to five touch fingers and
    // two-finger spreads.
    it(`holds over ${propertyRuns()} random event scripts (ANI_PROPERTY_RUNS)`, async () => {
        vi.useFakeTimers()
        for (let seed = 1; seed <= propertyRuns(); seed++) await script(seed)
        // the two-pointer recognizers did begin, in a fair share of the scripts
        expect(reached.pinch ?? 0).toBeGreaterThan(propertyRuns() / 20)
        expect(reached.rotation ?? 0).toBeGreaterThan(propertyRuns() / 20)
        expect(reached.pan ?? 0).toBeGreaterThan(propertyRuns() / 4)
    })
})
