// @vitest-environment jsdom
/**
 * The native scroller binding (ARCHITECTURE.md G-7.5) in jsdom: the pure rules
 * (echo, keys, clamping), the G-7.2 handoff over real `ScrollModel`s, and the
 * binding's DOM contract with a hand-stepped frame source: one write per
 * frame, nothing written while idle, wheel and scroll keys stop motion at
 * once, an external scroll wins, the next touch resyncs, detach restores.
 * jsdom has no layout and fires no `scroll` on a write, so the scroller's
 * extent is stubbed and each write's `scroll` is dispatched by the test,
 * optionally rounded as an engine rounds. The real engines' side is
 * `tests/browser/cases/scroll_binding.ts`.
 */

import { Pan, ScrollModel } from '@freestylejs/ani-gesture'
import {
    captures,
    Finger,
    stubPointerCapture,
} from '@freestylejs/ani-gesture/testing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    allocate,
    type Consumer,
    DetentSheetAxis,
    type FrameScheduler,
    handoffOrder,
    isExternalScroll,
    isScrollKey,
    liftsOf,
    mountSheetList,
    placeScroll,
    releaseConsumers,
    SCROLL_ECHO_PX,
    SheetListBinding,
    type SheetListFixture,
    type SheetListObserver,
} from '../scroll_binding'

let restoreCapture: (() => void) | undefined
beforeEach(() => {
    restoreCapture = stubPointerCapture()
})
afterEach(() => restoreCapture?.())
describe('rules', () => {
    it('the echo rule: a fractional write read back rounded is not external; 2 px is', () => {
        expect(SCROLL_ECHO_PX).toBe(1)
        for (const fraction of [0.13, 0.37, 0.5, 0.77]) {
            const written = 200 + fraction
            // device-pixel rounding at DPR 1, 2 and 3, and whole-pixel snapping
            for (const read of [
                Math.round(written),
                Math.round(written * 2) / 2,
                Math.round(written * 3) / 3,
                Math.floor(written),
                Math.ceil(written),
            ])
                expect(isExternalScroll(read, written)).toBe(false)
        }
        expect(isExternalScroll(202, 200)).toBe(true)
        expect(isExternalScroll(198, 200)).toBe(true)
        expect(isExternalScroll(201, 200)).toBe(false)
        // nothing written yet: any position is the real one
        expect(isExternalScroll(0, null)).toBe(true)
    })

    it('compares against the last write, so rounding never accumulates', () => {
        // 1000 frames each 0.4 px further, read back floored: against the
        // previous read the error would build up; against the last write it
        // stays under one pixel
        let read = 0
        for (let i = 1; i <= 1000; i++) {
            const written = i * 0.4
            read = Math.floor(written)
            expect(isExternalScroll(read, written)).toBe(false)
        }
    })

    it('the scroll keys are arrows, Page, Home, End and Space', () => {
        for (const key of [
            'ArrowUp',
            'ArrowDown',
            'ArrowLeft',
            'ArrowRight',
            'PageUp',
            'PageDown',
            'Home',
            'End',
            ' ',
        ])
            expect(isScrollKey(key), key).toBe(true)
        for (const key of ['Enter', 'Tab', 'Escape', 'a', 'Shift'])
            expect(isScrollKey(key), key).toBe(false)
    })

    it('clamps a write to [0, max] before it is written; the rest is overscroll', () => {
        expect(placeScroll(120.5, 400)).toEqual({
            scrollTop: 120.5,
            overscroll: 0,
        })
        expect(placeScroll(430, 400)).toEqual({
            scrollTop: 400,
            overscroll: 30,
        })
        expect(placeScroll(-12, 400)).toEqual({ scrollTop: 0, overscroll: -12 })
        expect(placeScroll(5, 0)).toEqual({ scrollTop: 0, overscroll: 5 })
    })
})

