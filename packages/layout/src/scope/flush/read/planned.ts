import {
    type Box,
    compose,
    IDENTITY_MAP,
    invert,
    type Map2,
    mapBox,
} from '../../../geometry'
import {
    frameJump,
    type KeepAncestor,
    type KeepPath,
    keepPath,
    translationExact,
} from '../../../measure'
import { trackOrigin, trackSize } from '../../../solve'
import { IDENTITY_MATRIX, IDENTITY_POSE } from '../../constants'
import type {
    Authored,
    Drive,
    EngineState,
    FrameNode,
    Matrix,
    Participant,
} from '../../model'
import { innerOf, innerPose, runs, sameMatrix } from '../../track_math'
import type { FlushEntry, FlushReadState } from '../pass'

/** The inner map of a node presented at `css`, about the origin applied there. */
function innerAt(
    au: Authored,
    m: Matrix,
    { css, origin }: NonNullable<FlushEntry['scratch']['presented'][number]>
): Map2 {
    return innerOf(au, m, css.x + origin[0], css.y + origin[1])
}

/**
 * Every running track's A and `L_k`, and its parent's, under the
 * presence matrices frozen with the track (§3.2): the keep test
 * compares them there (§5.7), so a presence layer changed since is
 * not a move. Parents first.
 */
export function plannedBoxes(
    entry: Pick<FlushEntry, 'scratch' | 'topology'>,
    frozen: ReadonlyMap<Participant, FrameNode>,
    presented: FlushEntry['scratch']['presented']
): ({
    own: Box
    parent: Box | null
    presented: Box | null
    parentPresented: Box | null
} | null)[] {
    const { list, parents } = entry.topology
    const { geometry } = entry.scratch
    /** `i`'s participant ancestors, root first. */
    const chainOf = (i: number): number[] => {
        const chain: number[] = []
        for (let k = parents[i]!; k >= 0; k = parents[k]!) chain.unshift(k)
        return chain
    }
    const rests: (Map2 | null)[] = []
    const matrices: (Matrix | null)[] = []
    /** The rest map of `i`'s ancestors under the matrices of its own flush. */
    const epochRest = (
        i: number,
        ancestry: ReadonlyMap<Participant, Matrix>,
        fallback: Map2
    ): Map2 => {
        const chain = chainOf(i)
        const differs = chain.some((k) => {
            const m = ancestry.get(list[k]!) ?? IDENTITY_MATRIX
            return matrices[k] && !sameMatrix(m, matrices[k]!)
        })
        if (!differs) return fallback
        let rest = IDENTITY_MAP
        for (const k of chain) {
            const ga = geometry[k]
            const m = ancestry.get(list[k]!) ?? IDENTITY_MATRIX
            if (!ga) return fallback
            const au = list[k]!.drive?.authored ?? ga.authored
            rest = compose(rest, innerOf(au, m, ga.ox, ga.oy))
        }
        return rest
    }
    /**
     * The rest map of `i`'s ancestors' `L_k` under the matrices of
     * its own flush, each about its `L_k`'s origin; null when one has
     * no `L_k`.
     */
    const presentedRest = (
        i: number,
        ancestry: ReadonlyMap<Participant, Matrix>
    ): Map2 | null => {
        let rest = IDENTITY_MAP
        for (const k of chainOf(i)) {
            const ga = geometry[k]
            const lk = presented[k]
            if (!ga || !lk) return null
            const m = ancestry.get(list[k]!) ?? IDENTITY_MATRIX
            rest = compose(
                rest,
                innerAt(list[k]!.drive?.authored ?? ga.authored, m, lk)
            )
        }
        return rest
    }
    return list.map((p, i) => {
        const g = geometry[i]
        const parent = parents[i]!
        const parentRest =
            parent >= 0
                ? (rests[parent] ?? geometry[parent]?.rest ?? IDENTITY_MAP)
                : IDENTITY_MAP
        if (!g) {
            rests.push(null)
            matrices.push(null)
            return null
        }
        const was = frozen.get(p)
        const m = (was?.geometry ?? g).matrix
        const au = p.drive?.authored ?? g.authored
        const inner = innerOf(au, m, g.ox, g.oy)
        rests.push(compose(parentRest, inner))
        matrices.push(m)
        if (!was) return null
        const css = mapBox(invert(g.inner), g.box)
        const base = epochRest(i, was.ancestry, parentRest)
        const gp = parent >= 0 ? geometry[parent] : null
        // L_k through the same matrices, each about L_k's own origin
        const lk = presented[i]
        const lkBase = lk ? presentedRest(i, was.ancestry) : null
        const lkParent = parent >= 0 ? presented[parent] : null
        return {
            own: mapBox(base, mapBox(inner, css)),
            // the parent's CSS box through the same ancestors
            parent: gp ? mapBox(base, mapBox(invert(gp.inner), gp.box)) : null,
            presented:
                lk && lkBase
                    ? mapBox(lkBase, mapBox(innerAt(au, m, lk), lk.css))
                    : null,
            parentPresented:
                lkParent && lkBase ? mapBox(lkBase, lkParent.css) : null,
        }
    })
}

