// @vitest-environment jsdom

import { expect, it } from 'vitest'
import { createLayoutGroup } from '../../scope'

it('keeps the public stats keys in their base order', () => {
    const group = createLayoutGroup()

    expect(Object.keys(group.stats)).toEqual([
        'captures',
        'reads',
        'rects',
        'offsets',
        'styles',
        'layoutOffsets',
        'probes',
        'parents',
        'tracks',
        'holds',
        'lastMovers',
    ])

    group.dispose()
})
