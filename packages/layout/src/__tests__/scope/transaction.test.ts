import { describe, expect, it, vi } from 'vitest'
import { Transaction } from '../../scope/execution/transaction'
import type {
    Drive,
    FrameNode,
    Geometry,
    Participant,
    Run,
} from '../../scope/model'
import type { LayoutReport } from '../../types'

type Ports = ConstructorParameters<typeof Transaction>[0]
type Snaps = LayoutReport['snapped']

function participant(
    name: string,
    events: string[],
    driven = true
): Participant {
    return {
        element: { name } as unknown as HTMLElement,
        drive: driven
            ? ({
                  saved: new Map(),
                  release: () => {
                      events.push(`presence:${name}`)
                  },
              } as unknown as Drive)
            : null,
        geometry: { a: { x: 1, y: 2, w: 3, h: 4 } } as Geometry,
        lastBox: null,
    } as Participant
}

function nameOf(p: Participant): string {
    return (p.element as unknown as { name: string }).name
}

function run(id: number, all: Participant[]): Run {
    return {
        id,
        all: new Set(all),
        nodes: new Set(all),
        snapped: [],
        resolve: vi.fn(),
        done: false,
        resolved: false,
        pending: null,
    }
}

function snaps(...participants: Participant[]): Snaps {
    return participants.map((p) => ({ element: p.element, reason: 'failed' }))
}

