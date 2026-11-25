import { adoptAuthored } from '../../dom'
import { hasDOM } from '../../feature'
import { resolveLayoutStatus } from '../../plan'
import type { LayoutReport } from '../../types'
import type { Capture, FrameNode, Participant, ParticipantTree } from '../model'
import { resolved } from '../report'
import { type CappedPorts, cappedFlush } from './capped'
import type { FlushDecision, FlushEntry, FlushReadState } from './pass'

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

interface BodyPorts extends CappedPorts {
    readonly participants: BodyParticipants
    readonly scratch: { readonly flush: FlushEntry['scratch'] }
    readonly captures: { consume(): Capture | null }
    readonly dev: { flushStart(): void } | null
    readonly frame: BodyFrame & CappedPorts['frame']
    readonly settling: { settle(p: Participant, cancelled?: boolean): void }
    readonly tree: { pass(previous?: ParticipantTree | null): ParticipantTree }
    readonly diagnostics: CappedPorts['diagnostics'] & {
        setParticipants(count: number): void
    }
    readonly runs: BodyRuns & CappedPorts['runs']
    evict(): void
    readonly reads: { readAndPlan(entry: FlushEntry): FlushReadState | null }
    readonly outcome: {
        evaluate(entry: FlushEntry, read: FlushReadState): FlushDecision
    }
    readonly apply: {
        run(
            entry: FlushEntry,
            read: FlushReadState,
            decision: FlushDecision
        ): Promise<LayoutReport> | null
    }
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
            return cappedFlush(list, this.#ports)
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
        const read = this.#ports.reads.readAndPlan(entry)
        if (read === null) return resolved('no-change')
        const decision = this.#ports.outcome.evaluate(entry, read)
        const capped = read.result.status === 'capped' && !decision.disabled
        const promise = this.#ports.apply.run(entry, read, decision)
        // no track ran (§9.3): the first status that applies, in order
        return (
            promise ??
            resolved(
                resolveLayoutStatus([
                    ...(decision.disabled ? (['disabled'] as const) : []),
                    ...(capped ? (['capped'] as const) : []),
                    ...(decision.snapped.some((s) => s.reason === 'reduced')
                        ? (['reduced'] as const)
                        : []),
                    ...(decision.snapped.some((s) => s.reason === 'stale')
                        ? (['stale'] as const)
                        : []),
                ]) ?? 'no-change',
                decision.snapped
            )
        )
    }
}
