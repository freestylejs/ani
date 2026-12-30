import {
    aboutOrigin,
    compose,
    IDENTITY_MAP,
    invert,
    type Map2,
    mapBox,
    unmapOwn,
} from '../../../geometry'
import {
    type PresentedNode,
    presentedLayoutBoxes,
    presentedVelocities,
} from '../../../measure'
import type { BoxVelocity } from '../../../solve'
import { IDENTITY_POSE } from '../../constants'
import type { EngineState, FrameNode, Participant } from '../../model'
import { resetNulls } from '../../read/scratch'
import { innerPose } from '../../track_math'
import type { FlushEntry } from '../pass'

/** A running track that alone draws its node: no layer, hold, kept pose, fade, lead or anchor. */
function plainTrack({ p, ancestry }: FrameNode): boolean {
    const d = p.drive
    return (
        ancestry.size === 0 &&
        p.hold === null &&
        p.ride === null &&
        d !== null &&
        d.kind === 'track' &&
        d.timeline === null &&
        d.fade === null &&
        d.radiusBlend === null &&
        d.lead === null &&
        d.track !== null &&
        d.track.anchor === null
    )
}

/**
 * A measured jump of at least `threshold` on every running track
 * proves the keep test fails: with no presence layer and no anchor, the
 * new A cannot equal the presented layout box. In that case the
 * presentation maps, `L_k` recovery and keep-path machinery are not
 * needed; every track retargets from its measured B. This is exact for
 * the same reason `keepPath` says 'retarget' for the measured jump.
 */
export function keepShortcut(
    {
        fresh,
        topology,
        scratch,
    }: Pick<FlushEntry, 'fresh' | 'topology' | 'scratch'>,
    stale: boolean,
    unowned: readonly (string | null)[],
    { nodes }: { readonly nodes: readonly FrameNode[] },
    history: { readonly hasRetained: boolean },
    roots: { readonly sharedCount: number },
    { threshold }: { readonly threshold: number }
): boolean {
    return (
        fresh !== null &&
        nodes.length > 0 &&
        !stale &&
        // Scroll and retained-lead runs use the presented/scroll paths;
        // a shared id can hand a track over. None is a plain top-level
        // retarget, so the measured-jump shortcut stays off.
        fresh.scrolling.size === 0 &&
        !history.hasRetained &&
        roots.sharedCount === 0 &&
        // every node is asked, so a nested one's participant parent is a plain
        // running track too
        nodes.every((node) => {
            const { p } = node
            const i = topology.index.get(p)
            const b = fresh.rects.get(p)
            if (
                i === undefined ||
                !b ||
                scratch.unmeasured[i] ||
                unowned[i] !== null ||
                p.keyChanged ||
                !plainTrack(node)
            )
                return false
            const r = scratch.rects[i]!
            return (
                // A size change moves the transform origin relative to the
                // layout box; keep the full path rather than assuming the
                // jump is an exact translation.
                Math.abs(r.w - b.w) < threshold &&
                Math.abs(r.h - b.h) < threshold &&
                (Math.abs(r.x - b.x) >= threshold ||
                    Math.abs(r.y - b.y) >= threshold)
            )
        })
    )
}

export function recoverPresented(
    entry: Pick<FlushEntry, 'fresh' | 'topology' | 'scratch'>,
    frame: { readonly nodes: readonly FrameNode[] },
    skipsKeeps: boolean,
    engine: EngineState,
    frozen: ReadonlyMap<Participant, FrameNode>,
    velocity: Map<Participant, BoxVelocity>
): FlushEntry['scratch']['presented'] {
    return entry.fresh !== null && frame.nodes.length > 0 && !skipsKeeps
        ? recoverFrom(entry, frame, skipsKeeps, engine, frozen, velocity)
        : resetNulls(entry.scratch.presented, entry.topology.list.length)
}

function recoverFrom(
    ...[entry, frame, skipsKeeps, engine, frozen, velocity]: Parameters<
        typeof recoverPresented
    >
): ReturnType<typeof recoverPresented> {
    const { list, parents } = entry.topology
    const { fresh } = entry
    const { geometry } = entry.scratch
    /**
     * `L_k` per node with a fresh B (§4.2): the capture's rect with the
     * poses the engine had written divided out top-down, through the
     * inner maps of what was presented (a fresh capture shares this
     * flush's presence matrices: no rendering opportunity lies between).
     * Each is kept as its CSS box with its origin offset, so the keep
     * test can draw it through the matrices its track was planned with
     * about its own origin (§5.7), not about A's.
     */
    const presented = resetNulls(entry.scratch.presented, list.length)
    if (!fresh || frame.nodes.length === 0 || skipsKeeps) return presented
    const nodes: PresentedNode[] = []
    const of: number[] = []
    /** Each listed node's position in `nodes`. */
    const slot: (number | undefined)[] = []
    /** Each node's total scale at capture, top-down (origin-free). */
    const scales: { x: number; y: number }[] = []
    list.forEach((p, i) => {
        const g = geometry[i]
        const rect = fresh.rects.get(p)
        const parent = parents[i]! >= 0 ? slot[parents[i]!] : -1
        if (!g || !rect || parent === undefined) return
        const css = mapBox(invert(g.inner), g.box)
        const pose = engine.poses.get(p) ?? IDENTITY_POSE
        const inner = innerPose(g.authored, g.matrix)
        const above = parent >= 0 ? scales[parent]! : null
        const kx = (above ? above.x : 1) * pose.sx * inner.sx
        const ky = (above ? above.y : 1) * pose.sy * inner.sy
        // the pose last written was applied about the origin of the
        // box presented at capture (§4.2): its fractions (a driven
        // node's as its pose was planned) of that box, not A's offset
        const f = frozen.get(p)?.geometry ?? g
        const w = rect.w / kx
        const h = rect.h / ky
        const origin = [
            Number.isFinite(w) ? f.fx * w : g.ox - css.x,
            Number.isFinite(h) ? f.fy * h : g.oy - css.y,
        ] as const
        slot[i] = nodes.length
        of.push(i)
        scales.push({ x: kx, y: ky })
        nodes.push({
            parent,
            rect,
            pose,
            inner,
            origin,
        })
    })
    // L_k = R_parent ∘ Q about L_k's origin: divide the inner maps
    // back out top-down to recover each L_k's CSS box
    const rests: Map2[] = []
    presentedLayoutBoxes(nodes).forEach((box, k) => {
        const node = nodes[k]!
        const parentRest = node.parent >= 0 ? rests[node.parent]! : IDENTITY_MAP
        const [ox, oy] = node.origin
        const q = node.inner
        const css = unmapOwn(mapBox(invert(parentRest), box), {
            kx: q.sx,
            ky: q.sy,
            tx: q.tx,
            ty: q.ty,
            ox,
            oy,
        })
        rests.push(compose(parentRest, aboutOrigin(q, css.x + ox, css.y + oy)))
        presented[of[k]!] = { css, origin: node.origin }
    })
    // v is the presented box's true velocity: the product rule
    // through every presented parent map, applied to the presented
    // CSS box (§4.2 Velocity), not the track's own box alone; each
    // map about the origin applied at capture, as for L_k
    presentedVelocities(
        nodes,
        of.map((i) => engine.poseRates.get(list[i]!) ?? null)
    ).forEach((v, k) => {
        velocity.set(list[of[k]!]!, v)
    })
    return presented
}