describe('the handoff (G-7.2) over ScrollModel', () => {
    const pair = (sheetAt: number, listAt: number) => {
        const sheet = new ScrollModel({ min: 0, max: 300, size: 700 })
        const list = new ScrollModel({ min: 0, max: 1000, size: 600 })
        sheet.set(sheetAt)
        list.set(listAt)
        const consumers: Consumer[] = [
            { model: sheet, sign: 1 },
            { model: list, sign: -1 },
        ]
        return { sheet, list, consumers }
    }

    it('finger up: the sheet to its top bound, then the list', () => {
        expect(handoffOrder(2, -1)).toEqual([0, 1])
        const { sheet, list, consumers } = pair(20, 0)
        const share = allocate(consumers, -30)
        expect(share).toEqual({ taken: [-20, -10], overscroll: 0, taker: 1 })
        expect(sheet.offset).toBe(0)
        expect(list.offset).toBe(10)
    })

    it('finger down: the list to 0, then the sheet', () => {
        expect(handoffOrder(2, 1)).toEqual([1, 0])
        const { sheet, list, consumers } = pair(0, 15)
        const share = allocate(consumers, 40)
        expect(share).toEqual({ taken: [25, 15], overscroll: 0, taker: 0 })
        expect(list.offset).toBe(0)
        expect(sheet.offset).toBe(25)
    })

    it('the last consumer takes the rest through its rubber band', () => {
        const { list, consumers } = pair(0, 990)
        const share = allocate(consumers, -40)
        expect(share.taken).toEqual([0, -10])
        expect(share.overscroll).toBe(-30)
        // 0.55 · rubberBand(30, 600 / 0.55)
        const limit = 600 / 0.55
        expect(list.offset).toBeCloseTo(
            1000 + (0.55 * (limit * 30)) / (limit + 30),
            9
        )
    })

    it('consumed plus overscroll equals the finger travel at every event, and a reversal returns', () => {
        const { sheet, list, consumers } = pair(120, 0)
        const deltas = [-7, -33.5, -50, -61.25, -900, -12, 18, 3.5, -2]
        for (const delta of deltas) {
            const { taken, overscroll } = allocate(consumers, delta)
            expect(taken[0]! + taken[1]! + overscroll).toBeCloseTo(delta, 9)
        }
        for (const delta of [...deltas].reverse()) allocate(consumers, -delta)
        expect(sheet.offset).toBeCloseTo(120, 9)
        expect(list.offset).toBeCloseTo(0, 9)
    })

    it('the release goes to the consumer of the last non-zero part; the other stops', () => {
        const { sheet, list, consumers } = pair(0, 100)
        const share = allocate(consumers, -20)
        releaseConsumers(consumers, share.taker, -900, 1000)
        expect(sheet.settled).toBe(true)
        expect(list.settled).toBe(false)
        // the finger moved up at 900 px/s: the list scrolls forward
        expect(list.step(1100)).toBeGreaterThan(120)
    })
})

