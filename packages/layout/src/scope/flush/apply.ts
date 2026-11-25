import type { LayoutReport } from '../../types'
import type { FrameNode, Participant, Retained, Run } from '../model'
import { ActionApplier, type ApplierPorts } from './apply/applier'
import { replannedAncestors, settleFocus } from './apply/focus'
import { rebuildFrame } from './apply/frame'
import { sampleFade, sampleRadius } from './apply/handoff'
import {
    type RefreshHoldsPorts,
    refreshHolds,
    sampleDisplacements,
} from './apply/holds'
import { type RealizePorts, realize } from './apply/native'
import { type UpdateRidersPorts, updateRiders } from './apply/riders'
import { sampleTimelines } from './apply/timelines'
import type { FlushDecision, FlushEntry, FlushReadState } from './pass'

type ApplyPorts = RefreshHoldsPorts &
    UpdateRidersPorts &
    RealizePorts &
    ApplierPorts & {
        readonly roots: { readonly sharedCount: number }
        readonly history: {
            retained(id: string): Pick<Retained, 'radius'> | undefined
        }
        readonly runs: {
            track(run: Run): void
            resolveRun(
                run: Run,
                status: 'ended',
                snapped: LayoutReport['snapped']
            ): void
        }
        readonly frame: { replace(next: FrameNode[]): void }
        readonly fades: { dropCrossfade(p: Participant): void }
        readonly diagnostics: {
            diagnose(
                code: 'focus-in-follower',
                action: 'none',
                detail: { readonly element: HTMLElement }
            ): void
            stageSnaps(snapped: LayoutReport['snapped']): void
        }
    }

/** Realizes a flush's effective actions and stages its report. */
export class FlushApply {
    readonly #ports: ApplyPorts

    constructor(ports: ApplyPorts) {
        this.#ports = ports
    }

    run(
        entry: FlushEntry,
        read: FlushReadState,
        decision: FlushDecision
    ): Promise<LayoutReport> | null {
        const { list } = entry.topology
        const { runs: runLedger } = this.#ports
        // 4. apply: every write happens after every read
        let run: Run | null = null
        let promise: Promise<LayoutReport> | null = null
        if (decision.actions.some((a) => a.kind === 'track')) {
            promise = new Promise<LayoutReport>((resolve) => {
                const created: Run = {
                    id: entry.id,
                    nodes: new Set(),
                    all: new Set(),
                    snapped: decision.snapped,
                    resolve,
                    done: false,
                    resolved: false,
                    pending: null,
                }
                runLedger.track(created)
                run = created
            })
        }
        const radiusBlendFrom = sampleRadius(
            entry,
            decision,
            this.#ports.roots,
            this.#ports.history
        )
        const fadeFrom = sampleFade(list, decision, this.#ports.roots)
        const timelines = sampleTimelines(
            entry,
            read,
            decision,
            this.#ports.frame
        )

        const replanned = replannedAncestors(entry.topology, decision)
        const focusSettled = settleFocus(
            entry.topology,
            read,
            this.#ports.settling,
            this.#ports.fades,
            this.#ports.diagnostics
        )

        refreshHolds(entry, read, decision, this.#ports)
        const holdDisplacements = sampleDisplacements(entry, read)
        updateRiders(entry, read, holdDisplacements, this.#ports)

        const applier = new ActionApplier(
            entry,
            read,
            decision,
            { radiusBlendFrom, fadeFrom, timelines, replanned, focusSettled },
            run,
            this.#ports
        )
        applier.releaseFollowers()
        applier.apply()
        rebuildFrame(
            entry,
            read,
            decision,
            applier.visualKeeps,
            this.#ports.frame
        )

        realize(this.#ports)

        this.#ports.diagnostics.stageSnaps(decision.snapped)

        const started = run as Run | null
        if (promise && started) {
            if (started.nodes.size === 0 && !started.done) {
                runLedger.resolveRun(started, 'ended', decision.snapped)
            }
            return promise
        }
        return null
    }
}
