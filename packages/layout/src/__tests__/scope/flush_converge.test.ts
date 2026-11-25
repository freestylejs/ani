import { afterEach, describe, expect, it, vi } from 'vitest'
import { flatTree } from '../../dom'
import { type Box, IDENTITY_MAP } from '../../geometry'
import * as planner from '../../plan'
import { IDENTITY_MATRIX, IDENTITY_POSE } from '../../scope/constants'
import type { FlushEntry } from '../../scope/flush/pass'
import { converge } from '../../scope/flush/read/converge'
import type { Geometry, Participant } from '../../scope/model'
import { ReadScratch } from '../../scope/read/scratch'
import { INSTANT_LAW, type Track } from '../../solve'

afterEach(() => vi.restoreAllMocks())

const box = (x = 0, y = 0, w = 100, h = 80): Box => ({ x, y, w, h })
const track: Track = {
    a: [1, 2, 3, 4],
    b: [5, 6, 7, 8],
    seed: [0, 0, 0, 0],
    delay: 0,
    fx: 0.5,
    fy: 0.5,
    law: INSTANT_LAW,
    anchor: null,
    moving: false,
}
const NONE: planner.Action = { kind: 'none' }
const TRACK: planner.Action = {
    kind: 'track',
    track,
    fadeLead: false,
    handoffFrom: undefined,
}
const STATIC: planner.Action = { kind: 'static' }
const KEEP: planner.Action = { kind: 'keep' }
const FOLLOW: planner.Action = { kind: 'follow', lead: 0, start: true }

function geometry(
    fx = 0.5,
    fy = 0.5,
    unsupported: string | null = null
): Geometry {
    return {
        a: box(),
        box: box(),
        ox: 50,
        oy: 40,
        fx,
        fy,
        inner: IDENTITY_MAP,
        rest: IDENTITY_MAP,
        authored: IDENTITY_POSE,
        matrix: IDENTITY_MATRIX,
        radius: null,
        radiusSource: null,
        unsupported,
    }
}

function result(actions: readonly planner.Action[]): planner.Plan {
    return {
        status: 'run',
        actions,
        snapped: [],
        degraded: [],
        leads: new Map(),
        handoffs: new Map(),
        warnings: [],
        movers: 0,
    }
}

interface Step {
    readonly added: number[]
    readonly geometries?: readonly (readonly [number, Geometry])[]
    readonly changed?: boolean
    readonly unowned?: readonly (string | null)[]
}

function fixture(
    actions: readonly (readonly planner.Action[])[],
    steps: readonly Step[]
) {
    const n = actions[0]!.length
    // Convergence reads only list.length; the participants themselves are not read.
    const list = Array.from(
        { length: n },
        (_, order) => ({ order }) as Participant
    )
    const scratch = new ReadScratch().flush
    scratch.geometry.push(...list.map(() => null))
    scratch.wanted.push(...Array.from({ length: n + 2 }, () => true))
    const entry: Pick<FlushEntry, 'topology' | 'scratch'> = {
        scratch,
        topology: {
            list,
            parents: list.map(() => -1),
            index: new Map(),
            flat: list.map(() => null),
            tree: flatTree(new Map()),
        },
    }
    const log: string[] = []
    const state = { threshold: 0.25, maxNodes: 7, sharedCount: 0 }
    const ports = {
        config: {
            get threshold() {
                log.push('threshold')
                return state.threshold
            },
            get maxNodes() {
                log.push('maxNodes')
                return state.maxNodes
            },
        },
        roots: {
            get sharedCount() {
                log.push('sharedCount')
                return state.sharedCount
            },
        },
    }
    const initial = list.map(() => null)
    let unowned: readonly (string | null)[] = initial
    let measured = 0
    const masks: boolean[][] = []
    const measurement = {
        get unowned() {
            log.push('verdict')
            return unowned
        },
        measure: vi.fn((wanted: boolean[]) => {
            log.push('measure')
            expect(wanted).toBe(scratch.wanted)
            masks.push([...wanted])
            // Ancestor propagation can modify the mask; the next plan must reset it.
            wanted.fill(true)
            const step = steps[measured++]
            if (!step) throw new Error('unexpected extra measurement')
            for (const [i, g] of step.geometries ?? []) scratch.geometry[i] = g
            return step.added
        }),
        refreshSupport: vi.fn(() => {
            log.push('refresh')
            const step = steps[measured - 1]!
            if (step.unowned) unowned = step.unowned
            return step.changed ?? false
        }),
    }
    const plans = actions.map(result)
    const nodeArrays: (planner.PlanNode | null)[][] = plans.map(() =>
        list.map(() => null)
    )
    const ids = new Map<string, planner.IdHistory>()
    let assembled = 0
    const input = {
        nodes: vi.fn((_unowned: readonly (string | null)[]) => {
            log.push('nodes')
            const next = nodeArrays[assembled++]
            if (!next) throw new Error('unexpected extra assembly')
            return next
        }),
        ids: vi.fn((): ReadonlyMap<string, planner.IdHistory> => {
            log.push('ids')
            return ids
        }),
    }
    let planned = 0
    const plan = vi.spyOn(planner, 'plan').mockImplementation(() => {
        log.push('plan')
        const next = plans[planned++]
        if (!next) throw new Error('unexpected extra planning')
        return next
    })
    const viewport = box(11, 22, 800, 600)
    const run = () => converge(entry, measurement, input, ports, viewport, true)
    return {
        entry,
        scratch,
        state,
        initial,
        measurement,
        masks,
        input,
        ids,
        plan,
        plans,
        nodeArrays,
        viewport,
        log,
        run,
    }
}

