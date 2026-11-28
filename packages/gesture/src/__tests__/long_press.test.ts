// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { GestureRangeError } from '../errors'
import { LongPress, Pan } from '../index'
import { PointerTracker } from '../tracker/tracker'
import type { Timers } from '../types'
import {
    Finger,
    handlers,
    installDomCleanup,
    ManualClock,
    mount,
    use,
} from './harness'
import { captures, stubPointerCapture } from './pointer'

stubPointerCapture()
installDomCleanup()

function pressOn(
    options: ConstructorParameters<typeof LongPress>[0] = {},
    el: HTMLElement = mount()
) {
    const clock = new ManualClock()
    const log: string[] = []
    const lp = use(
        new LongPress({ ...handlers(log), timers: clock, ...options })
    )
    lp.attach(el)
    return { clock, el, log, lp }
}

class QueuedTimers implements Timers {
    readonly callbacks: Array<() => void> = []

    now(): number {
        return 0
    }

    setTimeout(callback: () => void, _ms: number): unknown {
        this.callbacks.push(callback)
        return this.callbacks.length - 1
    }

    clearTimeout(_handle: unknown): void {
        // Simulate a callback that was already queued when cancellation ran.
    }

    fire(index: number): void {
        this.callbacks[index]?.()
    }
}

const menu = (type: 'contextmenu' | 'selectstart', at: Element) => {
    const event = new Event(type, { bubbles: true, cancelable: true })
    at.dispatchEvent(event)
    return event.defaultPrevented
}

const invalid = (call: () => unknown): GestureRangeError => {
    try {
        call()
    } catch (error) {
        return error as GestureRangeError
    }
    throw new Error('expected a throw')
}

describe('options (G-6.5, G-4.3)', () => {
    const bad: [string, () => unknown][] = [
        ['duration 0', () => new LongPress({ duration: 0 })],
        ['duration -1', () => new LongPress({ duration: -1 })],
        ['duration NaN', () => new LongPress({ duration: Number.NaN })],
        ['duration Infinity', () => new LongPress({ duration: Infinity })],
        [
            'allowableMovement -1',
            () => new LongPress({ allowableMovement: -1 }),
        ],
        [
            'allowableMovement NaN',
            () => new LongPress({ allowableMovement: Number.NaN }),
        ],
        ['track 1', () => new LongPress({ track: 1 as unknown as boolean })],
        ["native 'maybe'", () => new LongPress({ native: 'maybe' as 'keep' })],
        [
            'timers missing clearTimeout',
            () =>
                new LongPress({
                    timers: {
                        now: () => 0,
                        setTimeout: () => 0,
                    } as unknown as Timers,
                }),
        ],
    ]
    it.each(
        bad
    )('rejects %s with ANI_GESTURE_INVALID_OPTIONS', (_name, call) => {
        const error = invalid(call)
        expect(error).toBeInstanceOf(RangeError)
        expect(error.code).toBe('ANI_GESTURE_INVALID_OPTIONS')
    })

    it('update() validates, and allowableMovement 0 is valid', () => {
        const { lp } = pressOn()
        expect(invalid(() => lp.update({ duration: 0 })).code).toBe(
            'ANI_GESTURE_INVALID_OPTIONS'
        )
        expect(() => lp.update({ allowableMovement: 0 })).not.toThrow()
    })
})