function fixture() {
    const events: string[] = []
    const a = participant('a', events)
    const b = participant('b', events)
    const c = participant('c', events, false)
    const list = [a, b, c]
    let nodes = list.map((p) => ({ p }) as FrameNode)
    let closed = false
    let departed = false
    let touched: Set<Participant> | null = null
    let depth = 0
    let runId: number | null = 90
    let active: number | null = 7
    let staged: Snaps = []
    let tracked: Run[] = []
    let id = 10
    const errors = new Set<string>()
    const event = (label: string) => {
        events.push(label)
        if (errors.has(label)) throw new Error(label)
    }

    const heldReads = {
        readHolds: vi.fn(function (this: unknown) {
            if (this !== heldReads) throw new Error('unbound held reader')
            event('readHolds')
        }),
    }
    const ports = {
        diagnostics: {
            enterRun: vi.fn((next: number | null) => {
                event(`enter:${next}`)
                const previous = runId
                runId = next
                return previous
            }),
            restoreRun: vi.fn((next: number | null) => {
                event(`restore:${next}`)
                runId = next
            }),
            setParticipants: vi.fn((n: number) => event(`participants:${n}`)),
            open: vi.fn((next: number) => {
                event(`open:${next}`)
                runId = next
                staged = []
            }),
            discard: vi.fn(() => event('discard')),
            close: vi.fn(() => {
                event('close')
                runId = null
            }),
            takeStagedSnaps: vi.fn(() => {
                event('takeSnaps')
                const value = staged
                staged = []
                return value
            }),
            deliver: vi.fn(() => event('deliver')),
            diagnose: vi.fn(
                (
                    _code: 'internal-error',
                    _action: 'abort',
                    _detail: { readonly error: unknown }
                ) => event('diagnose')
            ),
            notifySnaps: vi.fn((_value: Snaps) => event('notify')),
        },
        runs: {
            activeRunId: vi.fn((_nodes: readonly FrameNode[]) => {
                event('active')
                return active
            }),
            defer: vi.fn(() => {
                event('defer')
                depth++
            }),
            undefer: vi.fn(() => {
                event('undefer')
                return --depth === 0
            }),
            flushDeferred: vi.fn(() => event('flushDeferred')),
            beginTouching: vi.fn(() => {
                event('beginTouching')
                touched = new Set()
            }),
            endTouching: vi.fn(() => {
                event('endTouching')
                touched = null
            }),
            touch: vi.fn((p: Participant) => {
                event(`touch:${nameOf(p)}`)
                touched?.add(p)
            }),
            touchedList: vi.fn(() => {
                event('touchedList')
                return touched === null ? null : [...touched]
            }),
            unresolved: vi.fn(() => {
                event('unresolved')
                return [...tracked]
            }),
            resolveNow: vi.fn((r: Run, status: 'failed', snapped: Snaps) => {
                event(`resolve:${r.id}`)
                r.resolved = true
                r.resolve({ status, snapped })
            }),
        },
        writes: {
            discardPending: vi.fn(() => event('discardPending')),
            rememberResting: vi.fn(
                (element: HTMLElement, _saved: Drive['saved']) =>
                    event(
                        `remember:${(element as unknown as { name: string }).name}`
                    )
            ),
            queueRestore: vi.fn((element: HTMLElement, _d: Drive) =>
                event(`queue:${(element as unknown as { name: string }).name}`)
            ),
            releaseInert: vi.fn((element: HTMLElement, _d: Drive) =>
                event(`inert:${(element as unknown as { name: string }).name}`)
            ),
            restageResting: vi.fn(() => event('restage')),
            drainBestEffort: vi.fn(() => event('drain')),
            clearResting: vi.fn(() => event('clearResting')),
            commit: vi.fn(() => event('commit')),
            avertFocus: vi.fn((_set: null) => event('avertFocus')),
        },
        frame: {
            get nodes() {
                return nodes
            },
            clear: vi.fn(() => {
                event('clearFrame')
                nodes = []
            }),
        },
        stepper: {
            step: vi.fn((_dt: number) => {
                event('step')
                return true
            }),
        },
        heldReads,
        settling: {
            invalidateHold: vi.fn((p: Participant) =>
                event(`invalidate:${nameOf(p)}`)
            ),
        },
        animations: {
            stop: vi.fn((p: Participant) => event(`animation:${nameOf(p)}`)),
        },
        roots: { disarm: vi.fn(() => event('disarm')) },
        capture: { discard: vi.fn(() => event('discardCapture')) },
        scratch: {
            get holdsDeparted() {
                return departed
            },
            releaseScratch: vi.fn(() => event('releaseScratch')),
            forgetDeparted: vi.fn(() => event('forgetDeparted')),
        },
        reads: { mark: vi.fn(() => event('mark')) },
        stats: { tracks: 2 },
        participants: {
            get closed() {
                return closed
            },
            get size() {
                return list.length
            },
            values: vi.fn(() => list.values()),
            connected: vi.fn(() => {
                event('connected')
                return [...list]
            }),
        },
        realizer: { stop: vi.fn(() => event('stop')) },
        nextLayoutRunId: vi.fn(() => {
            event('nextId')
            return ++id
        }),
    } satisfies Ports
    const transaction = new Transaction(ports)
    return {
        transaction,
        ports,
        events,
        errors,
        a,
        b,
        c,
        list,
        close: () => {
            closed = true
        },
        depart: () => {
            departed = true
        },
        setNodes: (value: FrameNode[]) => {
            nodes = value
        },
        setActive: (value: number | null) => {
            active = value
        },
        track: (...value: Run[]) => {
            tracked = value
        },
        stageSnaps: (value: Snaps) => {
            event('stage')
            staged = value
        },
        get depth() {
            return depth
        },
        get runId() {
            return runId
        },
        get touched() {
            return touched
        },
    }
}

const ended: LayoutReport = { status: 'ended', snapped: [] }

