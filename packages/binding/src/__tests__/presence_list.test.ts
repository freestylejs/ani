import type { PresenceEntry } from '@freestylejs/ani-layout'
import { describe, expect, it } from 'vitest'
import {
    PresenceList,
    type PresenceMode,
    type PresencePairs,
    retainForWait,
} from '../presence_list'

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

/** A page that shows what `show` renders; `render` alone is a render thrown away. */
function page(initial?: boolean, mode: PresenceMode = 'sync') {
    const exits: string[] = []
    let shown: readonly PresenceEntry<string>[] = []
    const list = new PresenceList<string>(
        (next) => {
            shown = next
        },
        (key, seen) => exits.push(seen ? String(key) : `${String(key)} unseen`)
    )
    const render = (keys: string) => {
        const pairs = [...keys].map((key) => [key, key] as const)
        return list.render(shown, pairs, mode, initial)
    }
    const look = () =>
        shown.map(({ key, present }) => `${key}${present ? '' : '-'}`).join(' ')
    return {
        list,
        exits,
        render,
        look,
        enters: (keys: string) => Object.fromEntries(render(keys).enters),
        show(keys: string) {
            // as a framework does, until a render changes nothing
            let { entries, waiting } = render(keys)
            while (entries !== shown) {
                shown = entries
                ;({ entries, waiting } = render(keys))
            }
            shown = list.entries = entries
            list.commit(entries)
            list.shown()
            if (!waiting) list.settled(entries)
        },
    }
}

describe('PresenceList', () => {
    it('ends an exit of the page while a render that is not shown goes another way', () => {
        const { list, exits, render, look, show } = page()
        show('ab')
        const id = list.registry.register('b')
        show('a')
        expect(look()).toBe('a b-')
        // a render that waits for data: it never ends, or is thrown away
        render('ac')
        render('ab')
        render('c')
        list.registry.reportExit('b', id, 1)
        expect(look()).toBe('a')
        expect(exits).toEqual(['b'])
    })

    it('tells of no exit of a child that waited its turn and was never shown', () => {
        const { list, exits, look, show } = page(false, 'wait')
        show('a')
        const id = list.registry.register('a')
        show('b')
        expect(look()).toBe('a- b')
        show('c')
        expect(look()).toBe('a- c')
        expect(exits).toEqual(['b unseen'])
        list.registry.reportExit('a', id, 1)
        show('c')
        show('')
        expect(exits).toEqual(['b unseen', 'a', 'c'])
    })

    it('says who enters from what the page shows, whatever was rendered since', () => {
        const { list, render, enters, show } = page(false)
        expect(enters('a')).toEqual({ a: false })
        show('a')
        expect(enters('ab')).toEqual({ a: false, b: true })
        const id = list.registry.register('a')
        show('')
        // comes back in a render that is thrown away, then leaves as it was
        expect(enters('a')).toEqual({ a: true })
        expect(enters('')).toEqual({ a: false })
        show('a')
        expect(enters('a')).toEqual({ a: true })
        // what stands keeps what it came in with, through the exit of another
        const other = list.registry.register('b')
        show('ab')
        show('a')
        render('')
        list.registry.reportExit('b', other, 1)
        expect(enters('a').a).toBe(true)
        list.registry.unregister('a', id)
    })
})
