import { carriesDrawnVelocity, isStill } from '../../../drawn_velocity'
import { DEV } from '../../../env'
import { supportsLinearEasing } from '../../../feature'
import type { IdHistory, PlanNode } from '../../../plan'
import {
    exitingPresence,
    type PresenceLink,
    presenceOf,
} from '../../../presence_link'
import type { BoxVelocity } from '../../../solve'
import { MAX_SCALE, MIN_SCALE } from '../../constants'
import type { ScopeConfig } from '../../ledger/config'
import type { LeadHistory } from '../../ledger/leads'
import type { Mutable, Participant } from '../../model'
import type { RootWatch } from '../../read/root_watch'
import { isLiveHold, runs } from '../../track_math'
import type { FlushEntry, FlushReadState } from '../pass'
import type { plannedBoxes } from './planned'

interface PlanEntry {
    readonly topology: Pick<
        FlushEntry['topology'],
        'list' | 'parents' | 'index' | 'tree'
    >
    readonly scratch: Pick<
        FlushEntry['scratch'],
        | 'geometry'
        | 'rects'
        | 'beforeRects'
        | 'hasChild'
        | 'subtreeDriven'
        | 'unmeasured'
        | 'lateRegisteredNow'
        | 'scrollActive'
        | 'why'
    >
}

interface PlanView {
    readonly planned: ReturnType<typeof plannedBoxes>
    readonly reexpress: FlushReadState['reexpress']
    readonly velocity: ReadonlyMap<Participant, BoxVelocity>
    readonly reduced: FlushReadState['reduced']
    readonly focusChain: ReadonlySet<Element> | null
    readonly skipsKeeps: boolean
    readonly anyHold: boolean
}

interface PlanPorts {
    readonly roots: Pick<RootWatch, 'sharedCount'>
    readonly config: Pick<ScopeConfig, 'threshold' | 'waapi' | 'motionOf'>
    readonly history: Pick<LeadHistory, 'lead' | 'retained'>
}

/** One flush's plan-node assembly and shared-id/presence memos. */
export class PlanInput {
    readonly #entry: PlanEntry
    readonly #view: PlanView
    readonly #ports: PlanPorts
    readonly #ids = new Map<string, IdHistory>()
    /** Each node's exiting presence, walked once for the whole plan. */
    readonly #exitingMemo = new Map<Element, PresenceLink | null>()

    constructor(entry: PlanEntry, view: PlanView, ports: PlanPorts) {
        this.#entry = entry
        this.#view = view
        this.#ports = ports
    }

    ids(): ReadonlyMap<string, IdHistory> {
        const { list, index } = this.#entry.topology
        const ids = this.#ids
        ids.clear()
        const { roots, history } = this.#ports
        if (roots.sharedCount === 0) return ids
        for (const p of list) {
            const id = p.options.layoutId
            if (id === undefined || ids.has(id)) continue
            const previous = history.lead(id)
            const lead =
                previous && !previous.removed
                    ? (index.get(previous) ?? null)
                    : null
            const kept = lead === null ? history.retained(id) : undefined
            ids.set(id, {
                lead,
                retained: kept?.box ?? null,
                retainedVelocity: kept?.velocity ?? null,
            })
        }
        return ids
    }

    exiting(p: Participant): boolean {
        return (
            exitingPresence(
                p.element,
                this.#entry.topology.tree,
                this.#exitingMemo
            ) !== null
        )
    }

