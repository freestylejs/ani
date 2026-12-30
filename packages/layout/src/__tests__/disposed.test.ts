// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { createManualClock } from '../../../core/src/testing/index'
import { createPresence } from '../presence'
import { createLayoutGroup } from '../scope'

describe('disposed', () => {
    it('the layout group is false until dispose(), then true, idempotently', () => {
        const group = createLayoutGroup({ clock: createManualClock().clock })
        expect(group.disposed).toBe(false)
        group.dispose()
        expect(group.disposed).toBe(true)
        group.dispose()
        expect(group.disposed).toBe(true)
    })

    it('the presence handle is false until dispose(), then true, idempotently', () => {
        const element = document.createElement('div')
        document.body.append(element)
        const handle = createPresence(
            element,
            { enter: { opacity: 1 }, exit: { opacity: 0 } },
            { clock: createManualClock().clock }
        )
        expect(handle.disposed).toBe(false)
        handle.dispose()
        expect(handle.disposed).toBe(true)
        handle.dispose()
        expect(handle.disposed).toBe(true)
        element.remove()
    })
})
