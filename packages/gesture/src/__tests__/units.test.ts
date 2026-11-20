// @vitest-environment jsdom
/**
 * Time units (G-1.5, G-6.5): option durations are seconds, timestamps are
 * milliseconds, and a finite duration above 30 is a millisecond mistake that
 * throws. Named mutations: read a duration as milliseconds (drop the `* 1000`);
 * drop the `> 30` guard.
 */
import { describe, expect, it } from 'vitest'
import type { GestureRangeError } from '../errors'
import { LongPress, ScrollModel, Tap } from '../index'
import { Finger, installDomCleanup, ManualClock, mount, use } from './harness'
import { stubPointerCapture } from './pointer'

stubPointerCapture()
installDomCleanup()

const thrown = (call: () => unknown): GestureRangeError => {
    try {
        call()
    } catch (error) {
        return error as GestureRangeError
    }
    throw new Error('expected a throw')
}

const SECONDS = /durations are in seconds/

describe('the > 30 guard (G-1.5, G-6.5)', () => {
    const cases: [string, () => unknown][] = [
        ['LongPress.duration 500', () => new LongPress({ duration: 500 })],
        [
            'LongPress.duration 30.001',
            () => new LongPress({ duration: 30.001 }),
        ],
        ['Tap.maxDuration 500', () => new Tap({ maxDuration: 500 })],
        ['Tap.interval 300', () => new Tap({ interval: 300 })],
        [
            'ScrollModel.bounceDuration 400',
            () =>
                new ScrollModel({
                    min: 0,
                    max: 10,
                    size: 1,
                    bounceDuration: 400,
                }),
        ],
    ]

    it.each(
        cases
    )('%s throws ANI_GESTURE_INVALID_OPTIONS "durations are in seconds"', (_name, make) => {
        const error = thrown(make)
        expect(error).toBeInstanceOf(RangeError)
        expect(error.code).toBe('ANI_GESTURE_INVALID_OPTIONS')
        expect(error.message).toMatch(SECONDS)
    })

    it('update() applies the same guard', () => {
        expect(
            thrown(() => new LongPress().update({ duration: 500 })).message
        ).toMatch(SECONDS)
        expect(
            thrown(() => new Tap().update({ maxDuration: 500 })).message
        ).toMatch(SECONDS)
        expect(
            thrown(() => new Tap().update({ interval: 31 })).message
        ).toMatch(SECONDS)
    })

    it('30 is valid, and Infinity is valid for Tap.maxDuration only', () => {
        expect(() => new LongPress({ duration: 30 })).not.toThrow()
        expect(() => new Tap({ maxDuration: 30, interval: 30 })).not.toThrow()
        expect(
            () => new Tap({ maxDuration: Number.POSITIVE_INFINITY })
        ).not.toThrow()
        expect(
            thrown(() => new Tap({ interval: Number.POSITIVE_INFINITY })).code
        ).toBe('ANI_GESTURE_INVALID_OPTIONS')
        expect(
            thrown(() => new LongPress({ duration: Number.POSITIVE_INFINITY }))
                .code
        ).toBe('ANI_GESTURE_INVALID_OPTIONS')
    })
})

