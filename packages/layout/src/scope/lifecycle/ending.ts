import type { SnapReason } from '../../plan'
import type { Realizer } from '../../realize/raf'
import { trackEndTime } from '../../solve'
import type { Fades } from '../execution/fades'
import type { FrameList } from '../execution/frame_list'
import type { Settling } from '../execution/settling'
import { markInvalidated } from '../execution/settling'
import type { Transaction } from '../execution/transaction'
import type { ScopeConfig } from '../ledger/config'
import type { Diagnostics } from '../ledger/diagnostics'
import type { Participants } from '../ledger/participants'
import type { ReadCounts, ReadStats } from '../ledger/read_stats'
import type { RunLedger } from '../ledger/runs'
import type { OwnedWrites } from '../ledger/writes'
import type { Participant } from '../model'
import type { RootWatch } from '../read/root_watch'
import { fadeEnded, isLiveHold } from '../track_math'

interface EndingPorts {
    readonly participants: Pick<Participants, 'closed' | 'connected'>
    readonly frame: Pick<
        FrameList,
        'nodes' | 'holding' | 'prune' | 'releaseAll'
    >
    readonly runs: Pick<
        RunLedger,
        | 'deferring'
        | 'defer'
        | 'undefer'
        | 'flushDeferred'
        | 'unresolved'
        | 'resolveRun'
        | 'activeRunId'
    >
    readonly writes: Pick<OwnedWrites, 'commit'>
    readonly settling: Pick<Settling, 'invalidateHold' | 'settle'>
    readonly fades: Pick<Fades, 'endFade' | 'holdFinishedFollower'>
    readonly stepper: { step(dt: null): unknown }
    readonly realizer: Pick<Realizer, 'stop'>
    readonly config: Pick<ScopeConfig, 'waapi'>
    readonly diagnostics: Pick<
        Diagnostics,
        | 'runId'
        | 'setParticipants'
        | 'enterRun'
        | 'restoreRun'
        | 'diagnose'
        | 'notifySnaps'
    >
    readonly reads: Pick<ReadStats, 'mark'>
    readonly stats: Pick<ReadCounts, 'tracks'>
    readonly roots: Pick<RootWatch, 'disarm'>
    readonly transaction: Pick<Transaction, 'abort'>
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
