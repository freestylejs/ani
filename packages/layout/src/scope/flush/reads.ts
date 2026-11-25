import type { FlatTree } from '../../dom'
import type { Motion } from '../../motion'
import type { BoxVelocity } from '../../solve'
import type { ReadCounts } from '../ledger/read_stats'
import type {
    Drive,
    EngineState,
    FrameNode,
    Geometry,
    Participant,
    Retained,
} from '../model'
import { resetNulls } from '../read/scratch'
import { styleReader } from '../read/support'
import type { FlushEntry, FlushReadState } from './pass'
import { converge } from './read/converge'
import { keepShortcut, recoverPresented } from './read/keep'
import { FlushMeasurement } from './read/measurement'
import { PlanInput } from './read/plan_input'
import { plannedBoxes, reexpress as reexpressTracks } from './read/planned'
import { readScrollActive } from './read/scroll'
import { readTopology } from './read/topology'
import { readView } from './read/view'
import { enforceMoverCap, recordPlan } from './record'

interface ReadsRoots {
    readonly sharedCount: number
    focusedChain(doc: Document, tree: FlatTree): Set<Element>
}

interface ReadsParticipants {
    readonly document: Document | null
    values(): IterableIterator<Participant>
}

interface ReadsFrame {
    readonly nodes: readonly FrameNode[]
    engineState(): EngineState
    carryRates(
        index: ReadonlyMap<Participant, number>,
        geometry: readonly (Geometry | null)[],
        velocity: Map<Participant, BoxVelocity>
    ): void
}

interface ReadsWrites {
    avertFocus(chain: ReadonlySet<Element> | null): void
    assertInert(element: HTMLElement, drive: Drive): void
}

interface ReadsConfig {
    readonly reducedMode: FlushReadState['reduced']
    readonly threshold: number
    readonly waapi: boolean
    readonly maxNodes: number
    readonly clock: { now(): number }
    motionOf(p: Participant, reduced: FlushReadState['reduced']): Motion
}

interface ReadsHistory {
    readonly hasRetained: boolean
    expire(at: number): void
    lead(id: string): Participant | undefined
    retained(id: string): Retained | undefined
    retainedValues(): IterableIterator<Retained>
    setLead(id: string, p: Participant): void
}

interface ReadsDiagnostics {
    readonly subject: object
    readonly movers: number
    countMovers(count: number): void
}

interface ReadsPorts {
    readonly roots: ReadsRoots
    readonly participants: ReadsParticipants
    readonly frame: ReadsFrame
    readonly writes: ReadsWrites
    readonly runs: { touch(p: Participant): void }
    readonly config: ReadsConfig
    readonly history: ReadsHistory
    readonly dev: { flushRead(list: readonly Participant[]): void } | null
    readonly diagnostics: ReadsDiagnostics
    readonly stats: Pick<
        ReadCounts,
        'rects' | 'offsets' | 'styles' | 'probes' | 'parents' | 'lastMovers'
    >
}

/** Measures the current view and converges on the final layout plan. */
export class FlushReads {
    readonly #ports: ReadsPorts
    /** Last flush used the measured-jump shortcut; package-internal test seam. */
    #usedKeepShortcut = false

    constructor(ports: ReadsPorts) {
        this.#ports = ports
    }

    get usedKeepShortcut(): boolean {
        return this.#usedKeepShortcut
    }

