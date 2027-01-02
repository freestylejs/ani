import { createElement, Fragment, type ReactNode } from 'react'
import { describe, expect, it } from 'vitest'
import { childrenEntries, keyGiven } from '../../presence/children'

const keysOf = (children: ReactNode): string[] =>
    childrenEntries(children).map(([key]) => String(key))

const at = createElement('i')
const named = (key: string) => createElement('i', { key })

describe('childrenEntries', () => {
    it('gives a child without a key its place, whatever is not rendered before it', () => {
        const both = keysOf([at, at])
        expect(new Set(both).size).toBe(2)
        for (const nothing of [null, false, undefined, 'text', 7])
            expect(keysOf([nothing, at])).toEqual([both[1]])
        expect(keysOf([at, null])).toEqual([both[0]])
        expect(keysOf(at)).toEqual([both[0]])
    })

    it('keeps the key a child was given, apart from any place', () => {
        expect(keysOf([named('a'), at, named('b')])).toEqual([
            'a',
            expect.any(String),
            'b',
        ])
        expect(new Set(keysOf([at, named('0'), named('1')])).size).toBe(3)
        expect(keysOf(new Set([named('a'), named('b')]))).toEqual(['a', 'b'])
    })

    it('tells lists with the same keys apart, and each from no list', () => {
        const list = [named('1'), named('2')]
        const keys = keysOf([list, list, named('1')])
        expect(new Set(keys).size).toBe(5)
        expect(keys.map(keyGiven)).toEqual(['1', '2', '1', '2', '1'])
        // and the second stays who it is as the first empties
        expect(keysOf([[], list, null])).toEqual(keys.slice(2, 4))
        expect(keysOf([false, list])).toEqual(keys.slice(2, 4))
    })

    it('looks into fragments and lists in lists', () => {
        const keyless = createElement(Fragment, null, at)
        const keyed = (key: string) =>
            createElement(Fragment, { key }, named('inside'))
        const keys = keysOf([keyless, keyed('x'), keyed('y'), [[named('z')]]])
        expect(new Set(keys).size).toBe(4)
        expect(keys.slice(1).map(keyGiven)).toEqual(['inside', 'inside', 'z'])
        // a fragment with a key moves with it
        expect(keysOf([keyed('y'), keyed('x')])).toEqual([keys[2], keys[1]])
    })
})
