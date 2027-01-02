// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { flatTree } from '../../dom'
import type { Box } from '../../geometry'
import { IDENTITY_MATRIX } from '../../scope/constants'
import type { FlushEntry } from '../../scope/flush/pass'
import { plannedBoxes, reexpress } from '../../scope/flush/read/planned'
import type {
    Capture,
    Drive,
    EngineState,
    FrameNode,
    Participant,
    ParticipantTree,
} from '../../scope/model'
import { ReadScratch } from '../../scope/read/scratch'
import { INSTANT_LAW, type Track } from '../../solve'
import {
    geometry,
    drive as makeDrive,
    participant as makeParticipant,
} from './fixtures'

const box = (x = 0, y = 0, w = 40, h = 20): Box => ({ x, y, w, h })

function participant(order: number): Participant {
    return makeParticipant(document.createElement('div'), order)
}

const track: Track = {
    b: [20, 10, 40, 20],
    a: [28, 10, 40, 20],
    seed: [0, 0, 0, 0],
    delay: 100,
    fx: 0.5,
    fy: 0.5,
    law: INSTANT_LAW,
    anchor: null,
    moving: true,
}

function drive(): Drive {
    return makeDrive('track', {
        track,
        target: box(8),
        authored: geometry().authored,
    })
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

function running(parents = [-1]) {
    const f = fixture(parents)
    const nodes = f.list.map((p, i) => {
        p.drive = drive()
        f.entry.scratch.geometry.push(geometry())
        f.entry.scratch.presented.push({ css: box(), origin: [20, 10] })
        return node(p, parents[i]!)
    })
    return {
        ...f,
        frame: { nodes },
        frozen: new Map(nodes.map((n) => [n.p, n])),
    }
}

type Running = ReturnType<typeof running>

function planned(f: Running) {
    return plannedBoxes(f.entry, f.frozen, f.entry.scratch.presented)
}

function paths(f: Running, skips = false) {
    return reexpress(f.entry, planned(f), f.engine, f.frozen, f.frame, skips, 1)
}

describe('scope/flush/plannedBoxes', () => {
    it('uses frozen own matrices and drive-authored values on inverted current CSS', () => {
        const f = running()
        f.list[0]!.drive = {
            ...f.list[0]!.drive!,
            authored: { tx: 4, ty: -2, sx: 2, sy: 1 },
        }
        f.entry.scratch.geometry[0] = {
            ...geometry(),
            box: box(25, 17, 80, 40),
            inner: { x: { k: 2, b: 5 }, y: { k: 2, b: -3 } },
            matrix: { ...IDENTITY_MATRIX, e: 100 },
            authored: { tx: 99, ty: 99, sx: 1, sy: 1 },
        }
        f.frame.nodes[0]!.geometry = {
            ...geometry(),
            matrix: { ...IDENTITY_MATRIX, a: 2, d: 2, e: 3, f: 2 },
        }
        f.entry.scratch.presented[0] = {
            css: box(5, 6, 20, 10),
            origin: [5, 2],
        }
        // CSS (10,10,40,20); own Q has scale (4,2), translation (10,0).
        expect(planned(f)).toEqual([
            {
                own: box(-10, 10, 160, 40),
                parent: null,
                presented: box(0, 4, 80, 20),
                parentPresented: null,
            },
        ])
    })

    it('reuses the ancestor rest for the same epoch, but rebuilds a different epoch', () => {
        const f = running([-1, 0, 1])
        const [root, parent, child] = f.frame.nodes
        const scale = { ...IDENTITY_MATRIX, a: 2, d: 2 }
        root!.geometry = { ...geometry(), matrix: scale }
        parent!.ancestry = new Map([[root!.p, scale]])
        child!.ancestry = new Map([[root!.p, scale]])
        expect(planned(f)[2]).toEqual({
            own: box(-20, -10, 80, 40),
            parent: box(-20, -10, 80, 40),
            presented: box(-20, -10, 80, 40),
            parentPresented: box(-20, -10, 80, 40),
        })
        // Missing epoch entries mean identity, not the ancestor's frozen scale.
        child!.ancestry = new Map([[parent!.p, { ...IDENTITY_MATRIX, e: 7 }]])
        expect(planned(f)[2]).toEqual({
            own: box(7),
            parent: box(7),
            presented: box(7),
            parentPresented: box(7),
        })
    })

    it('uses each presented CSS origin, including the parent origin', () => {
        const f = running([-1, 0])
        const [parent, child] = f.frame.nodes
        const scale = { ...IDENTITY_MATRIX, a: 2, d: 2 }
        parent!.geometry = { ...geometry(), matrix: scale }
        child!.geometry = { ...geometry(), matrix: scale }
        child!.ancestry = new Map([[parent!.p, scale]])
        f.entry.scratch.presented[0] = {
            css: box(10, 20, 20, 10),
            origin: [5, 2],
        }
        f.entry.scratch.presented[1] = {
            css: box(30, 40, 10, 6),
            origin: [2, 1],
        }
        expect(planned(f)[1]).toEqual({
            own: box(-60, -30, 160, 80),
            parent: box(-20, -10, 80, 40),
            presented: box(41, 56, 40, 24),
            parentPresented: box(5, 18, 40, 20),
        })
    })

    it('builds rest for an unfrozen ancestor from its current matrix', () => {
        const f = running([-1, 0])
        const p = f.list[0]!
        f.frozen.delete(p)
        p.drive = null
        const scale = { ...IDENTITY_MATRIX, a: 2, d: 2 }
        f.entry.scratch.geometry[0] = { ...geometry(), matrix: scale }
        f.frame.nodes[1]!.ancestry = new Map([[p, scale]])
        expect(planned(f)).toEqual([
            null,
            {
                own: box(-20, -10, 80, 40),
                parent: box(-20, -10, 80, 40),
                presented: box(-20, -10, 80, 40),
                parentPresented: box(-20, -10, 80, 40),
            },
        ])
    })

    it('falls back to the accumulated rest when an epoch rebuild lacks geometry', () => {
        const f = running([-1, 0, 1, -1])
        f.entry.scratch.geometry[0] = null
        f.frame.nodes[1]!.geometry = {
            ...geometry(),
            matrix: { ...IDENTITY_MATRIX, a: 2 },
        }
        expect(planned(f)).toEqual([
            null,
            {
                own: box(-20, 0, 80, 20),
                parent: null,
                presented: null,
                parentPresented: null,
            },
            {
                own: box(-20, 0, 80, 20),
                parent: box(-20, 0, 80, 20),
                presented: null,
                parentPresented: null,
            },
            {
                own: box(),
                parent: null,
                presented: box(),
                parentPresented: null,
            },
        ])
    })

    it('requires own and every ancestor presented geometry for L_k only', () => {
        const f = running([-1, 0, 1])
        f.entry.scratch.presented[1] = null
        expect(planned(f)).toEqual([
            {
                own: box(),
                parent: null,
                presented: box(),
                parentPresented: null,
            },
            {
                own: box(),
                parent: box(),
                presented: null,
                parentPresented: null,
            },
            {
                own: box(),
                parent: box(),
                presented: null,
                parentPresented: null,
            },
        ])
    })
})

describe('scope/flush/reexpress', () => {
    it('computes origin-channel deltas using track fractions, not current fractions', () => {
        const f = running()
        f.list[0]!.drive!.track = { ...track, fx: 0.25, fy: 0.75 }
        f.entry.scratch.geometry[0] = { ...geometry(), box: box(12, 4, 80, 40) }
        expect(paths(f)).toEqual([
            { dx: 4, dy: 24, exact: true, path: 'translate', astray: true },
        ])
    })

    it('returns no paths for an empty frame or the keep shortcut', () => {
        const f = running()
        expect(paths(f, true)).toEqual([])
        f.frame.nodes.length = 0
        expect(paths(f)).toEqual([])
    })

    it('skips ended, absent or non-track drives, missing frozen nodes and geometry', () => {
        const f = running([-1, -1, -1, -1, -1, -1])
        f.list[0]!.drive!.elapsed = 100
        f.list[1]!.drive = null
        f.list[2]!.drive!.kind = 'static'
        f.frozen.delete(f.list[3]!)
        f.entry.scratch.geometry[4] = null
        expect(paths(f)).toEqual([
            null,
            null,
            null,
            null,
            null,
            { dx: -8, dy: 0, exact: true, path: 'translate', astray: true },
        ])
    })

    it('marks a track astray whose B is not its box carried to this A', () => {
        const f = running()
        const p = f.list[0]!
        // the track draws its origin at 20 on the way to 28; A is now at 0
        const on = box(-8)
        for (const [b, astray] of [
            [on, false],
            [{ ...on, x: -7.01 }, false],
            [{ ...on, x: -7 }, true],
            [{ ...on, y: 1 }, true],
            [{ ...on, x: -8.5, w: 41 }, true],
            [{ ...on, y: -0.5, h: 21 }, true],
        ] as const) {
            f.capture.rects.set(p, b)
            f.entry.scratch.rects[0] = b
            expect(paths(f)[0]?.astray).toBe(astray ? true : undefined)
        }
        // an anchored track is drawn from its parent, not on its own
        const anchor = {
            u: 0.5,
            v: 0.5,
            fromX: 0,
            fromY: 0,
            toX: 0,
            toY: 0,
            seedX: 0,
            seedY: 0,
        }
        p.drive!.track = { ...track, anchor }
        expect(paths(f)[0]?.astray).toBeUndefined()
    })

    it('returns delta and exactness without a B, but no path', () => {
        const f = running()
        f.capture.rects.delete(f.list[0]!)
        expect(paths(f)).toEqual([{ dx: -8, dy: 0, exact: true, path: null }])
        f.entry.fresh = null
        expect(paths(f)).toEqual([{ dx: -8, dy: 0, exact: true, path: null }])
    })

    it.each([
        { raw: box(0.005, -0.005, 40.005, 19.995), path: 'unchanged' },
        { raw: box(0.01), path: 'translate' },
        { raw: box(0, 0, 40.9), path: 'translate' },
        { raw: box(0, 0, 41), path: 'retarget' },
    ])('chooses the measured jump path: $path', ({ raw, path }) => {
        const f = running()
        f.entry.scratch.rects[0] = raw
        expect(paths(f)).toEqual([
            { dx: -8, dy: 0, exact: true, path, astray: true },
        ])
    })

    it('allows ancestor translations but rejects pose and inner scale changes', () => {
        const f = running([-1, 0])
        // The jump is the child's, not a translation of the parent's drawn frame.
        f.entry.scratch.rects[0] = box()
        const p = f.list[0]!
        f.engine.poses.set(p, { tx: 30, ty: -5, sx: 1, sy: 1 })
        expect(paths(f)[1]).toEqual({
            dx: -8,
            dy: 0,
            exact: true,
            path: 'translate',
            astray: true,
        })
        f.engine.poses.set(p, { tx: 30, ty: -5, sx: 1, sy: 2 })
        expect(paths(f)[1]).toEqual({
            dx: -8,
            dy: 0,
            exact: false,
            path: 'retarget',
            astray: true,
        })
        f.engine.poses.delete(p)
        f.entry.scratch.geometry[0] = {
            ...geometry(),
            matrix: { ...IDENTITY_MATRIX, a: 2 },
        }
        expect(paths(f)[1]).toEqual({
            dx: -8,
            dy: 0,
            exact: false,
            path: 'retarget',
            astray: true,
        })
        f.entry.scratch.rects[1] = box()
        expect(paths(f)[1]).toEqual({
            dx: -8,
            dy: 0,
            exact: false,
            path: 'unchanged',
            astray: true,
        })
    })

    it('compares inner scale to the child epoch rather than the parent frozen matrix', () => {
        const f = running([-1, 0])
        const p = f.list[0]!
        const scale = { ...IDENTITY_MATRIX, a: 2 }
        f.entry.scratch.geometry[0] = { ...geometry(), matrix: scale }
        f.frame.nodes[1]!.ancestry = new Map([[p, scale]])
        expect(paths(f)[1]).toEqual({
            dx: -8,
            dy: 0,
            exact: true,
            path: 'translate',
            astray: true,
        })
    })

    it('retargets reordered, removed or unavailable participant ancestors even with no jump', () => {
        const f = running([-1, 0, 1])
        const [a, b, c] = f.frame.nodes
        f.frame.nodes = [b!, a!, c!]
        b!.parent = -1
        a!.parent = 0
        c!.parent = 1
        f.entry.scratch.rects[2] = box()
        expect(paths(f)[2]).toEqual({
            dx: -8,
            dy: 0,
            exact: false,
            path: 'retarget',
            astray: true,
        })
        f.frame.nodes = [a!, b!, c!]
        a!.parent = -1
        b!.parent = 0
        f.entry.topology.parents[2] = -1
        expect(paths(f)[2]).toEqual({
            dx: -8,
            dy: 0,
            exact: false,
            path: 'retarget',
            astray: true,
        })
        f.entry.topology.parents[2] = 1
        f.frozen.delete(b!.p)
        expect(paths(f)[2]).toEqual({
            dx: -8,
            dy: 0,
            exact: false,
            path: 'retarget',
            astray: true,
        })
        f.frozen.set(b!.p, b!)
        f.entry.scratch.geometry[1] = null
        expect(paths(f)[2]).toEqual({
            dx: -8,
            dy: 0,
            exact: false,
            path: 'retarget',
            astray: true,
        })
    })

    it('keeps an inexact track unchanged when only its parent drawn frame jumps', () => {
        const f = running([-1, 0])
        const p = f.list[0]!
        f.engine.poses.set(p, { tx: 0, ty: 0, sx: 2, sy: 2 })
        f.entry.scratch.geometry[0] = { ...geometry(), box: box(0, 0, 80, 20) }
        f.capture.rects.set(p, box(0, 0, 80, 40))
        f.capture.rects.set(f.list[1]!, box(20, 10, 40, 20))
        f.entry.scratch.rects[0] = box(10, 0, 160, 40)
        f.entry.scratch.rects[1] = box(30, 10, 40, 20)
        expect(paths(f)[1]).toEqual({
            dx: -8,
            dy: 0,
            exact: false,
            path: 'unchanged',
            astray: true,
        })
        f.entry.scratch.rects[1] = box(31, 10, 40, 20)
        expect(paths(f)[1]?.path).toBe('retarget')
        f.entry.scratch.rects[1] = box(30, 10, 40, 20)
        f.entry.scratch.geometry[0] = { ...geometry(), box: box(1, 0, 80, 20) }
        expect(paths(f)[1]?.path).toBe('retarget')
        f.entry.scratch.geometry[0] = { ...geometry(), box: box(0, 0, 80, 20) }
        f.entry.scratch.rects[0] = box(10, 0, 0, 40)
        expect(paths(f)[1]?.path).toBe('retarget')
        f.entry.scratch.rects[0] = box(10, 0, 160, 40)
        f.capture.rects.delete(p)
        expect(paths(f)[1]?.path).toBe('retarget')
    })
})
