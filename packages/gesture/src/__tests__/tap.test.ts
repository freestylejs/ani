// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { GestureRangeError } from '../errors'
import { Tap } from '../index'
import type { Timers } from '../types'
import {
    Finger,
    handlers,
    installDomCleanup,
    ManualClock,
    mount,
    use,
} from './harness'
import { stubPointerCapture } from './pointer'

stubPointerCapture()
installDomCleanup()

function tapOn(options: ConstructorParameters<typeof Tap>[0] = {}) {
    const clock = new ManualClock()
    const el = mount()
    const log: string[] = []
    const tap = use(
        new Tap({
            ...handlers(log),
            timers: clock,
            onRecognize: () => log.push('tap'),
            ...options,
        })
    )
    tap.attach(el)
    return { clock, el, log, tap }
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

const invalid = (call: () => unknown): GestureRangeError => {
    try {
        call()
    } catch (error) {
        return error as GestureRangeError
    }
    throw new Error('expected a throw')
}

describe('options (G-6.5, G-4.2)', () => {
    const bad: [string, () => unknown][] = [
        ['taps 0', () => new Tap({ taps: 0 })],
        ['taps 1.5', () => new Tap({ taps: 1.5 })],
        ['taps NaN', () => new Tap({ taps: Number.NaN })],
        ['taps Infinity', () => new Tap({ taps: Infinity })],
        ['slop -1', () => new Tap({ slop: -1 })],
        ['slop NaN', () => new Tap({ slop: Number.NaN })],
        ['maxDuration 0', () => new Tap({ maxDuration: 0 })],
        ['maxDuration -5', () => new Tap({ maxDuration: -5 })],
        ['maxDuration NaN', () => new Tap({ maxDuration: Number.NaN })],
        ['interval 0', () => new Tap({ interval: 0 })],
        ['interval NaN', () => new Tap({ interval: Number.NaN })],
        [
            'timers without setTimeout',
            () => new Tap({ timers: { now: () => 0 } as unknown as Timers }),
        ],
        [
            'onRecognize that is not a function',
            () => new Tap({ onRecognize: 1 as never }),
        ],
        ['a non-boolean enabled', () => new Tap({ enabled: 'yes' as never })],
    ]
    it.each(
        bad
    )('rejects %s with ANI_GESTURE_INVALID_OPTIONS', (_name, call) => {
        const error = invalid(call)
        expect(error).toBeInstanceOf(RangeError)
        expect(error.code).toBe('ANI_GESTURE_INVALID_OPTIONS')
    })

    it('update() validates; slop 0 and a huge maxDuration are valid', () => {
        const { tap } = tapOn()
        expect(invalid(() => tap.update({ taps: 0 })).code).toBe(
            'ANI_GESTURE_INVALID_OPTIONS'
        )
        expect(() => tap.update({ slop: 0, maxDuration: 30 })).not.toThrow()
    })

    it('maxDuration: Infinity is valid and means no duration limit', () => {
        expect(
            () => new Tap({ maxDuration: Number.POSITIVE_INFINITY })
        ).not.toThrow()
        const { clock, el, log } = tapOn({
            maxDuration: Number.POSITIVE_INFINITY,
        })
        const f = new Finger('touch')
        f.down(el, 5, 5, 0)
        // no duration timer is armed at all
        expect(clock.pending).toBe(0)
        clock.advance(60_000)
        expect(log).toEqual(['press'])
        f.up(el, 5, 5, 60_000)
        expect(log).toEqual(['press', 'tap'])
        expect(clock.pending).toBe(0)
    })

    it('update({ maxDuration }) switches a limit on and off at the next press', () => {
        const { clock, el, log, tap } = tapOn({
            maxDuration: Number.POSITIVE_INFINITY,
        })
        tap.update({ maxDuration: 0.1 })
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        clock.advance(100)
        expect(log).toEqual(['press', 'fail timeout'])
    })

    it('the injected clock is validated and the platform clock is the default', () => {
        vi.useFakeTimers()
        const el = mount()
        const log: string[] = []
        const tap = use(new Tap({ ...handlers(log) }))
        tap.attach(el)
        new Finger('touch').down(el, 0, 0, 0)
        vi.advanceTimersByTime(499)
        expect(log).toEqual(['press'])
        vi.advanceTimersByTime(1)
        expect(log).toEqual(['press', 'fail timeout'])
    })
})

describe('a single tap (G-4.2)', () => {
    it('is recognized at the up, after onPress at the down; the event is at the lift', () => {
        const { el, log, tap } = tapOn()
        const f = new Finger('touch')
        f.down(el, 10, 20, 0)
        expect(log).toEqual(['press'])
        expect(tap.state).toBe('possible')
        f.up(el, 12, 21, 80)
        expect(log).toEqual(['press', 'tap'])
        expect(tap.state).toBe('possible')
    })

    it('the recognition event carries press, time of the lift, pointer type and target', () => {
        const seen: {
            press: number
            time: number
            pointerType: string
            target: Element
        }[] = []
        const { el } = tapOn({
            onRecognize: (e) =>
                seen.push({
                    press: e.press.x,
                    time: e.time,
                    pointerType: e.pointerType,
                    target: e.target,
                }),
        })
        const f = new Finger('pen')
        f.down(el, 10, 0, 100)
        f.up(el, 14, 0, 140)
        expect(seen).toEqual([
            { press: 10, time: 140, pointerType: 'pen', target: el },
        ])
    })

    // ARCH G-1.4: `point` is the latest dispatched position, `translation = point − press`,
    // also when the Tap recognizes after its only pointer lifted.
    it('the recognition event carries the lift position: point and translation', () => {
        const seen: { point: number; translation: number }[] = []
        const { el } = tapOn({
            onRecognize: (e) =>
                seen.push({ point: e.point.x, translation: e.translation.x }),
        })
        const f = new Finger('pen')
        f.down(el, 10, 0, 100)
        f.up(el, 14, 0, 140)
        expect(seen).toEqual([{ point: 14, translation: 4 }])
    })

    it('stays within the slop: exactly 10 px recognizes, past it fails with slop', () => {
        const ok = tapOn()
        const f = new Finger('touch')
        f.down(ok.el, 0, 0, 0)
        f.move(ok.el, 10, 0, 8)
        f.up(ok.el, 10, 0, 16)
        expect(ok.log).toEqual(['press', 'tap'])
        const far = tapOn()
        const g = new Finger('touch', 2)
        g.down(far.el, 0, 0, 100)
        g.move(far.el, 10.01, 0, 108)
        expect(far.log).toEqual(['press', 'fail slop'])
        g.up(far.el, 10.01, 0, 116)
        expect(far.log).toEqual(['press', 'fail slop'])
    })

    it('measures the largest displacement of the press: an out-and-back drag is not a tap', () => {
        const { el, log } = tapOn()
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 30, 0, 8)
        f.move(el, 0, 0, 16)
        f.up(el, 0, 0, 24)
        expect(log).toEqual(['press', 'fail slop'])
    })

    it('a custom slop, including 0, is honoured', () => {
        const zero = tapOn({ slop: 0 })
        const f = new Finger('touch')
        f.down(zero.el, 0, 0, 0)
        f.move(zero.el, 0, 0, 8)
        f.up(zero.el, 0, 0, 16)
        expect(zero.log).toEqual(['press', 'tap'])
        const tight = tapOn({ slop: 2 })
        const g = new Finger('touch', 2)
        g.down(tight.el, 0, 0, 100)
        g.move(tight.el, 3, 0, 108)
        expect(tight.log).toEqual(['press', 'fail slop'])
    })

    it('fails with timeout at maxDuration, and recognizes a press that lifts just before it', () => {
        const slow = tapOn()
        const f = new Finger('touch')
        f.down(slow.el, 0, 0, 0)
        slow.clock.advance(499)
        expect(slow.log).toEqual(['press'])
        slow.clock.advance(1)
        expect(slow.log).toEqual(['press', 'fail timeout'])
        f.up(slow.el, 0, 0, 600)
        expect(slow.log).toEqual(['press', 'fail timeout'])
        const quick = tapOn()
        const g = new Finger('touch', 2)
        g.down(quick.el, 0, 0, 1000)
        quick.clock.advance(499)
        g.up(quick.el, 0, 0, 1499)
        expect(quick.log).toEqual(['press', 'tap'])
        // the duration timer is gone: nothing fires later
        quick.clock.advance(5000)
        expect(quick.log).toEqual(['press', 'tap'])
        expect(quick.clock.pending).toBe(0)
    })

    it('a custom maxDuration applies per press', () => {
        const { clock, el, log } = tapOn({ maxDuration: 0.12 })
        new Finger('touch').down(el, 0, 0, 0)
        clock.advance(120)
        expect(log).toEqual(['press', 'fail timeout'])
    })

    it('never captures the pointer and never touches the native click', () => {
        const set = vi.spyOn(Element.prototype, 'setPointerCapture')
        const { el } = tapOn()
        const f = new Finger('mouse')
        f.down(el, 0, 0, 0)
        f.up(el, 0, 0, 10)
        expect(set).not.toHaveBeenCalled()
        const click = new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            detail: 1,
        })
        el.dispatchEvent(click)
        expect(click.defaultPrevented).toBe(false)
    })

    it('takes one pointer: a second finger on the element does not join', () => {
        const { el, log } = tapOn()
        const a = new Finger('touch', 1)
        const b = new Finger('touch', 2, false)
        a.down(el, 0, 0, 0)
        b.down(el, 500, 0, 0)
        b.move(el, 900, 0, 8)
        b.up(el, 900, 0, 16)
        a.up(el, 0, 0, 24)
        expect(log).toEqual(['press', 'tap'])
    })

    it('a pointer end before the lift fails it with that reason; each press has one terminal', () => {
        const browser = tapOn()
        const f = new Finger('touch')
        f.down(browser.el, 0, 0, 0)
        f.cancel(browser.el)
        expect(browser.log).toEqual(['press', 'fail browser'])
        const blurred = tapOn()
        new Finger('touch', 2).down(blurred.el, 0, 0, 100)
        window.dispatchEvent(new Event('blur'))
        expect(blurred.log).toEqual(['press', 'fail blur'])
    })

    it('shouldReceive can refuse the target: no onPress, no terminal', () => {
        const { el, log } = tapOn({ shouldReceive: () => false })
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.up(el, 0, 0, 10)
        expect(log).toEqual([])
    })

    it('onRecognize may be absent', () => {
        const el = mount()
        const tap = use(new Tap({ timers: new ManualClock() }))
        tap.attach(el)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        expect(() => f.up(el, 0, 0, 10)).not.toThrow()
        expect(tap.state).toBe('possible')
    })
})

