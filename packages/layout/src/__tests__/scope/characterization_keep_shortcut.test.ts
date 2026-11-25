// @vitest-environment jsdom

import { expect, it } from 'vitest'
import { createLayoutGroup } from '../../scope'

it('keeps the hidden keep-shortcut seam non-enumerable and immutable', () => {
    const group = createLayoutGroup()
    const symbol = Symbol.for('ani-layout.keep-shortcut')

    expect(Object.getOwnPropertyDescriptor(group, symbol)).toMatchObject({
        value: expect.any(Function),
        writable: false,
        enumerable: false,
        configurable: false,
    })
    expect(Object.prototype.propertyIsEnumerable.call(group, symbol)).toBe(
        false
    )
    expect(Object.getOwnPropertySymbols(group)).toEqual([symbol])

    group.dispose()
})