describe('hold, slop and lift (G-4.3)', () => {
    it('onPress at touch-down, began when the duration elapses, ended on lift', () => {
        const { clock, el, log, lp } = pressOn()
        const f = new Finger('touch')
        f.down(el, 10, 10, 0)
        expect(log).toEqual(['press'])
        clock.advance(499)
        expect(log).toEqual(['press'])
        clock.advance(1)
        expect(log).toEqual(['press', 'begin 0,0'])
        expect(lp.state).toBe('began')
        f.up(el, 12, 10, 600)
        // the lift moved the pointer: one change, then the end (G-3.2)
        expect(log).toEqual(['press', 'begin 0,0', 'change 2,0', 'end 2,0'])
        expect(lp.state).toBe('possible')
        expect(clock.pending).toBe(0)
    })

    it('the begin event is timed by the clock, not by an input event', () => {
        const times: number[] = []
        const { clock, el } = pressOn({ onBegin: (e) => times.push(e.time) })
        new Finger('touch').down(el, 0, 0, 1000)
        clock.advance(500)
        expect(times).toEqual([500])
    })

    it('a custom duration and the default clock (vi fake timers) both work', () => {
        const custom = pressOn({ duration: 0.12 })
        new Finger('touch').down(custom.el, 0, 0, 0)
        custom.clock.advance(119)
        expect(custom.log).toEqual(['press'])
        custom.clock.advance(1)
        expect(custom.log).toEqual(['press', 'begin 0,0'])

        vi.useFakeTimers()
        const el = mount()
        const log: string[] = []
        use(new LongPress({ ...handlers(log) })).attach(el)
        new Finger('touch', 2).down(el, 0, 0, 0)
        vi.advanceTimersByTime(500)
        expect(log).toEqual(['press', 'begin 0,0'])
    })

    it("movement past allowableMovement before the hold fails with 'slop'; exactly the allowance does not", () => {
        const within = pressOn()
        const f = new Finger('touch')
        f.down(within.el, 0, 0, 0)
        f.move(within.el, 10, 0, 8)
        within.clock.advance(500)
        expect(within.log).toEqual(['press', 'begin 10,0'])
        const past = pressOn()
        const g = new Finger('touch', 2)
        g.down(past.el, 0, 0, 100)
        g.move(past.el, 10.01, 0, 108)
        expect(past.log).toEqual(['press', 'fail slop'])
        expect(past.clock.pending).toBe(0)
        past.clock.advance(1000)
        expect(past.log).toEqual(['press', 'fail slop'])
    })

    it('the displacement uses every position of the press, so an out-and-back inside the hold fails', () => {
        const { el, log } = pressOn()
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 40, 0, 8)
        f.move(el, 0, 0, 16)
        expect(log).toEqual(['press', 'fail slop'])
    })

    it("a lift before the duration fails with 'lifted' and clears the timer", () => {
        const { clock, el, log } = pressOn()
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        clock.advance(200)
        f.up(el, 0, 0, 200)
        expect(log).toEqual(['press', 'fail lifted'])
        expect(clock.pending).toBe(0)
        clock.advance(1000)
        expect(log).toEqual(['press', 'fail lifted'])
    })

    it('after began it is continuous: changed on every move with no slop, ended on lift with the release velocity', () => {
        const ends: number[] = []
        const { clock, el, log } = pressOn({
            onEnd: (e) => ends.push(e.velocity.x),
        })
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        clock.advance(500)
        f.move(el, 0.5, 0, 508)
        f.move(el, 400, 0, 516)
        f.move(el, 800, 0, 524)
        f.up(el, 1200, 0, 532)
        expect(log.filter((l) => l.startsWith('change'))).toEqual([
            'change 0.5,0',
            'change 400,0',
            'change 800,0',
            'change 1200,0', // the lift's own movement (G-3.2)
        ])
        // 400 px / 8 ms = 50 000 px/s over the last two spans (window 32: base is the 508 sample)
        expect(ends[0]).toBeCloseTo(((1200 - 0.5) / 24) * 1000, 6)
    })

    it('captures the pointer at began, releases it at the end', () => {
        const { clock, el } = pressOn()
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        expect(captures.get(el)).toBeUndefined()
        clock.advance(500)
        expect(captures.get(el)).toBe(1)
        f.up(el, 0, 0, 600)
        expect(captures.get(el)).toBeUndefined()
    })

    it('every terminal clears the hold timer: owner, blur, browser, unmount', async () => {
        const cases: [
            string,
            (c: ReturnType<typeof pressOn>) => void,
            string,
        ][] = [
            ['owner', ({ lp }) => lp.cancel(), 'fail owner'],
            [
                'blur',
                () => window.dispatchEvent(new Event('blur')),
                'fail blur',
            ],
            [
                'browser',
                ({ el }) => new Finger('touch').cancel(el),
                'fail browser',
            ],
        ]
        for (const [name, finish, expected] of cases) {
            const ctx = pressOn()
            new Finger('touch').down(ctx.el, 0, 0, 0)
            finish(ctx)
            expect(ctx.log, name).toEqual(['press', expected])
            expect(ctx.clock.pending, name).toBe(0)
            ctx.lp.attach(null)
            await Promise.resolve()
        }
        const detached = pressOn()
        new Finger('touch').down(detached.el, 0, 0, 0)
        detached.lp.attach(null)
        await Promise.resolve()
        expect(detached.log).toEqual(['press', 'fail unmount'])
        expect(detached.clock.pending).toBe(0)
    })

    it('after began the same ends cancel it, with the matching reason', () => {
        const owner = pressOn()
        new Finger('touch').down(owner.el, 0, 0, 0)
        owner.clock.advance(500)
        owner.lp.cancel()
        expect(owner.log.at(-1)).toBe('cancel owner')
        const browser = pressOn()
        const f = new Finger('touch', 2)
        f.down(browser.el, 0, 0, 100)
        browser.clock.advance(500)
        f.cancel(browser.el)
        expect(browser.log.at(-1)).toBe('cancel browser')
    })

    it('update({ duration }) applies to the next press', () => {
        const { clock, el, log, lp } = pressOn()
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        lp.update({ duration: 0.05 })
        clock.advance(500)
        expect(log).toEqual(['press', 'begin 0,0'])
        f.up(el, 0, 0, 600)
        f.down(el, 0, 0, 1000)
        clock.advance(50)
        expect(log.filter((l) => l.startsWith('begin'))).toHaveLength(2)
    })

    it('B2: clears a hold timer through its creating source and reads that source time', () => {
        const sourceA = new ManualClock()
        const sourceB = new ManualClock()
        const el = mount()
        const begins: number[] = []
        const lp = use(
            new LongPress({
                timers: sourceA,
                duration: 0.5,
                onBegin: (event) => begins.push(event.time),
            })
        )
        lp.attach(el)
        const finger = new Finger('touch')

        finger.down(el, 0, 0, 0)
        sourceA.advance(100)
        lp.update({ timers: sourceB })
        finger.up(el, 0, 0, 100)
        expect(sourceA.pending).toBe(0)

        finger.down(el, 0, 0, 101)
        expect(sourceB.pending).toBe(1)
        sourceA.advance(400)
        expect(begins).toEqual([])
        expect(sourceB.pending).toBe(1)

        sourceB.advance(500)
        expect(begins).toEqual([500])
        finger.up(el, 0, 0, 600)
        expect(sourceB.pending).toBe(0)
    })

    it('B2: ignores a hold callback already queued when its press ended', () => {
        const sourceA = new QueuedTimers()
        const sourceB = new ManualClock()
        const el = mount()
        const begin = vi.fn()
        const lp = use(
            new LongPress({
                timers: sourceA,
                duration: 0.5,
                onBegin: begin,
            })
        )
        lp.attach(el)
        const finger = new Finger('touch')

        finger.down(el, 0, 0, 0)
        lp.update({ timers: sourceB })
        finger.up(el, 0, 0, 100)
        finger.down(el, 0, 0, 101)

        sourceA.fire(0)
        expect(begin).not.toHaveBeenCalled()
        expect(sourceB.pending).toBe(1)

        finger.up(el, 0, 0, 200)
        expect(sourceB.pending).toBe(0)
    })

    it('a Pan that begins first (a drag past its slop inside the hold) excludes the LongPress', () => {
        const el = mount()
        const clock = new ManualClock()
        const lpLog: string[] = []
        const panLog: string[] = []
        use(new Pan({ ...handlers(panLog, 'pan') })).attach(el)
        use(new LongPress({ ...handlers(lpLog, 'lp'), timers: clock })).attach(
            el
        )
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 6, 0, 8)
        clock.advance(500)
        expect(lpLog).toEqual(['lp.press', 'lp.fail arbitration'])
        expect(panLog).toContain('pan.begin 6,0')
    })

    it('a LongPress that begins first excludes a Pan on the same element', () => {
        const el = mount()
        const clock = new ManualClock()
        const lpLog: string[] = []
        const panLog: string[] = []
        use(
            new LongPress({
                ...handlers(lpLog, 'lp'),
                timers: clock,
                allowableMovement: 20,
            })
        ).attach(el)
        use(new Pan({ ...handlers(panLog, 'pan'), slop: 15 })).attach(el)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 6, 0, 8)
        clock.advance(500)
        expect(lpLog).toContain('lp.begin 6,0')
        f.move(el, 30, 0, 600)
        expect(panLog).toEqual(['pan.press', 'pan.fail arbitration'])
    })
})

