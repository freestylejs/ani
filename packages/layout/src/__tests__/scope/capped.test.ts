// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest'
import { DEV } from '../../env'
import { type CappedPorts, cappedFlush } from '../../scope/flush/capped'
import type { Participant, Run } from '../../scope/model'
import type { LayoutReport, LayoutRuntime } from '../../types'
import { drive, participant } from './flush_sample_fixtures'

function run(id: number, nodes: Participant[], resolved: boolean): Run {
    return {
        id,
        nodes: new Set(nodes),
        all: new Set(nodes),
        snapped: [],
        resolve: vi.fn(),
        done: resolved,
        resolved,
        pending: null,
    }
}

function fixture(mode: LayoutRuntime['mode']) {
    const events: string[] = []
    const moving = participant(1)
    const held = participant(2)
    const follower = participant(3)
    const rest = participant(4)
    moving.drive = drive()
    held.drive = { ...drive(), kind: 'held' }
    follower.drive = drive()
    const registry = [moving, held, follower, rest]
    const list = [moving, rest]
    const live = run(11, [held, moving], false)
    const ended = run(12, [follower], true)
    const subject = {}
    let tracks = 4
    const warn = vi.fn(() => events.push('warn'))
    const resolveRun = vi.fn(
        (r: Run, _status: string, _snapped: LayoutReport['snapped']) => {
            events.push(`resolve:${r.id}`)
        }
    )
    const interrupt = vi.fn((r: Run) => events.push(`interrupt:${r.id}`))
    const holdFinishedFollower = vi.fn((p: Participant) => {
        events.push(`hold:${p.order}`)
        if (p === follower) p.drive!.kind = 'held'
    })
    const settle = vi.fn((p: Participant) => {
        events.push(`settle:${p.order}`)
        p.drive = null
    })
    const diagnose = vi.fn((code: string) => events.push(`diagnose:${code}`))
    const stageSnaps = vi.fn((_snapped: LayoutReport['snapped']) =>
        events.push('stageSnaps')
    )
    const ports: CappedPorts = {
        runtime: { mode },
        config: { maxParticipants: 7 },
        diagnostics: { subject, diagnose, stageSnaps },
        runs: {
            unresolved() {
                events.push('unresolved')
                return [live, ended]
            },
            resolveRun,
            interrupt,
        },
        participants: {
            values() {
                events.push('values')
                return registry.values()
            },
        },
        fades: { holdFinishedFollower },
        settling: { settle },
        writes: {
            commit: () => {
                events.push('commit')
            },
        },
        frame: {
            prune: () => {
                events.push('prune')
            },
        },
        realizer: {
            stop: () => {
                events.push('stop')
            },
        },
        stats: {
            get tracks() {
                return tracks
            },
            set tracks(value) {
                tracks = value
                events.push(`tracks:${value}`)
            },
        },
        warn,
    }
    return {
        ports,
        events,
        list,
        registry,
        moving,
        held,
        follower,
        rest,
        live,
        ended,
        subject,
        warn,
        resolveRun,
        interrupt,
        holdFinishedFollower,
        settle,
        diagnose,
        stageSnaps,
    }
}

const finish = [
    'values',
    'hold:1',
    'hold:2',
    'hold:3',
    'hold:4',
    'values',
    'settle:1',
    'commit',
    'prune',
    'stop',
    'tracks:0',
]

describe('cappedFlush', () => {
    it('disabled wins, resolves only unresolved runs using their nodes, and holds followers before settling', async () => {
        const f = fixture('snap')
        const promise = cappedFlush(f.list, f.ports)
        expect(f.warn).not.toHaveBeenCalled()
        expect(f.interrupt).not.toHaveBeenCalled()
        expect(f.resolveRun).toHaveBeenCalledExactlyOnceWith(
            f.live,
            'disabled',
            [
                { element: f.held.element, reason: 'disabled' },
                { element: f.moving.element, reason: 'disabled' },
            ]
        )
        expect(f.events).toEqual([
            'unresolved',
            'resolve:11',
            ...finish,
            'diagnose:runtime-disabled',
            'stageSnaps',
        ])
        expect(f.holdFinishedFollower.mock.calls.map(([p]) => p)).toEqual(
            f.registry
        )
        expect(f.settle).toHaveBeenCalledExactlyOnceWith(f.moving)
        expect(f.held.drive?.kind).toBe('held')
        expect(f.follower.drive?.kind).toBe('held')
        expect(f.ports.stats.tracks).toBe(0)
        expect(f.diagnose).toHaveBeenCalledExactlyOnceWith(
            'runtime-disabled',
            'snap',
            { reason: 'disabled' }
        )
        const report = await promise
        expect(report).toEqual({
            status: 'disabled',
            snapped: [
                { element: f.moving.element, reason: 'disabled' },
                { element: f.rest.element, reason: 'disabled' },
            ],
        })
        expect(f.stageSnaps.mock.calls[0]![0]).toBe(report.snapped)
    })

    it('warns only for capped, interrupts runs, and stages the exact capped report after the cleanup', async () => {
        const f = fixture('animate')
        const report = await cappedFlush(f.list, f.ports)
        expect(f.warn).toHaveBeenCalledExactlyOnceWith(
            'ANI_DEV_LAYOUT_PARTICIPANT_CAP',
            f.subject,
            DEV
                ? 'more than 7 connected participants; the change snaps without a read. Raise maxParticipants or narrow the scope.'
                : ''
        )
        expect(f.resolveRun).not.toHaveBeenCalled()
        expect(f.interrupt.mock.calls).toEqual([[f.live], [f.ended]])
        expect(f.events).toEqual([
            'warn',
            'unresolved',
            'interrupt:11',
            'interrupt:12',
            ...finish,
            'diagnose:participant-cap',
            'stageSnaps',
        ])
        expect(f.diagnose).toHaveBeenCalledExactlyOnceWith(
            'participant-cap',
            'snap'
        )
        expect(report).toEqual({
            status: 'capped',
            snapped: [
                { element: f.moving.element, reason: 'capped' },
                { element: f.rest.element, reason: 'capped' },
            ],
        })
        expect(f.stageSnaps.mock.calls[0]![0]).toBe(report.snapped)
    })
})
