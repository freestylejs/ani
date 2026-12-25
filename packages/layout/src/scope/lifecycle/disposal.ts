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
        if (this.#ports.participants.closed) return
        try {
            this.#ports.ending.end('disposed')
        } finally {
            this.#ports.participants.close()
            this.#ports.unregister()
            this.#ports.capture.discard()
            this.#ports.participants.releaseAll(this.#ports.roots.dropRoot)
            this.#ports.roots.reset()
            try {
                this.#ports.tree.disconnect()
                this.#ports.dev?.dispose()
            } catch {
                // disposal still completes
            }
            try {
                this.#ports.roots.disarm()
            } catch {
                // disposal still completes
            }
            this.#ports.frame.clear()
            this.#ports.history.clear()
            this.#ports.writes.clearRestingStyles()
            this.#ports.runs.endTouching()
            this.#ports.retention.releaseScratch()
            this.#ports.stats.tracks = 0
        }
    }
}