describe('a detented sheet (G-7.2 detents, D-G50)', () => {
    const DETENTS = [0, 344, 626]
    /** A detented sheet over a list, as the binding hands them the finger. */
    const rig = (press: { offset: number } | null, listAt = 0) => {
        const moves: number[] = []
        const lands: [number, number, number][] = []
        let cancels = 0
        const sheet = new DetentSheetAxis({
            size: 800,
            createModel: (options) => new ScrollModel(options),
            press: () =>
                press && {
                    offset: press.offset,
                    detents: DETENTS,
                    hold: {
                        move: (offset) => void moves.push(offset),
                        land: (index, velocity, from) => {
                            lands.push([index, velocity, from])
                            return DETENTS[index]!
                        },
                        cancel: () => void cancels++,
                    },
                },
        })
        const list = new ScrollModel({ min: 0, max: 1000, size: 600 })
        list.set(listAt)
        const consumers: Consumer[] = [sheet, { model: list, sign: -1 }]
        const pressed = sheet.press(0)
        let taker = -1
        const drag = (delta: number) => {
            const share = allocate(consumers, delta)
            if (share.taker >= 0) taker = share.taker
            sheet.render()
        }
        const lift = (velocity: number) =>
            sheet.lift(liftsOf(consumers, taker, velocity)[0]!)
        return {
            sheet,
            pressed,
            list,
            drag,
            lift,
            moves,
            lands,
            get cancels() {
                return cancels
            },
        }
    }

    it('never rests between detents: stopped because the list took the last part, it lands on the nearest one (mutation: taker-only-landing)', () => {
        // a list scrolled by wheel at medium; up 50 (the sheet), then down 30 (the list)
        const r = rig({ offset: 344 }, 200)
        r.drag(-50)
        expect(r.moves).toEqual([294])
        r.drag(30)
        expect(r.list.offset).toBe(170)
        r.lift(500)
        expect(r.lands).toEqual([[1, 0, 294]])
        expect(r.sheet.model.offset).toBe(344)
    })

    it('a fling lands on the detent its projection is nearest to (mutation: no-projection)', () => {
        const r = rig({ offset: 100 })
        r.drag(10)
        // 1500 px/s down projects 750 px at 0.998: from 110, collapsed
        r.lift(1500)
        expect(r.lands).toEqual([[2, 1500, 110]])
    })

    it('rubber-bands past the outer detents', () => {
        const r = rig({ offset: 0 })
        r.drag(-60)
        // the list takes a finger up at large; down past collapsed, the band
        const low = rig({ offset: 626 })
        low.drag(40)
        const limit = 800 / 0.55
        expect(low.moves.at(-1)).toBeCloseTo(
            626 + (0.55 * (limit * 40)) / (limit + 40),
            9
        )
        expect(r.list.offset).toBe(60)
    })

    it('caught mid-landing while the list takes the drag, it lands on the nearest detent at 0', () => {
        // drawn at 300 on its way to medium; the finger scrolls the list only
        const r = rig({ offset: 300 }, 200)
        r.drag(20)
        expect(r.moves).toEqual([])
        expect(r.list.offset).toBe(180)
        r.lift(900)
        expect(r.lands).toEqual([[1, 0, 300]])
        expect(r.cancels).toBe(0)
    })

    it('a press that ends without a drag gives it back to where it was heading', () => {
        const r = rig({ offset: 344 })
        r.lift(0)
        expect(r.cancels).toBe(1)
        expect(r.lands).toEqual([])
    })

    it('a sheet that cannot be held declines the press; one that can accepts it', () => {
        expect(rig(null).pressed).toBe(false)
        expect(rig({ offset: 344 }).pressed).toBe(true)
    })
})

/* ───────────────────────── the binding in jsdom ───────────────────────── */

class Frames implements FrameScheduler {
    private next = 1
    private readonly pending = new Map<number, (now: number) => void>()
    now = 1000

    request(callback: (now: number) => void): number {
        const id = this.next++
        this.pending.set(id, callback)
        return id
    }

    cancel(handle: number): void {
        this.pending.delete(handle)
    }

    get scheduled(): number {
        return this.pending.size
    }

    /** One frame, `ms` after the last. */
    frame(ms = 16): void {
        this.now += ms
        const callbacks = [...this.pending.values()]
        this.pending.clear()
        for (const callback of callbacks) callback(this.now)
    }
}

/** The scroller as an engine shows it: a stored, optionally rounded `scrollTop`. */
interface Port {
    /** Every value written to `scrollTop`. */
    readonly writes: number[]
    /** Fires the `scroll` an engine fires after a write (jsdom does not). */
    echo(): void
    /** Moves the position from outside (a scrollbar, `scrollIntoView`), firing `scroll` unless told not to. */
    external(value: number, fire?: boolean): void
}

const SCROLL_HEIGHT = 5280
const CLIENT_HEIGHT = 584
const MAX = SCROLL_HEIGHT - CLIENT_HEIGHT

function stubScroller(
    scroller: HTMLElement,
    round: (value: number) => number = (value) => value
): Port {
    let value = 0
    const writes: number[] = []
    Object.defineProperty(scroller, 'scrollTop', {
        configurable: true,
        get: () => value,
        set: (next: number) => {
            writes.push(next)
            value = round(next)
        },
    })
    Object.defineProperty(scroller, 'scrollHeight', { value: SCROLL_HEIGHT })
    Object.defineProperty(scroller, 'clientHeight', { value: CLIENT_HEIGHT })
    const fire = () => void scroller.dispatchEvent(new Event('scroll'))
    return {
        writes,
        echo: fire,
        external(next, dispatch = true) {
            value = next
            if (dispatch) fire()
        },
    }
}

let fixture: SheetListFixture
let frames: Frames
let binding: SheetListBinding
const journal: string[] = []
const observer: SheetListObserver = {
    interrupted: (cause, scrollTop) =>
        void journal.push(`${cause} ${scrollTop}`),
}

