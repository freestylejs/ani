import { WARNINGS } from '../../dev/warnings'
import { DEV } from '../../env'
import type { SnapReason } from '../../plan'
import type { Realizer } from '../../realize/raf'
import type { LayoutReport, LayoutRuntime } from '../../types'
import type { Fades } from '../execution/fades'
import type { FrameList } from '../execution/frame_list'
import type { Settling } from '../execution/settling'
import type { ScopeConfig } from '../ledger/config'
import type { Diagnostics, warn } from '../ledger/diagnostics'
import type { Participants } from '../ledger/participants'
import type { ReadCounts } from '../ledger/read_stats'
import type { RunLedger } from '../ledger/runs'
import type { OwnedWrites } from '../ledger/writes'
import type { Participant } from '../model'
import { resolved } from '../report'

export interface CappedPorts {
    readonly runtime: Pick<LayoutRuntime, 'mode'>
    readonly config: Pick<ScopeConfig, 'maxParticipants'>
    readonly diagnostics: Pick<
        Diagnostics,
        'subject' | 'diagnose' | 'stageSnaps'
    >
    readonly runs: Pick<RunLedger, 'unresolved' | 'resolveRun' | 'interrupt'>
    readonly participants: Pick<Participants, 'values'>
    readonly fades: Pick<Fades, 'holdFinishedFollower'>
    readonly settling: Pick<Settling, 'settle'>
    readonly writes: Pick<OwnedWrites, 'commit'>
    readonly frame: Pick<FrameList, 'prune'>
    readonly realizer: Pick<Realizer, 'stop'>
    readonly stats: Pick<ReadCounts, 'tracks'>
    readonly warn: typeof warn
}

/** Resolves every pending report `'disabled'`, with the nodes still animating. */
export function disableRuns(
    runs: Pick<RunLedger, 'unresolved' | 'resolveRun'>
): void {
    for (const run of runs.unresolved()) {
        if (run.resolved) continue
        const snapped = [...run.nodes].map(({ element }) => ({
            element,
            reason: 'disabled' as const,
        }))
        runs.resolveRun(run, 'disabled', snapped)
    }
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
    if (DEV && !disabled) {
        ports.warn(
            'ANI_DEV_LAYOUT_PARTICIPANT_CAP',
            ports.diagnostics.subject,
            WARNINGS.ANI_DEV_LAYOUT_PARTICIPANT_CAP(
                ports.config.maxParticipants
            )
        )
    }
    const snapped = list.map((p) => ({
        element: p.element,
        reason,
    }))
    if (disabled) {
        // the winning condition is the kill switch: a pending report is
        // disabled, never a cap event for a superseded condition
        disableRuns(ports.runs)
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
