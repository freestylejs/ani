import type { SnapReason } from '../../plan'
import { trackEndTime } from '../../solve'
import type { LayoutReport } from '../../types'
import { markInvalidated } from '../execution/settling'
import type { FrameNode, Participant, Run } from '../model'
import { fadeEnded, isLiveHold } from '../track_math'

interface EndingParticipants {
    readonly closed: boolean
    connected(): Participant[]
}

interface EndingFrame {
    readonly nodes: readonly FrameNode[]
    readonly holding: ReadonlySet<Participant>
    prune(): void
    releaseAll(): void
}

interface EndingRuns {
    readonly deferring: boolean
    defer(): void
    undefer(): boolean
    flushDeferred(): void
    unresolved(): Run[]
    resolveRun(
        run: Run,
        status: 'ended' | 'disposed' | 'disabled',
        snapped: LayoutReport['snapped']
    ): void
    activeRunId(frame: readonly FrameNode[]): number | null
}

interface EndingWrites {
    commit(): void
}

interface EndingSettling {
    invalidateHold(p: Participant): void
    settle(p: Participant): void
}

interface EndingFades {
    endFade(p: Participant): void
    holdFinishedFollower(p: Participant): void
}

interface EndingStepper {
    step(dt: null): void
}

interface EndingRealizer {
    stop(): void
}

interface EndingConfig {
    readonly waapi: boolean
}

interface EndingDiagnostics {
    readonly runId: number | null
    setParticipants(count: number): void
    enterRun(id: number | null): number | null
    restoreRun(previous: number | null): void
    diagnose(
        code: 'runtime-disabled',
        action: 'snap',
        detail: { readonly element: HTMLElement; readonly reason: 'disabled' }
    ): void
    notifySnaps(snapped: LayoutReport['snapped']): void
}

interface EndingReads {
    mark(): void
}

interface EndingStats {
    tracks: number
}

interface EndingRoots {
    disarm(): void
}

interface EndingTransaction {
    abort(
        error: unknown,
        id: number | null,
        affected: readonly Participant[]
    ): void
}

interface EndingPorts {
    readonly participants: EndingParticipants
    readonly frame: EndingFrame
    readonly runs: EndingRuns
    readonly writes: EndingWrites
    readonly settling: EndingSettling
    readonly fades: EndingFades
    readonly stepper: EndingStepper
    readonly realizer: EndingRealizer
    readonly config: EndingConfig
    readonly diagnostics: EndingDiagnostics
    readonly reads: EndingReads
    readonly stats: EndingStats
    readonly roots: EndingRoots
    readonly transaction: EndingTransaction
}

/** Ends running work with its terminal status; owns no value. */
export class ScopeEnding {
    readonly #ports: EndingPorts

    constructor(ports: EndingPorts) {
        this.#ports = ports
    }

    finish(): void {
        if (this.#ports.participants.closed) return
        this.end('ended')
    }

    end(status: 'ended' | 'disposed'): void {
        const affected = this.#ports.frame.nodes.map((node) => node.p)
        try {
            this.#finishAll(status)
        } catch (error) {
            this.#ports.transaction.abort(
                error,
                this.#ports.runs.activeRunId(this.#ports.frame.nodes),
                affected
            )
        }
    }

