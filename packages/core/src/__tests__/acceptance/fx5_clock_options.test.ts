import { describe, expect, it } from 'vitest'
import { createClock } from '../../index'
import { createManualClock } from '../../testing'
import { straight } from '../support/straight'

describe('FX5: clock options are validated', () => {
    it('C3: nothing changes when configure throws', () => {
        const m = createManualClock({ lagThreshold: Number.POSITIVE_INFINITY })
        m.clock.configure({ maxDeltaTime: 0.05 })
        expect(() =>
            m.clock.configure({ maxDeltaTime: 1, lagThreshold: -1 })
        ).toThrow(RangeError)
        const line = straight(m.clock, 1)
        line.play()
        m.frames(5, 200)
        expect(line.value.x).toBeLessThanOrEqual(25 + 1e-9)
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
