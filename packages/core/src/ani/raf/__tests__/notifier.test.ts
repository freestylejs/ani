import { afterEach, describe, expect, it, vi } from 'vitest'

import {
    addNotifier,
    clearNotifier,
    createNotifier,
    emitNotifier,
    invalidateNotifier,
    notifierSize,
} from '../notifier'

describe('Notifier', () => {
    afterEach(() => {
        vi.restoreAllMocks()
    })

    it('keeps insertion order and exposes size, unsubscribe and clear', () => {
        const notifier = createNotifier<number>()
        const seen: string[] = []
        const offA = addNotifier(notifier, () => seen.push('a'))
        addNotifier(notifier, () => seen.push('b'))

        expect(notifierSize(notifier)).toBe(2)
        emitNotifier(notifier, 1)
        expect(seen).toEqual(['a', 'b'])

        offA()
        offA()
        expect(notifierSize(notifier)).toBe(1)

        clearNotifier(notifier)
        expect(notifierSize(notifier)).toBe(0)
    })

    it('iterates the live Set when listeners remove and add listeners', () => {
        const notifier = createNotifier<number>()
        const seen: string[] = []
        let offSecond: () => void = () => undefined

        addNotifier(notifier, () => {
            seen.push('first')
            offSecond()
            addNotifier(notifier, () => seen.push('added'))
        })
        offSecond = addNotifier(notifier, () => seen.push('second'))

        emitNotifier(notifier, 1)

        expect(seen).toEqual(['first', 'added'])
    })

    it('bounds re-entry at one nested notification', () => {
        const notifier = createNotifier<number>()
        let calls = 0

        addNotifier(notifier, (value) => {
            calls++
            emitNotifier(notifier, value)
        })

        emitNotifier(notifier, 1)

        expect(calls).toBe(2)
    })

    it('aborts a stale outer notification after invalidate', () => {
        const notifier = createNotifier<number>()
        const seen: string[] = []

        addNotifier(notifier, () => {
            seen.push('first')
            invalidateNotifier(notifier)
        })
        addNotifier(notifier, () => seen.push('second'))

        emitNotifier(notifier, 1)

        expect(seen).toEqual(['first'])
    })

    it('isolates listener errors and reports them asynchronously', () => {
        const notifier = createNotifier<number>()
        const boom = new Error('boom')
        const queued: Array<() => void> = []
        const seen: string[] = []
        vi.spyOn(globalThis, 'queueMicrotask').mockImplementation((task) => {
            queued.push(task)
        })

        addNotifier(notifier, () => {
            throw boom
        })
        addNotifier(notifier, () => seen.push('second'))

        emitNotifier(notifier, 1)

        expect(seen).toEqual(['second'])
        expect(queued).toHaveLength(1)
        expect(() => queued[0]!()).toThrow(boom)
    })
})