describe('touch-action (G-5.4)', () => {
    const inline = (el: HTMLElement) =>
        el.style.getPropertyValue('touch-action')

    it('manipulation by default, none with track, nothing with touchAction: false', () => {
        expect(inline(pressOn().el)).toBe('manipulation')
        expect(inline(pressOn({ track: true }).el)).toBe('none')
        expect(inline(pressOn({ touchAction: false }).el)).toBe('')
    })

    it('track is a dragging recognizer: mouse and pen defaults are prevented only with it', () => {
        const plain = pressOn()
        expect(
            new Finger('mouse').down(plain.el, 0, 0, 0).defaultPrevented
        ).toBe(false)
        const tracked = pressOn({ track: true })
        expect(
            new Finger('pen', 2).down(tracked.el, 0, 0, 0).defaultPrevented
        ).toBe(true)
        const touch = pressOn({ track: true })
        expect(
            new Finger('touch', 3).down(touch.el, 0, 0, 0).defaultPrevented
        ).toBe(false)
    })

    it('toggling track recomputes the value after the press', () => {
        const { el, lp } = pressOn()
        lp.update({ track: true })
        expect(inline(el)).toBe('none')
    })
})

describe('native long-press behaviour (G-5.8)', () => {
    it('cancels contextmenu and selectstart for a touch or pen press, from the down to the terminal', () => {
        for (const kind of ['touch', 'pen'] as const) {
            const { clock, el, lp } = pressOn()
            const f = new Finger(kind)
            expect(menu('contextmenu', el)).toBe(false)
            f.down(el, 0, 0, 0)
            expect(menu('contextmenu', el)).toBe(true)
            expect(menu('selectstart', el)).toBe(true)
            clock.advance(500)
            expect(menu('contextmenu', el)).toBe(true)
            f.up(el, 0, 0, 600)
            expect(menu('contextmenu', el)).toBe(false)
            expect(menu('selectstart', el)).toBe(false)
            lp.attach(null)
        }
    })

    it('is released at every terminal: fail, cancel and unmount', async () => {
        const fail = pressOn()
        const f = new Finger('touch')
        f.down(fail.el, 0, 0, 0)
        f.move(fail.el, 50, 0, 8)
        expect(fail.log.at(-1)).toBe('fail slop')
        expect(menu('contextmenu', fail.el)).toBe(false)

        const cancel = pressOn()
        const g = new Finger('touch', 2)
        g.down(cancel.el, 0, 0, 100)
        expect(menu('contextmenu', cancel.el)).toBe(true)
        cancel.lp.cancel()
        expect(menu('contextmenu', cancel.el)).toBe(false)

        const gone = pressOn()
        new Finger('touch', 3).down(gone.el, 0, 0, 200)
        expect(menu('contextmenu', gone.el)).toBe(true)
        gone.lp.attach(null)
        await Promise.resolve()
        expect(menu('contextmenu', gone.el)).toBe(false)
    })

    it('never touches a mouse right-click menu', () => {
        const { clock, el } = pressOn()
        const f = new Finger('mouse')
        f.down(el, 0, 0, 0)
        clock.advance(500)
        expect(menu('contextmenu', el)).toBe(false)
        expect(menu('selectstart', el)).toBe(false)
    })

    it("native: 'keep' cancels and writes nothing", () => {
        const style = document.createElement('style')
        style.textContent = '.u { user-select: auto }'
        document.head.appendChild(style)
        const el = mount()
        el.className = 'u'
        const { clock } = pressOn({ native: 'keep' }, el)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        clock.advance(500)
        expect(menu('contextmenu', el)).toBe(false)
        expect(menu('selectstart', el)).toBe(false)
        expect(el.style.getPropertyValue('user-select')).toBe('')
    })

    it('cancels only inside its own element', () => {
        const { el } = pressOn()
        const outside = mount()
        new Finger('touch').down(el, 0, 0, 0)
        expect(menu('contextmenu', outside)).toBe(false)
        expect(menu('contextmenu', mount(el))).toBe(true)
    })

    it('two LongPresses keep the guard until the last of them is done', () => {
        const outer = mount()
        const inner = mount(outer)
        const a = pressOn({}, outer)
        const b = pressOn({}, inner)
        const f = new Finger('touch')
        f.down(inner, 0, 0, 0)
        expect(menu('contextmenu', inner)).toBe(true)
        b.lp.cancel()
        // outer's press is still live: its element still cancels
        expect(menu('contextmenu', outer)).toBe(true)
        a.lp.cancel()
        expect(menu('contextmenu', outer)).toBe(false)
    })

    it('two LongPresses on one element share the guard until both are done', () => {
        const el = mount()
        const a = pressOn({}, el)
        const b = pressOn({}, el)
        new Finger('touch').down(el, 0, 0, 0)
        expect(menu('contextmenu', el)).toBe(true)
        a.lp.cancel()
        expect(menu('contextmenu', el)).toBe(true)
        b.lp.cancel()
        expect(menu('contextmenu', el)).toBe(false)
    })

    it('writes user-select inline for every pointer type, including a mouse, and restores it at detach', async () => {
        const style = document.createElement('style')
        style.textContent = '.u { user-select: auto }'
        document.head.appendChild(style)
        const el = mount()
        el.className = 'u'
        const { lp } = pressOn({}, el)
        expect(el.style.getPropertyValue('user-select')).toBe('none')
        lp.attach(null)
        await Promise.resolve()
        expect(el.style.getPropertyValue('user-select')).toBe('')
    })

    it('a computed text (WebKit resolves auto to text) is the default: the lease writes none, as for auto', () => {
        const style = document.createElement('style')
        style.textContent = '.u { user-select: text }'
        document.head.appendChild(style)
        const el = mount()
        el.className = 'u'
        pressOn({}, el)
        expect(el.style.getPropertyValue('user-select')).toBe('none')
    })

    it('reports an author user-select in the way, once, with the participant', () => {
        const style = document.createElement('style')
        style.textContent = '.u { user-select: all }'
        document.head.appendChild(style)
        const el = mount()
        el.className = 'u'
        const seen: { code: string; detail: unknown }[] = []
        PointerTracker.for(document).setDiagnostic((code, detail) =>
            seen.push({ code, detail })
        )
        pressOn({}, el)
        PointerTracker.for(document).setDiagnostic(null)
        expect(seen).toEqual([
            {
                code: 'ANI_DEV_GESTURE_NATIVE_UI',
                detail: {
                    participant: 'div.u',
                    property: 'user-select',
                    value: 'all',
                },
            },
        ])
        expect(el.style.getPropertyValue('user-select')).toBe('')
    })
})
