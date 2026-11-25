// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import * as dom from '../../dom'
import * as feature from '../../feature'
import { FlushBody } from '../../scope/flush/body'
import * as capped from '../../scope/flush/capped'
import type {
    FlushDecision,
    FlushEntry,
    FlushReadState,
} from '../../scope/flush/pass'
import type {
    Capture,
    Drive,
    FrameNode,
    Participant,
    ParticipantTree,
    Timeline,
} from '../../scope/model'
import { ReadScratch } from '../../scope/read/scratch'
import type { LayoutReport } from '../../types'
import { engine } from './flush_sample_fixtures'

function timeline(at: number): Timeline {
    // Only identity is observed by B1; no solve belongs in this stage.
    return { at, ox: 0, oy: 0, deps: [], done: false } as unknown as Timeline
}

function participant(
    name: string,
    connected: boolean,
    kind: Drive['kind'] | null,
    origin: number | null,
    path: Timeline | null
): Participant {
    const element = document.createElement('div')
    element.id = name
    element.style.setProperty('translate', '9px 0px')
    if (connected) document.body.append(element)
    return {
        element,
        drive: kind
            ? ({
                  kind,
                  origin,
                  timeline: path,
                  saved: new Map([['translate', ['3px 0px', '']]]),
                  written: new Map([['translate', '1px 0px']]),
              } as unknown as Drive)
            : null,
    } as unknown as Participant
}

function topology(list: Participant[]): ParticipantTree {
    return {
        list,
        parents: list.map(() => -1),
        index: new Map(list.map((p, i) => [p, i])),
        flat: list.map((p) => p.element.parentElement),
        tree: dom.flatTree(new Map()),
    }
}

function capture(
    tree: ParticipantTree | null,
    aged = false,
    capped = false
): Capture {
    return {
        live: true,
        aged,
        capped,
        disarm: vi.fn(),
        rects: new Map(),
        registeredThrough: 4,
        added: new Set(),
        unsupported: new Map(),
        radius: new Map(),
        engine: {
            poses: new Map(),
            rates: new Map(),
            poseRates: new Map(),
            moving: new Set(),
        },
        support: null,
        scrolling: new Map(),
        flat: new Map(),
        tree,
    }
}

type Ports = ConstructorParameters<typeof FlushBody>[0]

