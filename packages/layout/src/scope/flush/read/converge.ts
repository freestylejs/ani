import type { Box } from '../../../geometry'
import { plan } from '../../../plan'
import type { ScopeConfig } from '../../ledger/config'
import type { RootWatch } from '../../read/root_watch'
import type { FlushEntry } from '../pass'
import type { FlushMeasurement } from './measurement'
import type { PlanInput } from './plan_input'

interface ConvergePorts {
    readonly config: Pick<ScopeConfig, 'threshold' | 'maxNodes'>
    readonly roots: Pick<RootWatch, 'sharedCount'>
}

export function converge(
    entry: Pick<FlushEntry, 'scratch' | 'topology'>,
    measurement: Pick<
        FlushMeasurement,
        'unowned' | 'measure' | 'refreshSupport'
    >,
    input: Pick<PlanInput, 'nodes' | 'ids'>,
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
