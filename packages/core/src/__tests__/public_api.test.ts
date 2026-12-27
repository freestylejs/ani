import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import * as adapter from '~/adapter'
import * as core from '~/index'
import * as a from '~/index'
import * as namespace from '~/motion/namespace'
import * as next from '~/next'
import * as testing from '~/testing'
import * as values from '~/values'

/** The value names of a committed surface snapshot (`surface/<name>.txt`, read from the packed declarations). */
const snapshot = (name: string): string[] => {
    const text = readFileSync(
        new URL(`../../../../surface/${name}.txt`, import.meta.url),
        'utf8'
    )
    const names = new Set<string>()
    for (const match of text.matchAll(
        /^(?:abstract )?(?:class|function|const|declare namespace) ([\w$]+)/gm
    )) {
        names.add(match[1] as string)
    }
    return [...names].sort()
}

describe('public api surface', () => {
    it('every entry exports exactly the value names of its committed surface snapshot', () => {
        expect(Object.keys(core).sort()).toEqual(snapshot('core'))
        expect(Object.keys(values).sort()).toEqual(snapshot('core-values'))
        expect(Object.keys(testing).sort()).toEqual(snapshot('core-testing'))
        expect(Object.keys(namespace).sort()).toEqual(snapshot('core-ani'))
        expect(Object.keys(next).sort()).toEqual(snapshot('core-next'))
        expect(Object.keys(next.ani).sort()).toEqual(snapshot('core-ani'))
    })

    it('the adapter entry holds what sibling packages need and the root does not export it', () => {
        expect(Object.keys(adapter).sort()).toEqual([
            'Link',
            'ListLink',
            'MAX_SETTLE',
            'SETTLE_POSITION',
            'SETTLE_SPEED',
            'askItems',
            'behind',
            'createAniError',
            'createStyleSheet',
            'createTimelineController',
            'dampingGap',
            'devKey',
            'devWarn',
            'endOf',
            'layoutWay',
            'normalizeRepeatCount',
            'noteOwnedWrite',
            'ownedWritesOf',
            'same',
            'sharedSpring',
            'styleNow',
            'styleOf',
            'styled',
            'toIterationCount',
            'watchLooks',
        ])
        for (const name of Object.keys(adapter)) {
            expect(Object.keys(core)).not.toContain(name)
        }
    })

    it('exposes the clock factory', () => {
        expect(typeof core.createClock).toBe('function')
        expect(a.createClock).toBe(core.createClock)
    })

    it('exposes the shared binding helpers through the adapter entry', () => {
        expect(typeof adapter.createTimelineController).toBe('function')
        expect(typeof adapter.createStyleSheet).toBe('function')
    })

    it('createClock returns an independent clock with a size', () => {
        const clock = core.createClock({
            requestFrame: () => 1,
            cancelFrame: () => undefined,
            now: () => 0,
        })
        expect(clock).not.toBe(core.defaultClock)
        expect(clock.size).toBe(0)
        expect(typeof clock.subscribe).toBe('function')
        expect(typeof clock.unsubscribe).toBe('function')
    })

    it('createStates controllers expose dispose()', () => {
        const controller = a.createStates({
            initial: 'idle',
            initialValue: { x: 0 },
            states: { idle: a.ani({ to: { x: 1 }, duration: 1 }) },
            clock: core.createClock({
                requestFrame: () => 1,
                cancelFrame: () => undefined,
                now: () => 0,
            }),
        })
        expect(Object.keys(controller).sort()).toEqual(
            expect.arrayContaining([
                'dispose',
                'onTransition',
                'state',
                'timeline',
                'transitionTo',
            ])
        )
    })
})
