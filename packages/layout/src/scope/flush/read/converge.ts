import type { Box } from '../../../geometry'
import { type IdHistory, type PlanNode, plan } from '../../../plan'
import type { FlushEntry } from '../pass'

interface ConvergeMeasurement {
    readonly unowned: readonly (string | null)[]
    measure(wanted: boolean[]): number[]
    refreshSupport(): boolean
}

interface ConvergeInput {
    nodes(unowned: readonly (string | null)[]): (PlanNode | null)[]
    ids(): ReadonlyMap<string, IdHistory>
}

interface ConvergePorts {
    readonly config: {
        readonly threshold: number
        readonly maxNodes: number
    }
    readonly roots: { readonly sharedCount: number }
}

export function converge(
    entry: Pick<FlushEntry, 'scratch' | 'topology'>,
    measurement: ConvergeMeasurement,
    input: ConvergeInput,
    ports: ConvergePorts,
    viewport: Box,
    retargetOnly: boolean
) {
    const { list } = entry.topology
    const { geometry } = entry.scratch
    // 2. plan; measure what it animates; plan again until nothing new
    let nodes = input.nodes(measurement.unowned)
    let result = plan({
        nodes,
        ids: input.ids(),
        viewport,
        threshold: ports.config.threshold,
        maxNodes: ports.config.maxNodes,
        leadless: ports.roots.sharedCount === 0,
        retargetOnly,
    })
    for (;;) {
        const wanted = entry.scratch.wanted
        wanted.length = list.length
        for (let i = 0; i < list.length; i++)
            wanted[i] = result.actions[i]!.kind !== 'none'
        const added = measurement.measure(wanted)
        let verdicts = false
        if (added.length > 0) {
            verdicts = measurement.refreshSupport()
        }
        // the plan assumed a centred origin and support for every node it
        // had not measured; it is redone only when that assumption failed
        const assumed =
            !verdicts &&
            added.every((i) => {
                const g = geometry[i]!
                return g.unsupported === null && g.fx === 0.5 && g.fy === 0.5
            })
        if (assumed) break
        nodes = input.nodes(measurement.unowned)
        result = plan({
            nodes,
            ids: input.ids(),
            viewport,
            threshold: ports.config.threshold,
            maxNodes: ports.config.maxNodes,
            leadless: ports.roots.sharedCount === 0,
            retargetOnly,
        })
    }
    return { nodes, result }
}
