import { type LayoutStatus, resolveLayoutStatus } from '../plan'
import type { LayoutReport } from '../types'
import type { FrameNode, Run } from './model'

function createRuns(deferDepth: () => number) {
    /** Every unresolved run, including one whose terminal status is pending. */
    const liveRuns = new Set<Run>()

    /** Resolves a run now (no transaction is open). */
    function resolveNow(
        run: Run,
        status: LayoutStatus,
        snapped: LayoutReport['snapped']
    ): void {
        if (run.resolved) return
        run.resolved = true
        run.done = true
        run.pending = null
        liveRuns.delete(run)
        run.resolve({ status, snapped })
    }

    /**
     * A terminal report waits for the transaction's writes to succeed (§9.2,
     * OPS-02): until then a later fault can still turn it into `'failed'`.
     */
    function resolveRun(
        run: Run,
        status: LayoutStatus,
        snapped: LayoutReport['snapped']
    ): void {
        if (run.resolved) return
        if (run.pending) {
            const first = resolveLayoutStatus([run.pending.status, status])
            if (first === run.pending.status) return
            run.pending = { status, snapped }
            return
        }
        run.done = true
        if (deferDepth() > 0) {
            run.pending = { status, snapped }
            return
        }
        resolveNow(run, status, snapped)
    }

    /** The transaction committed: its reports become observable. */
    function flushDeferred(): void {
        for (const run of [...liveRuns]) {
            const pending = run.pending
            if (!pending) continue
            resolveNow(run, pending.status, pending.snapped)
        }
    }

    /** The run an element belongs to now, or the newest unresolved run. */
    function activeRunId(frame: readonly FrameNode[]): number | null {
        for (const node of frame) {
            const run = node.p.drive?.run
            if (run && !run.resolved) return run.id
        }
        for (const run of liveRuns) {
            if (!run.resolved) return run.id
        }
        return null
    }

    function interrupt(run: Run | null): void {
        if (!run || run.resolved) return
        for (const p of run.nodes) if (p.drive?.run === run) p.drive.run = null
        run.nodes.clear()
        resolveRun(run, 'interrupted', run.snapped)
    }

    return {
        activeRunId,
        flushDeferred,
        interrupt,
        liveRuns,
        resolveNow,
        resolveRun,
    }
}

function resolved(
    status: LayoutStatus,
    snapped: LayoutReport['snapped'] = []
): Promise<LayoutReport> {
    return Promise.resolve({ status, snapped })
}

export { createRuns, resolved }
