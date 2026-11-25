// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { flatTree } from '../../dom'
import type { Motion } from '../../motion'
import type { Action, PlanNode } from '../../plan'
import { FlushApply } from '../../scope/flush/apply'
import { ActionApplier } from '../../scope/flush/apply/applier'
import * as focus from '../../scope/flush/apply/focus'
import * as frameStage from '../../scope/flush/apply/frame'
import * as handoff from '../../scope/flush/apply/handoff'
import * as holds from '../../scope/flush/apply/holds'
import * as nativeStage from '../../scope/flush/apply/native'
import * as riders from '../../scope/flush/apply/riders'
import * as timelines from '../../scope/flush/apply/timelines'
import type {
    FlushDecision,
    FlushEntry,
    FlushReadState,
} from '../../scope/flush/pass'
import type { FrameNode, Participant, Run } from '../../scope/model'
import { ReadScratch } from '../../scope/read/scratch'
import type { LayoutReport } from '../../types'
import {
    capture,
    drive,
    engine,
    geometry,
    heldParticipant,
    participant,
    track,
} from './flush_sample_fixtures'

type Ports = ConstructorParameters<typeof FlushApply>[0]

const motion: Motion = {
    kind: 'spring',
    duration: 0.55,
    delay: 0,
    bounce: 0,
    maxDuration: null,
}

const TRACK: Action = {
    kind: 'track',
    track,
    fadeLead: false,
    handoffFrom: undefined,
}

function fixture(action: Action, p = participant(1)) {
    const log: string[] = []
    const list = [p]
    const g = geometry()
    const scratch = new ReadScratch().flush
    scratch.geometry.push(g)
    scratch.unmeasured.push(false)
    const cap = capture()
    const entry: FlushEntry = {
        id: 91,
        scratch,
        cap,
        fresh: cap,
        drawnFrame: [],
        drawnState: [],
        topology: {
            list,
            parents: [-1],
            index: new Map([[p, 0]]),
            flat: [null],
            tree: flatTree(new Map()),
        },
    }
    const node: PlanNode = {
        parent: -1,
        order: p.order,
        a: g.a,
        fx: g.fx,
        fy: g.fy,
        before: g.a,
        velocity: null,
        moving: false,
        track: null,
        trackTarget: null,
        planned: null,
        parentPlanned: null,
        presented: null,
        parentPresented: null,
        path: null,
        mode: true,
        anchor: null,
        motion,
        layoutId: null,
        crossfade: false,
        exiting: false,
        presenceOpacity: false,
        focusInside: false,
        unsupported: false,
        skip: false,
        optionsChanged: false,
        following: -1,
        measured: true,
        lateRegistered: false,
        scrollActive: false,
    }
    const actions = [action]
    const read: FlushReadState = {
        focusChain: null,
        anyHold: false,
        anyRide: false,
        stale: false,
        engine: engine(),
        frozen: new Map(),
        anchorFallback: false,
        styleOf: Object.assign(
            () => {
                throw new Error('unexpected style read')
            },
            {
                has: () => false,
                transform: () => {
                    throw new Error('unexpected transform read')
                },
            }
        ),
        velocity: new Map(),
        reduced: 'none',
        reexpress: [null],
        unowned: [null],
        nodes: [node],
        result: {
            status: 'run',
            actions,
            snapped: [],
            degraded: [],
            leads: new Map(),
            handoffs: new Map(),
            warnings: [],
            movers: action.kind === 'track' ? 1 : 0,
        },
    }
    const decision: FlushDecision = {
        actions,
        snapped: [{ element: p.element, reason: 'stale' }],
        disabled: false,
    }
    let nodes: readonly FrameNode[] = []
    const tracked: Run[] = []
    const ports = {
        runtime: { mode: 'animate' as const },
        config: {
            waapi: false,
            threshold: 0.5,
            reducedMode: 'none' as const,
            clock: { now: () => 17 },
            motionOf: () => motion,
        },
        roots: { sharedCount: 0 },
        history: { retained: vi.fn(() => undefined) },
        heldReads: { readLayoutOffset: vi.fn((): [number, number] => [0, 0]) },
        runs: {
            track: vi.fn((run: Run) => {
                log.push('track')
                expect(run.nodes.size).toBe(0)
                expect(run.all.size).toBe(0)
                expect(run.done).toBe(false)
                expect(run.resolved).toBe(false)
                expect(run.pending).toBeNull()
                tracked.push(run)
            }),
            resolveRun: vi.fn(
                (
                    run: Run,
                    status: 'ended',
                    snapped: LayoutReport['snapped']
                ) => {
                    log.push('resolve')
                    run.done = true
                    run.resolved = true
                    run.resolve({ status, snapped })
                }
            ),
            touch: vi.fn(),
            interrupt: vi.fn(),
        },
        settling: {
            settle: vi.fn((p: Participant) => {
                p.drive = null
            }),
            invalidateHold: vi.fn(),
            finishRunNode: vi.fn(),
        },
        frame: {
            get nodes() {
                return nodes
            },
            replace: vi.fn((next: FrameNode[]) => {
                nodes = next
            }),
            solveNodes: vi.fn(() => []),
            release: vi.fn(),
            prune: vi.fn(),
        },
        fades: {
            dropCrossfade: vi.fn(),
            endFade: vi.fn(),
            restoreOpacity: vi.fn(),
        },
        writes: {
            commit: vi.fn(() => {
                log.push('commit')
            }),
            writeValue: vi.fn(),
            releaseInert: vi.fn(),
            ownInert: vi.fn(),
            assertInert: vi.fn(),
        },
        native: {
            get: vi.fn(() => undefined),
            stop: vi.fn(),
            adopt: vi.fn(),
            count: 0,
        },
        starter: {
            ensure: vi.fn<Ports['starter']['ensure']>((p, kind) => {
                const d = { ...drive(), kind }
                p.drive = d
                return d
            }),
        },
        residualPlanner: { plan: vi.fn() },
        stepper: { finishHold: vi.fn(), step: vi.fn(() => true) },
        realizer: { start: vi.fn(), stop: vi.fn() },
        stats: { tracks: 0 },
        diagnostics: {
            diagnose: vi.fn(),
            stageSnaps: vi.fn((_snapped: LayoutReport['snapped']) => {
                log.push('stageSnaps')
            }),
        },
    } satisfies Ports
    const apply = new FlushApply(ports)
    return {
        apply,
        entry,
        read,
        decision,
        p,
        ports,
        tracked,
        log,
        run: () => apply.run(entry, read, decision),
    }
}

