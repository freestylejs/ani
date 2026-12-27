// @vitest-environment jsdom

// P2 2.B, logic W3: the microtask order of the adapter scope's phase rule
// ("a flush is never queued without the capture it owes"), pinned at the scope
// API so no render timing can hide it. Each row places a marker microtask
// between the commit's microtasks and states what the marker may see.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLayoutScope } from '../../../../binding/src/scopes'
import { createManualClock } from '../../../../core/src/testing/index'
import { settle } from './ordering_harness'
import { tallies } from './ordering_tally'

vi.mock('@freestylejs/ani-layout/adapter', async (original) => {
    const { wrapLayout } = await import('./ordering_tally')
    return wrapLayout(
        await original<typeof import('@freestylejs/ani-layout/adapter')>()
    )
})

afterEach(() => {
    document.body.innerHTML = ''
    tallies.length = 0
})

const flushes = (): number => tallies.reduce((sum, t) => sum + t.flushes, 0)

function element(): HTMLElement {
    const node = document.createElement('div')
    document.body.append(node)
    return node
}

describe('adapter scope phase rule', () => {
    it('K14: a render after the commit keeps the open capture; the flush hands off to it', async () => {
        const scope = createLayoutScope({ clock: createManualClock().clock })
        scope.add(element(), {})
        scope.commit()
        await settle()
        const [tally] = tallies
        tally!.calls.length = 0
        scope.touch() // a render: the commit's before-boxes
        scope.commit() // its layout effect: one flush queued
        scope.touch() // a render after the layout effect, before the flush
        await settle()
        // no capture at the second render (it would refresh the open one), then
        // the flush, then the hand-off capture that render is owed
        expect(tally!.calls).toEqual(['capture', 'flush', 'capture'])
        scope.dispose()
    })

    it('a run queued for a re-created scope fires no flush before its own', async () => {
        const scope = createLayoutScope({ clock: createManualClock().clock })
        scope.add(element(), {})
        scope.commit() // queues the old scope's run
        scope.recreate({ clock: createManualClock().clock })
        let seen = -1
        queueMicrotask(() => {
            seen = flushes()
        })
        scope.commit() // queues the new scope's run, after the marker
        await settle()
        expect(seen).toBe(0)
        expect(flushes()).toBe(1)
        scope.dispose()
    })

    it('a run queued before dispose() fires no flush into the group a later add creates', async () => {
        const scope = createLayoutScope({ clock: createManualClock().clock })
        scope.add(element(), {})
        scope.commit()
        scope.dispose()
        scope.add(element(), {}) // a new group
        let seen = -1
        queueMicrotask(() => {
            seen = flushes()
        })
        scope.commit()
        await settle()
        expect(seen).toBe(0)
        expect(flushes()).toBe(1)
        scope.dispose()
    })

    it('a commit before the first add owes its capture: the flush that follows takes it first', async () => {
        const scope = createLayoutScope({ clock: createManualClock().clock })
        scope.commit() // an AnimatePresence committed the scope first
        scope.add(element(), {}) // the participant registers after it
        await settle()
        const [tally] = tallies
        expect(tally!.calls.indexOf('capture')).toBeGreaterThanOrEqual(0)
        expect(tally!.calls.indexOf('capture')).toBeLessThan(
            tally!.calls.indexOf('flush')
        )
        expect(tally!.captureLess).toBe(0)
        scope.dispose()
    })
})
