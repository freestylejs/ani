import { afterEach, describe, expect, it, vi } from 'vitest'
import { createClock } from '../clock'

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('clock reducedMotion', () => {
    it('tolerates a matchMedia that returns nothing', () => {
        vi.stubGlobal(
            'matchMedia',
            vi.fn(() => null)
        )
        expect(createClock().reducedMotion).toBe(false)
    })

    it('picks up matchMedia that appears after the first read', () => {
        vi.stubGlobal('matchMedia', undefined)
        const clock = createClock()
        expect(clock.reducedMotion).toBe(false)

        vi.stubGlobal(
            'matchMedia',
            vi.fn(() => ({ matches: true }))
        )
        expect(clock.reducedMotion).toBe(true)
    })
})