function bind(port?: (scroller: HTMLElement) => Port, sheetOffset = 0) {
    const scroller = fixture.scroller
    const stub = (port ?? stubScroller)(scroller)
    binding = new SheetListBinding({
        sheet: fixture.sheet,
        scroller,
        content: fixture.content,
        travel: fixture.travel,
        sheetOffset,
        frames,
        observer,
    })
    binding.attach()
    return stub
}

/** A touch drag on the list: down, then `steps` moves of `dy` px each 16 ms apart, then up. */
function drag(dy: number, steps: number, start = 400, lift = true): number {
    const finger = new Finger({ kind: 'touch', id: 1 })
    let t = frames.now
    let y = start
    finger.down(fixture.scroller, 100, y, t)
    for (let i = 0; i < steps; i++) {
        t += 16
        y += dy
        finger.move(fixture.scroller, 100, y, t)
    }
    if (lift) finger.up(fixture.scroller, 100, y, t + 1)
    frames.now = t + 1
    return y
}

/** Runs frames until nothing is scheduled (or `limit`). */
function settle(limit = 2000): number {
    let count = 0
    while (frames.scheduled > 0 && count < limit) {
        frames.frame()
        count += 1
    }
    return count
}

beforeEach(() => {
    journal.length = 0
    frames = new Frames()
    fixture = mountSheetList()
})
afterEach(() => {
    binding?.detach()
    fixture.remove()
    vi.restoreAllMocks()
})