describe('converge', () => {
    it('plans only once when all added nodes are centred and supported, measuring every non-none action', () => {
        const f = fixture(
            [[TRACK, NONE, STATIC, KEEP, FOLLOW]],
            [
                {
                    added: [0, 2, 3, 4],
                    geometries: [
                        [0, geometry()],
                        [2, geometry()],
                        [3, geometry()],
                        [4, geometry()],
                    ],
                },
            ]
        )
        const output = f.run()
        expect(f.masks).toEqual([[true, false, true, true, true]])
        expect(f.measurement.refreshSupport).toHaveBeenCalledTimes(1)
        expect(f.input.nodes).toHaveBeenCalledExactlyOnceWith(f.initial)
        expect(f.input.ids).toHaveBeenCalledTimes(1)
        expect(f.plan).toHaveBeenCalledTimes(1)
        expect(f.plan.mock.calls[0]![0]).toEqual({
            nodes: f.nodeArrays[0],
            ids: f.ids,
            viewport: f.viewport,
            threshold: 0.25,
            maxNodes: 7,
            leadless: true,
            retargetOnly: true,
        })
        expect(output.nodes).toBe(f.nodeArrays[0])
        expect(output.result).toBe(f.plans[0])
        expect(Object.keys(output)).toEqual(['nodes', 'result'])
    })

    it.each([
        ['x origin', geometry(0.25, 0.5)],
        ['y origin', geometry(0.5, 0.75)],
        ['unsupported', geometry(0.5, 0.5, 'not owned')],
    ] as const)('replans once for a newly measured %s, then resets the wanted mask', (_name, g) => {
        const f = fixture(
            [
                [TRACK, TRACK, NONE],
                [NONE, NONE, KEEP],
            ],
            [
                {
                    added: [0, 1],
                    geometries: [
                        [0, geometry()],
                        [1, g],
                    ],
                },
                { added: [2], geometries: [[2, geometry()]] },
            ]
        )
        const output = f.run()
        expect(f.masks).toEqual([
            [true, true, false],
            [false, false, true],
        ])
        expect(f.measurement.refreshSupport).toHaveBeenCalledTimes(2)
        expect(f.input.nodes.mock.calls).toEqual([[f.initial], [f.initial]])
        expect(f.input.ids).toHaveBeenCalledTimes(2)
        expect(f.plan).toHaveBeenCalledTimes(2)
        expect(output.nodes).toBe(f.nodeArrays[1])
        expect(output.result).toBe(f.plans[1])
    })

    it('replans for a changed verdict even with centred supported geometry, passing the current array', () => {
        const nextVerdict = [null, 'ancestor changed']
        const f = fixture(
            [
                [TRACK, NONE],
                [NONE, NONE],
            ],
            [
                {
                    added: [0],
                    geometries: [[0, geometry()]],
                    changed: true,
                    unowned: nextVerdict,
                },
                { added: [] },
            ]
        )
        const output = f.run()
        expect(f.input.nodes.mock.calls).toEqual([[f.initial], [nextVerdict]])
        expect(f.input.nodes.mock.calls[1]![0]).toBe(nextVerdict)
        expect(f.measurement.refreshSupport).toHaveBeenCalledTimes(1)
        expect(f.masks).toEqual([
            [true, false],
            [false, false],
        ])
        expect(f.plan).toHaveBeenCalledTimes(2)
        expect(output.nodes).toBe(f.nodeArrays[1])
        expect(output.result).toBe(f.plans[1])
    })

    it('does not refresh support or assemble again when measurement adds nothing', () => {
        const f = fixture([[NONE, TRACK]], [{ added: [] }])
        const output = f.run()
        expect(f.measurement.refreshSupport).not.toHaveBeenCalled()
        expect(f.input.nodes).toHaveBeenCalledTimes(1)
        expect(f.input.ids).toHaveBeenCalledTimes(1)
        expect(f.plan).toHaveBeenCalledTimes(1)
        expect(f.masks).toEqual([[false, true]])
        expect(output.result).toBe(f.plans[0])
    })

    it('terminates after successive re-plans, reading ids and live planning options in object-literal order', () => {
        const nextVerdict = ['new', null, null]
        const f = fixture(
            [
                [TRACK, NONE, NONE],
                [NONE, TRACK, NONE],
                [NONE, NONE, FOLLOW],
            ],
            [
                {
                    added: [0],
                    geometries: [[0, geometry(0.3)]],
                    changed: false,
                },
                {
                    added: [1],
                    geometries: [[1, geometry()]],
                    changed: true,
                    unowned: nextVerdict,
                },
                { added: [] },
            ]
        )
        const secondIds = new Map<string, planner.IdHistory>([
            ['x', { lead: 0, retained: null, retainedVelocity: null }],
        ])
        f.input.ids
            .mockImplementationOnce(() => {
                f.log.push('ids')
                f.state.threshold = 1
                f.state.maxNodes = 9
                f.state.sharedCount = 2
                return f.ids
            })
            .mockImplementationOnce(() => {
                f.log.push('ids')
                f.state.threshold = 2
                f.state.maxNodes = 8
                f.state.sharedCount = 0
                return secondIds
            })
            .mockImplementationOnce(() => {
                f.log.push('ids')
                f.state.threshold = 3
                f.state.maxNodes = 6
                f.state.sharedCount = 3
                return f.ids
            })
        const output = f.run()
        const args = f.plan.mock.calls.map(([arg]) => arg)
        expect(args).toEqual([
            {
                nodes: f.nodeArrays[0],
                ids: f.ids,
                viewport: f.viewport,
                threshold: 1,
                maxNodes: 9,
                leadless: false,
                retargetOnly: true,
            },
            {
                nodes: f.nodeArrays[1],
                ids: secondIds,
                viewport: f.viewport,
                threshold: 2,
                maxNodes: 8,
                leadless: true,
                retargetOnly: true,
            },
            {
                nodes: f.nodeArrays[2],
                ids: f.ids,
                viewport: f.viewport,
                threshold: 3,
                maxNodes: 6,
                leadless: false,
                retargetOnly: true,
            },
        ])
        expect(args[1]!.ids).toBe(secondIds)
        expect(f.input.nodes.mock.calls[2]![0]).toBe(nextVerdict)
        expect(f.log).toEqual([
            'verdict',
            'nodes',
            'ids',
            'threshold',
            'maxNodes',
            'sharedCount',
            'plan',
            'measure',
            'refresh',
            'verdict',
            'nodes',
            'ids',
            'threshold',
            'maxNodes',
            'sharedCount',
            'plan',
            'measure',
            'refresh',
            'verdict',
            'nodes',
            'ids',
            'threshold',
            'maxNodes',
            'sharedCount',
            'plan',
            'measure',
        ])
        expect(f.masks).toEqual([
            [true, false, false],
            [false, true, false],
            [false, false, true],
        ])
        expect(output.nodes).toBe(f.nodeArrays[2])
        expect(output.result).toBe(f.plans[2])
    })
})
