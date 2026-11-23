import { describe, expect, it } from 'vitest'
import { microtask, noop } from '../../scope/platform'

describe('scope/platform base goldens', () => {
    it('noop returns the frozen-base terminal value', () => {
        expect(noop()).toBeUndefined()
    })

    it('microtask preserves the frozen-base scheduling order', async () => {
        const order = ['before']

        microtask(() => order.push('microtask'))
        order.push('after')
        await Promise.resolve()

        expect(order).toEqual(['before', 'after', 'microtask'])
    })
})
