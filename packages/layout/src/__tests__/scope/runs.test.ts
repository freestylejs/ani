import { describe, expect, it } from 'vitest'
import type { FrameNode, Participant, Run } from '../../scope/model'
import { createRuns, resolved } from '../../scope/runs'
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
        let deferDepth = 0
        const ledger = createRuns(() => deferDepth)
        const { run, reports } = makeRun(1)
        ledger.liveRuns.add(run)
        deferDepth = 1

        ledger.resolveRun(run, 'ended', [])
        expect(run.pending?.status).toBe('ended')
        expect(reports).toEqual([])

        ledger.resolveRun(run, 'failed', [
            { element: {} as HTMLElement, reason: 'failed' },
        ])
        expect(run.pending?.status).toBe('failed')
        expect(reports).toEqual([])

        deferDepth = 0
        ledger.flushDeferred()
        expect(reports).toHaveLength(1)
        expect(reports[0]?.status).toBe('failed')
        expect(run.resolved).toBe(true)
        expect(ledger.liveRuns.has(run)).toBe(false)

        ledger.resolveRun(run, 'disposed', [])
        ledger.flushDeferred()
        expect(reports).toHaveLength(1)
    })

    it('flushDeferred resolves pending runs in liveRuns insertion order', () => {
        let deferDepth = 0
        const ledger = createRuns(() => deferDepth)
        const order: number[] = []
        deferDepth = 1

        for (const id of [3, 1, 2]) {
            const { run } = makeRun(id, () => order.push(id))
            ledger.liveRuns.add(run)
            ledger.resolveRun(run, 'ended', [])
        }

        deferDepth = 0
        ledger.flushDeferred()
        expect(order).toEqual([3, 1, 2])
    })

    it('activeRunId prefers the current frame, then the live-run ledger', () => {
        const deferDepth = 0
        const ledger = createRuns(() => deferDepth)
        const frameRun = makeRun(11).run
        const ledgerRun = makeRun(22).run
        ledger.liveRuns.add(ledgerRun)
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
        const deferDepth = 0
        const ledger = createRuns(() => deferDepth)
        const { run, reports } = makeRun(8)
        const participant = {
            drive: { run },
        } as Participant
        run.nodes.add(participant)
        run.all.add(participant)
        ledger.liveRuns.add(run)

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
})
