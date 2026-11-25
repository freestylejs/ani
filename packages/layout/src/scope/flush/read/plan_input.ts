import type { FlatTree } from '../../../dom'
import { carriesDrawnVelocity } from '../../../drawn_velocity'
import { DEV } from '../../../env'
import { supportsLinearEasing } from '../../../feature'
import type { Box } from '../../../geometry'
import type { Motion } from '../../../motion'
import type { IdHistory, PlanNode } from '../../../plan'
import {
    exitingPresence,
    type PresenceLink,
    presenceOf,
} from '../../../presence_link'
import type { BoxVelocity } from '../../../solve'
import { MAX_SCALE, MIN_SCALE } from '../../constants'
import type { Geometry, Mutable, Participant, Retained } from '../../model'
import { isLiveHold, runs } from '../../track_math'
import type { FlushReadState } from '../pass'
import type { plannedBoxes } from './planned'

interface PlanView {
    readonly list: readonly Participant[]
    readonly parents: readonly number[]
    readonly index: ReadonlyMap<Participant, number>
    readonly tree: FlatTree
    readonly geometry: readonly (Geometry | null)[]
    readonly rects: readonly Box[]
    readonly beforeRects: readonly (Box | null)[]
    readonly hasChild: readonly boolean[]
    readonly subtreeDriven: readonly boolean[]
    readonly unmeasured: readonly boolean[]
    readonly lateRegisteredNow: readonly boolean[]
    readonly scrollActive: readonly boolean[]
    readonly why: (string | null)[]
    readonly planned: ReturnType<typeof plannedBoxes>
    readonly reexpress: FlushReadState['reexpress']
    readonly velocity: ReadonlyMap<Participant, BoxVelocity>
    readonly reduced: FlushReadState['reduced']
    readonly focusChain: ReadonlySet<Element> | null
    readonly skipsKeeps: boolean
    readonly anyHold: boolean
}

interface PlanPorts {
    readonly roots: { readonly sharedCount: number }
    readonly config: {
        readonly threshold: number
        readonly waapi: boolean
        motionOf(p: Participant, reduced: FlushReadState['reduced']): Motion
    }
    readonly history: {
        lead(id: string): Participant | undefined
        retained(id: string): Retained | undefined
    }
}

/** One flush's plan-node assembly and shared-id/presence memos. */
export class PlanInput {
    readonly #view: PlanView
    readonly #ports: PlanPorts
    readonly #ids = new Map<string, IdHistory>()
    /** Each node's exiting presence, walked once for the whole plan. */
    readonly #exitingMemo = new Map<Element, PresenceLink | null>()

    constructor(view: PlanView, ports: PlanPorts) {
        this.#view = view
        this.#ports = ports
    }

