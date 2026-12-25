import type { LayoutDevChecks } from '../../dev'
import type { FrameList } from '../execution/frame_list'
import type { LeadHistory } from '../ledger/leads'
import type { Participants } from '../ledger/participants'
import type { ReadCounts } from '../ledger/read_stats'
import type { RunLedger } from '../ledger/runs'
import type { OwnedWrites } from '../ledger/writes'
import type { CaptureController } from '../read/capture'
import type { RootWatch } from '../read/root_watch'
import type { TreeReader } from '../read/tree'
import type { ScopeEnding } from './ending'
import type { ScratchRetention } from './retention'

interface DisposalPorts {
    readonly participants: Pick<Participants, 'closed' | 'close' | 'releaseAll'>
    readonly roots: Pick<RootWatch, 'dropRoot' | 'reset' | 'disarm'>
    readonly tree: Pick<TreeReader, 'disconnect'>
    readonly dev: Pick<LayoutDevChecks, 'dispose'> | null
    readonly capture: Pick<CaptureController, 'discard'>
    readonly frame: Pick<FrameList, 'clear'>
    readonly history: Pick<LeadHistory, 'clear'>
    readonly writes: Pick<OwnedWrites, 'clearRestingStyles'>
    readonly runs: Pick<RunLedger, 'endTouching'>
    readonly retention: Pick<ScratchRetention, 'releaseScratch'>
    readonly stats: Pick<ReadCounts, 'tracks'>
    readonly unregister: () => void
    readonly ending: Pick<ScopeEnding, 'end'>
}

/**
 * Tears the scope down; owns no value. One operation and one caller:
 * a class by size and collaborator count (F-3), not a forwarding layer.
 */
export class ScopeDisposal {
    readonly #ports: DisposalPorts

    constructor(ports: DisposalPorts) {
        this.#ports = ports
    }

    dispose(): void {
        const {
            capture,
            dev,
            ending,
            frame,
            history,
            participants,
            retention,
            roots,
            runs,
            stats,
            tree,
            writes,
        } = this.#ports
        if (participants.closed) return
        try {
            ending.end('disposed')
        } finally {
            participants.close()
            this.#ports.unregister()
            capture.discard()
            participants.releaseAll(roots.dropRoot)
            roots.reset()
            try {
                tree.disconnect()
                dev?.dispose()
            } catch {
                // disposal still completes
            }
            try {
                roots.disarm()
            } catch {
                // disposal still completes
            }
            frame.clear()
            history.clear()
            writes.clearRestingStyles()
            runs.endTouching()
            retention.releaseScratch()
            stats.tracks = 0
        }
    }
}
