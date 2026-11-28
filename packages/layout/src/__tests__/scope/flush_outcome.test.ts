// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { flatTree, readTransform } from '../../dom'
import type { Box } from '../../geometry'
import type { Action, Plan, PlanNode } from '../../plan'
import { IDENTITY_POSE } from '../../scope/constants'
import { FlushOutcome } from '../../scope/flush/outcome'
import type { FlushEntry, FlushReadState } from '../../scope/flush/pass'
import * as diagnosticModule from '../../scope/ledger/diagnostics'
import { RunLedger } from '../../scope/ledger/runs'
import type {
    Capture,
    Drive,
    DriveHold,
    Geometry,
    Mutable,
    Participant,
    Run,
} from '../../scope/model'
import { ReadScratch } from '../../scope/read/scratch'
import { INSTANT_LAW, type Track } from '../../solve'
import {
    drive as makeDrive,
    geometry as makeGeometry,
    participant as makeParticipant,
} from './fixtures'

afterEach(() => vi.restoreAllMocks())

const NONE: Action = { kind: 'none' }
const STATIC: Action = { kind: 'static' }
const KEEP: Action = { kind: 'keep' }
const FOLLOW: Action = { kind: 'follow', lead: 0, start: false }
const START_FOLLOW: Action = { kind: 'follow', lead: 0, start: true }
const track: Track = {
    a: [0, 0, 100, 40],
    b: [20, 0, 100, 40],
    seed: [0, 0, 0, 0],
    delay: 0,
    fx: 0.5,
    fy: 0.5,
    law: { ...INSTANT_LAW, duration: 1 },
    anchor: null,
    moving: true,
}
const TRACK: Action = {
    kind: 'track',
    track,
    fadeLead: false,
    handoffFrom: undefined,
}
const box = (x = 0, y = 0, w = 100, h = 40): Box => ({ x, y, w, h })
const geometry = (a = box()): Geometry =>
    makeGeometry({
        a,
        box: a,
        ox: a.w / 2,
        oy: a.h / 2,
        authored: IDENTITY_POSE,
    })

function participant(order: number): Participant {
    return makeParticipant(document.createElement('div'), order)
}

function drive(run: Run | null = null): Drive {
    return makeDrive('track', { track, target: box(), elapsed: 0.2, run })
}

function run(id: number, ...nodes: Participant[]): Run {
    return {
        id,
        nodes: new Set(nodes),
        all: new Set(nodes),
        snapped: [],
        resolve: vi.fn(),
        done: false,
        resolved: false,
        pending: null,
    }
}

function planNode(parent: number, order: number): Mutable<PlanNode> {
    return {
        parent,
        order,
        a: box(),
        fx: 0.5,
        fy: 0.5,
        before: null,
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
        motion: {
            kind: 'spring',
            duration: 0.4,
            delay: 0,
            bounce: 0,
            maxDuration: null,
        },
        layoutId: null,
        crossfade: true,
        exiting: false,
        presenceOpacity: false,
        focusInside: false,
        unsupported: false,
        skip: false,
        optionsChanged: false,
        following: -1,
        measured: false,
        lateRegistered: false,
        scrollActive: false,
    }
}

