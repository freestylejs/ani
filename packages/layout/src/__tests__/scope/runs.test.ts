import { describe, expect, it } from 'vitest'
import { RunLedger } from '../../scope/ledger/runs'
import type { FrameNode, Participant, Run } from '../../scope/model'
import { resolved } from '../../scope/report'
import type { LayoutReport } from '../../types'

function makeRun(id: number, onResolve?: (report: LayoutReport) => void) {
    const reports: LayoutReport[] = []
    const run: Run = {
        id,
        nodes: new Set(),
        all: new Set(),
        snapped: [],
        resolve: (report) => {
            reports.push(report)
            onResolve?.(report)
        },
        done: false,
        resolved: false,
        pending: null,
    }
    return { run, reports }
}

describe('scope/runs', () => {
    it('defers a terminal report, upgrades by status precedence, then flushes once', () => {
        const ledger = new RunLedger()
        const { run, reports } = makeRun(1)
        ledger.track(run)
        ledger.defer()

        ledger.resolveRun(run, 'ended', [])
        expect(run.pending?.status).toBe('ended')
        expect(reports).toEqual([])

        ledger.resolveRun(run, 'failed', [
            { element: {} as HTMLElement, reason: 'failed' },
        ])
        expect(run.pending?.status).toBe('failed')
        expect(reports).toEqual([])

        ledger.undefer()
        ledger.flushDeferred()
        expect(reports).toHaveLength(1)
        expect(reports[0]?.status).toBe('failed')
        expect(run.resolved).toBe(true)
        expect(ledger.unresolved()).not.toContain(run)

        ledger.resolveRun(run, 'disposed', [])
        ledger.flushDeferred()
        expect(reports).toHaveLength(1)
    })

    it('flushDeferred resolves pending runs in liveRuns insertion order', () => {
        const ledger = new RunLedger()
        const order: number[] = []
        ledger.defer()

        for (const id of [3, 1, 2]) {
            const { run } = makeRun(id, () => order.push(id))
            ledger.track(run)
            ledger.resolveRun(run, 'ended', [])
        }

        ledger.undefer()
        ledger.flushDeferred()
        expect(order).toEqual([3, 1, 2])
    })

    it('activeRunId prefers the current frame, then the live-run ledger', () => {
        const ledger = new RunLedger()
        const frameRun = makeRun(11).run
        const ledgerRun = makeRun(22).run
        ledger.track(ledgerRun)
        const frame = [
            {
                p: { drive: { run: frameRun } },
            } as FrameNode,
        ]

        expect(ledger.activeRunId(frame)).toBe(11)
        frameRun.resolved = true
        expect(ledger.activeRunId(frame)).toBe(22)
        ledgerRun.resolved = true
        expect(ledger.activeRunId(frame)).toBeNull()
    })

    it('interrupt detaches owned nodes and resolves the run interrupted', () => {
        const ledger = new RunLedger()
        const { run, reports } = makeRun(8)
        const participant = {
            drive: { run },
        } as Participant
        run.nodes.add(participant)
        run.all.add(participant)
        ledger.track(run)

        ledger.interrupt(run)

        expect(participant.drive?.run).toBeNull()
        expect(run.nodes.size).toBe(0)
        expect(reports).toEqual([{ status: 'interrupted', snapped: [] }])
    })

    it('resolved creates an already-resolved report promise', async () => {
        await expect(resolved('no-change')).resolves.toEqual({
            status: 'no-change',
            snapped: [],
        })
    })

    it('tracks nested deferral depth and reports the outer release', () => {
        const ledger = new RunLedger()

        ledger.defer()
        ledger.defer()

        expect(ledger.deferring).toBe(true)
        expect(ledger.undefer()).toBe(false)
        expect(ledger.deferring).toBe(true)
        expect(ledger.undefer()).toBe(true)
        expect(ledger.deferring).toBe(false)
    })

    it('owns the touched set lifecycle and ignores touch while it is closed', () => {
        const ledger = new RunLedger()
        const first = {} as Participant
        const second = {} as Participant

        ledger.touch(first)
        expect(ledger.touchedList()).toBeNull()

        ledger.beginTouching()
        ledger.touch(first)
        ledger.touch(second)
        ledger.touch(first)
        expect(ledger.touchedList()).toEqual([first, second])

        ledger.endTouching()
        ledger.touch(second)
        expect(ledger.touchedList()).toBeNull()
    })
})
