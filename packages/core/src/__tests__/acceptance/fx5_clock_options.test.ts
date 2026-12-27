import { describe, expect, it } from 'vitest'
import * as a from '../../index'
import { createClock, rafTimeline } from '../../index'
import { createManualClock } from '../../testing'

describe('FX5: clock options are validated', () => {
    it('C3: nothing changes when configure throws', () => {
        const m = createManualClock({ lagThreshold: Number.POSITIVE_INFINITY })
        m.clock.configure({ maxDeltaTime: 0.05 })
        expect(() =>
            m.clock.configure({ maxDeltaTime: 1, lagThreshold: -1 })
        ).toThrow(RangeError)
        const line = rafTimeline(
            a.ani({ to: { x: 100 }, duration: 1, timing: a.timing.linear() }),
            { clock: m.clock }
        )
        line.play({ from: { x: 0 } })
        m.frames(5, 200)
        expect(line.value?.x ?? 0).toBeLessThanOrEqual(25 + 1e-9)
        line.dispose()
    })

    it('C4: valid calls still work', () => {
        const clock = createClock()
        expect(() => clock.configure({})).not.toThrow()
        expect(() => clock.configure({ lagThreshold: 0.3 })).not.toThrow()
        expect(() =>
            clock.configure({ lagThreshold: 0.3, maxDeltaTime: 0.1 })
        ).not.toThrow()
    })
})
