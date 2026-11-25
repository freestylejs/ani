import { adoptAuthored } from '../../dom'
import { hasDOM } from '../../feature'
import type { LayoutReport } from '../../types'
import type { ReadCounts } from '../ledger/read_stats'
import type { Capture, FrameNode, Participant, ParticipantTree } from '../model'
import { resolved } from '../report'
import type { FlushEntry } from './pass'

interface BodyParticipants {
    readonly closed: boolean
    values(): IterableIterator<Participant>
}

interface BodyFrame {
    readonly nodes: readonly FrameNode[]
    clear(): void
}

interface BodyRuns {
    readonly touching: boolean
    touch(p: Participant): void
}

interface BodyPorts {
    readonly participants: BodyParticipants
    readonly scratch: { readonly flush: FlushEntry['scratch'] }
    readonly captures: { consume(): Capture | null }
    readonly dev: { flushStart(): void } | null
    readonly frame: BodyFrame
    readonly settling: { settle(p: Participant, cancelled: boolean): void }
    readonly tree: { pass(previous?: ParticipantTree | null): ParticipantTree }
    readonly diagnostics: { setParticipants(count: number): void }
    readonly writes: { commit(): void }
    readonly realizer: { stop(): void }
    readonly stats: Pick<ReadCounts, 'tracks'>
    readonly config: { readonly maxParticipants: number }
    readonly runs: BodyRuns
    evict(): void
    cappedFlush(list: readonly Participant[]): Promise<LayoutReport>
    flushFrom(entry: FlushEntry): Promise<LayoutReport>
}

/** Gates a flush, sampling the drawn frame before settling departed drives. */
export class FlushBody {
    readonly #ports: BodyPorts

    constructor(ports: BodyPorts) {
        this.#ports = ports
    }

    run(id: number): Promise<LayoutReport> {
        if (this.#ports.participants.closed) return resolved('disposed')
        const flushScratch = this.#ports.scratch.flush
        this.#ports.evict()
        const cap = this.#ports.captures.consume()
        this.#ports.dev?.flushStart()
        if (!hasDOM()) return resolved('no-change')
        /**
         * Only a fresh capture is a valid measurement of what was presented
         * (§4.1); without one the flush degrades as §4.4 states, and an aged
         * capture is a node's last known box.
         */
        const fresh = cap !== null && !cap.aged && !cap.capped ? cap : null
        /**
         * The frame as it is drawn at t_k, before any drive changes: a nested
         * kept track reads its pose timeline from it (§5.7 path 1, §4.4).
         */
        const drawnFrame = this.#ports.frame.nodes
        const drawnState = this.#ports.frame.nodes.map((node) => {
            const d = node.p.drive
            return {
                origin: d ? d.origin : null,
                timeline: d?.kind === 'track' ? d.timeline : null,
            }
        })

        // drives of participants that left the document end here (their
        // restores are written with the others, after every read); the author's
        // inline changes to owned properties are taken in (§6)
        if (this.#ports.frame.nodes.length > 0)
            for (const p of this.#ports.participants.values()) {
                if (!p.drive) continue
                if (p.element.isConnected) {
                    adoptAuthored(p.element, p.drive.saved, p.drive.written)
                } else this.#ports.settling.settle(p, true)
            }
        const topology = this.#ports.tree.pass(cap?.tree)
        const { list } = topology
        this.#ports.diagnostics.setParticipants(list.length)
        if (list.length === 0) {
            this.#ports.frame.clear()
            this.#ports.writes.commit()
            this.#ports.realizer.stop()
            this.#ports.stats.tracks = 0
            return resolved('no-change')
        }
        // §4.3 gate 1, §9.1: a capture that counted over the participant cap
        // latches, even if the scope shrank before the flush; read nothing
        // and snap the whole scope (N3)
        if (cap?.capped || list.length > this.#ports.config.maxParticipants) {
            if (this.#ports.runs.touching)
                for (const p of list) this.#ports.runs.touch(p)
            return this.#ports.cappedFlush(list)
        }
        const entry: FlushEntry = {
            id,
            scratch: flushScratch,
            cap,
            fresh,
            drawnFrame,
            drawnState,
            topology,
        }
        return this.#ports.flushFrom(entry)
    }
}
