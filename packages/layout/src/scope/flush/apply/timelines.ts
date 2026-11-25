import type { SolveNode } from '../../../solve'
import type { FrameNode, Ghost, Participant, Timeline } from '../../model'
import { runs } from '../../track_math'
import type { FlushDecision, FlushEntry, FlushReadState } from '../pass'

export function sampleTimelines(
    entry: Pick<FlushEntry, 'drawnFrame' | 'drawnState'> & {
        readonly topology: Pick<FlushEntry['topology'], 'list' | 'parents'>
        readonly scratch: Pick<FlushEntry['scratch'], 'unmeasured'>
    },
    read: Pick<FlushReadState, 'reexpress'>,
    decision: Pick<FlushDecision, 'actions'>,
    frame: { solveNodes(at: readonly FrameNode[]): SolveNode[] }
): Map<number, Timeline> {
    const { list, parents } = entry.topology
    const { unmeasured } = entry.scratch
    // H18-B's ghost is needed only when a nested kept track actually reads
    // a pose timeline; solving the whole frame eagerly costs every flush.
    let drawnNodes: SolveNode[] | null = null
    /**
     * Kept tracks under a participant ancestor that keep their pose
     * timeline (§5.7 path 1; §4.4, whose pose stays relative to its
     * layout box): their poses are read from one ghost of the frame as
     * drawn at t_k, holding only the nodes those poses depend on.
     */
    const timelines = new Map<number, Timeline>()
    if (decision.actions.some((action) => action.kind === 'keep')) {
        const drawnIndex = new Map<Participant, number>()
        entry.drawnFrame.forEach((node, j) => drawnIndex.set(node.p, j))
        const wanted: [number, number][] = []
        decision.actions.forEach((action, i) => {
            const d = list[i]!.drive
            if (
                action.kind !== 'keep' ||
                parents[i]! < 0 ||
                !d ||
                d.timeline ||
                !runs(d) ||
                (read.reexpress[i]?.path === 'translate' && !unmeasured[i])
            ) {
                return
            }
            const j = drawnIndex.get(list[i]!)
            if (j !== undefined) wanted.push([i, j])
        })
        if (wanted.length > 0) {
            const ghostNodes = (drawnNodes ??= frame.solveNodes(
                entry.drawnFrame
            ))
            const closure = (j: number, into: Set<number>): void => {
                for (let k = j; k >= 0 && !into.has(k); ) {
                    into.add(k)
                    const lead = ghostNodes[k]!.follow
                    if (lead >= 0) closure(lead, into)
                    k = ghostNodes[k]!.parent
                }
            }
            const all = new Set<number>()
            for (const [, j] of wanted) closure(j, all)
            const order = [...all].sort((a, b) => a - b)
            const slot = new Map<number, number>()
            order.forEach((j, k) => slot.set(j, k))
            const ghost: Ghost = {
                nodes: order.map((j) => {
                    const n = ghostNodes[j]!
                    return {
                        ...n,
                        parent: n.parent >= 0 ? slot.get(n.parent)! : -1,
                        follow: n.follow >= 0 ? slot.get(n.follow)! : -1,
                        layers:
                            n.layers?.map((layer) => ({
                                at: slot.get(layer.at)!,
                                map: layer.map,
                            })) ?? null,
                        fade: null,
                        radius: null,
                        radiusBlend: null,
                        posed: null,
                    }
                }),
                timelines: order.map((j) => entry.drawnState[j]!.timeline),
                elapsed: order.map((j) => ghostNodes[j]!.elapsed),
                origins: order.map((j) => entry.drawnState[j]!.origin),
                solved: null,
            }
            for (const [i, j] of wanted) {
                const deps = new Set<number>()
                closure(j, deps)
                const g = entry.drawnFrame[j]!.geometry
                timelines.set(i, {
                    ghost,
                    at: slot.get(j)!,
                    ox: g.ox,
                    oy: g.oy,
                    deps: [...deps].map((k) => slot.get(k)!),
                    done: false,
                })
            }
        }
    }
    return timelines
}
