// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../../dom'
import * as feature from '../../feature'
import { type Box, IDENTITY_MAP } from '../../geometry'
import { resolveMotion } from '../../motion'
import * as planner from '../../plan'
import { IDENTITY_MATRIX } from '../../scope/constants'
import type { FlushEntry, FlushReadState } from '../../scope/flush/pass'
import { FlushReads } from '../../scope/flush/reads'
import type {
    Capture,
    DriveHold,
    EngineState,
    FrameNode,
    Geometry,
    Participant,
    ParticipantTree,
    Retained,
} from '../../scope/model'
import { ReadScratch } from '../../scope/read/scratch'
import * as support from '../../scope/read/support'
import { type BoxVelocity, createTrack } from '../../solve'
import { createRectModel } from '../rect_model'

type Ports = ConstructorParameters<typeof FlushReads>[0]

const box = (x: number): Box => ({ x, y: 0, w: 40, h: 40 })

function engine(): EngineState {
    return {
        poses: new Map(),
        rates: new Map(),
        poseRates: new Map(),
        moving: new Set(),
    }
}

function participant(order: number): Participant {
    const element = document.createElement('div')
    element.style.transformOrigin = '20px 20px'
    document.body.append(element)
    return {
        element,
        options: {},
        order,
        changed: false,
        keyChanged: false,
        dependency: null,
        lastBox: null,
        drive: null,
        hold: null,
        ride: null,
        geometry: null,
        parent: null,
        removed: false,
        motion: null,
        roots: [],
        treePass: 0,
        treeDepth: 0,
        treeParent: null,
        treeFlat: null,
        frameIndex: -1,
        frameNode: null,
        planNode: null,
    }
}

function geometry(): Geometry {
    return {
        a: box(0),
        box: box(0),
        ox: 20,
        oy: 20,
        inner: IDENTITY_MAP,
        rest: IDENTITY_MAP,
        fx: 0.5,
        fy: 0.5,
        authored: { tx: 0, ty: 0, sx: 1, sy: 1 },
        radius: null,
        radiusSource: null,
        matrix: IDENTITY_MATRIX,
        unsupported: null,
    }
}

function running(p: Participant): FrameNode {
    const g = geometry()
    const track = createTrack(
        box(0),
        box(10),
        null,
        0.5,
        0.5,
        true,
        resolveMotion([{ duration: 1 }]),
        null
    )
    if (typeof track === 'string') throw new Error(track)
    p.geometry = g
    p.lastBox = g.a
    p.drive = {
        kind: 'track',
        track,
        target: box(10),
        timeline: null,
        elapsed: 0.1,
        origin: null,
        fade: null,
        frozen: null,
        radiusBlend: null,
        lead: null,
        saved: new Map(),
        authored: g.authored,
        radius: null,
        mode: 'none',
        run: null,
        release: null,
        written: new Map(),
        inert: null,
    }
    return {
        p,
        parent: -1,
        geometry: g,
        ancestry: new Map(),
        solveNode: null,
        solved: null,
    }
}

