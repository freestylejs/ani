import type { Participant } from '../model'

interface RetentionParticipants {
    values(): IterableIterator<Participant>
    readonly size: number
}

interface RetentionFrame {
    unmarkKeyRestored(p: Participant): boolean
    markKeyRestored(p: Participant): void
    dropStaleLayers(): void
    clearKeyRestored(): void
    clearEpochs(): void
}

interface RetentionScratch {
    noteDeparted(p: Participant): void
    forgetDeparted(): void
    release(): void
}

interface RetentionTree {
    invalidate(): void
}

interface RetentionDiagnostics {
    readonly buffering: boolean
}

interface RetentionPorts {
    readonly participants: RetentionParticipants
    readonly frame: RetentionFrame
    readonly scratch: RetentionScratch
    readonly tree: RetentionTree
    readonly diagnostics: RetentionDiagnostics
}

/** Coordinates the owners' scratch and cache release (§9.5 Retention); owns no value. */
export class ScratchRetention {
    readonly #ports: RetentionPorts

    constructor(ports: RetentionPorts) {
        this.#ports = ports
    }

    /**
     * §9.5 Retention: a participant that left is kept by no cache past the
     * flush that consumes its departure. A support pass that holds it can
     * never verify again (the registry no longer yields it), so dropping it
     * at once changes no outcome. The open capture keeps it for that flush
     * (its scroll containers, §5.8), which rebuilds the participant tree and
     * forgets it in the capture scratch. An empty scope keeps none at all.
     */
    releaseDeparted(p: Participant): void {
        this.#forgetKeyRestored(p)
        this.#ports.scratch.noteDeparted(p)
        this.#ports.frame.dropStaleLayers()
        if (
            this.#ports.participants.size === 0 &&
            !this.#ports.diagnostics.buffering
        )
            this.releaseScratch()
    }

    /**
     * §9.5 (FINAL-J-001): the key-restore bookkeeping (5.A R6) owns no
     * departed participant. Its restore still changed what its registered
     * descendants present until the next frame, so they inherit the mark: a
     * take of one of them still baselines from its own read.
     */
    #forgetKeyRestored(p: Participant): void {
        if (!this.#ports.frame.unmarkKeyRestored(p)) return
        for (const q of this.#ports.participants.values()) {
            for (let a = q.parent; a; a = a.parent) {
                if (a === p) {
                    this.#ports.frame.markKeyRestored(q)
                    break
                }
            }
        }
    }

    /** Deletes departed participants from both capture scratch slots. */
    forgetDeparted(): void {
        this.#ports.frame.dropStaleLayers()
        this.#ports.scratch.forgetDeparted()
    }

    /** Drops every scratch and cache reference to participants. */
    releaseScratch(): void {
        this.#ports.scratch.release()
        this.#ports.frame.clearKeyRestored()
        this.#ports.tree.invalidate()
        this.#ports.frame.clearEpochs()
    }
}
