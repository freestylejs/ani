import type { PresenceEntry, PresenceKey } from '@freestylejs/ani-layout'
import { describe, expect, it, vi } from 'vitest'
import { ExitRegistry } from '../../presence/exit_registry'

function entry(
    key: PresenceKey,
    token: number,
    present = false
): PresenceEntry<string> {
    return { key, token, present, item: String(key) }
}

function harness(initial: readonly PresenceEntry<string>[]) {
    let entries = initial
    let reads = 0
    const log: string[] = []
    const registry = new ExitRegistry<string>({
        entries: () => {
            reads++
            return entries
        },
        commit: (next) => {
            entries = next
            log.push(`commit:${next.map((item) => item.key).join(',')}`)
        },
        forget: (key) => log.push(`forget:${String(key)}`),
        onExitComplete: (key) => log.push(`complete:${String(key)}`),
    })
    return {
        registry,
        log,
        entries: () => entries,
        reads: () => reads,
        replace: (next: readonly PresenceEntry<string>[]) => {
            entries = next
        },
    }
}

describe('ExitRegistry', () => {
    it('allocates ids across keys and reports registrant counts', () => {
        // base 4d917f4: presence.test.tsx "waits for every registrant before releasing a key"
        const state = harness([entry('a', 1), entry('b', 1)])
        const first = state.registry.register('a')
        const second = state.registry.register('b')
        const third = state.registry.register('a')

        expect([first, second, third]).toEqual(
            // base 4d917f4
            [1, 2, 3]
        )
        expect([
            state.registry.registrantCount('a'),
            state.registry.registrantCount('b'),
        ]).toEqual(
            // base 4d917f4
            [2, 1]
        )
        expect(state.registry.registrantCount('missing')).toBe(0)

        state.registry.unregister('a', first)
        expect(state.registry.registrantCount('a')).toBe(
            // base 4d917f4
            1
        )
    })

    it('waits for every registrant before settling in base effect order', () => {
        // base 4d917f4: presence.test.tsx "waits for every registrant before releasing a key"
        const state = harness([entry('a', 2)])
        const first = state.registry.register('a')
        const second = state.registry.register('a')

        state.registry.reportExit('a', first, 2)
        expect(state.entries()).toEqual(
            // base 4d917f4
            [entry('a', 2)]
        )
        expect(state.log).toEqual([])

        state.registry.reportExit('a', second, 2)
        expect(state.entries()).toEqual([])
        expect(state.log).toEqual(
            // base 4d917f4
            ['forget:a', 'commit:', 'complete:a']
        )

        state.replace([entry('a', 2)])
        const third = state.registry.register('a')
        state.registry.reportExit('a', third, 2)
        expect(state.entries()).toEqual([entry('a', 2)])
        expect(state.log).toEqual(['forget:a', 'commit:', 'complete:a'])
    })

    it('settles after the last unregister only when the entry is exiting', () => {
        // base 4d917f4: lifecycle_trace.characterization.test.tsx registrant detach rows
        const exiting = harness([entry('a', 3)])
        const id = exiting.registry.register('a')
        exiting.registry.unregister('a', id)

        // base 4d917f4: the last unregister removes the key's registrant set
        expect(exiting.registry.registrantCount('a')).toBe(0)
        expect(exiting.entries()).toEqual([])
        expect(exiting.log).toEqual(
            // base 4d917f4
            ['forget:a', 'commit:', 'complete:a']
        )

        const present = harness([entry('a', 4, true)])
        const presentId = present.registry.register('a')
        present.registry.unregister('a', presentId)

        expect(present.entries()).toEqual(
            // base 4d917f4
            [entry('a', 4, true)]
        )
        expect(present.log).toEqual([])
    })

    it('settles without registrants and makes a stale settle a full no-op', () => {
        // base 4d917f4: dev_catalogue.test.tsx no-registrant release
        const empty = harness([entry('a', 5)])
        empty.registry.settle('a', 5)

        expect(empty.entries()).toEqual([])
        expect(empty.log).toEqual(
            // base 4d917f4
            ['forget:a', 'commit:', 'complete:a']
        )

        const stale = harness([entry('a', 6)])
        const first = stale.registry.register('a')
        const second = stale.registry.register('a')
        stale.registry.reportExit('a', first, 6)
        stale.registry.settle('a', 5)

        expect(stale.entries()).toEqual(
            // base 4d917f4
            [entry('a', 6)]
        )
        expect(stale.log).toEqual([])

        stale.registry.reportExit('a', second, 6)
        expect(stale.entries()).toEqual([])
        expect(stale.log).toEqual(
            // base 4d917f4
            ['forget:a', 'commit:', 'complete:a']
        )
    })

    it('ignores invalid reports and replaces completion state for a new token', () => {
        // base 4d917f4: presence.test.tsx stale completion/token rows
        const state = harness([entry('a', 7, true)])
        const first = state.registry.register('a')
        const second = state.registry.register('a')

        state.registry.reportExit('missing', first, 7)
        state.registry.reportExit('a', first, 7)
        state.replace([entry('a', 8)])
        state.registry.reportExit('a', first, 7)

        expect(state.reads()).toBe(
            // base 4d917f4: each rejected report reads the current entry once
            3
        )
        expect(state.log).toEqual([])
        expect(state.entries()).toEqual(
            // base 4d917f4
            [entry('a', 8)]
        )

        state.registry.reportExit('a', first, 8)
        state.replace([entry('a', 9)])
        state.registry.reportExit('a', second, 9)
        expect(state.entries()).toEqual(
            // base 4d917f4
            [entry('a', 9)]
        )

        state.registry.reportExit('a', first, 9)
        expect(state.entries()).toEqual([])
        expect(state.log).toEqual(
            // base 4d917f4
            ['forget:a', 'commit:', 'complete:a']
        )

        // base 4d917f4: maybeSettle must ignore the old token after unregister.
        const stale = harness([entry('a', 8)])
        const remaining = stale.registry.register('a')
        const departing = stale.registry.register('a')
        stale.registry.reportExit('a', remaining, 8)
        stale.replace([entry('a', 9)])
        stale.registry.unregister('a', departing)
        expect(stale.entries()).toEqual([entry('a', 9)])
        expect(stale.log).toEqual([])
        stale.registry.reportExit('a', remaining, 9)
        expect(stale.entries()).toEqual([])
        expect(stale.log).toEqual(['forget:a', 'commit:', 'complete:a'])
    })

    it('removes an unregistered id from both live and completed sets', () => {
        // base 4d917f4: lifecycle_trace.characterization.test.tsx registrant detach rows
        const state = harness([entry('a', 10)])
        const first = state.registry.register('a')
        state.registry.register('a')
        state.registry.reportExit('a', first, 10)

        const deleteSpy = vi.spyOn(Set.prototype, 'delete')
        state.registry.unregister('a', first)
        const deletesForFirst = deleteSpy.mock.calls.filter(
            ([value]) => value === first
        ).length
        deleteSpy.mockRestore()

        expect(deletesForFirst).toBe(
            // base 4d917f4
            2
        )
        expect(state.registry.registrantCount('a')).toBe(1)
        expect(state.entries()).toEqual([entry('a', 10)])
    })

    it('clears same-token completion state on re-entry', () => {
        // base 4d917f4: unit contract a6 (D-14/A-1)
        const state = harness([entry('a', 11)])
        const first = state.registry.register('a')
        const second = state.registry.register('a')

        state.registry.reportExit('a', first, 11)
        state.registry.reenter('a')
        state.registry.reportExit('a', second, 11)

        expect(state.entries()).toEqual(
            // base 4d917f4
            [entry('a', 11)]
        )
        state.registry.reportExit('a', first, 11)
        expect(state.entries()).toEqual([])
    })

    it('reads entries at call time and completes once per successful settle', () => {
        // base 4d917f4: presence.test.tsx exit completion callback behavior
        const state = harness([entry('a', 12)])
        state.registry.settle('a', 12)
        state.registry.settle('a', 12)
        state.replace([entry('b', 13)])
        state.registry.settle('b', 13)

        expect(state.entries()).toEqual([])
        expect(state.log).toEqual(
            // base 4d917f4
            [
                'forget:a',
                'commit:',
                'complete:a',
                'forget:b',
                'commit:',
                'complete:b',
            ]
        )
    })
})