    nodes(unowned: readonly (string | null)[]): (PlanNode | null)[] {
        const { list, parents, index } = this.#entry.topology
        const {
            geometry,
            rects,
            beforeRects,
            hasChild,
            subtreeDriven,
            unmeasured,
            lateRegisteredNow,
            scrollActive,
            why,
        } = this.#entry.scratch
        const {
            planned,
            reexpress,
            velocity,
            reduced,
            focusChain,
            skipsKeeps,
            anyHold,
        } = this.#view
        const { config } = this.#ports
        const { waapi } = config
        /** The scope has shared ids. */
        const shared = this.#ports.roots.sharedCount > 0
        const nodes: (PlanNode | null)[] = []
        for (let i = 0; i < list.length; i++) {
            const p = list[i]!
            const g = geometry[i]
            const { options } = p
            const parent = parents[i]!
            const a = g?.a ?? rects[i]!
            const d = p.drive
            // B is a measurement of what was presented, driven or not
            const before = beforeRects[i] ?? null
            /**
             * A top-level participant with no drive anywhere in its
             * subtree, no shared id (the scope has none), no hold, a valid
             * measurement and a box that did not move cannot animate,
             * snap or report: the plan's action for it is `none`. It is
             * left out of the plan array entirely; every consumer uses
             * the index-aligned list, so the shape is unchanged.
             */
            if (
                !shared &&
                d === null &&
                parent < 0 &&
                !hasChild[i] &&
                !subtreeDriven[i] &&
                !p.keyChanged &&
                !unmeasured[i] &&
                p.hold === null &&
                !scrollActive[i] &&
                unowned[i] === null &&
                !g?.unsupported &&
                before !== null &&
                Math.abs(before.x - a.x) < config.threshold &&
                Math.abs(before.y - a.y) < config.threshold &&
                Math.abs(before.w - a.w) < config.threshold &&
                Math.abs(before.h - a.h) < config.threshold
            ) {
                why[i] = null
                nodes.push(null)
                continue
            }
            const moving = runs(d)
            const holding =
                moving && !d!.timeline && d!.elapsed < d!.track!.delay
            // the node's own classified cause names the failure first
            let unsupported = g?.unsupported ?? unowned[i] ?? null
            if (waapi && !unsupported) {
                if (parent >= 0 || hasChild[i])
                    unsupported = DEV
                        ? "a nested participant (the 'waapi' engine)"
                        : 'unsupported'
                else if (!supportsLinearEasing())
                    unsupported = DEV ? 'no CSS linear() easing' : 'unsupported'
            }
            if (!unsupported && (a.w <= 0 || a.h <= 0))
                unsupported = 'zero size'
            if (!unsupported && before) {
                const rx = before.w / a.w
                const ry = before.h / a.h
                if (
                    before.w <= 0 ||
                    before.h <= 0 ||
                    rx < MIN_SCALE ||
                    rx > MAX_SCALE ||
                    ry < MIN_SCALE ||
                    ry > MAX_SCALE
                ) {
                    unsupported = DEV
                        ? 'a size change beyond 50×'
                        : 'unsupported'
                }
            }
            let underHold = p.hold !== null
            if (anyHold && !underHold) {
                for (let a = p.parent; a && !underHold; a = a.parent) {
                    underHold = isLiveHold(a.hold)
                }
            }
            why[i] = unsupported
            const node = (p.planNode ??= {} as PlanNode) as Mutable<PlanNode>
            node.parent = parent
            node.order = p.order
            node.a = a
            node.fx = g?.fx ?? 0.5
            node.fy = g?.fy ?? 0.5
            node.before = before
            const drawn = carriesDrawnVelocity({
                waapi: waapi,
                ownTrack: moving,
                delayed: holding,
                underHold,
                held: p.hold !== null,
            })
                ? (velocity.get(p) ?? null)
                : null
            // §4.5: one that stands still starts from rest
            node.velocity = drawn && !isStill(drawn) ? drawn : null
            node.moving = moving
            node.track = moving ? d!.track : null
            node.trackTarget = moving ? d!.target : null
            const boxes = moving ? planned[i] : null
            node.planned = boxes?.own ?? null
            node.parentPlanned = boxes?.parent ?? null
            node.presented = boxes?.presented ?? null
            node.parentPresented = boxes?.parentPresented ?? null
            node.path = moving
                ? ((skipsKeeps ? null : reexpress[i]?.path) ?? 'retarget')
                : null
            node.mode = options.layout ?? true
            node.anchor = options.layoutAnchor ?? null
            node.motion = config.motionOf(p, reduced)
            node.layoutId = p.keyChanged ? null : (options.layoutId ?? null)
            node.crossfade = options.layoutCrossfade ?? true
            const exiting = shared && this.exiting(p)
            node.exiting = exiting
            node.presenceOpacity =
                (shared && presenceOf(p.element)?.opacity) ?? false
            node.focusInside = focusChain?.has(p.element) ?? false
            node.unsupported = unsupported !== null
            node.skip =
                p.keyChanged ||
                p.hold !== null ||
                underHold ||
                // a follower whose crossfade is over waits for its unmount where
                // it was last drawn, hidden: its A is no place to go (§5.8, §9.4)
                (d?.kind === 'held' && exiting) ||
                ('layoutDependency' in options &&
                    p.dependency !== null &&
                    Object.is(p.dependency.value, options.layoutDependency))
            // a changed reduced-motion mode re-plans a running track
            node.optionsChanged = p.changed || (moving && d!.mode !== reduced)
            node.following =
                d?.kind === 'follow' && d.lead ? (index.get(d.lead) ?? -1) : -1
            node.measured = !unmeasured[i]
            node.lateRegistered = lateRegisteredNow[i]!
            node.scrollActive = scrollActive[i]!
            nodes.push(node)
        }
        return nodes
    }
}
