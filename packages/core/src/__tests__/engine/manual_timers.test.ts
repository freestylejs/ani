import { describe, expect, it, vi } from 'vitest'
import { createManualClock } from '~/testing'

/**
 * Manual-clock timers (ARCHITECTURE C-2.5): one clock drives frames and
 * timers, in (due, insertion) order, before the frame's read phase.
 */
describe('manual clock timers (C-2.5)', () => {
    it('frame and advance fire every due timer in (due, insertion) order', () => {
        const m = createManualClock()
        const seen: string[] = []
        m.timers.setTimeout(() => seen.push('b'), 30)
        m.timers.setTimeout(() => seen.push('a'), 10)
        m.timers.setTimeout(() => seen.push('c'), 30)
        expect(m.pendingTimers).toBe(3)
        m.advance(9)
        expect(seen).toEqual([])
        m.advance(1)
        expect(seen).toEqual(['a'])
        m.frame(20)
        expect(seen).toEqual(['a', 'b', 'c'])
        expect(m.pendingTimers).toBe(0)
    })

    it('a due timer fires before the frame read phase', () => {
        const m = createManualClock()
        const order: string[] = []
        m.clock.read(() => order.push('read'))
        m.timers.setTimeout(() => order.push('timer'), 16)
        m.frame(16)
        expect(order).toEqual(['timer', 'read'])
    })

    it('a timer set by a firing timer that is already due fires in the same call', () => {
        const m = createManualClock()
        const seen: number[] = []
        m.timers.setTimeout(() => {
            seen.push(m.now)
            m.timers.setTimeout(() => seen.push(m.now), 0)
        }, 5)
        m.advance(5)
        expect(seen).toEqual([1005, 1005])
    })

    it('clearTimeout drops a pending timer; now() is the manual time', () => {
        const m = createManualClock()
        const run = vi.fn()
        const id = m.timers.setTimeout(run, 10)
        m.timers.clearTimeout(id)
        m.advance(50)
        expect(run).not.toHaveBeenCalled()
        expect(m.timers.now()).toBe(m.now)
    })
})
