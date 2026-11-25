import { describe, expect, it, vi } from 'vitest'
import { ScopeEnding } from '../../scope/lifecycle/ending'
import type {
    Drive,
    DriveHold,
    FrameNode,
    Participant,
    Run,
} from '../../scope/model'

// D05/D11/D15/D63: the first commit, an enterRun fault, an empty
// notification and the closed no-op's exact call sequence are not
// distinguishable through public behavior. Record the narrow ports here.
function participant(
    kind: Drive['kind'] = 'track',
    run: Run | null = null
): Participant {
    return {
        element: {} as HTMLElement,
        drive: { kind, run, timeline: null, track: null, fade: null } as Drive,
        hold: null,
    } as Participant
}

function frame(p: Participant): FrameNode {
    return { p } as FrameNode
}

function run(id: number, nodes: Participant[] = []): Run {
    return {
        id,
        nodes: new Set(nodes),
        all: new Set(nodes),
        snapped: [],
        resolve: vi.fn(),
        done: false,
        resolved: false,
        pending: null,
    }
}

function fixture() {
    const log: unknown[] = []
    const p = participant()
    const state = {
        closed: false,
        waapi: false,
        depth: 0,
        nodes: [frame(p)],
        holding: new Set<Participant>(),
        runs: [] as Run[],
        runId: 90 as number | null,
        active: 7 as number | null,
        onCommit: (): void => undefined,
        onEnter: (): void => undefined,
        onDiagnose: (): void => undefined,
        onFlush: (): void => undefined,
    }
    const stats = {
        get tracks() {
            return 1
        },
        set tracks(value: number) {
            log.push(['tracks', value])
        },
    }
    const ending = new ScopeEnding({
        participants: {
            get closed() {
                return state.closed
            },
            connected() {
                log.push('connected')
                return state.nodes.map((node) => node.p)
            },
        },
        frame: {
            get nodes() {
                return state.nodes
            },
            get holding() {
                return state.holding
            },
            prune() {
                log.push('prune')
            },
            releaseAll() {
                log.push('releaseAll')
            },
        },
        runs: {
            get deferring() {
                return state.depth > 0
            },
            defer() {
                log.push('defer')
                state.depth++
            },
            undefer() {
                log.push('undefer')
                return --state.depth === 0
            },
            flushDeferred() {
                log.push(['flushDeferred', state.depth])
                state.onFlush()
            },
            unresolved() {
                log.push('unresolved')
                return state.runs
            },
            resolveRun(r, status, snapped) {
                log.push(['resolveRun', r.id, status, snapped])
            },
            activeRunId(nodes) {
                log.push(['activeRunId', nodes.map((node) => node.p)])
                return state.active
            },
        },
        writes: {
            commit() {
                log.push('commit')
                state.onCommit()
            },
        },
        settling: {
            invalidateHold(node) {
                log.push(['invalidateHold', node])
            },
            settle(node) {
                log.push(['settle', node])
                node.drive = null
            },
        },
        fades: {
            endFade(node) {
                log.push(['endFade', node])
            },
            holdFinishedFollower(node) {
                log.push(['holdFinishedFollower', node])
            },
        },
        stepper: {
            step(dt) {
                log.push(['step', dt])
            },
        },
        realizer: {
            stop() {
                log.push('stop')
            },
        },
        config: {
            get waapi() {
                return state.waapi
            },
        },
        diagnostics: {
            get runId() {
                return state.runId
            },
            setParticipants(count) {
                log.push(['participants', count])
            },
            enterRun(id) {
                log.push(['enterRun', id])
                state.onEnter()
                const previous = state.runId
                state.runId = id
                return previous
            },
            restoreRun(previous) {
                log.push(['restoreRun', previous])
                state.runId = previous
            },
            diagnose(code, action, detail) {
                log.push(['diagnose', state.runId, code, action, detail])
                state.onDiagnose()
            },
            notifySnaps(snapped) {
                log.push(['notifySnaps', snapped])
            },
        },
        reads: {
            mark() {
                log.push('mark')
            },
        },
        stats,
        roots: {
            disarm() {
                log.push('disarm')
            },
        },
        transaction: {
            abort(error, id, affected) {
                log.push(['abort', error, id, affected])
            },
        },
    })
    return { ending, state, p, log }
}