    ids(): ReadonlyMap<string, IdHistory> {
        const { list, index } = this.#view
        const ids = this.#ids
        ids.clear()
        if (this.#ports.roots.sharedCount === 0) return ids
        for (const p of list) {
            const id = p.options.layoutId
            if (id === undefined || ids.has(id)) continue
            const previous = this.#ports.history.lead(id)
            const lead =
                previous && !previous.removed ? index.get(previous) : undefined
            const kept =
                lead === undefined
                    ? this.#ports.history.retained(id)
                    : undefined
            ids.set(id, {
                lead: lead ?? null,
                retained: kept?.box ?? null,
                retainedVelocity: kept?.velocity ?? null,
            })
        }
        return ids
    }

    exiting(p: Participant): boolean {
        return (
            exitingPresence(p.element, this.#view.tree, this.#exitingMemo) !==
            null
        )
    }

    nodes(unowned: readonly (string | null)[]): (PlanNode | null)[] {
        const {
            list,
            parents,
            index,
            geometry,
            rects,
            beforeRects,
            hasChild,
            subtreeDriven,
            unmeasured,
            lateRegisteredNow,
            scrollActive,
            why,
            planned,
            reexpress,
            velocity,
            reduced,
            focusChain,
            skipsKeeps,
            anyHold,
        } = this.#view
        return list.map((p, i) => {
            const g = geometry[i]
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
                this.#ports.roots.sharedCount === 0 &&
                d === null &&
                parents[i]! < 0 &&
                !hasChild[i] &&
                !subtreeDriven[i] &&
                !p.keyChanged &&
                !unmeasured[i] &&
                p.hold === null &&
                !scrollActive[i] &&
                unowned[i] === null &&
                (g === null || g === undefined || g.unsupported === null) &&
                before !== null &&
                Math.abs(before.x - a.x) < this.#ports.config.threshold &&
                Math.abs(before.y - a.y) < this.#ports.config.threshold &&
                Math.abs(before.w - a.w) < this.#ports.config.threshold &&
                Math.abs(before.h - a.h) < this.#ports.config.threshold
            ) {
                why[i] = null
                return null
            }
            const moving = runs(d)
            const holding =
                moving && !d!.timeline && d!.elapsed < d!.track!.delay
            const options = p.options
            // the node's own classified cause names the failure first
            let unsupported = g?.unsupported ?? unowned[i] ?? null
            if (this.#ports.config.waapi && !unsupported) {
                if (parents[i]! >= 0 || hasChild[i])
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
            const hasDependency = 'layoutDependency' in options
            const presence =
                this.#ports.roots.sharedCount === 0
                    ? undefined
                    : presenceOf(p.element)
            let underHold = p.hold !== null
            if (anyHold && !underHold) {
                for (let a = p.parent; a && !underHold; a = a.parent) {
                    const h = a.hold
                    underHold = h !== null && isLiveHold(h)
                }
            }
            why[i] = unsupported
            const node = (p.planNode ??= {} as PlanNode) as Mutable<PlanNode>
            node.parent = parents[i]!
            node.order = p.order
            node.a = a
            node.fx = g?.fx ?? 0.5
            node.fy = g?.fy ?? 0.5
            node.before = before
            node.velocity = carriesDrawnVelocity({
                waapi: this.#ports.config.waapi,
                ownTrack: moving,
                delayed: holding,
                underHold,
                held: p.hold !== null,
            })
                ? (velocity.get(p) ?? null)
                : null
            node.moving = moving
            node.track = moving ? d!.track : null
            node.trackTarget = moving ? d!.target : null
            node.planned = moving ? (planned[i]?.own ?? null) : null
            node.parentPlanned = moving ? (planned[i]?.parent ?? null) : null
            node.presented = moving ? (planned[i]?.presented ?? null) : null
            node.parentPresented = moving
                ? (planned[i]?.parentPresented ?? null)
                : null
            node.path = moving
                ? skipsKeeps
                    ? 'retarget'
                    : (reexpress[i]?.path ?? 'retarget')
                : null
            node.mode = options.layout ?? true
            node.anchor = options.layoutAnchor ?? null
            node.motion = this.#ports.config.motionOf(p, reduced)
            node.layoutId = p.keyChanged ? null : (options.layoutId ?? null)
            node.crossfade = options.layoutCrossfade ?? true
            node.exiting =
                this.#ports.roots.sharedCount === 0 ? false : this.exiting(p)
            node.presenceOpacity = presence?.opacity ?? false
            node.focusInside = focusChain?.has(p.element) ?? false
            node.unsupported = unsupported !== null
            node.skip =
                p.keyChanged ||
                p.hold !== null ||
                underHold ||
                (hasDependency &&
                    p.dependency !== null &&
                    Object.is(p.dependency.value, options.layoutDependency))
            // a changed reduced-motion mode re-plans a running track
            node.optionsChanged = p.changed || (moving && d!.mode !== reduced)
            node.following =
                d?.kind === 'follow' && d.lead ? (index.get(d.lead) ?? -1) : -1
            node.measured = !unmeasured[i]
            node.lateRegistered = lateRegisteredNow[i]!
            node.scrollActive = scrollActive[i]!
            return node
        })
    }
}
