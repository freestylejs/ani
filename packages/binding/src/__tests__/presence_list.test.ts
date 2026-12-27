import type { PresenceEntry } from '@freestylejs/ani-layout'
import { describe, expect, it } from 'vitest'
import { type PresencePairs, retainForWait } from '../presence_list'

const entry = (key: string, present: boolean): PresenceEntry<string> => ({
    key,
    item: key,
    present,
    token: 0,
})

describe('retainForWait', () => {
    const rawPairs: PresencePairs<string> = [
        ['a', 'A'],
        ['c', 'C'],
    ]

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
