import type { Participant } from '../model'

interface DisposalParticipants {
    readonly closed: boolean
    close(): void
    releaseAll(dropRoot: (p: Participant) => void): void
}

interface DisposalRoots {
    dropRoot(p: Participant): void
    reset(): void
    disarm(): void
}

interface DisposalTree {
    disconnect(): void
}

interface DisposalDev {
    dispose(): void
}

interface DisposalCapture {
    discard(): void
}

interface DisposalFrame {
    clear(): void
}

interface DisposalHistory {
    clear(): void
}

interface DisposalWrites {
    clearRestingStyles(): void
}

interface DisposalRuns {
    endTouching(): void
}

interface DisposalRetention {
    releaseScratch(): void
}

interface DisposalStats {
    tracks: number
}

interface DisposalEnding {
    end(status: 'disposed'): void
}

interface DisposalPorts {
    readonly participants: DisposalParticipants
    readonly roots: DisposalRoots
    readonly tree: DisposalTree
    readonly dev: DisposalDev | null
    readonly capture: DisposalCapture
    readonly frame: DisposalFrame
    readonly history: DisposalHistory
    readonly writes: DisposalWrites
    readonly runs: DisposalRuns
    readonly retention: DisposalRetention
    readonly stats: DisposalStats
    readonly unregister: () => void
    readonly ending: DisposalEnding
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
