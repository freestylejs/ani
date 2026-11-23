import type { PresenceEntry } from '@freestylejs/ani-layout'
import { createElement, Fragment, type ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { childrenEntries, retainForWait } from '../../presence/children'

const keysOf = (children: ReactNode): Array<string | number> =>
    childrenEntries(children).map(([key]) => key)

const entry = (
    key: string,
    present: boolean,
    item: ReactNode = createElement('div')
): PresenceEntry<ReactNode> => ({
    key,
    item,
    present,
    token: 0,
})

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

describe('retainForWait', () => {
    const rawPairs = childrenEntries([
        createElement('div', { key: 'a' }),
        createElement('div', { key: 'c' }),
    ])

    it.each([
        'sync',
        'popLayout',
    ] as const)('returns the original pairs in %s mode', (mode) => {
        const entries = [entry('a', true), entry('b', true)]
        expect(retainForWait(entries, rawPairs, mode)).toBe(rawPairs)
    })

    it('returns the original pairs in wait mode when no present key departs', () => {
        const entries = [entry('a', true), entry('c', true), entry('b', false)]
        expect(retainForWait(entries, rawPairs, 'wait')).toBe(rawPairs)
    })

    it('filters wait-mode newcomers when a present key departs', () => {
        const entries = [entry('a', true), entry('b', true)]
        const retained = retainForWait(entries, rawPairs, 'wait')

        expect(retained).not.toBe(rawPairs)
        expect(retained.map(([key]) => key)).toEqual(['a'])
    })
})
