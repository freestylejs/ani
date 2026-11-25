import type { PlanNode } from '../../../plan'
import { NO_ANCESTRY } from '../../constants'
import { alignNestedFades } from '../../execution/held_reads'
import type { FrameNode, Matrix, Participant } from '../../model'
import { keptGeometry } from '../../track_math'
import type { FlushDecision, FlushEntry, FlushReadState } from '../pass'

export function rebuildFrame(
    entry: {
        readonly topology: Pick<
            FlushEntry['topology'],
            'list' | 'parents' | 'index'
        >
        readonly scratch: Pick<FlushEntry['scratch'], 'geometry'>
    },
    read: Pick<FlushReadState, 'frozen'> & {
        readonly nodes: readonly (Pick<PlanNode, 'planned'> | null)[]
    },
    decision: Pick<FlushDecision, 'actions'>,
    visualKeeps: ReadonlySet<number>,
    frame: { replace(next: FrameNode[]): void }
): void {
    const { list, parents, index } = entry.topology
    const { geometry } = entry.scratch
    alignNestedFades(list, parents, index, decision.actions)

    // the frame: every driven node and its participant ancestors; a
    // follower's lead stays in the frame even after it settles, so the
    // follower keeps drawing at the lead's final A (§5.8)
    const inFrame: boolean[] = list.map((p) => p.drive !== null)
    for (const p of list) {
        const d = p.drive
        if (d?.kind !== 'follow' || !d.lead) continue
        const lead = index.get(d.lead)
        if (lead !== undefined) inFrame[lead] = true
    }
    for (let i = list.length - 1; i >= 0; i--) {
        if (inFrame[i] && parents[i]! >= 0) inFrame[parents[i]!] = true
    }
    const next: FrameNode[] = []
    list.forEach((p, i) => {
        if (!inFrame[i]) return
        p.frameIndex = next.length
        const parent = parents[i]!
        // a kept track (or a continuing follower) keeps the presence
        // matrices it was planned with, its own and its ancestors': a
        // presence transform changed since stays a visual layer over it
        // (§3.1); its CSS box is the current one. A new track starts in
        // this flush's space.
        const action = decision.actions[i]!
        // a kept pose timeline, and a rebased top-level track, are in
        // this flush's geometry like every node (§5.7 path 1)
        const refreshed =
            action.kind === 'keep' &&
            (p.drive?.timeline != null || parent < 0 || visualKeeps.has(i))
        const continues =
            (action.kind === 'keep' && !refreshed) ||
            (action.kind === 'follow' && !action.start)
        const kept = continues ? read.frozen.get(p) : undefined
        let ancestry = kept?.ancestry
        if (!ancestry) {
            let now: Map<Participant, Matrix> | null = null
            for (let k = parent; k >= 0; k = parents[k]!) {
                const m = geometry[k]!.matrix
                // identity is the default an absent entry means; storing it
                // would allocate a map per node for no information
                if (m.a === 1 && m.d === 1 && m.e === 0 && m.f === 0) {
                    continue
                }
                ;(now ??= new Map()).set(list[k]!, m)
            }
            ancestry = now ?? NO_ANCESTRY
        }
        const frameGeometry = kept
            ? keptGeometry(
                  kept.geometry,
                  geometry[i]!,
                  read.nodes[i]?.planned ?? kept.geometry.a
              )
            : geometry[i]!
        const reused = p.frameNode
        if (reused) {
            reused.parent = parent >= 0 ? list[parent]!.frameIndex : -1
            reused.geometry = frameGeometry
            reused.ancestry = ancestry
            next.push(reused)
        } else {
            const node: FrameNode = {
                p,
                parent: parent >= 0 ? list[parent]!.frameIndex : -1,
                geometry: frameGeometry,
                ancestry,
                solveNode: null,
                solved: null,
            }
            p.frameNode = node
            next.push(node)
        }
    })
    frame.replace(next)
}
