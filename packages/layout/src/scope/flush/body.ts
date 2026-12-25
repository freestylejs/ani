import type { LayoutDevChecks } from '../../dev'
import { adoptAuthored } from '../../dom'
import { hasDOM } from '../../feature'
import { resolveLayoutStatus } from '../../plan'
import type { LayoutReport } from '../../types'
import type { FrameList } from '../execution/frame_list'
import type { Settling } from '../execution/settling'
import type { Diagnostics } from '../ledger/diagnostics'
import type { Participants } from '../ledger/participants'
import type { RunLedger } from '../ledger/runs'
import type { CaptureController } from '../read/capture'
import type { ReadScratch } from '../read/scratch'
import type { TreeReader } from '../read/tree'
import { resolved } from '../report'
import type { FlushApply } from './apply'
import { type CappedPorts, cappedFlush } from './capped'
import type { FlushOutcome } from './outcome'
import type { FlushEntry } from './pass'
import type { FlushReads } from './reads'

interface BodyPorts extends CappedPorts {
    readonly participants: Pick<Participants, 'closed' | 'values'>
    readonly scratch: Pick<ReadScratch, 'flush'>
    readonly captures: Pick<CaptureController, 'consume'>
    readonly dev: Pick<LayoutDevChecks, 'flushStart'> | null
    readonly frame: Pick<FrameList, 'nodes' | 'clear' | 'prune'>
    readonly settling: Pick<Settling, 'settle'>
    readonly tree: Pick<TreeReader, 'pass'>
    readonly diagnostics: CappedPorts['diagnostics'] &
        Pick<Diagnostics, 'setParticipants'>
    readonly runs: Pick<RunLedger, 'touching' | 'touch'> & CappedPorts['runs']
    evict(): void
    readonly reads: Pick<FlushReads, 'readAndPlan'>
    readonly outcome: Pick<FlushOutcome, 'evaluate'>
    readonly apply: Pick<FlushApply, 'run'>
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