describe('ScopeEnding', () => {
    it('constructs without invoking ports and finish on a closed scope is a no-op', () => {
        const { ending, state, log } = fixture()
        expect(log).toEqual([])
        state.closed = true
        ending.finish()
        expect(log).toEqual([])
    })

    it.each([
        false,
        true,
    ])('finishes with the base write and release order (waapi=%s)', (waapi) => {
        const { ending, state, log, p } = fixture()
        state.waapi = waapi
        ending.finish()
        expect(log).toEqual([
            'defer',
            'unresolved',
            ...(waapi ? [] : [['step', null], 'commit']),
            ['holdFinishedFollower', p],
            ['settle', p],
            'commit',
            'prune',
            'stop',
            ['tracks', 0],
            'releaseAll',
            ['flushDeferred', 1],
            'undefer',
        ])
        expect(state.depth).toBe(0)
    })

    it('a nested end leaves the enclosing defer and report boundary untouched', () => {
        const { ending, state, log } = fixture()
        state.depth = 2
        ending.end('disposed')
        expect(log).not.toContain('defer')
        expect(log).not.toContain('undefer')
        expect(log).not.toContainEqual(['flushDeferred', expect.any(Number)])
        expect(state.depth).toBe(2)
    })

    it('end aborts with a live run id and the pre-try participant snapshot', () => {
        const { ending, state, log, p } = fixture()
        const next = participant()
        const failure = new Error('write')
        state.onCommit = () => {
            state.nodes = [frame(next)]
            state.active = 42
            throw failure
        }
        ending.end('ended')
        expect(log.slice(-3)).toEqual([
            'undefer',
            ['activeRunId', [next]],
            ['abort', failure, 42, [p]],
        ])
        expect(state.depth).toBe(0)
    })

    it('a deferred report fault is inside the finally boundary', () => {
        const { ending, state, log, p } = fixture()
        const failure = new Error('report')
        state.onFlush = () => {
            throw failure
        }
        ending.end('disposed')
        expect(log.slice(-4)).toEqual([
            ['flushDeferred', 1],
            'undefer',
            ['activeRunId', [p]],
            ['abort', failure, 7, [p]],
        ])
        expect(state.depth).toBe(0)
    })

    it('an initial enterRun fault escapes without aborting or restoring', () => {
        const { ending, state, log } = fixture()
        const failure = new Error('enter')
        state.onEnter = () => {
            throw failure
        }
        let caught: unknown
        try {
            ending.snapToDisabled()
        } catch (error) {
            caught = error
        }
        expect(caught).toBe(failure)
        expect(log).toEqual([
            'mark',
            'connected',
            ['participants', 1],
            ['enterRun', null],
        ])
        expect(state.runId).toBe(90)
    })

    it('no movers means no notifySnaps call', () => {
        const { ending, state, log, p } = fixture()
        p.drive = null
        ending.snapToDisabled()
        expect(log).toEqual([
            'mark',
            'connected',
            ['participants', 1],
            ['enterRun', null],
            'defer',
            'unresolved',
            ['invalidateHold', p],
            'commit',
            'prune',
            'stop',
            ['tracks', 0],
            'disarm',
            'releaseAll',
            ['flushDeferred', 1],
            'undefer',
            ['restoreRun', 90],
        ])
        expect(state.runId).toBe(90)
    })

    it('snap uses the first affected run and the live frame at failure, then restores the outer diagnostic run', () => {
        const { ending, state, log, p } = fixture()
        const r = run(12, [p])
        p.drive!.run = r
        const next = participant()
        const failure = new Error('write')
        state.onCommit = () => {
            state.nodes = [frame(next)]
            throw failure
        }
        ending.snapToDisabled()
        expect(log.slice(-3)).toEqual([
            'undefer',
            ['abort', failure, 12, [next]],
            ['restoreRun', 90],
        ])
        expect(state.runId).toBe(90)
    })

    it('snap resolves disabled reports before settling and diagnoses each mover with its run', () => {
        const { ending, state, log, p } = fixture()
        const r = run(12, [p])
        const nextRun = run(13)
        const next = participant('track', nextRun)
        nextRun.nodes.add(next)
        p.drive!.run = r
        state.runs = [r, nextRun]
        state.nodes.push(frame(next))
        ending.snapToDisabled()
        const first = { element: p.element, reason: 'disabled' }
        const second = { element: next.element, reason: 'disabled' }
        expect(log).toContainEqual(['resolveRun', 12, 'disabled', [first]])
        expect(log).toContainEqual(['resolveRun', 13, 'disabled', [second]])
        expect(log.indexOf('commit')).toBeGreaterThan(
            log.findIndex(
                (entry) => Array.isArray(entry) && entry[0] === 'resolveRun'
            )
        )
        expect(log.slice(-8)).toEqual([
            ['enterRun', 12],
            ['diagnose', 12, 'runtime-disabled', 'snap', first],
            ['restoreRun', 12],
            ['enterRun', 13],
            ['diagnose', 13, 'runtime-disabled', 'snap', second],
            ['restoreRun', 12],
            ['notifySnaps', [first, second]],
            ['restoreRun', 90],
        ])
        expect(state.runId).toBe(90)
    })

    it('a mover diagnostic fault restores only the surrounding run in finally', () => {
        const { ending, state, log, p } = fixture()
        p.drive!.run = run(12, [p])
        const failure = new Error('diagnose')
        state.onDiagnose = () => {
            throw failure
        }
        ending.snapToDisabled()
        expect(log.slice(-2)).toEqual([
            ['abort', failure, 12, [p]],
            ['restoreRun', 90],
        ])
        expect(state.runId).toBe(90)
    })

    it('dispose invalidates every hold after deciding its disposed outcome', () => {
        const { ending, state, p, log } = fixture()
        const settle = vi.fn()
        p.hold = { state: 'held', outcome: { settle } } as unknown as DriveHold
        state.holding.add(p)
        ending.end('disposed')
        expect(settle.mock.calls).toEqual([['disposed'], ['invalidated']])
        expect(p.hold.state).toBe('invalidated')
        expect(log).toContainEqual(['settle', p])
    })
})
