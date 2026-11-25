// @vitest-environment jsdom

import { expect, it, vi } from 'vitest'

const checks = vi.hoisted(() => ({
    added: vi.fn(),
    removed: vi.fn(),
    captureRead: vi.fn(),
    flushStart: vi.fn(),
    flushRead: vi.fn(),
    dispose: vi.fn(),
}))

vi.mock('../../dev', () => ({
    createLayoutDevChecks: () => checks,
}))

import { createManualClock } from '../../../../core/src/testing/index'
import { createLayoutGroup } from '../../scope'
import { createRectModel } from '../rect_model'

it('a throwing structure disconnect skips dev disposal but still closes the scope and releases its claims', () => {
    const model = createRectModel()
    const group = createLayoutGroup({ clock: createManualClock().clock })
    const element = document.createElement('div')
    document.body.append(element)
    const originalDisconnect = MutationObserver.prototype.disconnect
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect')
    try {
        model.place(element, { x: 0, y: 0, w: 40, h: 40 })
        const remove = group.add(element)
        group.capture()
        disconnect.mockImplementationOnce(function (this: MutationObserver) {
            originalDisconnect.call(this)
            throw new Error('disconnect')
        })

        expect(() => group.dispose()).not.toThrow()
        expect(disconnect).toHaveBeenCalledTimes(1)
        expect(checks.dispose).not.toHaveBeenCalled()
        expect(group.disposed).toBe(true)
        expect(group.stats.tracks).toBe(0)
        expect(remove()).toBeUndefined()
        const next = createLayoutGroup()
        const release = next.add(element)
        release()
        next.dispose()
    } finally {
        disconnect.mockRestore()
        group.dispose()
        element.remove()
        vi.restoreAllMocks()
    }
})
