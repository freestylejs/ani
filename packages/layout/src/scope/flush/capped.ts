import { DEV } from '../../env'
import type { SnapReason } from '../../plan'
import type { LayoutReport, LayoutRuntime } from '../../types'
import type { ReadCounts } from '../ledger/read_stats'
import type { Participant, Run } from '../model'
import { resolved } from '../report'

export interface CappedPorts {
    readonly runtime: { readonly mode: LayoutRuntime['mode'] }
    readonly config: { readonly maxParticipants: number }
    readonly diagnostics: {
        readonly subject: object
        diagnose(
            code: 'runtime-disabled' | 'participant-cap',
            action: 'snap',
            detail?: { readonly reason: 'disabled' }
        ): void
        stageSnaps(snapped: LayoutReport['snapped']): void
    }
    readonly runs: {
        unresolved(): Run[]
        resolveRun(
            run: Run,
            status: 'disabled',
            snapped: LayoutReport['snapped']
        ): void
        interrupt(run: Run): void
    }
    readonly participants: { values(): IterableIterator<Participant> }
    readonly fades: { holdFinishedFollower(p: Participant): void }
    readonly settling: { settle(p: Participant): void }
    readonly writes: { commit(): void }
    readonly frame: { prune(): void }
    readonly realizer: { stop(): void }
    readonly stats: Pick<ReadCounts, 'tracks'>
    warn(
        code: 'ANI_DEV_LAYOUT_PARTICIPANT_CAP',
        subject: object,
        message: string
    ): void
}

/**
 * A flush over `maxParticipants` (§4.1, §9.1): no reads, the whole scope
 * snaps. Restoring the owned declarations is exactly the snap to A.
 */
export function cappedFlush(
    list: readonly Participant[],
    ports: CappedPorts
): Promise<LayoutReport> {
    const disabled = ports.runtime.mode === 'snap'
    const reason: SnapReason = disabled ? 'disabled' : 'capped'
    if (!disabled) {
        ports.warn(
            'ANI_DEV_LAYOUT_PARTICIPANT_CAP',
            ports.diagnostics.subject,
            DEV
                ? `more than ${ports.config.maxParticipants} connected participants; the change snaps without a read. Raise maxParticipants or narrow the scope.`
                : ''
        )
    }
    const snapped = list.map((p) => ({
        element: p.element,
        reason,
    }))
    if (disabled) {
        // the winning condition is the kill switch: a pending report is
        // disabled, never a cap event for a superseded condition
        for (const run of ports.runs.unresolved()) {
            if (run.resolved) continue
            const nodes = [...run.nodes]
            ports.runs.resolveRun(
                run,
                'disabled',
                nodes.map((p) => ({
                    element: p.element,
                    reason: 'disabled' as const,
                }))
            )
        }
    } else {
        // the cap displaces running tracks: their reports are interrupted
        for (const run of ports.runs.unresolved()) ports.runs.interrupt(run)
    }
    // §5.8/§9.1: a cap is a degradation, not the author's removal. A live
    // crossfade still ends as a completed fade: the lead snaps to A and
    // gives its opacity back, while the exiting follower stays invisible
    // and inert at its last pose until presence unmounts it (F2).
    for (const p of ports.participants.values())
        ports.fades.holdFinishedFollower(p)
    for (const p of ports.participants.values()) {
        const d = p.drive
        if (!d || d.kind === 'held') continue
        ports.settling.settle(p)
    }
    ports.writes.commit()
    ports.frame.prune()
    ports.realizer.stop()
    ports.stats.tracks = 0
    if (disabled) {
        ports.diagnostics.diagnose('runtime-disabled', 'snap', {
            reason: 'disabled',
        })
    } else {
        ports.diagnostics.diagnose('participant-cap', 'snap')
    }
    ports.diagnostics.stageSnaps(snapped)
    return resolved(disabled ? 'disabled' : 'capped', snapped)
}