describe('Transaction', () => {
    it('aborts in base order, drops drives, narrows run failures, and closes before callbacks', () => {
        const f = fixture()
        const first = run(1, [f.a, f.b])
        const second = run(2, [f.b])
        const done = run(3, [f.c])
        done.resolved = true
        f.track(first, second, done)
        const error = new Error('fault')
        const d = f.a.drive!
        let stateAtCallback: unknown
        f.ports.diagnostics.diagnose.mockImplementation(() => {
            f.events.push('diagnose')
            stateAtCallback = [
                f.a.drive,
                f.ports.frame.nodes,
                f.ports.stats.tracks,
                f.touched,
                f.runId,
            ]
        })

        f.transaction.abort(error, 42, [f.a, f.a, f.c])

        expect(f.events).toEqual([
            'discardCapture',
            'discardPending',
            'animation:a',
            'presence:a',
            'invalidate:a',
            'remember:a',
            'queue:a',
            'inert:a',
            'animation:b',
            'presence:b',
            'invalidate:b',
            'remember:b',
            'queue:b',
            'inert:b',
            'restage',
            'drain',
            'clearFrame',
            'disarm',
            'stop',
            'unresolved',
            'resolve:1',
            'resolve:2',
            'connected',
            'participants:3',
            'endTouching',
            'clearResting',
            'enter:42',
            'diagnose',
            'notify',
            'restore:90',
        ])
        expect(stateAtCallback).toEqual([null, [], 0, null, 42])
        expect(f.ports.writes.queueRestore).toHaveBeenCalledWith(f.a.element, d)
        expect(d.release).toBeNull()
        expect(f.a.lastBox).toBe(f.a.geometry!.a)
        expect(f.b.drive).toBeNull()
        expect(first.resolve).toHaveBeenCalledExactlyOnceWith({
            status: 'failed',
            snapped: snaps(f.a),
        })
        expect(second.resolve).toHaveBeenCalledExactlyOnceWith({
            status: 'failed',
            snapped: snaps(f.b),
        })
        expect(done.resolve).not.toHaveBeenCalled()
        expect(f.ports.diagnostics.diagnose).toHaveBeenCalledWith(
            'internal-error',
            'abort',
            { error }
        )
        expect(f.ports.diagnostics.notifySnaps).toHaveBeenCalledWith(
            snaps(f.a, f.c)
        )
        expect(f.runId).toBe(90)
    })

    it.each([
        'animation:a',
        'presence:a',
        'remember:a',
        'queue:a',
        'disarm',
        'stop',
        'diagnose',
        'notify',
    ])('isolates the guarded %s failure and proceeds with the base remaining effects', (failure) => {
        const f = fixture()
        const r = run(1, [f.a, f.b])
        f.track(r)
        f.a.drive!.release = () => {
            f.events.push('presence:a')
            if (failure === 'presence:a') throw new Error(failure)
        }
        f.errors.add(failure)
        expect(() =>
            f.transaction.abort(new Error('fault'), 8, [f.a])
        ).not.toThrow()
        expect(f.events).toContain('inert:a')
        expect(f.events).toContain('animation:b')
        expect(f.events).toContain('restage')
        expect(f.events).toContain('drain')
        expect(f.events).toContain('stop')
        expect(f.events).toContain('resolve:1')
        expect(f.events).toContain('diagnose')
        expect(f.events).toContain('notify')
        expect(f.events.at(-1)).toBe('restore:90')
        if (failure === 'remember:a') expect(f.events).not.toContain('queue:a')
        else expect(f.events).toContain('queue:a')
    })

    it('keeps the unguarded hold invalidation failure unguarded, closes and clears the reentrancy flag in finally', () => {
        const f = fixture()
        f.errors.add('invalidate:a')
        expect(() => f.transaction.abort('first', null)).toThrow('invalidate:a')
        expect(f.events).not.toContain('restage')
        expect(f.events.slice(-2)).toEqual(['endTouching', 'clearResting'])
        f.errors.clear()
        f.transaction.abort('second', null)
        expect(f.ports.capture.discard).toHaveBeenCalledTimes(2)
        expect(f.ports.diagnostics.notifySnaps).toHaveBeenCalledExactlyOnceWith(
            snaps(f.a, f.b, f.c)
        )
    })

    it('ignores recursive abort during cleanup but permits reentry after the state is closed', () => {
        const f = fixture()
        f.ports.capture.discard.mockImplementationOnce(() => {
            f.events.push('discardCapture')
            f.transaction.abort('recursive', 99)
        })
        f.ports.diagnostics.notifySnaps.mockImplementationOnce(() => {
            f.events.push('notify')
            f.transaction.abort('callback', 88, [f.c])
        })
        f.transaction.abort('outer', 42, [f.a])
        expect(f.ports.capture.discard).toHaveBeenCalledTimes(2)
        expect(
            f.ports.diagnostics.diagnose.mock.calls.map((call) => call[2].error)
        ).toEqual(['outer', 'callback'])
        expect(f.ports.diagnostics.notifySnaps.mock.calls).toEqual([
            [snaps(f.a)],
            [snaps(f.c)],
        ])
        expect(f.runId).toBe(90)
    })

    it('reads the touched set in preference to connected participants when abort has no explicit affected list', () => {
        const f = fixture()
        f.ports.runs.beginTouching()
        f.ports.runs.touch(f.b)
        f.transaction.abort('fault', 7)
        expect(f.ports.diagnostics.notifySnaps).toHaveBeenCalledExactlyOnceWith(
            snaps(f.b)
        )
        expect(f.ports.participants.connected).toHaveBeenCalledTimes(1)
    })

    it('flush uses the body supplied on each call and delivers in base order before finally', async () => {
        const f = fixture()
        const bodyPromise = Promise.resolve(ended)
        const first = vi.fn((id: number) => {
            f.events.push(`body:${id}`)
            expect(f.depth).toBe(1)
            expect(f.touched).toEqual(new Set([f.a, f.b]))
            f.stageSnaps(snaps(f.c))
            return bodyPromise
        })
        const promise = f.transaction.flush(first)
        expect(promise).toBe(bodyPromise)
        await expect(promise).resolves.toBe(ended)
        expect(f.events).toEqual([
            'nextId',
            'mark',
            'open:11',
            'defer',
            'beginTouching',
            'touch:a',
            'touch:b',
            'body:11',
            'stage',
            'flushDeferred',
            'takeSnaps',
            'deliver',
            'notify',
            'undefer',
            'flushDeferred',
            'endTouching',
            'close',
            'avertFocus',
        ])
        expect(f.ports.diagnostics.notifySnaps).toHaveBeenCalledWith(snaps(f.c))
        expect(f.depth).toBe(0)
        expect(f.runId).toBeNull()
        const second = vi.fn(() =>
            Promise.resolve({
                status: 'no-change',
                snapped: [],
            } as LayoutReport)
        )
        f.depart()
        await expect(f.transaction.flush(second)).resolves.toEqual({
            status: 'no-change',
            snapped: [],
        })
        expect(second).toHaveBeenCalledExactlyOnceWith(12)
        expect(first).toHaveBeenCalledTimes(1)
        expect(f.ports.scratch.forgetDeparted).toHaveBeenCalledTimes(1)
    })

    it('returns failed touched snaps, discards before abort, unwinds only its own deferral and releases empty scratch', async () => {
        const f = fixture()
        const error = new Error('flush body fault')
        f.ports.runs.defer()
        f.setNodes([])
        const body = vi.fn((): Promise<LayoutReport> => {
            f.ports.runs.touch(f.b)
            f.list.length = 0
            throw error
        })
        await expect(f.transaction.flush(body)).resolves.toEqual({
            status: 'failed',
            snapped: snaps(f.b),
        })
        expect(f.ports.diagnostics.discard).toHaveBeenCalledExactlyOnceWith()
        expect(f.events.indexOf('discard')).toBeLessThan(
            f.events.indexOf('discardCapture')
        )
        expect(f.ports.runs.flushDeferred).not.toHaveBeenCalled()
        expect(f.depth).toBe(1)
        expect(f.touched).toBeNull()
        expect(f.ports.scratch.releaseScratch).toHaveBeenCalledTimes(1)
        expect(f.ports.scratch.forgetDeparted).not.toHaveBeenCalled()
    })

    it('skips an already closed flush and skips snaps when delivery closes the scope', async () => {
        const f = fixture()
        f.ports.diagnostics.deliver.mockImplementationOnce(() => f.close())
        const body = vi.fn(() => Promise.resolve(ended))
        await expect(f.transaction.flush(body)).resolves.toBe(ended)
        expect(f.ports.diagnostics.notifySnaps).not.toHaveBeenCalled()
        f.events.length = 0
        await expect(f.transaction.flush(body)).resolves.toEqual({
            status: 'disposed',
            snapped: [],
        })
        expect(body).toHaveBeenCalledTimes(1)
        expect(f.events).toEqual([])
    })

    it('frameBoundary reads a live frame on failure, restores previous diagnostic run and returns fallback', () => {
        const f = fixture()
        const initial = f.ports.frame.nodes
        const error = new Error('frame')
        let workRun: number | null = null
        const result = f.transaction.frameBoundary(() => {
            workRun = f.runId
            f.setNodes([{ p: f.b } as FrameNode])
            throw error
        }, false)
        expect(result).toBe(false)
        expect(workRun).toBe(7)
        expect(f.ports.runs.activeRunId).toHaveBeenCalledExactlyOnceWith(
            initial
        )
        expect(f.ports.diagnostics.notifySnaps).toHaveBeenCalledExactlyOnceWith(
            snaps(f.b)
        )
        expect(f.ports.diagnostics.diagnose).toHaveBeenCalledWith(
            'internal-error',
            'abort',
            { error }
        )
        expect(f.runId).toBe(90)
    })

    it('frameRead queries active before marking, frameUpdate defers and carries the id into commit', () => {
        const f = fixture()
        f.transaction.frameRead()
        expect(f.events).toEqual([
            'active',
            'mark',
            'enter:7',
            'readHolds',
            'restore:90',
        ])
        f.events.length = 0
        expect(f.transaction.frameUpdate(0.125)).toBe(true)
        expect(f.ports.stepper.step).toHaveBeenCalledExactlyOnceWith(0.125)
        expect(f.events).toEqual([
            'defer',
            'active',
            'mark',
            'enter:7',
            'step',
            'restore:90',
        ])
        expect(f.depth).toBe(1)
        f.setActive(8)
        f.events.length = 0
        f.transaction.frameCommit()
        expect(f.events).toEqual([
            'mark',
            'enter:7',
            'commit',
            'flushDeferred',
            'restore:90',
            'undefer',
            'flushDeferred',
        ])
        expect(f.depth).toBe(0)
        expect(f.runId).toBe(90)
        f.events.length = 0
        f.transaction.frameBoundary(() => true, false, null)
        expect(f.events).toEqual(['mark', 'enter:null', 'restore:90'])
        f.errors.add('commit')
        f.ports.runs.defer()
        f.transaction.frameCommit()
        expect(f.ports.diagnostics.enterRun.mock.calls.at(-1)).toEqual([null])
        expect(f.depth).toBe(0)
    })

    it('isolates failed frame read/update/commit and keeps the outer run until commit unwinds', () => {
        const f = fixture()
        f.errors.add('readHolds')
        f.transaction.frameRead()
        expect(f.ports.diagnostics.notifySnaps).toHaveBeenCalledWith(
            snaps(f.a, f.b, f.c)
        )
        expect(f.runId).toBe(90)
        f.errors.add('step')
        expect(f.transaction.frameUpdate(1)).toBe(false)
        expect(f.depth).toBe(1)
        f.errors.add('commit')
        f.transaction.frameCommit()
        expect(f.depth).toBe(0)
        expect(f.runId).toBe(90)
        expect(f.ports.diagnostics.diagnose).toHaveBeenCalledTimes(3)
    })

    it('an unhinted boundary marks before querying active, carries its id, and returns the exact result', () => {
        const f = fixture()
        const result = {}
        expect(f.transaction.frameBoundary(() => result, null)).toBe(result)
        expect(f.events).toEqual(['mark', 'active', 'enter:7', 'restore:90'])
        f.setActive(8)
        f.transaction.frameRead()
        f.transaction.frameBoundary(
            () => {
                throw new Error('fault')
            },
            false,
            null
        )
        expect(f.ports.diagnostics.enterRun.mock.calls.at(-1)).toEqual([7])
    })

    it('frame commit flushes inside the deferral but does not flush again at a nested release', () => {
        const f = fixture()
        f.ports.runs.defer()
        f.transaction.frameUpdate(1)
        f.events.length = 0
        f.transaction.frameCommit()
        expect(f.events).toEqual([
            'mark',
            'enter:7',
            'commit',
            'flushDeferred',
            'restore:90',
            'undefer',
        ])
        expect(f.depth).toBe(1)
        expect(f.runId).toBe(90)
    })

    it('null hint uses the carried frame id for abort but not for the diagnostic run of the work', () => {
        const f = fixture()
        f.transaction.frameUpdate(1)
        let workRun = f.runId
        f.transaction.frameBoundary(
            () => {
                workRun = f.runId
                throw new Error('fault')
            },
            false,
            null
        )
        expect(workRun).toBeNull()
        expect(f.ports.diagnostics.enterRun.mock.calls.at(-1)).toEqual([7])
        expect(f.runId).toBe(90)
        f.transaction.frameCommit()
        expect(f.depth).toBe(0)
    })
})
