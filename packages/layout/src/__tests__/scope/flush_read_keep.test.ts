// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { flatTree } from '../../dom'
import { type Box, IDENTITY_MAP } from '../../geometry'
import { IDENTITY_MATRIX } from '../../scope/constants'
import type { FlushEntry } from '../../scope/flush/pass'
import { keepShortcut, recoverPresented } from '../../scope/flush/read/keep'
import type {
    Capture,
    Drive,
    DriveHold,
    EngineState,
    FrameNode,
    Geometry,
    Participant,
    ParticipantTree,
    Timeline,
} from '../../scope/model'
import { ReadScratch } from '../../scope/read/scratch'
import { type BoxVelocity, INSTANT_LAW, type Track } from '../../solve'

const box = (x = 0, y = 0, w = 40, h = 20): Box => ({ x, y, w, h })

function geometry(): Geometry {
    return {
        a: box(),
        box: box(),
        ox: 20,
        oy: 10,
        fx: 0.5,
        fy: 0.5,
        inner: IDENTITY_MAP,
        rest: IDENTITY_MAP,
        authored: { tx: 0, ty: 0, sx: 1, sy: 1 },
        matrix: IDENTITY_MATRIX,
        radius: null,
        radiusSource: null,
        unsupported: null,
    }
}

function participant(order: number): Participant {
    return {
        element: document.createElement('div'),
        order,
        options: {},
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

const track: Track = {
    b: [20, 10, 40, 20],
    a: [28, 10, 40, 20],
    seed: [0, 0, 0, 0],
    delay: 0,
    fx: 0.5,
    fy: 0.5,
    law: INSTANT_LAW,
    anchor: null,
    moving: true,
}

function drive(): Drive {
    return {
        kind: 'track',
        track,
        target: box(8),
        timeline: null,
        elapsed: 0,
        origin: null,
        fade: null,
        frozen: null,
        radiusBlend: null,
        lead: null,
        saved: new Map(),
        authored: geometry().authored,
        radius: null,
        mode: 'none',
        run: null,
        release: null,
        written: new Map(),
        inert: null,
    }
}

function node(p: Participant, parent = -1, g = geometry()): FrameNode {
    return {
        p,
        parent,
        geometry: g,
        ancestry: new Map(),
        solveNode: null,
        solved: null,
    }
}

function fixture(parents: number[]) {
    const list = parents.map((_, i) => participant(i + 1))
    const topology: ParticipantTree = {
        list,
        parents,
        index: new Map(list.map((p, i) => [p, i])),
        flat: list.map(() => null),
        tree: flatTree(new Map()),
    }
    const engine: EngineState = {
        poses: new Map(),
        poseRates: new Map(),
        rates: new Map(),
        moving: new Set(),
    }
    const scrolling = new Map<Participant, readonly EventTarget[]>()
    const capture: Capture = {
        live: true,
        aged: false,
        capped: false,
        disarm: () => {
            // Not used by this read operation.
        },
        rects: new Map(list.map((p) => [p, box()])),
        registeredThrough: list.length,
        added: new Set(),
        unsupported: new Map(),
        radius: new Map(),
        engine,
        support: null,
        scrolling,
        flat: new Map(),
        tree: topology,
    }
    const scratch = new ReadScratch().flush
    scratch.rects.push(...list.map(() => box(8)))
    scratch.unmeasured.push(...list.map(() => false))
    const entry: {
        fresh: Capture | null
        topology: ParticipantTree
        scratch: FlushEntry['scratch']
    } = { fresh: capture, topology, scratch }
    return { list, entry, capture, engine, scrolling }
}

function shortcutFixture(parents = [-1]) {
    const f = fixture(parents)
    const nodes = f.list.map((p, i) => {
        p.drive = drive()
        p.parent = parents[i]! >= 0 ? f.list[parents[i]!]! : null
        return node(p, parents[i]!)
    })
    return {
        ...f,
        frame: { nodes },
        stale: false,
        unowned: f.list.map(() => null) as (string | null)[],
        history: { hasRetained: false },
        roots: { sharedCount: 0 },
        config: { threshold: 4 },
    }
}

type ShortcutFixture = ReturnType<typeof shortcutFixture>

function shortcut(f: ShortcutFixture): boolean {
    return keepShortcut(
        f.entry,
        f.stale,
        f.unowned,
        f.frame,
        f.history,
        f.roots,
        f.config
    )
}

// The shortcut inspects only non-nullness of these hold/timeline fields.
const nodeGuards: { name: string; change: (n: FrameNode) => void }[] = [
    {
        name: 'presence ancestry',
        change: (n) => {
            n.ancestry = new Map([[n.p, IDENTITY_MATRIX]])
        },
    },
    {
        name: 'hold (even invalidated)',
        change: (n) => {
            n.p.hold = { state: 'invalidated' } as DriveHold
        },
    },
    {
        name: 'ride',
        change: (n) => {
            n.p.ride = { state: 'held' } as DriveHold
        },
    },
    {
        name: 'no drive',
        change: (n) => {
            n.p.drive = null
        },
    },
    {
        name: 'non-track drive',
        change: (n) => {
            n.p.drive!.kind = 'static'
        },
    },
    {
        name: 'timeline',
        change: (n) => {
            n.p.drive!.timeline = { done: false } as Timeline
        },
    },
    {
        name: 'fade',
        change: (n) => {
            n.p.drive!.fade = {
                role: 'lead',
                from: 0,
                elapsed: 0,
                origin: null,
                law: INSTANT_LAW,
            }
        },
    },
    {
        name: 'radius blend',
        change: (n) => {
            n.p.drive!.radiusBlend = { from: [0], to: [1] }
        },
    },
    {
        name: 'lead',
        change: (n) => {
            n.p.drive!.lead = n.p
        },
    },
    {
        name: 'no track',
        change: (n) => {
            n.p.drive!.track = null
        },
    },
    {
        name: 'anchor',
        change: (n) => {
            n.p.drive!.track = {
                ...track,
                anchor: {
                    u: 0,
                    v: 0,
                    fromX: 0,
                    fromY: 0,
                    toX: 1,
                    toY: 1,
                    seedX: 0,
                    seedY: 0,
                },
            }
        },
    },
]

describe('scope/flush/keepShortcut', () => {
    it('accepts plain top-level and nested running tracks with measured jumps', () => {
        expect(shortcut(shortcutFixture())).toBe(true)
        expect(shortcut(shortcutFixture([-1, 0, 1, -1]))).toBe(true)
    })

    const guards: { name: string; change: (f: ShortcutFixture) => void }[] = [
        {
            name: 'no fresh capture',
            change: (f) => {
                f.entry.fresh = null
            },
        },
        {
            name: 'empty frame',
            change: (f) => {
                f.frame.nodes = []
            },
        },
        {
            name: 'stale',
            change: (f) => {
                f.stale = true
            },
        },
        {
            name: 'scrolling capture',
            change: (f) => {
                f.scrolling.set(f.list[0]!, [])
            },
        },
        {
            name: 'retained history',
            change: (f) => {
                f.history.hasRetained = true
            },
        },
        {
            name: 'shared roots',
            change: (f) => {
                f.roots.sharedCount = 1
            },
        },
        {
            name: 'missing participant index',
            change: (f) => {
                f.entry.topology.index.delete(f.list[0]!)
            },
        },
        {
            name: 'missing B',
            change: (f) => {
                f.capture.rects.delete(f.list[0]!)
            },
        },
        {
            name: 'unmeasured',
            change: (f) => {
                f.entry.scratch.unmeasured[0] = true
            },
        },
        {
            name: 'unowned',
            change: (f) => {
                f.unowned[0] = 'transform'
            },
        },
        {
            name: 'key changed',
            change: (f) => {
                f.list[0]!.keyChanged = true
            },
        },
    ]

    it.each(guards)('rejects $name independently', ({ change }) => {
        const f = shortcutFixture()
        expect(shortcut(f)).toBe(true)
        change(f)
        expect(shortcut(f)).toBe(false)
    })

    it.each(nodeGuards)('rejects own $name independently', ({ change }) => {
        const f = shortcutFixture()
        expect(shortcut(f)).toBe(true)
        change(f.frame.nodes[0]!)
        expect(shortcut(f)).toBe(false)
    })

    it.each(nodeGuards)('rechecks participant parent $name', ({ change }) => {
        const f = shortcutFixture([-1, 0])
        expect(shortcut(f)).toBe(true)
        const parent = f.frame.nodes[0]!
        const rect = f.entry.scratch.rects[1]!
        // The parent has already passed its own guard when the child is
        // examined. Expose the changed live parent at the nested guard,
        // rather than letting its own earlier guard mask this branch.
        f.entry.scratch.rects[1] = {
            ...rect,
            get w() {
                change(parent)
                return rect.w
            },
        }
        expect(shortcut(f)).toBe(false)
    })

    it.each([
        { name: 'no jump', rect: box(), expected: false },
        {
            name: 'both axes below threshold',
            rect: box(3, -3),
            expected: false,
        },
        { name: 'positive x equality', rect: box(4), expected: true },
        { name: 'negative x equality', rect: box(-4), expected: true },
        { name: 'positive y equality', rect: box(0, 4), expected: true },
        { name: 'negative y equality', rect: box(0, -4), expected: true },
        { name: 'small size changes', rect: box(8, 0, 43, 17), expected: true },
        {
            name: 'width grows by threshold',
            rect: box(8, 0, 44),
            expected: false,
        },
        {
            name: 'width shrinks by threshold',
            rect: box(8, 0, 36),
            expected: false,
        },
        {
            name: 'height grows by threshold',
            rect: box(8, 0, 40, 24),
            expected: false,
        },
        {
            name: 'height shrinks by threshold',
            rect: box(8, 0, 40, 16),
            expected: false,
        },
    ])('uses per-axis threshold: $name', ({ rect, expected }) => {
        const f = shortcutFixture()
        f.entry.scratch.rects[0] = rect
        expect(shortcut(f)).toBe(expected)
    })

    it('requires every running frame node to jump and uses the supplied threshold', () => {
        const f = shortcutFixture([-1, -1])
        f.entry.scratch.rects[1] = box(3)
        expect(shortcut(f)).toBe(false)
        f.config.threshold = 3
        expect(shortcut(f)).toBe(true)
        f.config.threshold = 9
        expect(shortcut(f)).toBe(false)
    })

    it('does not require an undriven participant outside the frame to jump', () => {
        const f = shortcutFixture([-1, -1])
        f.frame.nodes.pop()
        f.list[1]!.drive = null
        f.entry.scratch.rects[1] = box()
        expect(shortcut(f)).toBe(true)
    })
})

describe('scope/flush/recoverPresented', () => {
    it('recovers captured CSS and frozen origin through actual parent scales, and overwrites velocity with the product rule', () => {
        const { list, entry, capture, engine } = fixture([-1, 0])
        const parent = list[0]!
        const child = list[1]!
        const parentNow: Geometry = {
            ...geometry(),
            // Current A's origin/size differ from the captured CSS and
            // the frozen fractions (.25, .75).
            box: box(64, 184, 160, 80),
            ox: 140,
            oy: 220,
            inner: { x: { k: 2, b: -136 }, y: { k: 2, b: -216 } },
            authored: { tx: 2, ty: 3, sx: 2, sy: 1 },
            matrix: { ...IDENTITY_MATRIX, a: 1, d: 2, e: 1, f: 1 },
        }
        const childNow: Geometry = {
            ...geometry(),
            box: box(11, -7, 20, 40),
            oy: 5,
            fy: 0.25,
            inner: { x: { k: 0.5, b: 11 }, y: { k: 2, b: -7 } },
            authored: { tx: 1, ty: -2, sx: 0.5, sy: 2 },
        }
        entry.scratch.geometry.push(parentNow, childNow)
        // Capture: parent CSS (10,20,40,20), origin (10,15).
        // Q = scale(2,2), translate(4,4); P = scale(2,.5), translate(6,-2).
        // Full parent map is x -> 4x-46, y -> y.
        // Child CSS (30,28,12,8), origin (6,2), own full map
        // is x -> x-1, y -> 2y-27.
        capture.rects.set(parent, box(-6, 20, 160, 20))
        capture.rects.set(child, box(70, 29, 48, 16))
        engine.poses.set(parent, { tx: 6, ty: -2, sx: 2, sy: 0.5 })
        engine.poses.set(child, { tx: -3, ty: 5, sx: 2, sy: 1 })
        engine.poseRates.set(parent, { tx: 3, ty: 2, sx: 1, sy: 0.5 })
        engine.poseRates.set(child, { tx: 2, ty: -1, sx: 2, sy: 0.5 })
        const frozenParent = node(parent, -1, {
            ...geometry(),
            fx: 0.25,
            fy: 0.75,
        })
        const frame = { nodes: [node(parent)] }
        const frozen = new Map([[parent, frozenParent]])
        const oldRate = box(99, 99, 99, 99)
        const unrelated = participant(3)
        const velocity = new Map<Participant, BoxVelocity>([
            [parent, oldRate],
            [child, oldRate],
            [unrelated, oldRate],
        ])
        const presented = entry.scratch.presented
        presented.push(null, null, { css: box(99), origin: [0, 0] })

        const result = recoverPresented(
            entry,
            frame,
            false,
            engine,
            frozen,
            velocity
        )
        expect(result).toBe(presented)
        expect(entry.scratch.presented).toBe(presented)
        expect(result).toEqual([
            { css: box(10, 20, 40, 20), origin: [10, 15] },
            { css: box(30, 28, 12, 8), origin: [6, 2] },
        ])
        // Parent map derivative: x -> 2x-33, y -> y-31.
        // Child own derivative: x -> x-32, y -> y-32.
        expect(velocity.get(parent)).toEqual(box(-13, -11, 80, 20))
        expect(velocity.get(child)).toEqual(box(17, -6, 72, 24))
        expect(velocity.get(unrelated)).toBe(oldRate)
        expect(velocity.size).toBe(3)
    })

    it.each([
        {
            name: 'both axes degenerate',
            sx: 0,
            sy: 0,
            rect: box(20, 30, 0, 8),
            css: box(15, 21, Number.NaN, Number.POSITIVE_INFINITY),
            origin: [3, 5],
            rate: box(25, 24, Number.NaN, Number.POSITIVE_INFINITY),
        },
        {
            name: 'only x degenerate',
            sx: 0,
            sy: 1,
            rect: box(20, 30, 0, 40),
            css: box(15, 12, Number.NaN, 20),
            origin: [3, 15],
            rate: box(25, 4, Number.NaN, 40),
        },
        {
            name: 'only y degenerate',
            sx: 1,
            sy: 0,
            rect: box(20, 30, 80, 8),
            css: box(31, 21, 40, Number.POSITIVE_INFINITY),
            origin: [30, 5],
            rate: box(-83, 24, 160, Number.POSITIVE_INFINITY),
        },
    ])('uses current CSS origin offsets only on non-finite axes: $name', ({
        sx,
        sy,
        rect,
        css,
        origin,
        rate,
    }) => {
        const { list, entry, capture, engine } = fixture([-1])
        const p = list[0]!
        const g: Geometry = {
            ...geometry(),
            // The inverse inner map gives CSS (10,20,40,20).
            // Current offset from CSS top-left is (3,5), not the frozen fraction.
            box: box(24, 44, 80, 40),
            inner: { x: { k: 2, b: 4 }, y: { k: 2, b: 4 } },
            ox: 13,
            oy: 25,
            authored: { tx: 17, ty: 29, sx: 2, sy: 2 },
        }
        entry.scratch.geometry.push(g)
        capture.rects.set(p, rect)
        engine.poses.set(p, { tx: 2, ty: 4, sx, sy })
        engine.poseRates.set(p, { tx: 3, ty: 5, sx: 2, sy: 1 })
        const frozen = new Map([[p, node(p, -1, { ...g, fx: 0.75, fy: 0.75 })]])
        const velocity = new Map<Participant, BoxVelocity>()
        const result = recoverPresented(
            entry,
            { nodes: [node(p)] },
            false,
            engine,
            frozen,
            velocity
        )
        expect(result).toEqual([{ css, origin }])
        expect(velocity.get(p)).toEqual(rate)
    })

    it('skips missing geometry, missing B and their descendants, but recovers later compacted parent slots', () => {
        const { list, entry, capture, engine } = fixture([
            -1, 0, -1, 2, -1, 4, -1,
        ])
        const parent = list[4]!
        const child = list[5]!
        const independent = list[6]!
        const g = geometry()
        entry.scratch.geometry.push(null, g, g, g, g, g, g)
        capture.rects.delete(list[2]!)
        capture.rects.set(parent, box(10, 12, 80, 40))
        capture.rects.set(child, box(30, 32, 24, 16))
        capture.rects.set(independent, box(50, 60, 10, 6))
        engine.poses.set(parent, { tx: 0, ty: 0, sx: 2, sy: 2 })
        // Parent CSS (30,22,40,20), center (50,32): full map
        // x -> 2x-50, y -> 2y-32. Child has identity pose and inner.
        const seed = box(90, 91, 92, 93)
        const velocity = new Map<Participant, BoxVelocity>(
            list.map((p) => [p, seed])
        )
        const presented = entry.scratch.presented
        presented.push(
            ...list.map(() => ({ css: box(99), origin: [1, 1] as const }))
        )
        presented.push(null)
        const result = recoverPresented(
            entry,
            { nodes: [node(parent)] },
            false,
            engine,
            new Map(),
            velocity
        )
        expect(result).toBe(presented)
        expect(result).toEqual([
            null,
            null,
            null,
            null,
            { css: box(30, 22, 40, 20), origin: [20, 10] },
            { css: box(40, 32, 12, 8), origin: [6, 4] },
            { css: box(50, 60, 10, 6), origin: [5, 3] },
        ])
        for (const p of list.slice(0, 4)) expect(velocity.get(p)).toBe(seed)
        for (const p of list.slice(4))
            expect(velocity.get(p)).toEqual(box(0, 0, 0, 0))
        expect(velocity.size).toBe(7)
    })

    it.each([
        { name: 'no fresh capture', fresh: false, frame: true, skips: false },
        { name: 'empty frame', fresh: true, frame: false, skips: false },
        { name: 'keep shortcut', fresh: true, frame: true, skips: true },
    ])('resets presented in place without changing velocity: $name', ({
        fresh,
        frame,
        skips,
    }) => {
        const { list, entry, engine } = fixture([-1, -1])
        const p = list[0]!
        const g = geometry()
        entry.scratch.geometry.push(g, g)
        if (!fresh) entry.fresh = null
        const presented = entry.scratch.presented
        const old = { css: box(99), origin: [1, 2] as const }
        presented.push(old, old, old)
        const rate = box(9, 8, 7, 6)
        const velocity = new Map<Participant, BoxVelocity>([[p, rate]])
        const result = recoverPresented(
            entry,
            { nodes: frame ? [node(p)] : [] },
            skips,
            engine,
            new Map(),
            velocity
        )
        expect(result).toBe(presented)
        expect(entry.scratch.presented).toBe(presented)
        expect(result).toEqual([null, null])
        expect(velocity.size).toBe(1)
        expect(velocity.get(p)).toBe(rate)
    })
})