afterEach(() => vi.restoreAllMocks())

describe('FlushApply A1–A15', () => {
    it('tracks the run before A2 only when an action is track; returns its pending promise with the original run fields', async () => {
        const f = fixture(TRACK)
        const result = f.run()
        expect(result).toBeInstanceOf(Promise)
        const started = f.tracked[0]!
        expect(f.tracked).toHaveLength(1)
        expect(started.id).toBe(91)
        expect(started.nodes).toEqual(new Set([f.p]))
        expect(started.all).toEqual(new Set([f.p]))
        expect(started.nodes).not.toBe(started.all)
        expect(started.snapped).toBe(f.decision.snapped)
        expect(started.done).toBe(false)
        expect(started.resolved).toBe(false)
        expect(started.pending).toBeNull()
        expect(typeof started.resolve).toBe('function')
        expect(f.p.drive?.run).toBe(started)
        expect(f.ports.runs.resolveRun).not.toHaveBeenCalled()
        expect(f.log).toEqual(['track', 'commit', 'stageSnaps'])
        const expected: LayoutReport = {
            status: 'ended',
            snapped: f.decision.snapped,
        }
        started.resolve(expected)
        expect(await result).toBe(expected)
    })

    it.each([
        'none',
        'static',
        'keep',
        'follow',
    ] as const)('does not create a run for %s and returns null', (kind) => {
        // The hold is the actual A12 guard; no new run is created for any non-track action.
        const { p } = heldParticipant(1)
        const f = fixture(
            kind === 'follow' ? { kind, lead: 0, start: false } : { kind },
            p
        )
        expect(f.run()).toBeNull()
        expect(f.tracked).toEqual([])
        expect(f.ports.runs.resolveRun).not.toHaveBeenCalled()
        expect(f.ports.diagnostics.stageSnaps).toHaveBeenCalledExactlyOnceWith(
            f.decision.snapped
        )
    })

    it('executes the real stages in base order, passing the same ports to every grouped stage', () => {
        const f = fixture(TRACK)
        const radius = handoff.sampleRadius
        const fade = handoff.sampleFade
        const timeline = timelines.sampleTimelines
        const replan = focus.replannedAncestors
        const settle = focus.settleFocus
        const refresh = holds.refreshHolds
        const sample = holds.sampleDisplacements
        const update = riders.updateRiders
        const release = ActionApplier.prototype.releaseFollowers
        const actions = ActionApplier.prototype.apply
        const rebuild = frameStage.rebuildFrame
        const realize = nativeStage.realize
        vi.spyOn(handoff, 'sampleRadius').mockImplementation((...args) => {
            f.log.push('A2')
            return radius(...args)
        })
        vi.spyOn(handoff, 'sampleFade').mockImplementation((...args) => {
            f.log.push('A3')
            return fade(...args)
        })
        vi.spyOn(timelines, 'sampleTimelines').mockImplementation((...args) => {
            f.log.push('A4')
            return timeline(...args)
        })
        vi.spyOn(focus, 'replannedAncestors').mockImplementation((...args) => {
            f.log.push('A5')
            return replan(...args)
        })
        vi.spyOn(focus, 'settleFocus').mockImplementation((...args) => {
            f.log.push('A6')
            return settle(...args)
        })
        vi.spyOn(holds, 'refreshHolds').mockImplementation((...args) => {
            f.log.push('A7')
            expect(args[3]).toBe(f.ports)
            refresh(...args)
        })
        vi.spyOn(holds, 'sampleDisplacements').mockImplementation((...args) => {
            f.log.push('A8')
            return sample(...args)
        })
        vi.spyOn(riders, 'updateRiders').mockImplementation((...args) => {
            f.log.push('A9')
            expect(args[3]).toBe(f.ports)
            update(...args)
        })
        vi.spyOn(
            ActionApplier.prototype,
            'releaseFollowers'
        ).mockImplementation(function (this: ActionApplier) {
            f.log.push('A11')
            release.call(this)
        })
        vi.spyOn(ActionApplier.prototype, 'apply').mockImplementation(function (
            this: ActionApplier
        ) {
            f.log.push('A12')
            actions.call(this)
        })
        vi.spyOn(frameStage, 'rebuildFrame').mockImplementation((...args) => {
            f.log.push('A13')
            rebuild(...args)
        })
        vi.spyOn(nativeStage, 'realize').mockImplementation((ports) => {
            f.log.push('A14')
            expect(ports).toBe(f.ports)
            realize(ports)
        })
        expect(f.run()).toBeInstanceOf(Promise)
        expect(f.log).toEqual([
            'track',
            'A2',
            'A3',
            'A4',
            'A5',
            'A6',
            'A7',
            'A8',
            'A9',
            'A11',
            'A12',
            'A13',
            'A14',
            'commit',
            'stageSnaps',
        ])
        expect(f.ports.frame.nodes[0]?.p).toBe(f.p)
        expect(f.ports.realizer.start).toHaveBeenCalledTimes(1)
    })

    it('stages the exact snapped array then resolves a started run that no node joined', async () => {
        const { p } = heldParticipant(1)
        const f = fixture(TRACK, p)
        const result = f.run()
        const started = f.tracked[0]!
        expect(started.nodes.size).toBe(0)
        expect(started.all.size).toBe(0)
        expect(result).toBeInstanceOf(Promise)
        expect(f.log).toEqual(['track', 'commit', 'stageSnaps', 'resolve'])
        expect(f.ports.runs.resolveRun).toHaveBeenCalledExactlyOnceWith(
            started,
            'ended',
            f.decision.snapped
        )
        expect(f.ports.diagnostics.stageSnaps.mock.calls[0]![0]).toBe(
            f.decision.snapped
        )
        const report = await result
        expect(report?.status).toBe('ended')
        expect(report?.snapped).toBe(f.decision.snapped)
    })

    it('a failure at realization propagates with the previously published run and frame intact', () => {
        const f = fixture(TRACK)
        const error = new Error('commit fault')
        f.ports.writes.commit.mockImplementationOnce(() => {
            throw error
        })
        expect(() => f.run()).toThrow(error)
        expect(f.tracked).toHaveLength(1)
        expect(f.p.drive?.run).toBe(f.tracked[0])
        expect(f.tracked[0]!.nodes).toEqual(new Set([f.p]))
        expect(f.ports.frame.nodes[0]?.p).toBe(f.p)
        expect(f.ports.realizer.start).not.toHaveBeenCalled()
        expect(f.ports.diagnostics.stageSnaps).not.toHaveBeenCalled()
        expect(f.ports.runs.resolveRun).not.toHaveBeenCalled()
    })
})