describe('seconds on the timers (G-1.5)', () => {
    it('LongPress: the default hold is 0.5 s, and duration 0.2 is 200 ms on the timers', () => {
        const clock = new ManualClock()
        const el = mount()
        const log: string[] = []
        use(
            new LongPress({ timers: clock, onBegin: () => log.push('begin') })
        ).attach(el)
        new Finger('touch').down(el, 0, 0, 0)
        clock.advance(499)
        expect(log).toEqual([])
        clock.advance(1)
        expect(log).toEqual(['begin'])

        const quick = new ManualClock()
        const el2 = mount()
        const log2: string[] = []
        use(
            new LongPress({
                timers: quick,
                duration: 0.2,
                onBegin: () => log2.push('begin'),
            })
        ).attach(el2)
        new Finger('touch', 2).down(el2, 0, 0, 0)
        quick.advance(199)
        expect(log2).toEqual([])
        quick.advance(1)
        expect(log2).toEqual(['begin'])
    })

    it('Tap: maxDuration 0.5 s times a press out, and interval 0.3 s ends a series', () => {
        const clock = new ManualClock()
        const el = mount()
        const log: string[] = []
        use(
            new Tap({
                timers: clock,
                taps: 2,
                onFail: (reason) => log.push(`fail ${reason}`),
                onRecognize: () => log.push('tap'),
            })
        ).attach(el)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        clock.advance(499)
        expect(log).toEqual([])
        clock.advance(1)
        expect(log).toEqual(['fail timeout'])

        const g = new Finger('touch', 2)
        g.down(el, 0, 0, 1000)
        g.up(el, 0, 0, 1010)
        clock.advance(299)
        expect(log).toEqual(['fail timeout'])
        clock.advance(1)
        expect(log).toEqual(['fail timeout', 'fail timeout'])
    })

    it('ScrollModel: bounceDuration 0.4 is the default bounce (ω = 2π / 400 per ms)', () => {
        const dflt = new ScrollModel({ min: 0, max: 1000, size: 800 })
        const explicit = new ScrollModel({
            min: 0,
            max: 1000,
            size: 800,
            bounceDuration: 0.4,
        })
        for (const m of [dflt, explicit]) {
            m.set(1000)
            m.drag(250, { overscroll: true })
            m.release(0, 0)
        }
        for (const t of [50, 150, 400, 900])
            expect(dflt.step(t)).toBeCloseTo(explicit.step(t), 9)
        // 0.8 s is slower than 0.4 s
        const slow = new ScrollModel({
            min: 0,
            max: 1000,
            size: 800,
            bounceDuration: 0.8,
        })
        slow.set(1000)
        slow.drag(250, { overscroll: true })
        slow.release(0, 0)
        expect(slow.step(400)).toBeGreaterThan(dflt.step(400))
    })

    it('the bounce equation, with its unit conversion (G-7.1): 12.444 px after 16 ms from the bound at 1000 px/s, 48.66 px launched 50 px past it', () => {
        const omega = (2 * Math.PI) / 400 // per ms for bounceDuration 0.4
        // at the bound, leaving it at 1000 px/s: y = w0 · t · e^(−ωt), w0 = 1 px/ms
        const out = new ScrollModel({ min: 0, max: 1000, size: 800 })
        out.set(1000)
        out.release(1000, 0)
        expect(out.step(16) - 1000).toBeCloseTo(16 * Math.exp(-omega * 16), 6)
        expect(out.step(16) - 1000).toBeCloseTo(12.4443, 3)
        // launched past the bound, at rest: y = y0 · (1 + ωt) · e^(−ωt)
        const past = new ScrollModel({ min: 0, max: 1000, size: 800 })
        past.set(1000)
        past.drag(200, { overscroll: true })
        const y0 = past.offset - 1000
        expect(y0).toBeGreaterThan(0)
        past.release(0, 0)
        expect(past.step(16) - 1000).toBeCloseTo(
            y0 * (1 + omega * 16) * Math.exp(-omega * 16),
            6
        )
    })

    it('setBounds takes no rate or bounceDuration: it validates min, max, now and size only (G-6.5)', () => {
        const m = new ScrollModel({ min: 0, max: 10, size: 1 })
        expect(thrown(() => m.setBounds(5, 1, 0)).code).toBe(
            'ANI_GESTURE_INVALID_OPTIONS'
        )
        expect(thrown(() => m.setBounds(0, 10, Number.NaN)).code).toBe(
            'ANI_GESTURE_INVALID_OPTIONS'
        )
        expect(thrown(() => m.setBounds(0, 10, 0, 0)).code).toBe(
            'ANI_GESTURE_INVALID_OPTIONS'
        )
        expect(() => m.setBounds(0, 20, 0, 5)).not.toThrow()
    })
})