function fixture(withDev = true) {
    const events: string[] = []
    const ta = timeline(1)
    const tb = timeline(2)
    const ignored = timeline(3)
    const a = participant('a', true, 'track', 11, ta)
    const b = participant('b', false, 'track', 22, tb)
    // B1 samples an origin for a non-track drive but never its timeline.
    const c = participant('c', true, 'static', 33, ignored)
    const rest = participant('rest', true, null, null, null)
    const registry = [a, b, c, rest]
    const frame = registry.map((p) => ({ p }) as FrameNode)
    const current = topology([a, c, rest])
    const previous = topology([a, b, c, rest])
    const cap = capture(previous)
    const scratch = new ReadScratch().flush
    const rect = { x: 1, y: 2, w: 3, h: 4 }
    scratch.rects.push(rect)
    scratch.offsets.push([8, 9])
    scratch.hasChild.push(true)
    scratch.why.push('sentinel')
    scratch.wanted.push(true)
    const scratchBefore = Object.fromEntries(
        Object.entries(scratch).map(([key, values]) => [key, [...values]])
    )
    const state = {
        closed: false,
        dom: true,
        cap: cap as Capture | null,
        frame: frame as readonly FrameNode[],
        topology: current,
        scratch,
        evictEffect: () => {
            // No eviction side effect unless the test supplies one.
        },
        maxParticipants: 3,
        touching: true,
        touched: [b],
        pending: 1,
        running: true,
        count: 99,
        tracks: 4,
    }
    const stats = {
        captures: 5,
        rects: 6,
        offsets: 7,
        styles: 8,
        layoutOffsets: 9,
        probes: 10,
        parents: 11,
        lastMovers: 12,
        get tracks() {
            return state.tracks
        },
        set tracks(value: number) {
            events.push(`tracks:${value}`)
            state.tracks = value
        },
    }
    const statsBefore = { ...stats }
    vi.spyOn(feature, 'hasDOM').mockImplementation(() => {
        events.push('dom')
        return state.dom
    })
    const adopt = dom.adoptAuthored
    const adopted = vi
        .spyOn(dom, 'adoptAuthored')
        .mockImplementation((element, saved, written) => {
            events.push(`adopt:${element.id}`)
            return adopt(element, saved, written)
        })
    const normalReport = Promise.resolve<LayoutReport>({
        status: 'ended',
        snapped: [],
    })
    const capReport = Promise.resolve<LayoutReport>({
        status: 'capped',
        snapped: [],
    })
    const treePass = vi.fn((_previous?: ParticipantTree | null) => {
        events.push('tree')
        return state.topology
    })
    const cappedFlush = vi.fn((_list: readonly Participant[]) => {
        events.push('capped')
        return capReport
    })
    vi.spyOn(capped, 'cappedFlush').mockImplementation((list) =>
        cappedFlush(list)
    )
    const stages: string[] = []
    const stageState = {
        read: null as FlushReadState | null,
        status: 'run' as FlushReadState['result']['status'],
        decision: {
            actions: [],
            snapped: [],
            disabled: false,
        } as FlushDecision,
        promise: normalReport as Promise<LayoutReport> | null,
        onApply: () => {
            // No apply mutation unless supplied by the test.
        },
    }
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
        reexpress: [],
        unowned: [],
        nodes: [],
        result: {
            get status() {
                stages.push('status')
                return stageState.status
            },
            actions: [],
            snapped: [],
            degraded: [],
            leads: new Map(),
            handoffs: new Map(),
            warnings: [],
            movers: 0,
        },
    }
    stageState.read = read
    const flushFrom = vi.fn((_entry: FlushEntry) => {
        events.push('from')
        stages.push('read')
        return stageState.read
    })
    const evaluate = vi.fn((_entry: FlushEntry, _read: FlushReadState) => {
        stages.push('outcome')
        return stageState.decision
    })
    const apply = vi.fn(
        (
            _entry: FlushEntry,
            _read: FlushReadState,
            _decision: FlushDecision
        ) => {
            stages.push('apply')
            stageState.onApply()
            return stageState.promise
        }
    )
    const ports: Ports = {
        runtime: { mode: 'animate' },
        fades: { holdFinishedFollower: vi.fn() },
        warn: vi.fn(),
        participants: {
            get closed() {
                events.push('closed')
                return state.closed
            },
            values() {
                events.push('values')
                return registry.values()
            },
        },
        scratch: {
            get flush() {
                events.push('scratch')
                return state.scratch
            },
        },
        evict() {
            events.push('evict')
            state.evictEffect()
        },
        captures: {
            consume() {
                events.push('consume')
                const value = state.cap
                state.cap = null
                return value
            },
        },
        dev: withDev
            ? {
                  flushStart() {
                      events.push('dev')
                  },
              }
            : null,
        frame: {
            prune: vi.fn(),
            get nodes() {
                events.push('nodes')
                return state.frame
            },
            clear() {
                events.push('clear')
                state.frame = []
            },
        },
        settling: {
            settle(p, cancelled) {
                events.push(`settle:${p.element.id}:${cancelled}`)
                // A departed drive is no longer available after settlement.
                // Also mutate its old record: a saved reference to the drive
                // would no longer describe what was drawn at t_k.
                p.drive!.origin = 900
                p.drive!.timeline = null
                p.drive = null
                state.frame = state.frame.filter((node) => node.p !== p)
                state.pending++
            },
        },
        tree: { pass: treePass },
        diagnostics: {
            subject: {},
            diagnose: vi.fn(),
            stageSnaps: vi.fn(),
            setParticipants(count) {
                events.push(`participants:${count}`)
                state.count = count
            },
        },
        writes: {
            commit() {
                events.push('commit')
                state.pending = 0
            },
        },
        realizer: {
            stop() {
                events.push('stop')
                state.running = false
            },
        },
        stats,
        config: {
            get maxParticipants() {
                events.push('max')
                return state.maxParticipants
            },
        },
        runs: {
            unresolved: vi.fn(() => []),
            resolveRun: vi.fn(),
            interrupt: vi.fn(),
            get touching() {
                events.push('touching')
                return state.touching
            },
            touch(p) {
                events.push(`touch:${p.element.id}`)
                state.touched.push(p)
            },
        },
        reads: { readAndPlan: flushFrom },
        outcome: { evaluate },
        apply: { run: apply },
    }
    const body = new FlushBody(ports)

    function expectScratchAndStats(tracks = statsBefore.tracks) {
        expect(scratch).toEqual(scratchBefore)
        expect(stats).toEqual({ ...statsBefore, tracks })
    }

    return {
        body,
        events,
        state,
        a,
        b,
        c,
        rest,
        ta,
        tb,
        frame,
        current,
        previous,
        cap,
        scratch,
        adopted,
        treePass,
        cappedFlush,
        flushFrom,
        normalReport,
        capReport,
        stages,
        stageState,
        read,
        evaluate,
        apply,
        expectScratchAndStats,
    }
}

