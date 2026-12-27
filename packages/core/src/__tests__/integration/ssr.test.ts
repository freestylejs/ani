// @vitest-environment node

import { describe, expect, it } from 'vitest'
import { ani, defaultClock } from '../../index'

describe('core without a DOM (SSR / plain Node)', () => {
    it('has no window, document or requestAnimationFrame', () => {
        expect(typeof window).toBe('undefined')
        expect(typeof document).toBe('undefined')
        expect(typeof requestAnimationFrame).toBe('undefined')
    })

    it('goes somewhere, stops and is disposed without throwing or retaining subscribers', () => {
        const value = ani.value({ x: 0 })
        expect(() => value.to({ x: 100 }, ani.curve())).not.toThrow()
        expect(value.value).toEqual({ x: 0 })
        expect(() => value.stop()).not.toThrow()
        expect(() => value.dispose()).not.toThrow()
        expect(defaultClock.size).toBe(0)
    })
})
