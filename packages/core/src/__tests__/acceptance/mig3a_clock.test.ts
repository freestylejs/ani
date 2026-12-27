import { afterEach, describe, expect, it } from 'vitest'
import { defaultClock } from '../../index'
import { createManualClock, resetDefaultClock } from '../../testing'
import { straight } from '../support/straight'

afterEach(() => {
    resetDefaultClock()
})

describe('MIG3a: instance `clock.configure`', () => {
    it('C1: `configure({ maxDeltaTime })` caps each frame', () => {
        const m = createManualClock({ lagThreshold: Infinity })
        m.clock.configure({ maxDeltaTime: 0.05 })
        const line = straight(m.clock, 1)
        line.play()
        m.frames(5, 200)
        const x = line.value.x
        expect(x).toBeGreaterThan(0)
        expect(x).toBeLessThanOrEqual(25 + 1e-9)
        line.dispose()
    })

    it('C2: an invalid `configure` throws and changes nothing (atomic)', () => {
        const m = createManualClock({ lagThreshold: Infinity })
        m.clock.configure({ maxDeltaTime: 0.05 })
        expect(() =>
            m.clock.configure({ maxDeltaTime: 1, lagThreshold: -1 })
        ).toThrow()
        expect(() => m.clock.configure({ maxDeltaTime: Number.NaN })).toThrow()

        const line = straight(m.clock, 1)
        line.play()
        m.frames(5, 200)
        expect(line.value.x).toBeLessThanOrEqual(25 + 1e-9)
        line.dispose()
    })

    it('C3: `defaultClock.configure` accepts the same options', () => {
        expect(() =>
            defaultClock.configure({ maxDeltaTime: 0.1, lagThreshold: 0.3 })
        ).not.toThrow()
    })
})
