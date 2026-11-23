// @vitest-environment jsdom

import { expect, it } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import { createLayoutGroup } from '../../scope'

it('finish is a terminal no-op after dispose', () => {
    const mc = createManualClock()
    const group = createLayoutGroup({ clock: mc.clock })

    group.dispose()
    const disposedStats = group.stats

    expect(group.finish()).toBeUndefined()
    expect(group.disposed).toBe(true)
    expect(group.stats).toEqual(disposedStats)
    expect(mc.clock.size).toBe(0)
})