describe('several taps (G-3.2, G-4.2)', () => {
    const press = (f: Finger, el: Element, at: number, x = 0) => {
        f.down(el, x, 0, at)
        f.up(el, x, 0, at + 30)
    }

    it('taps: 2 recognizes at the second up; onPress runs at the first press only; one terminal', () => {
        const { clock, el, log } = tapOn({ taps: 2 })
        const f = new Finger('touch')
        press(f, el, 0)
        expect(log).toEqual(['press'])
        clock.advance(100)
        press(f, el, 130)
        expect(log).toEqual(['press', 'tap'])
        expect(clock.pending).toBe(0)
    })

    it('taps: 3 needs three, each inside the interval', () => {
        const { clock, el, log } = tapOn({ taps: 3 })
        const f = new Finger('touch')
        press(f, el, 0)
        clock.advance(200)
        press(f, el, 230)
        clock.advance(200)
        expect(log).toEqual(['press'])
        press(f, el, 460)
        expect(log).toEqual(['press', 'tap'])
    })

    it('fails with timeout when the interval runs out after the first tap, then starts a fresh series', () => {
        const { clock, el, log, tap } = tapOn({ taps: 2 })
        const f = new Finger('touch')
        press(f, el, 0)
        clock.advance(299)
        expect(log).toEqual(['press'])
        clock.advance(1)
        expect(log).toEqual(['press', 'fail timeout'])
        expect(tap.state).toBe('possible')
        press(f, el, 1000)
        expect(log).toEqual(['press', 'fail timeout', 'press'])
        clock.advance(300)
        expect(log).toEqual(['press', 'fail timeout', 'press', 'fail timeout'])
    })

    it('a custom interval applies', () => {
        const { clock, el, log } = tapOn({ taps: 2, interval: 0.08 })
        const f = new Finger('touch')
        press(f, el, 0)
        clock.advance(80)
        expect(log).toEqual(['press', 'fail timeout'])
    })

    it('the second press clears the interval timer and has its own duration limit', () => {
        const { clock, el, log } = tapOn({ taps: 2 })
        const f = new Finger('touch')
        press(f, el, 0)
        clock.advance(100)
        f.down(el, 0, 0, 130)
        expect(clock.pending).toBe(1) // only the duration timer
        clock.advance(500)
        expect(log).toEqual(['press', 'fail timeout'])
        f.up(el, 0, 0, 700)
        expect(log).toEqual(['press', 'fail timeout'])
    })

    it('the second press that moves too far fails with slop; the series is over', () => {
        const { clock, el, log } = tapOn({ taps: 2 })
        const f = new Finger('touch')
        press(f, el, 0)
        f.down(el, 0, 0, 100)
        f.move(el, 30, 0, 108)
        f.up(el, 30, 0, 116)
        expect(log).toEqual(['press', 'fail slop'])
        expect(clock.pending).toBe(0)
        press(f, el, 1000)
        expect(log.filter((l) => l === 'press')).toHaveLength(2)
    })

    it('a series waiting for its interval fails with unmount when detached, and with owner when disabled or cancelled', async () => {
        const detached = tapOn({ taps: 2 })
        press(new Finger('touch'), detached.el, 0)
        detached.tap.attach(null)
        await Promise.resolve()
        expect(detached.log).toEqual(['press', 'fail unmount'])
        expect(detached.clock.pending).toBe(0)

        const disabled = tapOn({ taps: 2 })
        press(new Finger('touch', 2), disabled.el, 0)
        disabled.tap.update({ enabled: false })
        expect(disabled.log).toEqual(['press', 'fail owner'])
        expect(disabled.clock.pending).toBe(0)

        const cancelled = tapOn({ taps: 2 })
        press(new Finger('touch', 3), cancelled.el, 0)
        cancelled.tap.cancel()
        expect(cancelled.log).toEqual(['press', 'fail owner'])
    })

    it('a pointer end during the second press fails the series with that reason', () => {
        const { el, log } = tapOn({ taps: 2 })
        const f = new Finger('touch')
        press(f, el, 0)
        f.down(el, 0, 0, 100)
        f.cancel(el)
        expect(log).toEqual(['press', 'fail browser'])
    })

    it('a series of one tap that was recognized does not leak into the next press', () => {
        const { el, log } = tapOn()
        const f = new Finger('touch')
        press(f, el, 0)
        press(f, el, 100)
        expect(log).toEqual(['press', 'tap', 'press', 'tap'])
    })
})