/**
 * Per running track, its re-expression (§5.7): `δ = A_new − A_old` of
 * its origin channels (both rest boxes, each in its own flush's view
 * space), whether translating by it is exact (path 2's condition),
 * and the path, decided by the measured jump `J = D − B`: `D` this
 * flush's rect, read before any write under the pose last written,
 * `B` the fresh capture's. Without a B there is no J and no path
 * (§4.4 decides). A track whose ancestors changed since it was
 * planned retargets. `astray` marks one whose B is not its own track's
 * box carried to this flush's A: an ancestor re-planned here could not
 * leave it on that track (H18-B).
 */
export function reexpress(
    entry: Pick<FlushEntry, 'scratch' | 'topology' | 'fresh'>,
    planned: ReturnType<typeof plannedBoxes>,
    engine: EngineState,
    frozen: ReadonlyMap<Participant, FrameNode>,
    frame: { readonly nodes: readonly FrameNode[] },
    skipsKeeps: boolean,
    threshold: number
): FlushReadState['reexpress'] {
    return frame.nodes.length > 0 && !skipsKeeps
        ? reexpressed(
              entry,
              planned,
              engine,
              frozen,
              frame,
              skipsKeeps,
              threshold
          )
        : []
}

function reexpressed(
    ...[entry, planned, engine, frozen, frame, , threshold]: Parameters<
        typeof reexpress
    >
): ReturnType<typeof reexpress> {
    const { fresh } = entry
    const { list, parents } = entry.topology
    const { geometry, rects } = entry.scratch
    const { nodes } = frame
    return list.map((p, i) => {
        const d = p.drive
        const was = frozen.get(p)
        const now = planned[i]
        if (!runs(d) || !was || !now) return null
        const { own, parent: parentNow, parentPresented: parentThen } = now
        const track = d!.track!
        const dx = own.x + track.fx * own.w - track.a[0]
        const dy = own.y + track.fy * own.h - track.a[1]
        const ancestors: KeepAncestor[] = []
        /** Its ancestor in the frame its track was planned in. */
        let before = was.parent
        let k = parents[i]!
        for (; k >= 0 && before >= 0; k = parents[k]!) {
            const a = list[k]!
            const ga = geometry[k]
            const fa = frozen.get(a)
            if (a !== nodes[before]!.p || !ga || !fa) break
            before = nodes[before]!.parent
            ancestors.push({
                pose: engine.poses.get(a) ?? IDENTITY_POSE,
                innerNow: innerPose(ga.authored, ga.matrix),
                innerPlanned: innerPose(
                    fa.geometry.authored,
                    was.ancestry.get(a) ?? IDENTITY_MATRIX
                ),
            })
        }
        /** Its ancestors are the ones it was planned under. */
        const same = k < 0 && before < 0
        const exact = same && translationExact(ancestors)
        const captured = fresh?.rects.get(p)
        let path: KeepPath | null = null
        if (captured) {
            const raw = rects[i]!
            const parent = parents[i]!
            const parentCaptured =
                parent >= 0 ? fresh!.rects.get(list[parent]!) : undefined
            path = same
                ? keepPath({
                      jump: {
                          x: raw.x - captured.x,
                          y: raw.y - captured.y,
                          w: raw.w - captured.w,
                          h: raw.h - captured.h,
                      },
                      threshold,
                      ancestors,
                      // the parent's drawn frame at capture and now, from the
                      // rects already read (no read): its rest box onto its rect
                      inFrame:
                          parentCaptured && parentNow && parentThen
                              ? frameJump({
                                    raw,
                                    captured,
                                    parentRaw: rects[parent]!,
                                    parentCaptured,
                                    parentNow,
                                    parentThen,
                                })
                              : null,
                  })
                : 'retarget'
        }
        return captured && strays(d!, geometry[i]!.a, captured, threshold)
            ? { dx, dy, exact, path, astray: true }
            : { dx, dy, exact, path }
    })
}

/** Whether `b` is off `d`'s own track, carried to land at `a`. An anchored one rides its parent. */
function strays(
    { track, elapsed }: Drive,
    a: Box,
    b: Box,
    threshold: number
): boolean {
    if (!track || track.anchor) return false
    const { fx, fy } = track
    const origin = trackOrigin(track, elapsed)
    const size = trackSize(track, elapsed)
    const x = origin.x + a.x + fx * a.w - track.a[0]
    const y = origin.y + a.y + fy * a.h - track.a[1]
    return (
        Math.max(
            Math.abs(x - (b.x + fx * b.w)),
            Math.abs(y - (b.y + fy * b.h)),
            Math.abs(size.w - b.w),
            Math.abs(size.h - b.h)
        ) >= threshold
    )
}