describe('the binding (G-7.5)', () => {
    it.each([
        ['the grabber, no list travel', () => fixture.grabber],
        ['the list', () => fixture.scroller],
    ] as const)('a sheet that cannot be held declines the press on %s (D-G42): the Pan fails before it begins; nothing captures, scrolls or cancels the click (mutation: refusal-continues)', (_, target) => {
        const port = stubScroller(fixture.scroller)
        let presses = 0
        binding = new SheetListBinding({
            sheet: fixture.sheet,
            scroller: fixture.scroller,
            content: fixture.content,
            frames,
            observer,
            sheetAxis: ({ size, createModel }) =>
                new DetentSheetAxis({
                    size,
                    createModel,
                    press: () => {
                        presses++
                        return null
                    },
                }),
        })
        binding.attach()
        const declines = vi.spyOn(Pan.prototype, 'cancel')
        const finger = new Finger({ kind: 'touch', id: 1 })
        const t = frames.now
        finger.down(target(), 100, 400, t)
        expect(presses).toBe(1)
        expect(declines).toHaveBeenCalledTimes(1)
        finger.move(target(), 100, 395, t + 16)
        finger.move(target(), 100, 300, t + 32)
        expect(captures.get(fixture.sheet)).toBeUndefined()
        finger.up(target(), 100, 300, t + 48)
        frames.now = t + 48
        settle()
        // the list never moved (its first render may write the 0 it shows)
        expect(port.writes.filter((value) => value !== 0)).toEqual([])
        expect(fixture.scroller.scrollTop).toBe(0)
        expect(fixture.sheet.style.transform).toBe('')
        const click = new MouseEvent('click', {
            detail: 1,
            bubbles: true,
            cancelable: true,
        })
        target().dispatchEvent(click)
        expect(click.defaultPrevented).toBe(false)
        expect(declines).toHaveBeenCalledTimes(1)
    })

    it('refuses a scroller without its author touch-action: none', () => {
        fixture.remove()
        fixture = mountSheetList({ withoutBindingCss: true })
        const attempt = new SheetListBinding({
            sheet: fixture.sheet,
            scroller: fixture.scroller,
            content: fixture.content,
            travel: fixture.travel,
            frames,
        })
        expect(() => attempt.attach()).toThrow(/touch-action: none/)
    })

    it('a finger up scrolls the list by the finger travel; momentum writes at most once per frame, clamped', () => {
        const port = bind()
        drag(-10, 12)
        // the Pan began at the first move (10 px > the 4 px slop): 11 increments of 10 px
        expect(port.writes.at(-1)).toBe(110)
        expect(binding.sheetOffset).toBe(0)
        expect(frames.scheduled).toBe(1)
        let frame = 0
        while (frames.scheduled > 0) {
            const before = port.writes.length
            frames.frame()
            frame += 1
            expect(port.writes.length - before).toBeLessThanOrEqual(1)
        }
        expect(frame).toBeGreaterThan(30)
        for (const value of port.writes) {
            expect(value).toBeGreaterThanOrEqual(0)
            expect(value).toBeLessThanOrEqual(MAX)
        }
    })

    it('past the end, scrollTop stays at max and the rest is a transform on the content wrapper', () => {
        const port = bind()
        port.external(MAX - 5)
        drag(-10, 5)
        expect(Math.max(...port.writes)).toBe(MAX)
        const shown = /translateY\((-?[\d.]+)px\)/.exec(
            fixture.content.style.transform
        )
        expect(shown).not.toBeNull()
        // the 35 px past the end, through the rubber band
        expect(Number(shown![1])).toBeLessThan(0)
        expect(Number(shown![1])).toBeGreaterThan(-35)
        settle()
        // the bounce returns: the wrapper's transform is restored
        expect(fixture.content.style.transform).toBe('')
        expect(port.writes.at(-1)).toBe(MAX)
    })

    it('nothing writes and nothing is scheduled while idle', () => {
        const port = bind()
        drag(-10, 8)
        settle()
        const writes = port.writes.length
        const mutations: MutationRecord[] = []
        const watch = new MutationObserver((records) =>
            mutations.push(...records)
        )
        watch.observe(fixture.stage, {
            subtree: true,
            attributes: true,
            childList: true,
        })
        for (let i = 0; i < 60; i++) frames.frame()
        port.echo()
        mutations.push(...watch.takeRecords())
        watch.disconnect()
        expect(frames.scheduled).toBe(0)
        expect(port.writes.length).toBe(writes)
        expect(mutations).toEqual([])
    })

    it('its own rounded writes never read as external; a 2 px external change stops the motion once', () => {
        const port = bind((scroller) =>
            stubScroller(scroller, (value) => Math.round(value))
        )
        drag(-12, 10)
        for (let i = 0; i < 30; i++) {
            frames.frame()
            port.echo()
        }
        expect(journal).toEqual([])
        expect(frames.scheduled).toBe(1)
        const at = port.writes.at(-1)!
        port.external(Math.round(at) + 2)
        expect(journal).toEqual([`external ${Math.round(at) + 2}`])
        const writes = port.writes.length
        settle()
        expect(port.writes.length).toBe(writes)
        expect(binding.listOffset).toBe(Math.round(at) + 2)
    })

    it('a wheel during momentum stops it at once', () => {
        const port = bind()
        drag(-12, 10)
        frames.frame()
        fixture.scroller.dispatchEvent(new WheelEvent('wheel', { deltaY: 40 }))
        expect(journal).toHaveLength(1)
        expect(journal[0]).toMatch(/^wheel /)
        const writes = port.writes.length
        settle()
        expect(port.writes.length).toBe(writes)
    })

    it('a scroll key on the scroller stops momentum at once; another key does not', () => {
        const port = bind()
        drag(-12, 10)
        frames.frame()
        const key = (name: string) =>
            fixture.scroller.dispatchEvent(
                new KeyboardEvent('keydown', { key: name, bubbles: true })
            )
        key('Enter')
        expect(journal).toEqual([])
        key('PageDown')
        expect(journal).toHaveLength(1)
        expect(journal[0]).toMatch(/^key /)
        const writes = port.writes.length
        settle()
        expect(port.writes.length).toBe(writes)
    })

    it('the next touch resyncs from the real position, with no jump', () => {
        const port = bind()
        drag(-10, 6)
        settle()
        // moved from outside without a scroll event the binding saw
        // (a resize not yet observed, say)
        const moved = port.writes.at(-1)! + 300
        port.external(moved, false)
        drag(-10, 3)
        // two increments of 10 px after the begin, from the real position
        expect(port.writes.at(-1)).toBe(moved + 20)
    })

    it('a viewport resize re-bases the bounds and the rubber band size at the next press', () => {
        const scroller = fixture.scroller
        let client = CLIENT_HEIGHT
        Object.defineProperty(scroller, 'scrollTop', {
            configurable: true,
            get: () => 0,
            set: () => {
                // the position plays no part here
            },
        })
        Object.defineProperty(scroller, 'scrollHeight', {
            value: SCROLL_HEIGHT,
        })
        Object.defineProperty(scroller, 'clientHeight', { get: () => client })
        const bounds: string[] = []
        binding = new SheetListBinding({
            sheet: fixture.sheet,
            scroller,
            content: fixture.content,
            travel: fixture.travel,
            frames,
            createModel: (options, role) => {
                const model = new ScrollModel(options)
                if (role === 'list') {
                    bounds.push(`${options.max} ${options.size}`)
                    const setBounds = model.setBounds.bind(model)
                    model.setBounds = (min, max, now, size) => {
                        bounds.push(`${max} ${size}`)
                        setBounds(min, max, now, size)
                    }
                }
                return model
            },
        })
        binding.attach()
        drag(-10, 2) // same viewport: no re-base
        client = 1024 // the iPad rotates
        drag(-10, 2)
        expect(bounds).toEqual([
            `${MAX} ${CLIENT_HEIGHT}`,
            `${SCROLL_HEIGHT - 1024} 1024`,
        ])
    })

    it('a finger down hands the list to the sheet at the top: list to 0, then the sheet', () => {
        const port = bind()
        port.external(25)
        drag(10, 8)
        // 7 increments of 10 px: 25 to the list, 45 to the sheet
        expect(port.writes.at(-1)).toBe(0)
        expect(binding.sheetOffset).toBe(45)
        expect(fixture.sheet.style.transform).toBe('translateY(45px)')
    })

    it('reduced motion: a release has no momentum and a rubber band lands at once', () => {
        const scroller = fixture.scroller
        const port = stubScroller(scroller)
        binding = new SheetListBinding({
            sheet: fixture.sheet,
            scroller,
            content: fixture.content,
            travel: fixture.travel,
            frames,
            reducedMotion: () => true,
        })
        binding.attach()
        drag(-12, 10)
        expect(frames.scheduled).toBe(0)
        const at = port.writes.at(-1)!
        expect(binding.listOffset).toBe(at)
        port.external(MAX - 4)
        drag(-12, 6)
        // past the end at the lift: back on the bound at once, no frames
        expect(frames.scheduled).toBe(0)
        expect(binding.listOffset).toBe(MAX)
        expect(fixture.content.style.transform).toBe('')
    })

    it('the grabber button moves the sheet between its ends (the non-drag path)', () => {
        stubScroller(fixture.scroller)
        binding = new SheetListBinding({
            sheet: fixture.sheet,
            scroller: fixture.scroller,
            content: fixture.content,
            travel: fixture.travel,
            frames,
            grabber: fixture.grabber,
        })
        binding.attach()
        fixture.grabber.click()
        expect(fixture.sheet.style.transform).toBe(
            `translateY(${fixture.travel}px)`
        )
        fixture.grabber.click()
        expect(fixture.sheet.style.transform).toBe('translateY(0px)')
        binding.detach()
        fixture.grabber.click()
        expect(fixture.sheet.style.transform).toBe('')
    })

    it('detach restores everything, including the touch-action lease, and stops the loop', async () => {
        fixture.sheet.style.transform = 'translateY(1px)'
        fixture.content.style.transform = 'scale(1)'
        const before = {
            sheet: fixture.sheet.style.transform,
            content: fixture.content.style.transform,
            touchAction: fixture.sheet.style.touchAction,
        }
        const port = bind(undefined, 40)
        expect(fixture.sheet.style.touchAction).toBe('none')
        port.external(MAX - 2)
        drag(-10, 6)
        expect(fixture.content.style.transform).toMatch(/translateY/)
        expect(frames.scheduled).toBe(1)
        binding.detach()
        journal.length = 0
        expect(frames.scheduled).toBe(0)
        // the Pan's detach, and so the lease's restore, runs in a microtask (G-3.5)
        await Promise.resolve()
        expect({
            sheet: fixture.sheet.style.transform,
            content: fixture.content.style.transform,
            touchAction: fixture.sheet.style.touchAction,
        }).toEqual(before)
        // its listeners are gone: native input changes nothing it holds
        const writes = port.writes.length
        port.external(10)
        fixture.scroller.dispatchEvent(new WheelEvent('wheel'))
        drag(-10, 4)
        expect(port.writes.length).toBe(writes)
        expect(journal).toEqual([])
        expect(binding.attached).toBe(false)
    })
})