describe('timer ownership across updates (L4-B2)', () => {
    it('clears a duration timer through its creating source', () => {
        const sourceA = new ManualClock()
        const sourceB = new ManualClock()
        const el = mount()
        const log: string[] = []
        const tap = use(
            new Tap({
                ...handlers(log),
                timers: sourceA,
                onRecognize: () => log.push('tap'),
            })
        )
        tap.attach(el)
        const finger = new Finger('touch')

        finger.down(el, 0, 0, 0)
        sourceA.advance(100)
        tap.update({ timers: sourceB })
        finger.up(el, 0, 0, 100)
        expect(sourceA.pending).toBe(0)

        finger.down(el, 0, 0, 101)
        expect(sourceB.pending).toBe(1)
        sourceA.advance(400)
        expect(log).toEqual(['press', 'tap', 'press'])
        expect(sourceB.pending).toBe(1)

        finger.up(el, 0, 0, 200)
        expect(log).toEqual(['press', 'tap', 'press', 'tap'])
        expect(sourceB.pending).toBe(0)
    })

    it('clears an inter-tap interval through its creating source', () => {
        const sourceA = new ManualClock()
        const sourceB = new ManualClock()
        const el = mount()
        const log: string[] = []
        const tap = use(
            new Tap({
                ...handlers(log),
                timers: sourceA,
                taps: 2,
                onRecognize: () => log.push('tap'),
            })
        )
        tap.attach(el)
        const finger = new Finger('touch')

        finger.down(el, 0, 0, 0)
        finger.up(el, 0, 0, 30)
        expect(sourceA.pending).toBe(1)
        tap.update({ timers: sourceB })

        finger.down(el, 0, 0, 130)
        expect(sourceA.pending).toBe(0)
        expect(sourceB.pending).toBe(1)
        sourceA.advance(300)
        expect(log).toEqual(['press'])
        expect(sourceB.pending).toBe(1)

        finger.up(el, 0, 0, 160)
        expect(log).toEqual(['press', 'tap'])
        expect(sourceB.pending).toBe(0)
    })

    it('ignores queued duration and interval callbacks from the previous tap series', () => {
        const sourceA = new QueuedTimers()
        const sourceB = new ManualClock()
        const el = mount()
        const log: string[] = []
        const tap = use(
            new Tap({
                ...handlers(log),
                timers: sourceA,
                taps: 2,
                onRecognize: () => log.push('tap'),
            })
        )
        tap.attach(el)
        const finger = new Finger('touch')

        finger.down(el, 0, 0, 0)
        finger.up(el, 0, 0, 30)
        tap.update({ timers: sourceB })
        finger.down(el, 0, 0, 130)

        sourceA.fire(0) // the first press's duration callback
        sourceA.fire(1) // the first tap's interval callback
        expect(log).toEqual(['press'])
        expect(sourceB.pending).toBe(1)

        finger.up(el, 0, 0, 160)
        expect(log).toEqual(['press', 'tap'])
        expect(sourceB.pending).toBe(0)
    })
})

describe('touch-action (G-5.4)', () => {
    it('derives manipulation, restores it at detach, and touchAction: false writes nothing', async () => {
        const { el, tap } = tapOn()
        expect(el.style.getPropertyValue('touch-action')).toBe('manipulation')
        tap.attach(null)
        await Promise.resolve()
        expect(el.style.getPropertyValue('touch-action')).toBe('')
        const opt = tapOn({ touchAction: false })
        expect(opt.el.style.getPropertyValue('touch-action')).toBe('')
    })
})
