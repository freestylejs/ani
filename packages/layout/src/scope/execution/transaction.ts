import type { Realizer } from '../../realize/raf'
import type { LayoutReport } from '../../types'
import type { Diagnostics } from '../ledger/diagnostics'
import type { Participants } from '../ledger/participants'
import type { ReadCounts, ReadStats } from '../ledger/read_stats'
import type { RunLedger } from '../ledger/runs'
import type { OwnedWrites } from '../ledger/writes'
import type { ScratchRetention } from '../lifecycle/retention'
import type { Participant } from '../model'
import type { CaptureController } from '../read/capture'
import type { RootWatch } from '../read/root_watch'
import type { ReadScratch } from '../read/scratch'
import { resolved } from '../report'
import type { FrameList } from './frame_list'
import type { FrameStepper } from './frame_stepper'
import type { HeldReads } from './held_reads'
import type { NativeAnimations } from './native_animations'
import type { Settling } from './settling'

interface TxnPorts {
    readonly diagnostics: Pick<
        Diagnostics,
        | 'enterRun'
        | 'restoreRun'
        | 'setParticipants'
        | 'open'
        | 'discard'
        | 'close'
        | 'takeStagedSnaps'
        | 'deliver'
        | 'diagnose'
        | 'notifySnaps'
    >
    readonly runs: Pick<
        RunLedger,
        | 'activeRunId'
        | 'defer'
        | 'undefer'
        | 'flushDeferred'
        | 'beginTouching'
        | 'endTouching'
        | 'touch'
        | 'touchedList'
        | 'unresolved'
        | 'resolveNow'
    >
    readonly writes: Pick<
        OwnedWrites,
        | 'discardPending'
        | 'rememberResting'
        | 'queueRestore'
        | 'releaseInert'
        | 'restageResting'
        | 'drainBestEffort'
        | 'clearResting'
        | 'commit'
        | 'avertFocus'
    >
    readonly frame: Pick<FrameList, 'nodes' | 'clear'>
    readonly stepper: Pick<FrameStepper, 'step'>
    readonly heldReads: Pick<HeldReads, 'readHolds'>
    readonly settling: Pick<Settling, 'invalidateHold'>
    readonly animations: Pick<NativeAnimations, 'stop'>
    readonly roots: Pick<RootWatch, 'disarm'>
    readonly capture: Pick<CaptureController, 'discard'>
    readonly scratch: Pick<ReadScratch, 'holdsDeparted'> &
        Pick<ScratchRetention, 'releaseScratch' | 'forgetDeparted'>
    readonly reads: Pick<ReadStats, 'mark'>
    readonly stats: Pick<ReadCounts, 'tracks'>
    readonly participants: Pick<
        Participants,
        'closed' | 'size' | 'values' | 'connected'
    >
    readonly realizer: Pick<Realizer, 'stop'>
    nextLayoutRunId(): number
}

/** One guarded cleanup step: its failure never skips the remaining ones (§9.2). */
function attempt(step: () => void): void {
    try {
        step()
    } catch {
        // the first error is the one reported
    }
}

/** Every affected node as `'failed'` (§9.2 step 4). */
function failedSnaps(at: readonly Participant[]): LayoutReport['snapped'] {
    return at.map((p) => ({
        element: p.element,
        reason: 'failed' as const,
    }))
}

/** Owns the idempotent flush/frame boundary, its abort guard and the run carried into a frame's commit. */
export class Transaction {
    readonly #ports: TxnPorts
    readonly #readHeldFrame: () => void
    #aborting = false
    /** The run of the current frame's update, carried into its commit. */
    #frameRunId: number | null = null

    constructor(ports: TxnPorts) {
        this.#ports = ports
        this.#readHeldFrame = ports.heldReads.readHolds.bind(ports.heldReads)
    }

    /**
     * §9.2: one idempotent boundary around the whole flush. It never
     * rejects; an internal fault restores every owned declaration, ends
     * every listener and subscription, resolves every affected report
     * `'failed'` and reports `internal-error`.
     */
    flush(body: (id: number) => Promise<LayoutReport>): Promise<LayoutReport> {
        const {
            diagnostics,
            frame,
            participants,
            reads,
            runs,
            scratch,
            writes,
        } = this.#ports
        if (participants.closed) return resolved('disposed')
        const id = this.#ports.nextLayoutRunId()
        reads.mark()
        diagnostics.open(id)
        runs.defer()
        runs.beginTouching()
        if (frame.nodes.length > 0) {
            for (const p of participants.values()) if (p.drive) runs.touch(p)
        }
        try {
            const report = body(id)
            runs.flushDeferred()
            const snaps = diagnostics.takeStagedSnaps()
            diagnostics.deliver()
            // no user callback runs while the transaction is open (§9.2);
            // a reentrant flush/dispose/setMode here sees consistent state
            if (!participants.closed) diagnostics.notifySnaps(snaps)
            return report
        } catch (error) {
            const affected = runs.touchedList() ?? []
            diagnostics.discard()
            this.abort(error, id, affected)
            return resolved('failed', failedSnaps(affected))
        } finally {
            if (runs.undefer()) runs.flushDeferred()
            runs.endTouching()
            diagnostics.close()
            writes.avertFocus(null)
            // the capture that saw a departure is consumed (§9.5 Retention)
            if (participants.size === 0) scratch.releaseScratch()
            else if (scratch.holdsDeparted) scratch.forgetDeparted()
        }
    }

