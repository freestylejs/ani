import { describe, expect, it } from 'vitest'
import { straight } from '../support/straight'
import { createManualClock } from './manual_clock'

describe('real clock + real values', () => {
    it('drives 1000 values at once to their ends and drains to 0 subscribers', () => {
        const m = createManualClock()
        const lines = Array.from({ length: 1000 }, (_, i) => {
            const line = straight(m.clock, 0.2 + (i % 10) * 0.1)
            line.play()
            return line
        })
        expect(m.clock.size).toBe(1000)
        expect(m.pending).toBe(1)
        m.frames(30, 100)
        for (const line of lines) {
            expect(line.status).toBe('ENDED')
            expect(line.value).toEqual({ x: 100 })
        }
        expect(m.clock.size).toBe(0)
        expect(m.pending).toBe(0)
    })

    it('does not accumulate subscribers over 5000 plays and disposals', () => {
        const m = createManualClock()
        for (let i = 0; i < 5000; i++) {
            const line = straight(m.clock, 10)
            line.play()
            if (i % 3 === 0) m.frame(16)
            line.dispose()
        }
        expect(m.clock.size).toBe(0)
        expect(m.pending).toBe(0)
    })

    it('stays on the wall clock under jank and pauses across a suspension', () => {
        const m = createManualClock()
        const line = straight(m.clock, 10)
        line.play()
        // jank: 16 ms, then a 400 ms frame -> both applied in full
        m.frame(16)
        m.frame(400)
        expect(line.value.x).toBeCloseTo(4.16, 5)
        // suspension (hidden tab): a 5 s gap advances by one ordinary frame
        m.frame(5000)
        expect(line.value.x).toBeCloseTo(4.32, 5)
        m.frame(16)
        expect(line.value.x).toBeCloseTo(4.48, 5)
    })
})
