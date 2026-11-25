import { describe, expect, it } from 'vitest'
import { ScratchRetention } from '../../scope/lifecycle/retention'
import type { Participant } from '../../scope/model'

function participant(parent: Participant | null = null): Participant {
    return { parent } as Participant
}

function fixture() {
    const calls: unknown[] = []
    const registered: Participant[] = []
    const marked = new Set<Participant>()
    const state = {
        buffering: false,
        afterDrop: (): void => undefined,
    }
    const retention = new ScratchRetention({
        participants: {
            values() {
                calls.push('values')
                return registered.values()
            },
            get size() {
                calls.push('size')
                return registered.length
            },
        },
        frame: {
            unmarkKeyRestored(p) {
                calls.push(['unmarkKeyRestored', p])
                return marked.delete(p)
            },
            markKeyRestored(p) {
                calls.push(['markKeyRestored', p])
                marked.add(p)
            },
            dropStaleLayers() {
                calls.push('dropStaleLayers')
                state.afterDrop()
            },
            clearKeyRestored() {
                calls.push('clearKeyRestored')
                marked.clear()
            },
            clearEpochs() {
                calls.push('clearEpochs')
            },
        },
        scratch: {
            noteDeparted(p) {
                calls.push(['noteDeparted', p])
            },
            forgetDeparted() {
                calls.push('forgetDeparted')
            },
            release() {
                calls.push('release')
            },
        },
        tree: {
            invalidate() {
                calls.push('invalidate')
            },
        },
        diagnostics: {
            get buffering() {
                calls.push('buffering')
                return state.buffering
            },
        },
    })
    return { calls, registered, marked, state, retention }
}

// H31's buffering guard is not publicly reachable as a discriminating
// assertion; this direct test records the ports. Heap witnesses remain
// layout_soak and tests/release/retention_key.test.ts.
describe('scope/lifecycle/retention', () => {
    it('constructs without reading or calling its ports', () => {
        const { calls } = fixture()
        expect(calls).toEqual([])
    })

    it('releases the empty scope after noting the departure and dropping stale layers', () => {
        const { calls, retention } = fixture()
        const p = participant()
        retention.releaseDeparted(p)
        expect(calls).toEqual([
            ['unmarkKeyRestored', p],
            ['noteDeparted', p],
            'dropStaleLayers',
            'size',
            'buffering',
            'release',
            'clearKeyRestored',
            'invalidate',
            'clearEpochs',
        ])
    })

    it('does not release while buffering, even after the last departure', () => {
        const { calls, state, registered, retention } = fixture()
        const p = participant()
        registered.push(p)
        state.afterDrop = () => {
            registered.pop()
            state.buffering = true
        }
        retention.releaseDeparted(p)
        expect(calls).toEqual([
            ['unmarkKeyRestored', p],
            ['noteDeparted', p],
            'dropStaleLayers',
            'size',
            'buffering',
        ])
        state.buffering = false
        state.afterDrop = () => undefined
        calls.length = 0
        retention.releaseDeparted(p)
        expect(calls).toEqual([
            ['unmarkKeyRestored', p],
            ['noteDeparted', p],
            'dropStaleLayers',
            'size',
            'buffering',
            'release',
            'clearKeyRestored',
            'invalidate',
            'clearEpochs',
        ])
    })

    it('inherits a departed key-restore mark in registry order, including deeper descendants', () => {
        const { calls, marked, registered, retention } = fixture()
        const p = participant()
        const child = participant(p)
        const grandchild = participant(child)
        const other = participant()
        marked.add(p)
        marked.add(other)
        registered.push(grandchild, other, child)

        retention.releaseDeparted(p)

        expect(calls).toEqual([
            ['unmarkKeyRestored', p],
            'values',
            ['markKeyRestored', grandchild],
            ['markKeyRestored', child],
            ['noteDeparted', p],
            'dropStaleLayers',
            'size',
        ])
        expect([...marked]).toEqual([other, grandchild, child])
    })

    it('does not scan the registry for an unmarked departure or release a nonempty scope', () => {
        const { calls, registered, marked, retention } = fixture()
        const p = participant()
        const child = participant(p)
        registered.push(child)
        retention.releaseDeparted(p)
        expect(calls).toEqual([
            ['unmarkKeyRestored', p],
            ['noteDeparted', p],
            'dropStaleLayers',
            'size',
        ])
        expect([...marked]).toEqual([])
    })

    it('forgets departed scratch keys only after dropping stale layers', () => {
        const { calls, retention } = fixture()
        retention.forgetDeparted()
        expect(calls).toEqual(['dropStaleLayers', 'forgetDeparted'])
    })

    it('releases scratch, key-restore marks, tree, and epochs in that order', () => {
        const { calls, marked, retention } = fixture()
        marked.add(participant())
        retention.releaseScratch()
        expect(calls).toEqual([
            'release',
            'clearKeyRestored',
            'invalidate',
            'clearEpochs',
        ])
        expect([...marked]).toEqual([])
    })
})