function fixture(count = 1) {
    const model = createRectModel()
    const list = Array.from({ length: count }, (_, i) => participant(i + 1))
    for (const p of list) model.place(p.element, box(80))
    const p = list[0]!
    const topology: ParticipantTree = {
        list,
        parents: list.map(() => -1),
        index: new Map(list.map((node, i) => [node, i])),
        flat: list.map((node) => node.element.parentElement),
        tree: dom.flatTree(new Map()),
    }
    const events: string[] = []
    const state = {
        frame: [] as readonly FrameNode[],
        captureEngine: engine(),
        liveEngine: engine(),
        reduced: 'none' as FlushReadState['reduced'],
        anchor: false as boolean | undefined,
        shared: 0,
        maxNodes: 100,
        movers: 0,
    }
    const cap: Capture = {
        live: true,
        aged: false,
        capped: false,
        disarm: vi.fn(),
        rects: new Map(list.map((node) => [node, box(0)])),
        registeredThrough: count,
        added: new Set(),
        unsupported: new Map(),
        radius: new Map(),
        get engine() {
            events.push('capture.engine')
            return state.captureEngine
        },
        support: null,
        scrolling: new Map(),
        flat: new Map(),
        tree: topology,
    }
    const entry: FlushEntry = {
        id: 1,
        scratch: new ReadScratch().flush,
        cap,
        fresh: cap,
        drawnFrame: [],
        drawnState: [],
        topology,
    }
    const focus = new Set<Element>([p.element])
    const stats = {
        rects: 0,
        offsets: 0,
        styles: 0,
        probes: 0,
        parents: 0,
        lastMovers: 0,
    }
    const avertFocus = vi.fn<Ports['writes']['avertFocus']>(() => {
        events.push('avert')
    })
    const assertInert = vi.fn<Ports['writes']['assertInert']>(() => {
        events.push('inert')
    })
    const carryRates = vi.fn<Ports['frame']['carryRates']>(() => {
        events.push('carry')
    })
    const engineState = vi.fn(() => {
        events.push('frame.engineState')
        return state.liveEngine
    })
    const flushRead = vi.fn<NonNullable<Ports['dev']>['flushRead']>(() => {
        events.push('dev')
    })
    const expire = vi.fn<Ports['history']['expire']>(() => {
        events.push('expire')
    })
    const motion = resolveMotion([{ duration: 1 }])
    const motionOf = vi.fn<Ports['config']['motionOf']>((_, reduced) => {
        events.push(`motion:${reduced}`)
        return motion
    })
    const countMovers = vi.fn((n: number) => {
        state.movers = n
    })
    const touch = vi.fn<Ports['runs']['touch']>()
    const ports: Ports = {
        roots: {
            get sharedCount() {
                return state.shared
            },
            focusedChain: vi.fn(() => focus),
        },
        participants: {
            document,
            values: () => list.values(),
        },
        frame: {
            get nodes() {
                return state.frame
            },
            engineState,
            carryRates,
        },
        writes: { avertFocus, assertInert },
        runs: { touch },
        config: {
            get reducedMode() {
                events.push(`reduced:${state.reduced}`)
                return state.reduced
            },
            threshold: 1,
            waapi: false,
            get maxNodes() {
                return state.maxNodes
            },
            clock: { now: () => 100 },
            motionOf,
        },
        history: {
            hasRetained: false,
            expire,
            lead: () => undefined,
            retained: () => undefined,
            retainedValues: () => new Map<string, Retained>().values(),
            setLead: vi.fn(),
        },
        dev: { flushRead },
        diagnostics: {
            subject: {},
            get movers() {
                return state.movers
            },
            countMovers,
        },
        stats,
    }
    const reference = vi
        .spyOn(feature, 'snapsReferenceBox')
        .mockReturnValue(false)
    vi.spyOn(feature, 'knownTransformAnchoring').mockImplementation(
        () => state.anchor
    )
    const probe = vi
        .spyOn(feature, 'probeTransformAnchoring')
        .mockImplementation(() => {
            events.push('probe')
            state.anchor = true
            return true
        })
    return {
        reads: new FlushReads(ports),
        p,
        entry,
        cap,
        state,
        events,
        ports,
        focus,
        stats,
        model,
        avertFocus,
        assertInert,
        carryRates,
        engineState,
        flushRead,
        expire,
        motionOf,
        countMovers,
        touch,
        reference,
        probe,
    }
}

function withoutDocument<T>(p: Participant, run: () => T): T {
    Object.defineProperty(p.element, 'ownerDocument', {
        configurable: true,
        value: null,
    })
    try {
        return run()
    } finally {
        Reflect.deleteProperty(p.element, 'ownerDocument')
    }
}

afterEach(() => {
    vi.restoreAllMocks()
    document.body.replaceChildren()
})

