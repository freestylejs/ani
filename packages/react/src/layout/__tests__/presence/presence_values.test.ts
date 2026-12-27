import { PresenceList } from '@freestylejs/ani-binding'
import type { PresenceEntry } from '@freestylejs/ani-layout'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { PresenceValues } from '../../presence/presence_values'

// The store's own contract (presence_values.ts): a value is kept per key
// while the entry's token and presence, willEnter, popLayout and custom hold,
// and only for the keys the previous render took.
function store() {
    const registry = {
        register: vi.fn(() => 1),
        unregister: vi.fn(),
        settle: vi.fn(),
        reportExit: vi.fn(),
    }
    const values = new PresenceValues(
        Object.assign(
            new PresenceList<ReactNode>(
                () => undefined,
                () => undefined
            ),
            {
                registry,
            }
        )
    )
    return { registry, values }
}

const entry = (
    present: boolean,
    token: number,
    key = 'a'
): PresenceEntry<ReactNode> => ({ key, item: null, present, token })

describe('PresenceValues', () => {
    it('keeps a value while every field holds', () => {
        const { values } = store()
        values.begin()
        const first = values.take(entry(true, 0), true, false, 1)
        values.begin()
        expect(values.take(entry(true, 0), true, false, 1)).toBe(first)
    })

    it.each([
        ['the token', entry(false, 2), true, false, 1],
        ['the presence', entry(true, 1), true, false, 1],
        ['willEnter', entry(false, 1), false, false, 1],
        ['popLayout', entry(false, 1), true, true, 1],
        ['custom', entry(false, 1), true, false, 2],
    ] as const)('rebuilds the value when %s changes alone', (_name, next, willEnter, popLayout, custom) => {
        const { registry, values } = store()
        values.begin()
        const kept = values.take(entry(false, 1), true, false, 1)
        values.begin()
        const value = values.take(next, willEnter, popLayout, custom)
        expect(value).not.toBe(kept)
        expect(value).toMatchObject({
            present: next.present,
            token: next.token,
            willEnter,
            popLayout,
            custom,
        })
        // its callbacks act on the exit it was built for
        value.settle()
        expect(registry.settle).toHaveBeenLastCalledWith('a', next.token)
    })

    it('drops the value of a key the previous render did not take', () => {
        const { values } = store()
        values.begin()
        const first = values.take(entry(true, 0), true, false, 1)
        // two renders without `a`: a value left in the swapped map would come back here
        for (let render = 0; render < 2; render++) {
            values.begin()
            values.take(entry(true, 0, 'b'), true, false, 1)
        }
        values.begin()
        expect(values.take(entry(true, 0), true, false, 1)).not.toBe(first)
    })
})
