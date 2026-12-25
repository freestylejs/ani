import {
    type Box,
    carry,
    composeMoving,
    invert,
    invertMoving,
    type MovingMap,
    mapBox,
    movingOnto,
    type Pose,
    STILL_IDENTITY,
    still,
} from '../../geometry'
import { ownsRadius } from '../../motion'
import {
    type BoxVelocity,
    drawnBoxes,
    drawnRates,
    drawnVelocities,
    type Fade,
    type Layer,
    movingParents,
    type SolveNode,
    solve,
    trackOrigin,
    ZERO_VELOCITY,
} from '../../solve'
import { IDENTITY_MATRIX } from '../constants'
import type { ScopeConfig } from '../ledger/config'
import type {
    DriveHold,
    EngineState,
    FrameNode,
    Geometry,
    Matrix,
    Mutable,
    Participant,
} from '../model'
import {
    epochLayers,
    fadeLatched,
    innerOf,
    isLiveHold,
    ownLive,
    runs,
    sameMatrix,
    timelinePose,
    writtenPose,
} from '../track_math'
import type { NativeAnimations } from './native_animations'

type NativeTime = Pick<NativeAnimations, 'syncElapsed'>
type FrameConfig = Pick<ScopeConfig, 'waapi'>

/**
 * A held node's exact drawn box and velocity (§5.10): its origin channels
 * are the held point while held and its release origin path afterwards;
 * its size channels are the size continuation. The measured screen shift
 * is removed, so the box lives in the frame's pre-camera view space.
 */
function heldOverride(
    hold: DriveHold,
    p: Participant
): { readonly box: Box; readonly velocity: BoxVelocity } | null {
    const g = p.geometry
    if (!g) return null
    const fx = g.fx
    const fy = g.fy
    let x: number
    let y: number
    let vx = 0
    let vy = 0
    if (hold.state === 'held') {
        x = hold.hx - hold.shiftX
        y = hold.hy - hold.shiftY
        vx = 0
        vy = 0
    } else if (
        (hold.state === 'released' || hold.state === 'cancelled') &&
        hold.releaseTrack
    ) {
        const origin = trackOrigin(hold.releaseTrack, hold.releaseElapsed)
        x = origin.x
        y = origin.y
        vx = origin.vx
        vy = origin.vy
    } else {
        return null
    }
    const override = (hold.override ??= {
        box: { x: 0, y: 0, w: 0, h: 0 },
        velocity: { x: 0, y: 0, w: 0, h: 0 },
    })
    override.box.x = x - fx * hold.size.w
    override.box.y = y - fy * hold.size.h
    override.box.w = hold.size.w
    override.box.h = hold.size.h
    override.velocity.x = vx - fx * hold.size.vw
    override.velocity.y = vy - fy * hold.size.vh
    override.velocity.w = hold.size.vw
    override.velocity.h = hold.size.vh
    return override
}

