import { type LayoutStatus, resolveLayoutStatus } from '../../plan'
import type { LayoutReport } from '../../types'
import type { FrameNode, Participant, Run } from '../model'

export class RunLedger {
    /** Every unresolved run, including one whose terminal status is pending. */
    readonly #liveRuns = new Set<Run>()
    /** A report waits for the enclosing transaction's writes. */
    #deferDepth = 0
    /** Participants this flush/frame touched, for a narrowed failed report. */
    #touched: Set<Participant> | null = null

    track(run: Run): void {
        this.#liveRuns.add(run)
    }

    unresolved(): Run[] {
        return [...this.#liveRuns]
    }

    /** Resolves a run now (no transaction is open). */
    resolveNow(
        run: Run,
        status: LayoutStatus,
        snapped: LayoutReport['snapped']
    ): void {
        if (run.resolved) return
        run.resolved = true
        run.done = true
        run.pending = null
        this.#liveRuns.delete(run)
        run.resolve({ status, snapped })
    }

    /**
     * A terminal report waits for the transaction's writes to succeed (§9.2,
     * OPS-02): until then a later fault can still turn it into `'failed'`.
     */
    resolveRun(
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
        if (this.#deferDepth > 0) {
            run.pending = { status, snapped }
            return
        }
        this.resolveNow(run, status, snapped)
    }

    /** The transaction committed: its reports become observable. */
    flushDeferred(): void {
        for (const run of [...this.#liveRuns]) {
            const pending = run.pending
            if (!pending) continue
            this.resolveNow(run, pending.status, pending.snapped)
        }
    }

    /** The run an element belongs to now, or the newest unresolved run. */
    activeRunId(frame: readonly FrameNode[]): number | null {
        for (const node of frame) {
            const run = node.p.drive?.run
            if (run && !run.resolved) return run.id
        }
        for (const run of this.#liveRuns) {
            if (!run.resolved) return run.id
        }
        return null
    }

    interrupt(run: Run | null): void {
        if (!run || run.resolved) return
        for (const p of run.nodes) if (p.drive?.run === run) p.drive.run = null
        run.nodes.clear()
        this.resolveRun(run, 'interrupted', run.snapped)
    }

    defer(): void {
        this.#deferDepth += 1
    }

    undefer(): boolean {
        this.#deferDepth -= 1
        return this.#deferDepth === 0
    }

    get deferring(): boolean {
        return this.#deferDepth > 0
    }

    beginTouching(): void {
        this.#touched = new Set()
    }

    touch(participant: Participant): void {
        this.#touched?.add(participant)
    }

    touchedList(): Participant[] | null {
        return this.#touched === null ? null : [...this.#touched]
    }

    get touching(): boolean {
        return this.#touched !== null
    }

    endTouching(): void {
        this.#touched = null
    }
}

/** Takes a node whose track is replaced out of its run, which ends `'interrupted'`. */
export function leaveRun(
    runs: Pick<RunLedger, 'interrupt'>,
    p: Participant
): void {
    const run = p.drive?.run
    if (!run) return
    run.nodes.delete(p)
    p.drive!.run = null
    runs.interrupt(run)
}
