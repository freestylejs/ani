import { describe, expect, it } from 'vitest'
import { createManualClock } from '../../../../../../core/src/testing/index'
import { ClockDriven } from '../clock_driven'

/** A tween of one value from 0 to 1 over 0.1 s, started at the renderer's `now`. */
class Probe extends ClockDriven {
    start: number | null = null
    drawn: number[] = []
    begin() {
        this.start = this.now
        this.wake()
    }
    /** Starts a timer `ms` from now. */
    later(ms: number, run: () => void) {
        return this.timerClock.setTimeout(run, ms)
    }
    value(time: number) {
        if (this.start === null) return 0
        return Math.min(1, Math.max(0, (time - this.start) / 0.1))
    }
    protected step() {
        // No bookkeeping between the timers and the draw.
    }
    protected moving(time: number) {
        return this.start !== null && this.value(time) < 1
    }
    protected draw(time: number) {
        this.drawn.push(this.value(time))
    }
}

describe('ClockDriven time', () => {
    it('a motion started while asleep begins at once: the first frame advances it by the time since the wake', () => {
        const manual = createManualClock()
        const probe = new Probe(manual.clock)
        // A first motion runs to its end, and the renderer sleeps...
        probe.begin()
        manual.frames(10, 16)
        expect(manual.clock.size).toBe(0)
        // ...a long time (the clock runs other frames meanwhile).
        manual.advance(5000)
        probe.drawn = []
        probe.begin()
        // Woken, before its first frame: time runs from the wake, not from
        // the frame before the sleep (two reads in one event agree).
        expect(probe.now).toBe(probe.start)
        manual.advance(5)
        expect(probe.now).toBeCloseTo(probe.start! + 0.005, 9)
        manual.frame(16)
        expect(probe.drawn.at(-1)).toBeCloseTo(0.21, 6)
        probe.dispose()
    })

    it('a motion started between frames neither stalls nor lags', () => {
        const manual = createManualClock()
        const probe = new Probe(manual.clock)
        const keep = new Probe(manual.clock)
        keep.begin() // keeps the renderer's clock running
        probe.begin()
        manual.frame(16)
        probe.start = null
        manual.frame(16)
        // Awake, 6 ms after a frame:
        manual.advance(6)
        probe.begin()
        manual.frame(10)
        expect(probe.drawn.at(-1)).toBeCloseTo(0.1, 6)
        probe.dispose()
        keep.dispose()
    })

    it('timers run on the same time, on the first frame at or after them', () => {
        const manual = createManualClock()
        const probe = new Probe(manual.clock)
        manual.advance(3000)
        const fired: number[] = []
        probe.later(40, () => fired.push(probe.now))
        manual.frames(2, 16)
        expect(fired).toEqual([])
        manual.frame(16)
        expect(fired).toHaveLength(1)
        // Run in the frame that reaches it: `now` reads that frame's time.
        expect(fired[0]).toBeCloseTo(0.048, 9)
        // Nothing moves and no timer is pending: it lets go of the clock.
        manual.frame(16)
        expect(manual.clock.size).toBe(0)
        probe.dispose()
    })

    it('dispose cancels timers and draws nothing after', () => {
        const manual = createManualClock()
        const probe = new Probe(manual.clock)
        let fired = false
        probe.later(10, () => {
            fired = true
        })
        probe.begin()
        manual.frame(16)
        const drawn = probe.drawn.length
        probe.dispose()
        manual.frames(4, 16)
        expect(fired).toBe(true)
        expect(probe.drawn.length).toBe(drawn)
        expect(manual.clock.size).toBe(0)
    })
})