/** Owns the current frame array, solve epochs, clock tick, holds and key-restore marks. */
export class FrameList {
    #frame: FrameNode[] = []
    /** Advances with every clock update: the instant ghost poses are solved for. */
    #tick = 0
    #epochs: {
        at: readonly FrameNode[]
        layers: (Layer[] | null)[]
    } | null = null
    /**
     * H18-G: participants with a live or just-invalidated hold. The held read
     * and the invalidation event run over this set, not the whole registry,
     * so a held frame's fixed work does not scale with the participant count.
     */
    readonly #holds = new Set<Participant>()
    /**
     * Participants whose `layoutKey` restore (§4.7) changed what is presented
     * since the last clock frame: a write outside a frame that no analytic
     * drawn box of the last solve knows (5.A R6). Cleared by the next frame.
     */
    readonly #keyRestored = new Set<Participant>()
    readonly #native: NativeTime
    readonly #config: FrameConfig

    constructor(native: NativeTime, config: FrameConfig) {
        this.#native = native
        this.#config = config
    }

    get nodes(): readonly FrameNode[] {
        return this.#frame
    }

    replace(next: FrameNode[]): void {
        this.#frame = next
    }

    clear(): void {
        this.#frame = []
    }

    advanceTick(): void {
        this.#tick += 1
    }

    hold(p: Participant): void {
        this.#holds.add(p)
    }

    release(p: Participant): void {
        this.#holds.delete(p)
    }

    releaseAll(): void {
        this.#holds.clear()
    }

    get holding(): ReadonlySet<Participant> {
        return this.#holds
    }

    markKeyRestored(p: Participant): void {
        this.#keyRestored.add(p)
    }

    unmarkKeyRestored(p: Participant): boolean {
        return this.#keyRestored.delete(p)
    }

    isKeyRestored(chain: readonly Participant[]): boolean {
        return chain.some((q) => this.#keyRestored.has(q))
    }

    clearKeyRestored(): void {
        this.#keyRestored.clear()
    }

    clearEpochs(): void {
        this.#epochs = null
    }

    /** `epochLayers` of a frame, computed once per frame array. */
    #layersOf(at: readonly FrameNode[]): (Layer[] | null)[] {
        if (this.#epochs?.at !== at)
            this.#epochs = { at, layers: epochLayers(at) }
        return this.#epochs.layers
    }

    /**
     * Each frame node's solve input. Its records are the nodes' own and are
     * rewritten in place; given `into`, the array is too (written by index),
     * so a steady frame allocates neither.
     */
    solveNodes(at: readonly FrameNode[], into?: SolveNode[]): SolveNode[] {
        let simple = true
        for (let i = 0; i < at.length && simple; i++) {
            const p = at[i]!.p
            simple =
                p.hold === null &&
                p.ride === null &&
                !(p.drive?.kind === 'follow' && p.drive.lead)
        }
        const index = simple ? null : new Map<Participant, number>()
        if (index) at.forEach((node, i) => index.set(node.p, i))
        const layers = this.#layersOf(at)
        const out: SolveNode[] = into ?? new Array(at.length)
        if (out.length !== at.length) out.length = at.length
        for (let i = 0; i < at.length; i++) {
            const node = at[i]!
            const d = node.p.drive
            const g = node.geometry
            const live = d !== null && d.kind !== 'held'
            const hold = node.p.hold
            const held = isLiveHold(hold)
            const ride = node.p.ride
            const fade: Fade | null =
                live && d.fade
                    ? {
                          role: d.fade.role,
                          from: d.fade.from,
                          elapsed: Math.max(0, d.fade.elapsed),
                          law: d.fade.law,
                      }
                    : null
            const s = (node.solveNode ??= {} as SolveNode) as Mutable<SolveNode>
            s.parent = node.parent
            s.a = g.a
            s.box = g.box
            s.ox = g.ox
            s.oy = g.oy
            s.fx = g.fx
            s.fy = g.fy
            s.inner = g.inner
            s.track = live && d.kind === 'track' && !d.timeline ? d.track : null
            s.elapsed = d?.elapsed ?? 0
            s.posed =
                live && d.kind === 'track' && d.timeline
                    ? timelinePose(d.timeline, this.#tick, g.ox, g.oy)
                    : null
            s.follow =
                live && d.kind === 'follow' && d.lead
                    ? (index?.get(d.lead) ?? -1)
                    : -1
            s.fade = fade
            s.radius = live && ownsRadius(node.p.options) ? g.radius : null
            if (!live || !ownsRadius(node.p.options) || !d.radiusBlend) {
                s.radiusBlend = null
            } else {
                const leadDrive = d.kind === 'follow' ? d.lead?.drive : d
                const track = leadDrive?.track
                s.radiusBlend = track
                    ? {
                          ...d.radiusBlend,
                          track,
                          elapsed: leadDrive.elapsed,
                      }
                    : null
            }
            s.layers = layers[i] ?? null
            s.override = held ? heldOverride(hold, node.p) : (d?.frozen ?? null)
            s.ride = isLiveHold(ride) ? (index?.get(ride.owner) ?? -1) : -1
            out[i] = s
        }
        return out
    }

    /**
     * The engine's own state now: the pose it last wrote to each frame node
     * and the analytic velocity of each drawn box, both at the instant its
     * last writes describe (§4.1). No DOM read.
     */
    engineState(): EngineState {
        const poses = new Map<Participant, Pose>()
        const rates = new Map<Participant, BoxVelocity>()
        const moving = new Set<Participant>()
        if (this.#frame.length === 0)
            return {
                poses,
                rates,
                poseRates: new Map(),
                moving,
            }
        if (this.#config.waapi) this.#native.syncElapsed()
        const frameAt = this.#frame
        const nodes = this.solveNodes(frameAt)
        const velocities = drawnVelocities(nodes)
        // a WAAPI track writes no declaration: its pose is its animation's value
        const solved = this.#config.waapi ? solve(nodes) : null
        frameAt.forEach((node, i) => {
            const d = node.p.drive
            poses.set(node.p, solved ? solved[i]!.pose : writtenPose(d))
            rates.set(node.p, velocities[i]!)
            if (
                runs(d) &&
                (d!.timeline !== null || d!.elapsed >= d!.track!.delay)
            ) {
                moving.add(node.p)
            }
        })
        let poseRates: Map<Participant, Pose> | null = null
        return {
            poses,
            rates,
            moving,
            get poseRates() {
                if (poseRates) return poseRates
                const { poses: poseRate } = drawnRates(nodes)
                const computed = new Map<Participant, Pose>()
                frameAt.forEach((node, i) => computed.set(node.p, poseRate[i]!))
                poseRates = computed
                return computed
            },
        }
    }

    /**
     * `v` of a driven node is its analytic velocity at `t_k` as the user sees
     * it: through the presence layers as they are at this flush, not as they
     * were frozen with its track (§5.7). B is measured through those layers;
     * the rate is carried to them here. Each pose is recovered with its rate
     * from the analytic drawn box and its velocity, then composed through the
     * current layers (maps with time derivatives compose exactly by the
     * product rule), so a parent's motion stays a translation of the child
     * whatever the child's own scale became.
     */
    carryRates(
        index: ReadonlyMap<Participant, number>,
        geometry: readonly (Geometry | null)[],
        velocity: Map<Participant, BoxVelocity>
    ): void {
        if (this.#frame.length === 0) return
        const current = new Map<Participant, Matrix>()
        for (const node of this.#frame) {
            const i = index.get(node.p)
            const m = i === undefined ? null : geometry[i]?.matrix
            if (m) current.set(node.p, m)
        }
        // a layer changed since a node's flush: its own or an ancestor's
        const moved = (p: Participant, m: Matrix) => {
            const now = current.get(p)
            return now !== undefined && !sameMatrix(now, m)
        }
        const changed = this.#frame.some((node) => {
            if (moved(node.p, node.geometry.matrix)) return true
            // an absent entry means identity (§3.1): compare every ancestor's
            // current matrix with the one the track was planned with
            for (let k = node.parent; k >= 0; k = this.#frame[k]!.parent) {
                const a = this.#frame[k]!.p
                const now = current.get(a)
                const was = node.ancestry.get(a) ?? IDENTITY_MATRIX
                if (now !== undefined && !sameMatrix(now, was)) return true
            }
            return false
        })
        if (!changed) return
        // each node's full map as solved, with its rate (taken before any is carried)
        const drawn = drawnBoxes(this.solveNodes(this.#frame))
        const ontos = this.#frame.map((node, k) => {
            const g = node.geometry
            return movingOnto(
                mapBox(invert(g.inner), g.box),
                drawn[k]!,
                velocity.get(node.p) ?? ZERO_VELOCITY
            )
        })
        /** The parent map a node was solved with: its ancestors at its flush's layers. */
        const parentWas = movingParents(
            this.#layersOf(this.#frame).map((layers, k) => ({
                parent: this.#frame[k]!.parent,
                layers,
            })),
            (k) =>
                ontos[k] ??
                composeMoving(
                    parentWas(k),
                    still(this.#frame[k]!.geometry.inner)
                )
        )
        const after: MovingMap[] = []
        this.#frame.forEach((node, k) => {
            const g = node.geometry
            const m = current.get(node.p) ?? g.matrix
            const au = node.p.drive?.authored ?? g.authored
            const inner = innerOf(au, m, g.ox, g.oy)
            const parentNow =
                node.parent >= 0 ? after[node.parent]! : STILL_IDENTITY
            const onto = ontos[k]
            if (!onto) {
                after.push(composeMoving(parentNow, still(inner)))
                return
            }
            // `onto` is the full map parent ∘ pose ∘ inner: the pose, with its rate
            const pose = composeMoving(
                invertMoving(parentWas(k)),
                composeMoving(onto, still(invert(g.inner)))
            )
            const next = composeMoving(
                composeMoving(parentNow, pose),
                still(inner)
            )
            after.push(next)
            if (!node.p.drive) return
            const seen = carry(
                next,
                mapBox(invert(g.inner), g.box),
                ZERO_VELOCITY
            )
            velocity.set(node.p, seen.velocity)
        })
    }

    get tracks(): number {
        let tracks = 0
        for (const node of this.#frame) {
            const d = node.p.drive
            if (runs(d)) tracks += 1
        }
        return tracks
    }

    /** An ancestor of `p` in the frame keeps animating (§4.5). */
    ancestorAnimates(p: Participant): boolean {
        const i = this.#frame.findIndex((node) => node.p === p)
        if (i < 0) return false
        for (
            let k = this.#frame[i]!.parent;
            k >= 0;
            k = this.#frame[k]!.parent
        ) {
            const q = this.#frame[k]!.p
            if (ownLive(q) || fadeLatched(q)) return true
        }
        return false
    }

    /**
     * Drops the frame nodes nothing draws any more. The frame is every driven
     * node and its participant ancestors (the flush builds it so): a node
     * stays while it has a drive, a frame descendant that has one, or a
     * driven follower drawn at it (§5.8: a follower reads its lead's frame
     * node, settled or not). Every survivor's parent index is re-linked to
     * its parent's new position. A plain filter would shift the indices
     * under a drive-less ancestor and leave a node naming another node, or
     * itself, as its parent.
     */
    prune(): void {
        const frame = this.#frame
        const keep = frame.map((node) => node.p.drive !== null)
        let leads: Set<Participant> | null = null
        for (const node of frame) {
            const d = node.p.drive
            if (d?.kind === 'follow' && d.lead)
                (leads ??= new Set()).add(d.lead)
        }
        if (leads !== null) {
            for (let i = 0; i < frame.length; i++)
                if (leads.has(frame[i]!.p)) keep[i] = true
        }
        // parents precede their children, so a kept node's chain is marked
        // before any ancestor on it is visited
        for (let i = 0; i < frame.length; i++) {
            if (!keep[i]) continue
            for (
                let k = frame[i]!.parent;
                k >= 0 && !keep[k];
                k = frame[k]!.parent
            )
                keep[k] = true
        }
        if (keep.every(Boolean)) return
        const position: number[] = []
        const next: FrameNode[] = []
        frame.forEach((node, i) => {
            position[i] = keep[i] ? next.length : -1
            if (keep[i]) next.push(node)
        })
        for (const node of next)
            node.parent = node.parent >= 0 ? position[node.parent]! : -1
        this.#frame = next
    }

    rebuild(): void {
        const kept = this.#frame.filter((node) => !node.p.removed)
        const position = new Map<Participant, number>()
        this.#frame = kept.map((node, i) => {
            position.set(node.p, i)
            let parent = node.p.parent
            while (parent && (parent.removed || !position.has(parent)))
                parent = parent.parent
            return {
                p: node.p,
                parent: parent ? position.get(parent)! : -1,
                geometry: node.geometry,
                ancestry: node.ancestry,
                solveNode: node.solveNode,
                solved: node.solved,
            }
        })
        // a stopped node and its settled subtree leave the frame with their
        // stale geometry: a later take or hold reads the node afresh
        this.prune()
    }

    /** The layer memo of a frame array that is no longer the frame is dead. */
    dropStaleLayers(): void {
        if (this.#epochs !== null && this.#epochs.at !== this.#frame)
            this.#epochs = null
    }
}