    /**
     * §9.2, once: restore every owned declaration byte-identically (a drive
     * settled earlier in this transaction included), cancel WAAPI animations,
     * clear pending writes, invalidate holds, release presence holds, disarm
     * the marker and listeners, stop the realizer, resolve every affected
     * report `'failed'`, report `internal-error`. Every step is guarded: a
     * secondary cleanup failure never skips the remaining steps. Never throws.
     */
    abort(
        error: unknown,
        id: number | null,
        affected?: readonly Participant[]
    ): void {
        if (this.#aborting) return
        this.#aborting = true
        const {
            animations,
            capture,
            diagnostics,
            frame,
            participants,
            realizer,
            roots,
            runs,
            settling,
            stats,
            writes,
        } = this.#ports
        const affectedSet = new Set(
            affected ?? runs.touchedList() ?? participants.connected()
        )
        const report = failedSnaps([...affectedSet])
        let closed = false
        const close = () => {
            if (closed) return
            closed = true
            runs.endTouching()
            writes.clearResting()
            this.#aborting = false
        }
        try {
            capture.discard()
            // clear writes, then restore every owned declaration below
            writes.discardPending()
            for (const p of participants.values()) {
                const d = p.drive
                if (!d) continue
                attempt(() => animations.stop(p))
                attempt(() => d.release?.())
                d.release = null
                settling.invalidateHold(p)
                p.drive = null
                if (p.geometry) p.lastBox = p.geometry.a
                attempt(() => {
                    writes.rememberResting(p.element, d.saved)
                    writes.queueRestore(p.element, d)
                })
                writes.releaseInert(p.element, d)
            }
            writes.restageResting()
            writes.drainBestEffort()
            frame.clear()
            stats.tracks = 0
            attempt(() => roots.disarm())
            attempt(() => realizer.stop())
            // every affected report resolves `'failed'`; report only its
            // affected run nodes, never every connected participant (§9.2)
            for (const run of runs.unresolved()) {
                if (run.resolved) continue
                const nodes = [...run.all].filter((p) => affectedSet.has(p))
                const at = nodes.length > 0 ? nodes : [...run.all]
                runs.resolveNow(run, 'failed', failedSnaps(at))
            }
            diagnostics.setParticipants(participants.connected().length)
            // state is consistent and this transaction's state is closed
            // before any user callback can re-enter the engine
            close()
            const previous = diagnostics.enterRun(id)
            attempt(() =>
                diagnostics.diagnose('internal-error', 'abort', { error })
            )
            attempt(() => diagnostics.notifySnaps(report))
            diagnostics.restoreRun(previous)
        } finally {
            close()
        }
    }

    /** `flush()` and every frame callback: one idempotent boundary (§9.2). */
    frameBoundary<T>(work: () => T, fallback: T, hint?: number | null): T {
        this.#ports.reads.mark()
        const active =
            hint === undefined
                ? this.#ports.runs.activeRunId(this.#ports.frame.nodes)
                : hint
        if (hint === undefined) this.#frameRunId = active
        const previous = this.#ports.diagnostics.enterRun(active)
        try {
            return work()
        } catch (error) {
            this.abort(
                error,
                active ?? this.#frameRunId,
                this.#ports.frame.nodes.map((node) => node.p)
            )
            return fallback
        } finally {
            this.#ports.diagnostics.restoreRun(previous)
        }
    }

    frameRead(): void {
        this.frameBoundary(
            this.#readHeldFrame,
            undefined,
            this.#ports.runs.activeRunId(this.#ports.frame.nodes)
        )
    }
    frameUpdate(dt: number): boolean {
        this.#ports.runs.defer()
        const active = this.#ports.runs.activeRunId(this.#ports.frame.nodes)
        this.#frameRunId = active
        return this.frameBoundary(
            () => this.#ports.stepper.step(dt),
            false,
            active
        )
    }
    frameCommit(): void {
        try {
            this.frameBoundary(
                () => {
                    this.#ports.writes.commit()
                    this.#ports.runs.flushDeferred()
                },
                undefined,
                this.#frameRunId
            )
        } finally {
            this.#frameRunId = null
            if (this.#ports.runs.undefer()) this.#ports.runs.flushDeferred()
        }
    }
}
