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
import { IDENTITY_MATRIX, IDENTITY_POSE } from '../../constants'
import type { EngineState, FrameNode, Matrix, Participant } from '../../model'
import { innerOf, innerPose, runs, sameMatrix } from '../../track_math'
import type { FlushEntry, FlushReadState } from '../pass'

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
    const rests: (Map2 | null)[] = []
    const matrices: (Matrix | null)[] = []
    /** The rest map of `i`'s ancestors under the matrices of its own flush. */
    const epochRest = (
        i: number,
        ancestry: ReadonlyMap<Participant, Matrix>,
        fallback: Map2
    ): Map2 => {
        const chain: number[] = []
        for (let k = parents[i]!; k >= 0; k = parents[k]!) chain.unshift(k)
        const differs = chain.some((k) => {
            const m = ancestry.get(list[k]!) ?? IDENTITY_MATRIX
            return matrices[k] && !sameMatrix(m, matrices[k]!)
        })
        if (!differs) return fallback
        let rest = IDENTITY_MAP
        for (const k of chain) {
            const ga = geometry[k]
            const m = ancestry.get(list[k]!) ?? IDENTITY_MATRIX
            if (!ga || !m) return fallback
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
        const chain: number[] = []
        for (let k = parents[i]!; k >= 0; k = parents[k]!) chain.unshift(k)
        let rest = IDENTITY_MAP
        for (const k of chain) {
            const ga = geometry[k]
            const lk = presented[k]
            const m = ancestry.get(list[k]!) ?? IDENTITY_MATRIX
            if (!ga || !lk || !m) return null
            const au = list[k]!.drive?.authored ?? ga.authored
            rest = compose(
                rest,
                innerOf(au, m, lk.css.x + lk.origin[0], lk.css.y + lk.origin[1])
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
                    ? mapBox(
                          lkBase,
                          mapBox(
                              innerOf(
                                  au,
                                  m,
                                  lk.css.x + lk.origin[0],
                                  lk.css.y + lk.origin[1]
                              ),
                              lk.css
                          )
                      )
                    : null,
            parentPresented:
                lkParent && lkBase ? mapBox(lkBase, lkParent.css) : null,
        }
    })
}

/** A frame node's participant ancestors when its track was planned, nearest first. */
function frameChainOf(
    node: FrameNode,
    frame: { readonly nodes: readonly FrameNode[] }
): Participant[] {
    const chain: Participant[] = []
    for (let k = node.parent; k >= 0; k = frame.nodes[k]!.parent)
        chain.push(frame.nodes[k]!.p)
    return chain
}

/**
 * Per running track, its re-expression (§5.7): `δ = A_new − A_old` of
 * its origin channels (both rest boxes, each in its own flush's view
 * space), whether translating by it is exact (path 2's condition),
 * and the path, decided by the measured jump `J = D − B`: `D` this
 * flush's rect, read before any write under the pose last written,
 * `B` the fresh capture's. Without a B there is no J and no path
 * (§4.4 decides). A track whose ancestors changed since it was
 * planned retargets.
 */
export function reexpress(
    entry: Pick<FlushEntry, 'scratch' | 'topology' | 'fresh'>,
    planned: ReturnType<typeof plannedBoxes>,
    engine: EngineState,
    frozen: ReadonlyMap<Participant, FrameNode>,
    frame: { readonly nodes: readonly FrameNode[] },
    skipsKeeps: boolean
): FlushReadState['reexpress'] {
    const { list, parents } = entry.topology
    const { geometry, rects } = entry.scratch
    return frame.nodes.length === 0 || skipsKeeps
        ? []
        : list.map((p, i) => {
              const d = p.drive
              const was = frozen.get(p)
              const own = planned[i]?.own
              if (!runs(d) || !was || !own) return null
              const track = d!.track!
              const dx = own.x + track.fx * own.w - track.a[0]
              const dy = own.y + track.fy * own.h - track.a[1]
              const before = frameChainOf(was, frame)
              const ancestors: KeepAncestor[] = []
              let same = true
              let n = 0
              for (let k = parents[i]!; k >= 0; k = parents[k]!, n++) {
                  const a = list[k]!
                  const ga = geometry[k]
                  const fa = frozen.get(a)
                  if (a !== before[n] || !ga || !fa) {
                      same = false
                      break
                  }
                  const pose = engine.poses.get(a) ?? IDENTITY_POSE
                  const innerNow = innerPose(ga.authored, ga.matrix)
                  const innerPlanned = innerPose(
                      fa.geometry.authored,
                      was.ancestry.get(a) ?? IDENTITY_MATRIX
                  )
                  ancestors.push({
                      pose: { sx: pose.sx, sy: pose.sy },
                      innerNow: { sx: innerNow.sx, sy: innerNow.sy },
                      innerPlanned: {
                          sx: innerPlanned.sx,
                          sy: innerPlanned.sy,
                      },
                  })
              }
              if (n !== before.length) same = false
              const b = entry.fresh?.rects.get(p)
              const raw = rects[i]!
              // the parent's drawn frame at capture and now, from the
              // rects already read (no read): its rest box onto its rect
              const k = parents[i]!
              const parentCaptured =
                  k >= 0 ? entry.fresh?.rects.get(list[k]!) : undefined
              const inFrame =
                  b &&
                  parentCaptured &&
                  planned[i]?.parent &&
                  planned[i]?.parentPresented
                      ? frameJump({
                            raw,
                            captured: b,
                            parentRaw: rects[k]!,
                            parentCaptured,
                            parentNow: planned[i]!.parent!,
                            parentThen: planned[i]!.parentPresented!,
                        })
                      : null
              const path: KeepPath | null = b
                  ? same
                      ? keepPath({
                            jump: {
                                x: raw.x - b.x,
                                y: raw.y - b.y,
                                w: raw.w - b.w,
                                h: raw.h - b.h,
                            },
                            ancestors,
                            inFrame,
                        })
                      : 'retarget'
                  : null
              const exact = same && translationExact(ancestors)
              return { dx, dy, exact, path }
          })
}
