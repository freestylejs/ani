import type { Saved } from '../../dom'
import type { LayoutReport } from '../../types'
import type { ReadCounts } from '../ledger/read_stats'
import type { Drive, FrameNode, Participant, Run } from '../model'
import { resolved } from '../report'

interface TxnDiagnostics {
    enterRun(id: number | null): number | null
    restoreRun(previous: number | null): void
    setParticipants(count: number): void
    open(id: number): void
    discard(): void
    close(): void
    takeStagedSnaps(): LayoutReport['snapped']
    deliver(): void
    diagnose(
        code: 'internal-error',
        action: 'abort',
        detail: { readonly error: unknown }
    ): void
    notifySnaps(snapped: LayoutReport['snapped']): void
}

interface TxnRuns {
    activeRunId(frame: readonly FrameNode[]): number | null
    defer(): void
    undefer(): boolean
    flushDeferred(): void
    beginTouching(): void
    endTouching(): void
    touch(p: Participant): void
    touchedList(): Participant[] | null
    unresolved(): Run[]
    resolveNow(
        run: Run,
        status: 'failed',
        snapped: LayoutReport['snapped']
    ): void
}

interface TxnWrites {
    discardPending(): void
    rememberResting(element: HTMLElement, saved: Saved): void
    queueRestore(element: HTMLElement, d: Drive): void
    releaseInert(element: HTMLElement, d: Drive): void
    restageResting(): void
    drainBestEffort(): void
    clearResting(): void
    commit(): void
    avertFocus(set: null): void
}

interface TxnFrame {
    readonly nodes: readonly FrameNode[]
    clear(): void
}

interface TxnStepper {
    step(dt: number): boolean
}

interface TxnHeldReads {
    readHolds(): void
}

interface TxnSettling {
    invalidateHold(p: Participant): void
}

interface TxnAnimations {
    stop(p: Participant): void
}

interface TxnRoots {
    disarm(): void
}

interface TxnCapture {
    discard(): void
}

interface TxnScratch {
    readonly holdsDeparted: boolean
    releaseScratch(): void
    forgetDeparted(): void
}

interface TxnReads {
    mark(): void
}

interface TxnParticipants {
    readonly closed: boolean
    readonly size: number
    values(): IterableIterator<Participant>
    connected(): Participant[]
}

interface TxnRealizer {
    stop(): void
}

interface TxnPorts {
    readonly diagnostics: TxnDiagnostics
    readonly runs: TxnRuns
    readonly writes: TxnWrites
    readonly frame: TxnFrame
    readonly stepper: TxnStepper
    readonly heldReads: TxnHeldReads
    readonly settling: TxnSettling
    readonly animations: TxnAnimations
    readonly roots: TxnRoots
    readonly capture: TxnCapture
    readonly scratch: TxnScratch
    readonly reads: TxnReads
    readonly stats: Pick<ReadCounts, 'tracks'>
    readonly participants: TxnParticipants
    readonly realizer: TxnRealizer
    nextLayoutRunId(): number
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
        if (this.#ports.participants.closed) return resolved('disposed')
        const id = this.#ports.nextLayoutRunId()
        this.#ports.reads.mark()
        this.#ports.diagnostics.open(id)
        this.#ports.runs.defer()
        this.#ports.runs.beginTouching()
        if (this.#ports.frame.nodes.length > 0) {
            for (const p of this.#ports.participants.values()) {
                if (p.drive) this.#ports.runs.touch(p)
            }
        }
        try {
            const report = body(id)
            this.#ports.runs.flushDeferred()
            const snaps = this.#ports.diagnostics.takeStagedSnaps()
            this.#ports.diagnostics.deliver()
            // no user callback runs while the transaction is open (§9.2);
            // a reentrant flush/dispose/setMode here sees consistent state
            if (!this.#ports.participants.closed)
                this.#ports.diagnostics.notifySnaps(snaps)
            return report
        } catch (error) {
            const affected = this.#ports.runs.touchedList() ?? []
            this.#ports.diagnostics.discard()
            this.abort(error, id, affected)
            return resolved('failed', failedSnaps(affected))
        } finally {
            if (this.#ports.runs.undefer()) this.#ports.runs.flushDeferred()
            this.#ports.runs.endTouching()
            this.#ports.diagnostics.close()
            this.#ports.writes.avertFocus(null)
            // the capture that saw a departure is consumed (§9.5 Retention)
            if (this.#ports.participants.size === 0)
                this.#ports.scratch.releaseScratch()
            else if (this.#ports.scratch.holdsDeparted)
                this.#ports.scratch.forgetDeparted()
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
        const affectedSet = new Set(
            affected ??
                this.#ports.runs.touchedList() ??
                this.#ports.participants.connected()
        )
        const runReport = failedSnaps([...affectedSet])
        let callbacks = false
        try {
            this.#ports.capture.discard()
            // clear writes, then restore every owned declaration below
            this.#ports.writes.discardPending()
            for (const p of this.#ports.participants.values()) {
                const d = p.drive
                if (!d) continue
                try {
                    this.#ports.animations.stop(p)
                } catch {
                    // a browser animation that cannot cancel must not stop us
                }
                try {
                    d.release?.()
                } catch {
                    // presence's hold is already resolved at worst
                }
                d.release = null
                this.#ports.settling.invalidateHold(p)
                p.drive = null
                if (p.geometry) p.lastBox = p.geometry.a
                try {
                    this.#ports.writes.rememberResting(p.element, d.saved)
                    this.#ports.writes.queueRestore(p.element, d)
                } catch {
                    // the direct saved write below still runs
                }
                this.#ports.writes.releaseInert(p.element, d)
            }
            this.#ports.writes.restageResting()
            this.#ports.writes.drainBestEffort()
            this.#ports.frame.clear()
            this.#ports.stats.tracks = 0
            try {
                this.#ports.roots.disarm()
            } catch {
                // listeners are best effort too
            }
            try {
                this.#ports.realizer.stop()
            } catch {
                // no clock subscription can survive a failed stop anyway
            }
            // every affected report resolves `'failed'`; report only its
            // affected run nodes, never every connected participant (§9.2)
            const report = runReport
            for (const run of this.#ports.runs.unresolved()) {
                if (run.resolved) continue
                const nodes = [...run.all].filter((p) => affectedSet.has(p))
                const at = nodes.length > 0 ? nodes : [...run.all]
                this.#ports.runs.resolveNow(run, 'failed', failedSnaps(at))
            }
            this.#ports.diagnostics.setParticipants(
                this.#ports.participants.connected().length
            )
            // state is consistent and this transaction's state is closed
            // before any user callback can re-enter the engine
            this.#ports.runs.endTouching()
            this.#ports.writes.clearResting()
            this.#aborting = false
            callbacks = true
            const previous = this.#ports.diagnostics.enterRun(id)
            try {
                this.#ports.diagnostics.diagnose('internal-error', 'abort', {
                    error,
                })
            } catch {
                // a listener failure is isolated by the stream
            }
            try {
                this.#ports.diagnostics.notifySnaps(report)
            } catch {
                // onSnap is isolated; this is only a last-resort guard
            }
            this.#ports.diagnostics.restoreRun(previous)
        } finally {
            if (!callbacks) {
                this.#ports.runs.endTouching()
                this.#ports.writes.clearResting()
                this.#aborting = false
            }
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
