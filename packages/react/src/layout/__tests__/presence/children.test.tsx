import { createElement, Fragment, type ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { childrenEntries } from '../../presence/children'

const keysOf = (children: ReactNode): Array<string | number> =>
    childrenEntries(children).map(([key]) => key)

describe('childrenEntries', () => {
    it('counts only valid flattened elements when assigning index keys', () => {
        const first = createElement('div')
        const second = createElement('span')

        expect(
            keysOf([null, false, 'text', 7, first, undefined, second])
        ).toEqual(['0', '1'])
    })

    it('keeps explicit keys and uses the flattened result index for unkeyed elements', () => {
        const named = createElement('div', { key: 'named' })
        const unkeyed = createElement('span')

        expect(keysOf([named, unkeyed])).toEqual(['named', '1'])
    })

    it('flattens keyless and keyed fragments and drops the fragment key', () => {
        const first = createElement('div')
        const named = createElement('span', { key: 'inside' })
        const keyless = createElement(Fragment, null, first)
        const keyed = createElement(Fragment, { key: 'outer' }, named)

        expect(keysOf([keyless, keyed])).toEqual(['0', 'inside'])
    })

    it('flattens nested arrays and drops primitive children', () => {
        const first = createElement('div', { key: 'a' })
        const second = createElement('span')

        expect(
            keysOf([[null, [first]], 'ignored', [false, [[second]]], 42])
        ).toEqual(['a', '1'])
    })
})
