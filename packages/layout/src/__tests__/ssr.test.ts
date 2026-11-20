import { describe, expect, it } from 'vitest'
import * as adapter from '../adapter'
import * as layout from '../index'

describe('layout package without DOM', () => {
    it('imports and exposes the public surface in Node', () => {
        expect(typeof layout.createPresence).toBe('function')
        expect(typeof adapter.reconcilePresence).toBe('function')
        expect(typeof adapter.settlePresence).toBe('function')
        expect(adapter.hasDOM()).toBe(false)
        expect(layout.supportsViewTransition()).toBe(false)
    })

    it('a layout group is a no-op without DOM: hydration never animates', async () => {
        const group = layout.createLayoutGroup()
        group.capture()
        await expect(group.flush()).resolves.toEqual({
            status: 'no-change',
            snapped: [],
        })
        expect(group.stats).toEqual({
            captures: 0,
            reads: 0,
            rects: 0,
            offsets: 0,
            styles: 0,
            layoutOffsets: 0,
            probes: 0,
            parents: 0,
            tracks: 0,
            holds: 0,
            lastMovers: 0,
        })
        group.dispose()
        await expect(group.flush()).resolves.toMatchObject({
            status: 'disposed',
        })
    })
})