describe('FlushReads', () => {
    it('exits at the no-document gate before layout reads or bookkeeping', () => {
        const f = fixture()
        const plan = vi.spyOn(planner, 'plan')
        const style = vi.spyOn(support, 'styleReader')
        f.entry.scratch.bounds.push(41)
        f.entry.scratch.rects.push(box(200))
        f.entry.scratch.offsets.push([3, 5])
        f.p.changed = true
        const entry = { ...f.entry, cap: null, fresh: null }

        expect(
            withoutDocument(f.p, () => f.reads.readAndPlan(entry))
        ).toBeNull()
        // B4 and the topology/snapshot prelude precede the original gate.
        expect(f.events).toEqual(['avert', 'frame.engineState'])
        expect(f.avertFocus).toHaveBeenCalledExactlyOnceWith(null)
        expect(f.assertInert).not.toHaveBeenCalled()
        expect(f.engineState).toHaveBeenCalledOnce()
        expect(f.touch).not.toHaveBeenCalled()
        expect(f.reference).not.toHaveBeenCalled()
        expect(f.probe).not.toHaveBeenCalled()
        expect(f.flushRead).not.toHaveBeenCalled()
        expect(style).not.toHaveBeenCalled()
        expect(plan).not.toHaveBeenCalled()
        expect(f.countMovers).not.toHaveBeenCalled()
        expect(f.stats).toEqual({
            rects: 0,
            offsets: 0,
            styles: 0,
            probes: 0,
            parents: 0,
            lastMovers: 0,
        })
        expect(f.model.log).toEqual([])
        expect(entry.scratch.bounds).toEqual([41])
        expect(entry.scratch.rects).toEqual([box(200)])
        expect(entry.scratch.offsets).toEqual([[3, 5]])
        expect(f.p.changed).toBe(true)
        expect(f.p.lastBox).toBeNull()
        expect(f.reads.usedKeepShortcut).toBe(false)
    })

    it('publishes the R8 shortcut in both directions and preserves it on early exit', () => {
        const f = fixture()
        f.state.frame = [running(f.p)]
        expect(f.reads.usedKeepShortcut).toBe(false)
        const jump = f.reads.readAndPlan(f.entry)!
        expect(jump).not.toBeNull()
        expect(f.reads.usedKeepShortcut).toBe(true)
        expect(jump.reexpress).toEqual([])
        expect(
            withoutDocument(f.p, () => f.reads.readAndPlan(f.entry))
        ).toBeNull()
        expect(f.reads.usedKeepShortcut).toBe(true)

        f.cap.rects.set(f.p, box(80))
        const unchanged = f.reads.readAndPlan(f.entry)!
        expect(unchanged).not.toBeNull()
        expect(f.reads.usedKeepShortcut).toBe(false)
        expect(unchanged.reexpress).toHaveLength(1)
        expect(
            withoutDocument(f.p, () => f.reads.readAndPlan(f.entry))
        ).toBeNull()
        expect(f.reads.usedKeepShortcut).toBe(false)
    })

    it('borrows scratch and publishes the final iteration slots by identity', () => {
        const f = fixture()
        f.state.shared = 1
        const scratch = f.entry.scratch
        const borrowed = { ...scratch }
        scratch.bounds.push(7, 8)
        scratch.rects.push(box(200))
        const before = f.cap.rects.get(f.p)
        const listMap = vi.spyOn(f.entry.topology.list, 'map')
        const style = vi.spyOn(support, 'styleReader')
        const supportOf = vi
            .spyOn(support, 'supportOf')
            .mockReturnValueOnce([null])
            .mockReturnValue(['changed verdict'])
        const actualPlan = planner.plan
        const plan = vi.spyOn(planner, 'plan').mockImplementation((input) => {
            expect(scratch.bounds).toEqual([undefined])
            return actualPlan(input)
        })

        const read = f.reads.readAndPlan(f.entry)!
        expect(read).not.toBeNull()
        expect(Object.keys(read)).toEqual([
            'focusChain',
            'anyHold',
            'anyRide',
            'stale',
            'engine',
            'frozen',
            'anchorFallback',
            'styleOf',
            'velocity',
            'reduced',
            'reexpress',
            'unowned',
            'nodes',
            'result',
        ])
        for (const key of Object.keys(borrowed) as (keyof typeof scratch)[])
            expect(scratch[key]).toBe(borrowed[key])
        expect(scratch.rects).toEqual([box(80)])
        expect(scratch.offsets).toEqual([[40, 40]])
        expect(scratch.beforeRects[0]).toBe(before)
        expect(scratch.geometry[0]).toBe(f.p.geometry)
        expect(scratch.geometry[0]).not.toBeNull()
        expect(scratch.fulls[0]).not.toBeNull()
        expect(scratch.bounds).toEqual([undefined])
        expect(read.focusChain).toBe(f.focus)
        expect(f.avertFocus).toHaveBeenCalledExactlyOnceWith(f.focus)
        expect(read.engine).toBe(f.state.captureEngine)
        expect(read.styleOf).toBe(style.mock.results[0]!.value)
        expect(f.carryRates.mock.calls[0]![0]).toBe(f.entry.topology.index)
        expect(f.carryRates.mock.calls[0]![1]).toBe(borrowed.geometry)
        expect(read.velocity).toBe(f.carryRates.mock.calls[0]![2])
        expect(read.velocity).not.toBe(read.engine.rates)
        expect(supportOf).toHaveBeenCalledTimes(2)
        for (const call of supportOf.mock.calls) {
            expect(call[2]).toBe(borrowed.rects)
            expect(call[3]).toBe(borrowed.offsets)
            expect(call[5]).toBe(read.styleOf)
        }
        expect(plan).toHaveBeenCalledTimes(2)
        expect(plan.mock.results[0]!.value.actions[0]!.kind).toBe('track')
        expect(read.nodes).toBe(plan.mock.calls[1]![0].nodes)
        expect(read.nodes).not.toBe(plan.mock.calls[0]![0].nodes)
        expect(read.result).toBe(plan.mock.results[1]!.value)
        expect(read.result.snapped).toEqual([
            { index: 0, reason: 'unsupported' },
        ])
        // supportNow maps each verdict array, so the planner spy alone
        // cannot identify the array that must cross the stage boundary.
        const verdicts = listMap.mock.results
            .map((r) => r.value)
            .filter(
                (v) =>
                    Array.isArray(v) &&
                    v.length === 1 &&
                    (v[0] === null || typeof v[0] === 'string')
            )
        expect(verdicts).toEqual([[null], ['changed verdict']])
        expect(read.unowned).toBe(verdicts[1])
        expect(read.unowned).not.toBe(verdicts[0])
        expect(read.anyHold).toBe(false)
        expect(read.anyRide).toBe(false)
        expect(read.stale).toBe(false)
    })

    it('publishes the P3 cap-adjusted result after the held-mover accounting', () => {
        const f = fixture(2)
        // This stage observes only the hold state, never its deferred writes.
        f.p.hold = { state: 'held' } as DriveHold
        f.state.maxNodes = 1
        const plan = vi.spyOn(planner, 'plan')
        const read = f.reads.readAndPlan(f.entry)!
        expect(read.anyHold).toBe(true)
        expect(plan.mock.results.at(-1)!.value.status).toBe('run')
        expect(read.result).not.toBe(plan.mock.results.at(-1)!.value)
        expect(read.result.status).toBe('capped')
        expect(read.result.actions).toEqual([
            { kind: 'none' },
            { kind: 'none' },
        ])
        expect(read.result.snapped).toEqual([
            { index: 1, reason: 'capped' },
            { index: 0, reason: 'capped' },
        ])
        expect(f.countMovers).toHaveBeenCalledExactlyOnceWith(2)
        expect(f.stats.lastMovers).toBe(2)
    })

    it('reads the live frame, selected capture and reduced mode at their original points', () => {
        const f = fixture()
        const a = running(f.p)
        const b = { ...a }
        f.p.drive!.inert = { present: false, value: null }
        const captured = engine()
        const rate: BoxVelocity = { x: 3, y: 4, w: 5, h: 6 }
        captured.rates.set(f.p, rate)
        f.state.anchor = undefined
        f.avertFocus.mockImplementation(() => {
            f.events.push('avert')
            f.state.frame = [a]
        })
        f.assertInert.mockImplementation(() => {
            f.events.push('inert')
            f.state.frame = [b]
            f.state.captureEngine = captured
        })
        f.flushRead.mockImplementation(() => {
            f.events.push('dev')
            expect(f.stats.rects).toBe(1)
            expect(f.stats.offsets).toBe(1)
            f.state.reduced = 'jump'
        })
        f.carryRates.mockImplementation(() => {
            f.events.push('carry')
            f.state.frame = []
        })
        f.expire.mockImplementation(() => {
            f.events.push('expire')
            f.state.reduced = 'clamp'
        })
        const read = f.reads.readAndPlan(f.entry)!
        expect(f.assertInert).toHaveBeenCalledExactlyOnceWith(
            f.p.element,
            f.p.drive
        )
        expect(f.engineState).not.toHaveBeenCalled()
        expect(read.engine).toBe(captured)
        expect(read.frozen.get(f.p)).toBe(b)
        expect(read.velocity.get(f.p)).toBe(rate)
        expect(read.reexpress).toEqual([])
        expect(f.reads.usedKeepShortcut).toBe(false)
        expect(read.anchorFallback).toBe(true)
        expect(f.probe).toHaveBeenCalledExactlyOnceWith(document)
        expect(f.stats.probes).toBe(1)
        expect(read.reduced).toBe('jump')
        expect(f.motionOf).toHaveBeenCalledExactlyOnceWith(f.p, 'jump')
        expect(f.events).toEqual([
            'avert',
            'inert',
            'capture.engine',
            'reduced:none',
            'probe',
            'dev',
            'carry',
            'reduced:jump',
            'expire',
            'motion:jump',
        ])
    })

    it('preserves the stale snapshots in their borrowed arrays through bookkeeping', () => {
        const f = fixture()
        const g = geometry()
        const prev = participant(2)
        f.p.geometry = g
        f.p.lastBox = g.a
        f.p.parent = prev
        const { lastBoxes, lastGeometry, lastParent } = f.entry.scratch
        const read = f.reads.readAndPlan({
            ...f.entry,
            cap: null,
            fresh: null,
        })!
        expect(read.stale).toBe(true)
        expect(read.engine).toBe(f.state.liveEngine)
        expect(f.engineState).toHaveBeenCalledOnce()
        expect(f.carryRates).not.toHaveBeenCalled()
        expect(f.entry.scratch.lastBoxes).toBe(lastBoxes)
        expect(f.entry.scratch.lastGeometry).toBe(lastGeometry)
        expect(f.entry.scratch.lastParent).toBe(lastParent)
        expect(lastBoxes[0]).toBe(g.a)
        expect(lastGeometry[0]).toBe(g)
        expect(lastParent[0]).toBe(prev)
        expect(f.p.lastBox).toEqual(box(80))
        expect(f.p.parent).toBeNull()
    })
})