    #finishAll(status: 'ended' | 'disposed' | 'disabled'): void {
        const nested = this.#ports.runs.deferring
        if (!nested) this.#ports.runs.defer()
        try {
            // §5.10: a dispose ends every hold 'disposed'; finish() and the
            // kill switch end them without landing ('invalidated')
            for (const p of this.#ports.frame.holding) {
                const hold = p.hold
                if (!hold) continue
                if (status === 'disposed') hold.outcome.settle('disposed')
                markInvalidated(hold)
            }
            // every unresolved run reports the cause before its nodes settle,
            // but the report is not observable until the writes below succeed
            for (const run of this.#ports.runs.unresolved()) {
                if (run.resolved) continue
                const merged = new Map(
                    run.snapped.map((entry) => [entry.element, entry.reason])
                )
                if (status === 'disabled') {
                    for (const p of run.nodes) {
                        merged.set(p.element, 'disabled')
                    }
                }
                this.#ports.runs.resolveRun(
                    run,
                    status,
                    [...merged].map(([element, reason]) => ({
                        element,
                        reason,
                    }))
                )
            }
            if (status === 'disabled') {
                for (const node of this.#ports.frame.nodes)
                    this.#ports.settling.invalidateHold(node.p)
            }
            // every track jumps to A
            for (const node of this.#ports.frame.nodes) {
                const d = node.p.drive
                if (!d || d.kind === 'held') continue
                if (d.timeline) d.timeline.done = true
                if (d.track) d.elapsed = trackEndTime(d.track)
                if (d.fade) d.fade.elapsed = d.fade.law.duration
            }
            if (status === 'ended' && !this.#ports.config.waapi) {
                this.#ports.stepper.step(null)
                this.#ports.writes.commit()
            }
            if (status === 'disabled') {
                // a crossfade ends as a completed fade: the lead gets its
                // opacity back, the exiting follower is held at 0 until
                // presence removes it
                for (const node of this.#ports.frame.nodes) {
                    const d = node.p.drive
                    if (d?.fade) {
                        const follower = d.fade.role === 'follower'
                        this.#ports.fades.endFade(node.p)
                        if (follower) d.kind = 'held'
                    }
                }
            } else if (status === 'ended') {
                // F1: `step(null)` above ended every live fade at p = 1; the
                // still-mounted followers must not be settled back to their
                // authored opacity and interactive state (§5.8).
                for (const node of this.#ports.frame.nodes)
                    this.#ports.fades.holdFinishedFollower(node.p)
            }
            for (const node of this.#ports.frame.nodes) {
                const d = node.p.drive
                if (!d) continue
                if (status === 'disposed' || d.kind !== 'held')
                    this.#ports.settling.settle(node.p)
            }
            this.#ports.writes.commit()
            this.#ports.frame.prune()
            this.#ports.realizer.stop()
            this.#ports.stats.tracks = 0
            // §7.2: the kill switch also disarms the scroll listeners;
            // setMode('animate') re-arms them through resume()
            if (status === 'disabled') this.#ports.roots.disarm()
            this.#ports.frame.releaseAll()
            if (!nested) this.#ports.runs.flushDeferred()
        } finally {
            if (!nested) this.#ports.runs.undefer()
        }
    }

    /**
     * `setMode('snap')` in this scope (§7.2): every live track finishes at
     * identity with styles restored, holds invalidate, pending reports
     * resolve `'disabled'`. Synchronous; never throws.
     */
    snapToDisabled(): void {
        this.#ports.reads.mark()
        this.#ports.diagnostics.setParticipants(
            this.#ports.participants.connected().length
        )
        const previous = this.#ports.diagnostics.runId
        let affected: number | null = null
        const movers: {
            readonly participant: Participant
            readonly run: number | null
        }[] = []
        const finished: { element: HTMLElement; reason: SnapReason }[] = []
        for (const node of this.#ports.frame.nodes) {
            const d = node.p.drive
            if (!d || d.kind === 'held') continue
            const run = d.run
            if (run && !run.done) affected ??= run.id
            // a live drive hold is a mover too, even when its drive is static
            // (a hold taken at rest) or it is landing (P4-C3/P4-C4)
            if (
                d.kind === 'track' ||
                // a finished follower is a held visual layer, not a live
                // mover: the kill switch must not emit a false event for it
                (d.kind === 'follow' &&
                    (d.fade === null || !fadeEnded(d.fade))) ||
                isLiveHold(node.p.hold)
            ) {
                movers.push({ participant: node.p, run: run?.id ?? null })
            }
            finished.push({ element: node.p.element, reason: 'disabled' })
        }
        this.#ports.diagnostics.enterRun(affected)
        try {
            this.#finishAll('disabled')
            for (const mover of movers) {
                const current = this.#ports.diagnostics.enterRun(
                    mover.run ?? affected
                )
                this.#ports.diagnostics.diagnose('runtime-disabled', 'snap', {
                    element: mover.participant.element,
                    reason: 'disabled',
                })
                this.#ports.diagnostics.restoreRun(current)
            }
            if (movers.length > 0) this.#ports.diagnostics.notifySnaps(finished)
        } catch (error) {
            this.#ports.transaction.abort(
                error,
                affected,
                this.#ports.frame.nodes.map((node) => node.p)
            )
        } finally {
            this.#ports.diagnostics.restoreRun(previous)
        }
    }
}
