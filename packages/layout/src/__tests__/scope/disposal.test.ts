import { describe, expect, it } from 'vitest'
import { ScopeDisposal } from '../../scope/lifecycle/disposal'
import type { Participant } from '../../scope/model'

// D58/D62: unregister's exact position and a throwing disarm are not
// observable through the public API. Exercise teardown with recording ports.
function fixture(withDev = true) {
    const log: unknown[] = []
    const p = { element: {} as HTMLElement } as Participant
    const state = {
        closed: false,
        onEnd: (): void => undefined,
        onDisconnect: (): void => undefined,
        onDevDispose: (): void => undefined,
        onDisarm: (): void => undefined,
        onDiscard: (): void => undefined,
    }
    const stats = {
        get tracks() {
            return 1
        },
        set tracks(value: number) {
            log.push(['tracks', value])
        },
    }
    const dropRoot = (participant: Participant) => {
        log.push(['dropRoot', participant])
    }
    const disposal = new ScopeDisposal({
        participants: {
            get closed() {
                return state.closed
            },
            close() {
                log.push('close')
                state.closed = true
            },
            releaseAll(drop) {
                log.push(['releaseAll', drop === dropRoot])
                drop(p)
            },
        },
        roots: {
            dropRoot,
            reset() {
                log.push('reset')
            },
            disarm() {
                log.push('disarm')
                state.onDisarm()
            },
        },
        tree: {
            disconnect() {
                log.push('disconnect')
                state.onDisconnect()
            },
        },
        dev: withDev
            ? {
                  dispose() {
                      log.push('dev.dispose')
                      state.onDevDispose()
                  },
              }
            : null,
        capture: {
            discard() {
                log.push('discard')
                state.onDiscard()
            },
        },
        frame: {
            clear() {
                log.push('frame.clear')
            },
        },
        history: {
            clear() {
                log.push('history.clear')
            },
        },
        writes: {
            clearRestingStyles() {
                log.push('clearRestingStyles')
            },
        },
        runs: {
            endTouching() {
                log.push('endTouching')
            },
        },
        retention: {
            releaseScratch() {
                log.push('releaseScratch')
            },
        },
        stats,
        unregister() {
            log.push('unregister')
        },
        ending: {
            end(status) {
                log.push(['end', status])
                state.onEnd()
            },
        },
    })
    const tail = [
        'disarm',
        'frame.clear',
        'history.clear',
        'clearRestingStyles',
        'endTouching',
        'releaseScratch',
        ['tracks', 0],
    ]
    const expected = [
        ['end', 'disposed'],
        'close',
        'unregister',
        'discard',
        ['releaseAll', true],
        ['dropRoot', p],
        'reset',
        'disconnect',
        ...(withDev ? ['dev.dispose'] : []),
        ...tail,
    ]
    return { disposal, state, log, expected, tail }
}

describe('ScopeDisposal', () => {
    it('constructs without effects and unregisters exactly once between close and discard', () => {
        const { disposal, log, expected, state } = fixture()
        expect(log).toEqual([])
        disposal.dispose()
        disposal.dispose()
        expect(log).toEqual(expected)
        expect(state.closed).toBe(true)
        expect(log.filter((entry) => entry === 'unregister')).toHaveLength(1)
    })

    it('an already closed scope does nothing', () => {
        const { disposal, state, log } = fixture()
        state.closed = true
        disposal.dispose()
        expect(log).toEqual([])
    })

    it('continues clearing every remaining owner after a disarm fault', () => {
        const { disposal, state, log, expected, tail } = fixture()
        state.onDisarm = () => {
            throw new Error('disarm')
        }
        expect(() => disposal.dispose()).not.toThrow()
        expect(log).toEqual(expected)
        expect(log.slice(-tail.length)).toEqual(tail)
    })

    it('a disconnect fault skips dev disposal but not the separate disarm or later cleanup', () => {
        const { disposal, state, log, expected } = fixture()
        state.onDisconnect = () => {
            throw new Error('disconnect')
        }
        expect(() => disposal.dispose()).not.toThrow()
        expect(log).toEqual(expected.filter((entry) => entry !== 'dev.dispose'))
    })

    it('a dev disposal fault still runs the separate disarm and later cleanup', () => {
        const { disposal, state, log, expected } = fixture()
        state.onDevDispose = () => {
            throw new Error('dev')
        }
        expect(() => disposal.dispose()).not.toThrow()
        expect(log).toEqual(expected)
    })

    it('tears down when development checks are absent', () => {
        const { disposal, log, expected } = fixture(false)
        disposal.dispose()
        expect(log).toEqual(expected)
    })

    it('runs the finally teardown and propagates the original end failure', () => {
        const { disposal, state, log, expected } = fixture()
        const failure = new Error('end')
        state.onEnd = () => {
            throw failure
        }
        let caught: unknown
        try {
            disposal.dispose()
        } catch (error) {
            caught = error
        }
        expect(caught).toBe(failure)
        expect(log).toEqual(expected)
        expect(state.closed).toBe(true)
    })

    it('does not catch a failure outside the two inner cleanup guards', () => {
        const { disposal, state, log } = fixture()
        const failure = new Error('discard')
        state.onDiscard = () => {
            throw failure
        }
        let caught: unknown
        try {
            disposal.dispose()
        } catch (error) {
            caught = error
        }
        expect(caught).toBe(failure)
        expect(log).toEqual([
            ['end', 'disposed'],
            'close',
            'unregister',
            'discard',
        ])
    })
})