function fixture(actions: readonly Action[], parents = actions.map(() => -1)) {
    const list = actions.map((_, i) => participant(i))
    const scratch = new ReadScratch().flush
    for (const parent of parents) {
        scratch.rects.push(box())
        scratch.offsets.push([101, 41])
        scratch.geometry.push(geometry())
        scratch.lastGeometry.push(geometry())
        scratch.lastBoxes.push(box())
        scratch.lastParent.push(list[parent] ?? null)
        scratch.unmeasured.push(false)
        scratch.why.push(null)
        scratch.bounds.push(undefined)
    }
    const nodes = parents.map(planNode)
    const styles = list.map(({ element }) =>
        Object.assign(element.style, {
            width: '100px',
            height: '40px',
            boxSizing: 'border-box',
        })
    )
    const log: string[] = []
    const styleOf = Object.assign(
        vi.fn((i: number) => {
            log.push(`style:${i}`)
            return styles[i]!
        }),
        {
            has: () => false,
            transform: (i: number) => readTransform(styles[i]!),
        }
    )
    const result: Mutable<Plan> = {
        status: 'run',
        actions,
        snapped: [],
        degraded: [],
        leads: new Map(),
        handoffs: new Map(),
        warnings: [],
        movers: 0,
    }
    const read: Mutable<FlushReadState> = {
        focusChain: null,
        anyHold: false,
        anyRide: false,
        stale: false,
        engine: {
            poses: new Map(),
            rates: new Map(),
            poseRates: new Map(),
            moving: new Set(),
        },
        frozen: new Map(),
        anchorFallback: false,
        styleOf,
        velocity: new Map(),
        reduced: 'none',
        reexpress: actions.map(() => null),
        unowned: actions.map(() => null),
        nodes,
        result,
    }
    const capture = (aged = false): Capture => ({
        live: !aged,
        aged,
        capped: false,
        disarm: vi.fn(),
        rects: new Map(),
        registeredThrough: list.length,
        added: new Set(),
        unsupported: new Map(),
        radius: new Map(),
        engine: read.engine,
        support: null,
        scrolling: new Map(),
        flat: new Map(),
        tree: null,
    })
    const entry: Mutable<FlushEntry> = {
        id: 1,
        scratch,
        cap: null,
        fresh: null,
        drawnFrame: [],
        drawnState: [],
        topology: {
            list,
            parents,
            index: new Map(list.map((p, i) => [p, i])),
            flat: parents.map((i) => list[i]?.element ?? null),
            tree: flatTree(new Map()),
        },
    }
    const registry = new Map(list.map((p) => [p.element, p]))
    const ledger = new RunLedger()
    // Interrupt still issues its real resolveRun command through the ledger.
    const interruptReal = ledger.interrupt.bind(ledger)
    const interrupt = vi.spyOn(ledger, 'interrupt').mockImplementation((r) => {
        log.push(`interrupt:${r?.id}`)
        interruptReal(r)
    })
    const resolveReal = ledger.resolveRun.bind(ledger)
    const resolveRun = vi
        .spyOn(ledger, 'resolveRun')
        .mockImplementation((r, status, snapped) => {
            log.push(`resolve:${r.id}:${status}`)
            resolveReal(r, status, snapped)
        })
    const unresolved = vi.spyOn(ledger, 'unresolved')
    const mode: { value: 'animate' | 'snap' } = { value: 'animate' }
    const config = { threshold: 1, maxNodes: 2 }
    const subject = {}
    const ports = {
        runtime: {
            get mode() {
                log.push('mode')
                return mode.value
            },
        },
        participants: {
            values: vi.fn(() => {
                log.push('values')
                return registry.values()
            }),
            get: vi.fn((e: HTMLElement) => registry.get(e)),
        },
        runs: ledger,
        settling: {
            invalidateHold: vi.fn((p: Participant) => {
                const hold = p.hold
                if (hold) {
                    hold.state = 'invalidated'
                    hold.outcome.settle('invalidated')
                }
                log.push(`invalidate:${p.order}`)
                p.hold = null
            }),
            settle: vi.fn((p: Participant) => {
                log.push(`settle:${p.order}`)
                p.drive = null
            }),
        },
        config,
        diagnostics: {
            subject,
            diagnose:
                vi.fn<
                    ConstructorParameters<
                        typeof FlushOutcome
                    >[0]['diagnostics']['diagnose']
                >(),
        },
    }
    const warn = vi
        .spyOn(diagnosticModule, 'warn')
        .mockImplementation(() => undefined)
    const outcome = new FlushOutcome(ports)
    function hold(p: Participant, state: DriveHold['state'] = 'held') {
        const h = {
            state,
            outcome: {
                settle: vi.fn(() => log.push(`hold:${p.order}`)),
            },
        } as unknown as DriveHold
        p.hold = h
        return h
    }
    const snap = (i: number, reason: Plan['snapped'][number]['reason']) => ({
        element: list[i]!.element,
        reason,
    })
    return {
        list,
        scratch,
        nodes,
        styles,
        styleOf,
        log,
        entry,
        read,
        result,
        registry,
        ledger,
        interrupt,
        resolveRun,
        unresolved,
        mode,
        config,
        subject,
        ports,
        warn,
        hold,
        snap,
        capture,
        evaluate: () => outcome.evaluate(entry, read),
    }
}