    readAndPlan(entry: FlushEntry): FlushReadState | null {
        const { list, parents, index, tree } = entry.topology
        /**
         * §8: the focused element's flat-ancestor chain, computed after the
         * cap gate (N2: no non-measurement DOM reads before a capped flush)
         * and before any inert re-assert (H12-04). Containment by identity
         * keeps a deep participant chain linear.
         */
        const doc = list[0]!.element.ownerDocument
        const focusChain =
            this.#ports.roots.sharedCount > 0
                ? this.#ports.roots.focusedChain(doc, tree)
                : null
        this.#ports.writes.avertFocus(focusChain)
        // layout owns the exiting follower's `inert` (§6, §8); an author
        // removal is re-asserted only when focus is not inside it
        if (this.#ports.frame.nodes.length > 0)
            for (const p of this.#ports.participants.values()) {
                if (!p.drive || p.drive.inert === null) continue
                this.#ports.writes.assertInert(p.element, p.drive)
            }
        const { anyHold, anyRide, anyDrive, stale, engine, frozen } =
            readTopology(entry, this.#ports.frame)
        const { hasChild, subtreeDriven, unmeasured, beforeRects } =
            entry.scratch

        // 1. reads: every rect and layout size, then computed styles of what
        // the support check and the plan need
        // `doc` and the focus chain were computed before the inert re-assert
        if (doc === null) return null
        const {
            snapsReference,
            anchorFallback,
            dpr,
            rects,
            offsets,
            viewport,
        } = readView(doc, entry, this.#ports)
        const styleOf = styleReader(this.#ports.stats, list)

        const geometry = entry.scratch.geometry
        const measurement = new FlushMeasurement(
            {
                list,
                parents,
                rects,
                offsets,
                dpr,
                doc,
                snapsReference,
                styleOf,
                fresh: entry.fresh,
                engine,
                geometry,
                fulls: entry.scratch.fulls,
            },
            this.#ports
        )
        // every node with a driven node at or above it divides out poses
        const chained = entry.scratch.chained
        chained.length = 0
        list.forEach((p, i) => {
            const parent = parents[i]!
            chained.push(p.drive !== null || (parent >= 0 && chained[parent]!))
        })
        if (anyDrive) measurement.measure(chained)
        // the support check (§4.2) on this flush's reads, and on the fresh
        // capture's: a map the engine does not own snaps its subtree. Every
        // active node's computed values read in this flush are its q; the
        // check runs again when the plan measures more of them (no new read)
        measurement.refreshSupport()

        // v: the analytic velocity at t_k, through this flush's layers
        const velocity = new Map(engine.rates)
        if (entry.fresh !== null)
            this.#ports.frame.carryRates(index, geometry, velocity)

        const skipsKeeps = keepShortcut(
            entry,
            stale,
            measurement.unowned,
            this.#ports.frame,
            this.#ports.history,
            this.#ports.roots,
            this.#ports.config
        )
        this.#usedKeepShortcut = skipsKeeps
        const retargetOnly = skipsKeeps && !anyHold && !anyRide

        const presented = recoverPresented(
            entry,
            this.#ports.frame,
            skipsKeeps,
            engine,
            frozen,
            velocity
        )

        const reduced = this.#ports.config.reducedMode
        // retention runs on the group's clock, as every other time here
        const at = this.#ports.config.clock.now()
        this.#ports.history.expire(at)

        const planned =
            this.#ports.frame.nodes.length === 0 || skipsKeeps
                ? []
                : plannedBoxes(entry, frozen, presented)

        const reexpress = reexpressTracks(
            entry,
            planned,
            engine,
            frozen,
            this.#ports.frame,
            skipsKeeps
        )

        const bounds = entry.scratch.bounds
        bounds.length = list.length
        bounds.fill(undefined)
        /** Why each node cannot be animated exactly, for its warning. */
        const why = resetNulls(entry.scratch.why, list.length)
        const input = new PlanInput(
            {
                list,
                parents,
                index,
                tree,
                geometry,
                rects,
                beforeRects,
                hasChild,
                subtreeDriven,
                unmeasured,
                lateRegisteredNow: entry.scratch.lateRegisteredNow,
                scrollActive: entry.scratch.scrollActive,
                why,
                planned,
                reexpress,
                velocity,
                reduced,
                focusChain,
                skipsKeeps,
                anyHold,
            },
            this.#ports
        )

        const exiting = (p: Participant) => input.exiting(p)
        readScrollActive(
            entry,
            this.#ports.participants,
            this.#ports.history,
            this.#ports.stats,
            () => input.ids(),
            exiting
        )

        const { nodes, result } = converge(
            entry,
            measurement,
            input,
            this.#ports,
            viewport,
            retargetOnly
        )

        recordPlan(entry, result, exiting, this.#ports)
        const finalResult = enforceMoverCap(
            entry.topology,
            anyHold,
            result,
            this.#ports
        )

        return {
            focusChain,
            anyHold,
            anyRide,
            stale,
            engine,
            frozen,
            anchorFallback,
            styleOf,
            velocity,
            reduced,
            reexpress,
            unowned: measurement.unowned,
            nodes,
            result: finalResult,
        }
    }
}
