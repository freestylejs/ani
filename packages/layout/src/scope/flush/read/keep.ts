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

export function keepShortcut(
    entry: Pick<FlushEntry, 'fresh' | 'topology' | 'scratch'>,
    stale: boolean,
    unowned: readonly (string | null)[],
    frame: { readonly nodes: readonly FrameNode[] },
    history: { readonly hasRetained: boolean },
    roots: { readonly sharedCount: number },
    config: { readonly threshold: number }
): boolean {
    const { index } = entry.topology
    const { unmeasured, rects } = entry.scratch
    /**
     * A measured jump of at least `threshold` on every running track
     * proves the keep test fails: with no presence layer and no anchor, the
     * new A cannot equal the presented layout box. In that case the
     * presentation maps, `L_k` recovery and keep-path machinery are not
     * needed; every track retargets from its measured B. This is exact for
     * the same reason `keepPath` says 'retarget' for the measured jump.
     */
    let skipsKeeps = false
    if (entry.fresh && frame.nodes.length > 0 && !stale) {
        // Scroll and retained-lead runs use the presented/scroll paths;
        // a shared id can hand a track over. None is a plain top-level
        // retarget, so the measured-jump shortcut stays off.
        skipsKeeps =
            entry.fresh.scrolling.size === 0 &&
            !history.hasRetained &&
            roots.sharedCount === 0
        if (skipsKeeps) {
            for (const node of frame.nodes) {
                const p = node.p
                const i = index.get(p)
                const d = p.drive
                const b =
                    i === undefined ? null : (entry.fresh.rects.get(p) ?? null)
                if (
                    i === undefined ||
                    b === null ||
                    unmeasured[i] ||
                    unowned[i] !== null ||
                    p.keyChanged ||
                    node.ancestry.size !== 0 ||
                    p.hold !== null ||
                    p.ride !== null ||
                    d === null ||
                    d.kind !== 'track' ||
                    d.timeline !== null ||
                    d.fade !== null ||
                    d.radiusBlend !== null ||
                    d.lead !== null ||
                    d.track === null ||
                    d.track.anchor !== null
                ) {
                    skipsKeeps = false
                    break
                }
                const r = rects[i]!
                // A size change moves the transform origin relative to the
                // layout box; keep the full path rather than assuming the
                // jump is an exact translation.
                if (
                    Math.abs(r.w - b.w) >= config.threshold ||
                    Math.abs(r.h - b.h) >= config.threshold
                ) {
                    skipsKeeps = false
                    break
                }
                // A nested node may skip only when its participant parent
                // is itself a plain running track. An undriven or held
                // parent keeps the full path.
                if (node.parent >= 0) {
                    const parent = frame.nodes[node.parent]!
                    const pd = parent.p.drive
                    if (
                        parent.ancestry.size !== 0 ||
                        parent.p.hold !== null ||
                        parent.p.ride !== null ||
                        pd === null ||
                        pd.kind !== 'track' ||
                        pd.timeline !== null ||
                        pd.fade !== null ||
                        pd.radiusBlend !== null ||
                        pd.lead !== null ||
                        pd.track === null ||
                        pd.track.anchor !== null
                    ) {
                        skipsKeeps = false
                        break
                    }
                }
                if (
                    Math.abs(r.x - b.x) < config.threshold &&
                    Math.abs(r.y - b.y) < config.threshold
                ) {
                    skipsKeeps = false
                    break
                }
            }
        }
    }
    return skipsKeeps
}

export function recoverPresented(
    entry: Pick<FlushEntry, 'fresh' | 'topology' | 'scratch'>,
    frame: { readonly nodes: readonly FrameNode[] },
    skipsKeeps: boolean,
    engine: EngineState,
    frozen: ReadonlyMap<Participant, FrameNode>,
    velocity: Map<Participant, BoxVelocity>
): FlushEntry['scratch']['presented'] {
    const { list, parents } = entry.topology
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
    if (entry.fresh && frame.nodes.length > 0 && !skipsKeeps) {
        const nodes: PresentedNode[] = []
        const of: number[] = []
        const slot = new Map<number, number>()
        /** Each node's total scale at capture, top-down (origin-free). */
        const scales: { x: number; y: number }[] = []
        list.forEach((p, i) => {
            const g = geometry[i]
            const rect = entry.fresh!.rects.get(p)
            const parent = parents[i]!
            if (!g || !rect || (parent >= 0 && !slot.has(parent))) return
            const css = mapBox(invert(g.inner), g.box)
            const pose = engine.poses.get(p) ?? IDENTITY_POSE
            const inner = innerPose(g.authored, g.matrix)
            const above = parent >= 0 ? scales[slot.get(parent)!]! : null
            const kx = (above ? above.x : 1) * pose.sx * inner.sx
            const ky = (above ? above.y : 1) * pose.sy * inner.sy
            // the pose last written was applied about the origin of the
            // box presented at capture (§4.2): its fractions (a driven
            // node's as its pose was planned) of that box, not A's offset
            const f = frozen.get(p)?.geometry ?? g
            const w = rect.w / kx
            const h = rect.h / ky
            const origin: readonly [number, number] = [
                Number.isFinite(w) ? f.fx * w : g.ox - css.x,
                Number.isFinite(h) ? f.fy * h : g.oy - css.y,
            ]
            slot.set(i, nodes.length)
            of.push(i)
            scales.push({ x: kx, y: ky })
            nodes.push({
                parent: parent >= 0 ? slot.get(parent)! : -1,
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
            const parentRest =
                node.parent >= 0 ? rests[node.parent]! : IDENTITY_MAP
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
            rests.push(
                compose(parentRest, aboutOrigin(q, css.x + ox, css.y + oy))
            )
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
    }
    return presented
}
