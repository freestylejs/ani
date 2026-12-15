/**
 * The frame loop requests every frame with one callback bound once (report
 * C4): a steady loop allocates no closure per frame. A request invalidated by
 * a cancel can no longer run a tick, even when the platform could not cancel
 * it.
 */
import { describe, expect, it } from 'vitest'
import { type Animatable, createClock } from '../clock'

function source() {
    const requested: ((timestamp: number) => void)[] = []
    let time = 0
    return {
        requested,
        now: () => time,
        requestFrame: (callback: (timestamp: number) => void) => {
            requested.push(callback)
            return requested.length
        },
        // a platform that cannot cancel: the old callback stays callable
        cancelFrame: () => undefined,
        run(ms = 16) {
            time += ms
            requested.at(-1)!(time)
        },
    }
}

describe('the frame callback (report C4)', () => {
    it('a steady loop re-arms with the same callback every frame', () => {
        const s = source()
        const clock = createClock({
            requestFrame: s.requestFrame,
            cancelFrame: s.cancelFrame,
            now: s.now,
        })
        let updates = 0
        clock.subscribe({ update: () => updates++ })
        for (let i = 0; i < 10; i++) s.run()
        expect(updates).toBe(10)
        expect(s.requested).toHaveLength(11)
        expect(new Set(s.requested).size).toBe(1)
    })

    it('a request invalidated by a cancel runs no tick; the new one does', () => {
        const s = source()
        const clock = createClock({
            requestFrame: s.requestFrame,
            cancelFrame: s.cancelFrame,
            now: s.now,
        })
        let updates = 0
        const subscriber: Animatable = { update: () => updates++ }
        clock.subscribe(subscriber)
        s.run()
        const stale = s.requested.at(-1)!
        // idle: the pending request is cancelled (the platform cannot)
        clock.unsubscribe(subscriber)
        clock.subscribe(subscriber)
        const live = s.requested.at(-1)!
        expect(live).not.toBe(stale)
        stale(100)
        expect(updates).toBe(1)
        live(116)
        expect(updates).toBe(2)
        // the new lineage is steady again
        s.run()
        expect(s.requested.at(-1)).toBe(s.requested.at(-2))
    })
})