afterEach(() => {
    vi.restoreAllMocks()
    document.body.replaceChildren()
})

const prelude = ['closed', 'scratch', 'evict', 'consume', 'dev', 'dom']
const departed = [
    'nodes',
    'nodes',
    'nodes',
    'values',
    'adopt:a',
    'settle:b:true',
    'adopt:c',
    'tree',
]

describe('FlushBody B0–B3', () => {
    it('returns disposed before scratch, eviction, capture or any other effect', async () => {
        const f = fixture()
        f.state.closed = true
        const report = f.body.run(17)
        expect(await report).toEqual({ status: 'disposed', snapped: [] })
        expect(f.events).toEqual(['closed'])
        expect(f.state.cap).toBe(f.cap)
        expect(f.state.frame).toBe(f.frame)
        expect(f.state.touched).toEqual([f.b])
        expect(f.state.pending).toBe(1)
        expect(f.state.running).toBe(true)
        expect(f.state.count).toBe(99)
        expect(f.b.drive?.origin).toBe(22)
        f.expectScratchAndStats()
        expect(f.flushFrom).not.toHaveBeenCalled()
        expect(f.cappedFlush).not.toHaveBeenCalled()
    })

    it('evicts, consumes and starts dev before the no-DOM exit, without touching the frame or scratch', async () => {
        const f = fixture()
        f.state.dom = false
        expect(await f.body.run(18)).toEqual({
            status: 'no-change',
            snapped: [],
        })
        expect(f.events).toEqual(prelude)
        expect(f.state.cap).toBeNull()
        expect(f.state.frame).toBe(f.frame)
        expect(f.state.touched).toEqual([f.b])
        expect(f.state.pending).toBe(1)
        expect(f.state.running).toBe(true)
        expect(f.state.count).toBe(99)
        expect(f.b.drive?.origin).toBe(22)
        f.expectScratchAndStats()
        expect(f.flushFrom).not.toHaveBeenCalled()
        expect(f.cappedFlush).not.toHaveBeenCalled()
    })

    it('samples the drawn state before settling, adopts only connected drives, and publishes the seven entry slots', () => {
        const f = fixture()
        const aDrive = f.a.drive!
        const cDrive = f.c.drive!
        const bDrive = f.b.drive!
        const result = f.body.run(19)
        expect(result).toBe(f.normalReport)
        expect(f.events).toEqual([
            ...prelude,
            ...departed,
            'participants:3',
            'max',
            'from',
        ])
        expect(f.treePass).toHaveBeenCalledExactlyOnceWith(f.previous)
        expect(f.adopted).toHaveBeenCalledTimes(2)
        expect(f.adopted).toHaveBeenNthCalledWith(
            1,
            f.a.element,
            aDrive.saved,
            aDrive.written
        )
        expect(f.adopted).toHaveBeenNthCalledWith(
            2,
            f.c.element,
            cDrive.saved,
            cDrive.written
        )
        expect(aDrive.saved.get('translate')).toEqual(['9px 0px', ''])
        expect(aDrive.written.has('translate')).toBe(false)
        expect(bDrive.saved.get('translate')).toEqual(['3px 0px', ''])
        expect(bDrive.written.get('translate')).toBe('1px 0px')
        expect(f.b.drive).toBeNull()
        expect(bDrive.origin).toBe(900)
        expect(bDrive.timeline).toBeNull()
        expect(f.state.frame).not.toBe(f.frame)
        expect(f.state.frame.map((node) => node.p)).toEqual([f.a, f.c, f.rest])
        expect(f.flushFrom).toHaveBeenCalledTimes(1)
        const entry = f.flushFrom.mock.calls[0]![0]
        expect(Object.keys(entry)).toEqual([
            'id',
            'scratch',
            'cap',
            'fresh',
            'drawnFrame',
            'drawnState',
            'topology',
        ])
        expect(entry.id).toBe(19)
        expect(entry.scratch).toBe(f.scratch)
        expect(entry.cap).toBe(f.cap)
        expect(entry.fresh).toBe(f.cap)
        expect(entry.drawnFrame).toBe(f.frame)
        expect(entry.topology).toBe(f.current)
        expect(entry.drawnState).toEqual([
            { origin: 11, timeline: f.ta },
            { origin: 22, timeline: f.tb },
            { origin: 33, timeline: null },
            { origin: null, timeline: null },
        ])
        expect(entry.drawnState[0]!.timeline).toBe(f.ta)
        expect(entry.drawnState[1]!.timeline).toBe(f.tb)
        expect(f.state.cap).toBeNull()
        expect(f.state.count).toBe(3)
        expect(f.state.touched).toEqual([f.b])
        expect(f.state.pending).toBe(2)
        expect(f.state.running).toBe(true)
        expect(f.cappedFlush).not.toHaveBeenCalled()
        f.expectScratchAndStats()
    })

    it('borrows scratch before eviction but consumes the capture and samples the frame after eviction', () => {
        const f = fixture()
        const nextScratch = new ReadScratch().flush
        const nextCapture = capture(f.current)
        const nextFrame = [f.frame[2]!]
        f.state.evictEffect = () => {
            f.state.scratch = nextScratch
            f.state.cap = nextCapture
            f.state.frame = nextFrame
        }
        f.body.run(20)
        const entry = f.flushFrom.mock.calls[0]![0]
        expect(entry.scratch).toBe(f.scratch)
        expect(entry.cap).toBe(nextCapture)
        expect(entry.fresh).toBe(nextCapture)
        expect(entry.drawnFrame).toBe(nextFrame)
        expect(entry.drawnState).toEqual([{ origin: 33, timeline: null }])
        expect(f.treePass).toHaveBeenCalledExactlyOnceWith(f.current)
        expect(f.state.cap).toBeNull()
        f.expectScratchAndStats()
    })

    it('with an empty live frame skips the departed-drive pass; absent capture passes undefined to the tree', () => {
        const f = fixture(false)
        f.state.cap = null
        const empty: FrameNode[] = []
        f.state.frame = empty
        expect(f.body.run(21)).toBe(f.normalReport)
        expect(f.events).toEqual([
            'closed',
            'scratch',
            'evict',
            'consume',
            'dom',
            'nodes',
            'nodes',
            'nodes',
            'tree',
            'participants:3',
            'max',
            'from',
        ])
        expect(f.treePass).toHaveBeenCalledExactlyOnceWith(undefined)
        expect(f.adopted).not.toHaveBeenCalled()
        expect(f.b.drive?.origin).toBe(22)
        const entry = f.flushFrom.mock.calls[0]![0]
        expect(entry.cap).toBeNull()
        expect(entry.fresh).toBeNull()
        expect(entry.drawnFrame).toBe(empty)
        expect(entry.drawnState).toEqual([])
        expect(f.state.frame).toBe(empty)
        expect(f.state.pending).toBe(1)
        expect(f.state.running).toBe(true)
        expect(f.state.touched).toEqual([f.b])
        f.expectScratchAndStats()
    })

    it('retains an aged capture as cap, not fresh; forwards its null tree unchanged', () => {
        const f = fixture()
        const aged = capture(null, true)
        f.state.cap = aged
        f.body.run(22)
        const entry = f.flushFrom.mock.calls[0]![0]
        expect(entry.cap).toBe(aged)
        expect(entry.fresh).toBeNull()
        expect(f.treePass).toHaveBeenCalledExactlyOnceWith(null)
        expect(f.state.cap).toBeNull()
    })

    it('empty topology wins over a latched cap, clearing frame, committing, stopping and zeroing only tracks in order', async () => {
        const f = fixture()
        const latched = capture(f.previous, true, true)
        f.state.cap = latched
        f.state.topology = topology([])
        expect(await f.body.run(23)).toEqual({
            status: 'no-change',
            snapped: [],
        })
        expect(f.events).toEqual([
            ...prelude,
            ...departed,
            'participants:0',
            'clear',
            'commit',
            'stop',
            'tracks:0',
        ])
        expect(f.treePass).toHaveBeenCalledExactlyOnceWith(f.previous)
        expect(f.state.cap).toBeNull()
        expect(f.state.frame).toEqual([])
        expect(f.state.count).toBe(0)
        expect(f.state.pending).toBe(0)
        expect(f.state.running).toBe(false)
        expect(f.state.touched).toEqual([f.b])
        f.expectScratchAndStats(0)
        expect(f.cappedFlush).not.toHaveBeenCalled()
        expect(f.flushFrom).not.toHaveBeenCalled()
    })

    it('latches the capture cap after the list shrinks and touches the exact current list before cappedFlush', () => {
        const f = fixture()
        const latched = capture(f.previous, true, true)
        f.state.cap = latched
        const small = topology([f.c])
        f.state.topology = small
        expect(f.body.run(24)).toBe(f.capReport)
        expect(f.events).toEqual([
            ...prelude,
            ...departed,
            'participants:1',
            'touching',
            'touch:c',
            'capped',
        ])
        expect(f.treePass).toHaveBeenCalledExactlyOnceWith(f.previous)
        expect(f.cappedFlush).toHaveBeenCalledExactlyOnceWith(small.list)
        expect(f.cappedFlush.mock.calls[0]![0]).toBe(small.list)
        expect(f.flushFrom).not.toHaveBeenCalled()
        expect(f.state.cap).toBeNull()
        expect(f.state.touched).toEqual([f.b, f.c])
        expect(f.state.count).toBe(1)
        expect(f.state.frame.map((node) => node.p)).toEqual([f.a, f.c, f.rest])
        expect(f.state.pending).toBe(2)
        expect(f.state.running).toBe(true)
        f.expectScratchAndStats()
    })

    it('caps by participant count even with no capture, touching in tree order only while touching is active', () => {
        const f = fixture()
        f.state.cap = null
        f.state.maxParticipants = 2
        expect(f.body.run(25)).toBe(f.capReport)
        expect(f.events).toEqual([
            ...prelude,
            ...departed,
            'participants:3',
            'max',
            'touching',
            'touch:a',
            'touch:c',
            'touch:rest',
            'capped',
        ])
        expect(f.cappedFlush.mock.calls[0]![0]).toBe(f.current.list)
        expect(f.state.touched).toEqual([f.b, f.a, f.c, f.rest])
        expect(f.state.pending).toBe(2)
        expect(f.state.running).toBe(true)
        expect(f.state.count).toBe(3)
        expect(f.flushFrom).not.toHaveBeenCalled()
        f.expectScratchAndStats()
    })

    it('does not touch the list on the cap path outside a touching transaction', () => {
        const f = fixture()
        f.state.maxParticipants = 2
        f.state.touching = false
        expect(f.body.run(26)).toBe(f.capReport)
        expect(f.events).toEqual([
            ...prelude,
            ...departed,
            'participants:3',
            'max',
            'touching',
            'capped',
        ])
        expect(f.state.cap).toBeNull()
        expect(f.state.touched).toEqual([f.b])
        expect(f.state.pending).toBe(2)
        expect(f.state.running).toBe(true)
        expect(f.cappedFlush.mock.calls[0]![0]).toBe(f.current.list)
        expect(f.flushFrom).not.toHaveBeenCalled()
        f.expectScratchAndStats()
    })

    it('publishes a distinct entry per normal flush, at exactly the participant limit', () => {
        const f = fixture()
        expect(f.body.run(27)).toBe(f.normalReport)
        const first = f.flushFrom.mock.calls[0]![0]
        expect(f.body.run(28)).toBe(f.normalReport)
        expect(f.flushFrom).toHaveBeenCalledTimes(2)
        const second = f.flushFrom.mock.calls[1]![0]
        expect(second).not.toBe(first)
        expect(first.id).toBe(27)
        expect(second.id).toBe(28)
        expect(first.cap).toBe(f.cap)
        expect(second.cap).toBeNull()
        expect(second.fresh).toBeNull()
        expect(second.scratch).toBe(first.scratch)
        expect(second.topology).toBe(first.topology)
        expect(f.cappedFlush).not.toHaveBeenCalled()
    })
})

