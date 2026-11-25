// @vitest-environment jsdom

import { expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import { createLayoutGroup } from '../../scope'
import { createRectModel } from '../rect_model'

it('reads the original options object onSnap at snap delivery', async () => {
    const model = createRectModel()
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const initial = vi.fn()
    const current = vi.fn()
    const options = { clock: createManualClock().clock, onSnap: initial }
    const group = createLayoutGroup(options)
    const element = document.createElement('div')
    document.body.append(element)
    try {
        model.place(element, { x: 0, y: 0, w: 40, h: 40 })
        group.add(element)
        group.capture()
        await group.flush()
        options.onSnap = current
        model.place(element, { x: 120, y: 0, w: 40, h: 40 })

        const report = await group.flush()

        expect(report.snapped).toEqual([{ element, reason: 'stale' }])
        expect(initial).not.toHaveBeenCalled()
        expect(current).toHaveBeenCalledExactlyOnceWith(element, 'stale')
    } finally {
        group.dispose()
        element.remove()
        vi.restoreAllMocks()
    }
})