describe('FlushOutcome', () => {
    it('keeps ordinary actions, maps snaps once and publishes the mutable array itself', () => {
        const f = fixture([TRACK, STATIC])
        const planned = [{ index: 1, reason: 'unsupported' as const }]
        f.result.snapped = planned
        const map = vi.spyOn(planned, 'map')
        const d = f.evaluate()
        expect(d.actions).toBe(f.result.actions)
        expect(d.disabled).toBe(false)
        expect(d.snapped).toBe(map.mock.results[0]!.value)
        expect(map).toHaveBeenCalledTimes(1)
        expect(d.snapped).toEqual([f.snap(1, 'unsupported')])
        d.snapped.push(f.snap(0, 'disabled'))
        expect(d.snapped).toBe(map.mock.results[0]!.value)
        expect(planned).toEqual([{ index: 1, reason: 'unsupported' }])
        expect(f.log).toEqual(['mode'])
    })

    it('reads runtime mode at evaluation; disables only track, keep and follow movers', () => {
        const f = fixture([TRACK, KEEP, FOLLOW, STATIC, NONE])
        f.result.snapped = [{ index: 4, reason: 'unsupported' }]
        f.mode.value = 'snap'
        const d = f.evaluate()
        expect(d.disabled).toBe(true)
        expect(d.actions).toEqual(f.list.map(() => NONE))
        expect(d.snapped).toEqual([
            f.snap(4, 'unsupported'),
            f.snap(0, 'disabled'),
            f.snap(1, 'disabled'),
            f.snap(2, 'disabled'),
        ])
        expect(f.ports.diagnostics.diagnose.mock.calls).toEqual([
            ['unsupported-geometry', 'snap', f.snap(4, 'unsupported')],
            ['runtime-disabled', 'snap', f.snap(0, 'disabled')],
            ['runtime-disabled', 'snap', f.snap(1, 'disabled')],
            ['runtime-disabled', 'snap', f.snap(2, 'disabled')],
            ['capture-less-flush', 'snap'],
        ])
        expect(f.ports.participants.values).not.toHaveBeenCalled()
    })

    it('keeps the disabled action array without a second rewrite under reduced jump', () => {
        const actions = [TRACK, KEEP, START_FOLLOW, STATIC]
        const f = fixture(actions)
        const map = vi.spyOn(actions, 'map')
        f.mode.value = 'snap'
        f.read.reduced = 'jump'
        const d = f.evaluate()
        expect(d.disabled).toBe(true)
        expect(d.snapped).toEqual([
            f.snap(0, 'disabled'),
            f.snap(1, 'disabled'),
            f.snap(2, 'disabled'),
        ])
        expect(d.actions).toEqual([NONE, NONE, NONE, NONE])
        expect(map).toHaveBeenCalledTimes(1)
        expect(d.actions).toBe(map.mock.results[0]!.value)
    })

    it('does not disable or replace actions when runtime snap has no movers', () => {
        const f = fixture([STATIC, NONE])
        f.mode.value = 'snap'
        const d = f.evaluate()
        expect(d.disabled).toBe(false)
        expect(d.actions).toBe(f.result.actions)
        expect(d.snapped).toEqual([])
        expect(f.unresolved).not.toHaveBeenCalled()
    })

    it('runtime-disabled supersedes only capped entries in cap-plan order', () => {
        const f = fixture([NONE, NONE, NONE])
        f.result.status = 'capped'
        f.result.snapped = [
            { index: 2, reason: 'capped' },
            { index: 1, reason: 'unsupported' },
            { index: 0, reason: 'capped' },
        ]
        f.result.degraded = [{ index: 0, reason: 'handoff-scroll-active' }]
        f.mode.value = 'snap'
        f.read.reduced = 'jump'
        const map = vi.spyOn(f.result.snapped, 'map')
        const d = f.evaluate()
        expect(d.snapped).toBe(map.mock.results[0]!.value)
        expect(d.disabled).toBe(true)
        expect(d.snapped).toEqual([
            f.snap(1, 'unsupported'),
            f.snap(2, 'disabled'),
            f.snap(0, 'disabled'),
        ])
        expect(f.ports.participants.values).not.toHaveBeenCalled()
        expect(
            f.ports.diagnostics.diagnose.mock.calls.map(([code]) => code)
        ).toEqual([
            'unsupported-geometry',
            'runtime-disabled',
            'runtime-disabled',
            'capture-less-flush',
        ])
    })

    it('interrupts registered runs before invalidating holds and settling owners and riders', () => {
        const f = fixture([NONE, NONE, NONE, NONE, NONE])
        f.result.status = 'capped'
        f.read.reduced = 'jump'
        f.result.snapped = [{ index: 0, reason: 'capped' }]
        const [a, b, c, d, e] = f.list as [
            Participant,
            Participant,
            Participant,
            Participant,
            Participant,
        ]
        const outside = participant(9)
        f.registry.set(outside.element, outside)
        const old = run(1, a, b)
        const external = run(2, outside)
        const detached = run(3, c)
        f.ledger.track(old)
        f.ledger.track(external)
        f.ledger.track(detached)
        f.ledger.defer()
        a.drive = drive(old)
        b.drive = drive(old)
        outside.drive = drive(external)
        const h = f.hold(a)
        b.ride = h
        const released = f.hold(c, 'released')
        const dead = f.hold(d, 'invalidated')
        e.ride = h
        const decision = f.evaluate()
        expect(decision.disabled).toBe(false)
        expect(decision.snapped).toEqual([f.snap(0, 'capped')])
        expect(f.log).toEqual([
            'mode',
            'values',
            'interrupt:1',
            'resolve:1:interrupted',
            'interrupt:2',
            'resolve:2:interrupted',
            'hold:0',
            'invalidate:0',
            'settle:0',
            'hold:2',
            'invalidate:2',
            'settle:1',
        ])
        expect(h.state).toBe('invalidated')
        expect(released.state).toBe('invalidated')
        expect(dead.outcome.settle).not.toHaveBeenCalled()
        expect(a.hold).toBeNull()
        expect(c.hold).toBeNull()
        expect(d.hold).toBe(dead)
        expect(a.drive).toBeNull()
        expect(b.drive).toBeNull()
        expect(b.ride).toBeNull()
        expect(e.ride).toBeNull()
        expect(outside.drive!.run).toBeNull()
        expect(old.pending?.status).toBe('interrupted')
        expect(external.pending?.status).toBe('interrupted')
        expect(detached.pending).toBeNull()
        expect(f.unresolved).not.toHaveBeenCalled()
    })

    it('resolves each unresolved run disabled with its own current nodes, skipping already resolved runs', () => {
        const f = fixture([TRACK, KEEP, NONE])
        const [a, b, c] = f.list as [Participant, Participant, Participant]
        const first = run(1, a, c)
        const second = run(2, b)
        const done = run(3, a)
        done.resolved = true
        f.ledger.track(first)
        f.ledger.track(second)
        f.ledger.defer()
        f.unresolved.mockReturnValue([first, done, second])
        f.mode.value = 'snap'
        f.evaluate()
        expect(f.log).toEqual([
            'mode',
            'resolve:1:disabled',
            'resolve:2:disabled',
        ])
        expect(f.resolveRun.mock.calls).toEqual([
            [first, 'disabled', [f.snap(0, 'disabled'), f.snap(2, 'disabled')]],
            [second, 'disabled', [f.snap(1, 'disabled')]],
        ])
        expect(done.pending).toBeNull()
        expect(f.interrupt).not.toHaveBeenCalled()
        expect(f.ports.settling.settle).not.toHaveBeenCalled()
    })

    it.each([
        true,
        false,
    ])('repairs the existing validity mask only with fresh capture (%s)', (fresh) => {
        const f = fixture([NONE, NONE, NONE, NONE])
        f.scratch.unmeasured.fill(true)
        const mask = f.scratch.unmeasured
        f.result.handoffs = new Map([
            [0, -1],
            [1, 3],
        ])
        f.result.degraded = [{ index: 2, reason: 'handoff-scroll-active' }]
        f.entry.cap = f.capture(!fresh)
        f.entry.fresh = fresh ? f.entry.cap : null
        f.read.stale = true
        f.evaluate()
        expect(f.scratch.unmeasured).toBe(mask)
        expect(mask).toEqual(
            fresh ? [false, false, false, true] : [true, true, true, true]
        )
    })

    it('reduced jump reports all movers but retains only a newly starting follower', () => {
        const f = fixture([TRACK, KEEP, FOLLOW, START_FOLLOW, STATIC, NONE])
        f.read.reduced = 'jump'
        f.read.stale = true
        f.scratch.unmeasured[5] = true
        f.scratch.lastBoxes[5] = null
        const planned = [{ index: 4, reason: 'unsupported' as const }]
        f.result.snapped = planned
        const map = vi.spyOn(planned, 'map')
        const d = f.evaluate()
        expect(d.snapped).toBe(map.mock.results[0]!.value)
        expect(d.disabled).toBe(false)
        expect(d.actions).toEqual([NONE, NONE, NONE, START_FOLLOW, NONE, NONE])
        expect(d.actions[3]).toBe(START_FOLLOW)
        expect(d.snapped).toEqual([
            f.snap(4, 'unsupported'),
            ...[0, 1, 2, 3].map((i) => f.snap(i, 'reduced')),
            f.snap(5, 'stale'),
        ])
        expect(f.result.actions).toEqual([
            TRACK,
            KEEP,
            FOLLOW,
            START_FOLLOW,
            STATIC,
            NONE,
        ])
    })

    it('stale indices use original actions, skip valid/covered/skipped nodes and propagate a reported lead to its follower', () => {
        const f = fixture([
            NONE,
            STATIC,
            KEEP,
            FOLLOW,
            NONE,
            NONE,
            NONE,
            { kind: 'follow', lead: 1, start: false },
            TRACK,
        ])
        f.read.stale = true
        f.entry.cap = f.capture(true)
        f.scratch.unmeasured.fill(true)
        f.scratch.unmeasured[3] = false
        f.scratch.unmeasured[4] = false
        f.scratch.lastBoxes[0] = null
        f.entry.cap.rects.set(f.list[1]!, box())
        f.scratch.lastBoxes[1] = box(-100)
        f.nodes[5]!.skip = true
        // The original track action takes the non-keep/non-follow branch.
        f.scratch.lastBoxes[8] = null
        f.result.snapped = [{ index: 6, reason: 'unsupported' }]
        expect(f.evaluate().snapped).toEqual([
            f.snap(6, 'unsupported'),
            f.snap(0, 'stale'),
            f.snap(2, 'stale'),
            f.snap(3, 'stale'),
            f.snap(8, 'stale'),
        ])
        expect(f.ports.diagnostics.diagnose.mock.calls.slice(-4)).toEqual([
            ['capture-aged', 'snap', f.snap(0, 'stale')],
            ['capture-aged', 'snap', f.snap(2, 'stale')],
            ['capture-aged', 'snap', f.snap(3, 'stale')],
            ['capture-aged', 'snap', f.snap(8, 'stale')],
        ])
        expect(f.styleOf).not.toHaveBeenCalled()
    })

    it('with a fresh capture uses lastBoxes rather than the capture box, and reports the exact threshold', () => {
        const f = fixture([NONE, STATIC, NONE])
        f.read.stale = true
        f.entry.cap = f.capture()
        f.entry.fresh = f.entry.cap
        f.scratch.unmeasured.fill(true)
        f.entry.cap.rects.set(f.list[0]!, box())
        f.scratch.lastBoxes[0] = box(-1)
        f.scratch.lastBoxes[1] = box(-0.5)
        f.scratch.lastBoxes[2] = null
        expect(f.evaluate().snapped).toEqual([
            f.snap(0, 'stale'),
            f.snap(2, 'stale'),
        ])
        expect(f.ports.diagnostics.diagnose.mock.calls).toEqual([
            ['capture-less-flush', 'snap', f.snap(0, 'stale')],
            ['capture-less-flush', 'snap', f.snap(2, 'stale')],
        ])
    })

    it.each([
        {
            offsets: [101, 41],
            width: '100px',
            height: '40px',
            exact: true,
            delta: 0.25,
            reports: false,
            reads: 0,
        },
        {
            offsets: [101, 41],
            width: '100px',
            height: '40px',
            exact: true,
            delta: 0.5,
            reports: true,
            reads: 0,
        },
        {
            offsets: [1, 1],
            width: '100px',
            height: '40px',
            exact: true,
            delta: 0.25,
            reports: false,
            reads: 1,
        },
        {
            offsets: [101, 1],
            width: '100px',
            height: '0px',
            exact: true,
            delta: 0,
            reports: true,
            reads: 1,
        },
        {
            offsets: [101, 41],
            width: '100px',
            height: '40px',
            exact: false,
            delta: 0.25,
            reports: true,
            reads: 0,
        },
    ])('bounds a kept child with $offsets, exact=$exact, delta=$delta, height=$height', ({
        offsets,
        width,
        height,
        exact,
        delta,
        reports,
        reads,
    }) => {
        const f = fixture([NONE, KEEP], [-1, 0])
        f.read.stale = true
        f.scratch.unmeasured[1] = true
        f.scratch.offsets[0] = [offsets[0]!, offsets[1]!]
        f.styles[0]!.width = width
        f.styles[0]!.height = height
        f.scratch.geometry[1] = geometry(box(delta))
        f.read.reexpress[1] = { dx: delta, dy: 0, exact, path: 'translate' }
        expect(f.evaluate().snapped).toEqual(
            reports ? [f.snap(1, 'stale')] : []
        )
        expect(f.styleOf).toHaveBeenCalledTimes(reads)
        if (reads) expect(f.styleOf).toHaveBeenCalledWith(0)
    })

    it('uses a live parent drive and memoizes the recursive bound', () => {
        const f = fixture([KEEP, KEEP], [-1, 0])
        f.read.stale = true
        f.scratch.unmeasured.fill(true)
        f.list[0]!.drive = drive()
        f.scratch.geometry[0] = geometry(box(2))
        f.scratch.geometry[1] = geometry(box(2))
        f.read.reexpress.fill({ dx: 2, dy: 0, exact: true, path: 'translate' })
        expect(f.evaluate().snapped).toEqual([
            f.snap(0, 'stale'),
            f.snap(1, 'stale'),
        ])
        expect(f.scratch.bounds).toEqual([2, 2])
    })

    it('asks runs(parent.drive) after O2 settled the parent, not before', () => {
        // Hand-built cap/keep combination isolates the lazy dependency from
        // the planner: the cap normally replaces all actions with none.
        const f = fixture([NONE, KEEP], [-1, 0])
        f.result.status = 'capped'
        f.read.stale = true
        f.scratch.unmeasured[1] = true
        f.list[0]!.drive = drive()
        f.hold(f.list[0]!)
        f.scratch.lastParent[0] = f.list[1]!
        f.scratch.offsets[0] = [1, 1]
        f.read.reexpress[1] = { dx: 0, dy: 0, exact: true, path: 'unchanged' }
        expect(f.evaluate().snapped).toEqual([])
        expect(f.log).toEqual([
            'mode',
            'values',
            'hold:0',
            'invalidate:0',
            'settle:0',
            'style:0',
        ])
        expect(f.scratch.bounds).toEqual([undefined, 0])
    })

    it('emits snap warnings before typed diagnostics and the focus warning at its base position', () => {
        const f = fixture([NONE, NONE, NONE, NONE, NONE, NONE])
        f.result.status = 'capped'
        f.read.stale = true
        f.scratch.unmeasured[5] = true
        f.scratch.lastBoxes[5] = null
        f.scratch.why[0] = 'skew'
        f.result.snapped = [
            { index: 0, reason: 'unsupported' },
            { index: 2, reason: 'capped' },
            { index: 1, reason: 'unsupported' },
        ]
        f.result.warnings = [{ kind: 'spring-timeout', index: 1, settleMs: 42 }]
        f.result.degraded = [
            { index: 3, reason: 'handoff-scroll-active' },
            { index: 4, reason: 'focus-in-follower' },
        ]
        f.config.maxNodes = 7
        f.evaluate()
        expect(f.warn.mock.calls).toEqual([
            [
                'ANI_DEV_LAYOUT_UNSUPPORTED',
                f.list[0]!.element,
                'a participant cannot be animated exactly and snaps (skew).',
            ],
            [
                'ANI_DEV_LAYOUT_MOVER_CAP',
                f.subject,
                'more than 7 visible participants moved at once; the change snaps. Raise maxNodes or narrow the scope.',
            ],
            [
                'ANI_DEV_LAYOUT_UNSUPPORTED',
                f.list[1]!.element,
                'a participant cannot be animated exactly and snaps (unsupported).',
            ],
            [
                'ANI_DEV_LAYOUT_STALE',
                f.subject,
                'no valid measurement of what was presented (capture-less or aged flush), so participants that moved appear at their new layout without motion. Call capture() (or update()) in the task that changes the DOM.',
            ],
            [
                'ANI_DEV_LAYOUT_FOCUS_IN_FOLLOWER',
                f.list[4]!.element,
                'focus is inside the departing element of a layoutId handoff, so the pair does not animate (§8): the new element appears in place. Move focus out of it in the same commit (for example into the new element, from a layout effect).',
            ],
        ])
        const diagnose = f.ports.diagnostics.diagnose
        expect(diagnose.mock.calls).toEqual([
            [
                'spring-timeout',
                'snap',
                { ...f.snap(1, 'unsupported'), springSettleMs: 42 },
            ],
            ['unsupported-geometry', 'snap', f.snap(0, 'unsupported')],
            ['mover-cap', 'snap'],
            ['handoff-scroll-active', 'enter', { element: f.list[3]!.element }],
            ['focus-in-follower', 'none', { element: f.list[4]!.element }],
            ['capture-less-flush', 'snap', f.snap(5, 'stale')],
        ])
        expect(f.warn.mock.invocationCallOrder[3]).toBeLessThan(
            diagnose.mock.invocationCallOrder[0]!
        )
        expect(diagnose.mock.invocationCallOrder[3]).toBeLessThan(
            f.warn.mock.invocationCallOrder[4]!
        )
        expect(f.warn.mock.invocationCallOrder[4]).toBeLessThan(
            diagnose.mock.invocationCallOrder[4]!
        )
    })

    it.each([
        false,
        true,
    ])('emits the capture-wide diagnostic with no stale nodes (aged=%s)', (aged) => {
        const f = fixture([NONE])
        f.entry.cap = aged ? f.capture(true) : null
        expect(f.evaluate().snapped).toEqual([])
        expect(f.ports.diagnostics.diagnose.mock.calls).toEqual([
            [aged ? 'capture-aged' : 'capture-less-flush', 'snap'],
        ])
    })
})