describe('FlushBody normal stages and ladder', () => {
    it('passes the entry and read state by identity, samples capped before apply, and returns its promise unchanged', () => {
        const f = fixture()
        expect(f.body.run(31)).toBe(f.normalReport)
        const entry = f.flushFrom.mock.calls[0]![0]
        expect(f.evaluate).toHaveBeenCalledExactlyOnceWith(entry, f.read)
        expect(f.apply).toHaveBeenCalledExactlyOnceWith(
            entry,
            f.read,
            f.stageState.decision
        )
        expect(f.stages).toEqual(['read', 'outcome', 'status', 'apply'])
    })

    it('stops at a null read state', async () => {
        const f = fixture()
        f.stageState.read = null
        expect(await f.body.run(32)).toEqual({
            status: 'no-change',
            snapped: [],
        })
        expect(f.stages).toEqual(['read'])
        expect(f.evaluate).not.toHaveBeenCalled()
        expect(f.apply).not.toHaveBeenCalled()
    })

    it.each([
        ['capped', true, ['reduced', 'stale'], 'disabled'],
        ['capped', false, ['reduced', 'stale'], 'capped'],
        ['run', false, ['stale', 'reduced'], 'reduced'],
        ['run', false, ['stale'], 'stale'],
        ['run', false, [], 'no-change'],
    ] as const)('ladder for plan %s, disabled %s, snaps %j is %s', async (status, disabled, reasons, expected) => {
        const f = fixture()
        f.stageState.status = status
        f.stageState.decision = {
            actions: [],
            disabled,
            snapped: reasons.map((reason) => ({
                element: f.a.element,
                reason,
            })),
        }
        f.stageState.promise = null
        const report = await f.body.run(33)
        expect(report.status).toBe(expected)
        expect(report.snapped).toBe(f.stageState.decision.snapped)
        expect(f.stages).toEqual(['read', 'outcome', 'status', 'apply'])
    })

    it('derives capped before apply and reports an A7 append through the original array', async () => {
        const f = fixture()
        f.stageState.status = 'capped'
        f.stageState.promise = null
        const snapped = f.stageState.decision.snapped
        f.stageState.onApply = () => {
            f.stageState.status = 'run'
            snapped.push({ element: f.c.element, reason: 'unsupported' })
        }
        const report = await f.body.run(34)
        expect(report.status).toBe('capped')
        expect(report.snapped).toBe(snapped)
        expect(report.snapped).toEqual([
            { element: f.c.element, reason: 'unsupported' },
        ])
        expect(f.stages).toEqual(['read', 'outcome', 'status', 'apply'])
    })
})
