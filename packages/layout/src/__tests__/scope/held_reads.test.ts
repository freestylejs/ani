// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Measured } from '../../dom'
import { DriveOutcome } from '../../drive_outcome'
import { type Box, IDENTITY_MAP, type Map2, mapBox } from '../../geometry'
import { HeldSize } from '../../held_size'
import {
    IDENTITY_MATRIX,
    IDENTITY_POSE,
    NO_ANCESTRY,
} from '../../scope/constants'
import {
    alignNestedFades,
    chainOf,
    HeldReads,
    unposedRead,
} from '../../scope/execution/held_reads'
import type {
    Drive,
    DriveFade,
    DriveHold,
    EngineState,
    FrameNode,
    Geometry,
    Participant,
} from '../../scope/model'
import {
    type SolveNode,
    type Track,
    type TrackLaw,
    ZERO_VELOCITY,
} from '../../solve'
import { createRectModel } from '../rect_model'
import { geometry as makeGeometry } from './fixtures'

afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

const box = { x: 10, y: 20, w: 100, h: 50 }
const authored = { tx: 0, ty: 0, sx: 1, sy: 1 }
const measured: Measured = {
    unsupported: null,
    translate: [
        { px: 0, pct: 0 },
        { px: 0, pct: 0 },
    ],
    scale: [1, 1],
    matrix: IDENTITY_MATRIX,
    origin: [50, 25],
    originPct: null,
    radius: null,
}
const law: TrackLaw = {
    kind: 'timing',
    duration: 2,
    curve: { value: (t) => t, slope: () => 1, slope0: 1 },
}
const track: Track = {
    b: [60, 45, 80, 50],
    a: [60, 45, 100, 50],
    seed: [0, 0, 0, 0],
    delay: 0,
    fx: 0.5,
    fy: 0.5,
    law,
    anchor: null,
    moving: false,
}

function geometry(a: Box): Geometry {
    return makeGeometry({
        a,
        box: a,
        ox: a.x + a.w / 2,
        oy: a.y + a.h / 2,
        authored,
    })
}

function drive(): Drive {
    return {
        kind: 'static',
        track: null,
        elapsed: 0,
        timeline: null,
        fade: null,
        lead: null,
        authored,
        written: new Map(),
    } as unknown as Drive
}

function node(p: Participant, parent = -1): FrameNode {
    return {
        p,
        parent,
        geometry: p.geometry!,
        ancestry: new Map(),
        solveNode: null,
        solved: null,
    }
}

function hold(p: Participant): DriveHold {
    const a = p.geometry!.a
    const h = {
        owner: p,
        state: 'held',
        outcome: new DriveOutcome(),
        size: new HeldSize({
            track: null,
            elapsed: 0,
            origin: null,
            w: a.w,
            h: a.h,
            vw: 0,
            vh: 0,
            targetW: a.w,
            targetH: a.h,
        }),
        releaseTrack: null,
        lastDrawn: { ...a },
        paintedBox: { ...a },
        layoutLeft: a.x,
        layoutTop: a.y,
        shiftX: 9,
        shiftY: 8,
        keyRebase: false,
        invalidReason: null,
    } as unknown as DriveHold
    p.hold = h
    return h
}

function fixture() {
    const model = createRectModel()
    const stats = { rects: 0, styles: 0, offsets: 0, layoutOffsets: 0 }
    const holding = new Set<Participant>()
    let nodes: FrameNode[] = []
    let order = 0
    const registry = { closed: false, document: document as Document | null }
    const engine: EngineState = {
        poses: new Map(),
        rates: new Map(),
        poseRates: new Map(),
        moving: new Set(),
    }
    const frame = {
        get nodes() {
            return nodes
        },
        get holding() {
            return holding
        },
        replace: vi.fn((next: FrameNode[]) => {
            nodes = next
        }),
        solveNodes: vi.fn((_at: readonly FrameNode[]): SolveNode[] => []),
        engineState: vi.fn(() => engine),
    }
    const reads = new HeldReads(frame, registry, stats)
    const offsets = new Map<HTMLElement, readonly [number, number]>()
    const layoutRead = vi.fn()
    function place(
        p: Participant,
        a: Box,
        offset: readonly [number, number] = [a.x, a.y]
    ) {
        model.place(p.element, a)
        offsets.set(p.element, offset)
    }
    function add(a = box, parent: Participant | null = null) {
        const element = document.createElement('div')
        element.style.transformOrigin = '50% 50%'
        ;(parent?.element ?? document.body).append(element)
        const p = {
            element,
            parent,
            order: ++order,
            options: {},
            geometry: geometry(a),
            drive: drive(),
            hold: null,
            removed: false,
        } as unknown as Participant
        place(p, a)
        Object.defineProperty(element, 'offsetLeft', {
            get() {
                layoutRead('left')
                return offsets.get(element)![0]
            },
        })
        Object.defineProperty(element, 'offsetTop', {
            get() {
                layoutRead('top')
                return offsets.get(element)![1]
            },
        })
        return p
    }
    function addHold(p: Participant) {
        const h = hold(p)
        holding.add(p)
        return h
    }
    return {
        model,
        stats,
        frame,
        engine,
        registry,
        holding,
        reads,
        add,
        addHold,
        place,
        layoutRead,
        setNodes(next: FrameNode[]) {
            nodes = next
        },
    }
}

describe('scope/held_reads', () => {
    it('reads only held members, initializes the first box, and skips closed or unchanged frames', () => {
        const f = fixture()
        const p = f.add()
        const h = f.addHold(p)
        const ignored = f.addHold(f.add())
        ignored.state = 'released'
        f.add()
        h.lastDrawn = null
        h.keyRebase = true
        f.registry.closed = true
        f.reads.readHolds()
        expect(f.stats.rects).toBe(0)
        f.registry.closed = false
        f.reads.readHolds()
        expect(h.lastDrawn).toEqual(box)
        expect(h.keyRebase).toBe(false)
        expect([h.shiftX, h.shiftY]).toEqual([0, 0])
        f.reads.readHolds()
        expect(f.stats).toEqual({
            rects: 2,
            styles: 0,
            offsets: 0,
            layoutOffsets: 0,
        })
        expect(f.model.log).toEqual(['rect', 'rect'])
        expect(f.layoutRead).not.toHaveBeenCalled()
        expect(f.frame.engineState).not.toHaveBeenCalled()
    })

    it('invalidates disconnected, adopted and animated holds before any rect read', async () => {
        const f = fixture()
        const detached = f.add()
        const removed = f.addHold(detached)
        detached.element.remove()
        const other = f.add()
        const adopted = f.addHold(other)
        const otherDocument = document.implementation.createHTMLDocument()
        otherDocument.body.append(other.element)
        const parent = f.add()
        const p = f.add(box, parent)
        const animated = f.addHold(p)
        const childAnimations = vi.fn(() => [])
        const parentAnimations = vi.fn(() => [
            { transitionProperty: 'scale', effect: { target: parent.element } },
        ])
        Object.defineProperty(p.element, 'getAnimations', {
            value: childAnimations,
        })
        Object.defineProperty(parent.element, 'getAnimations', {
            value: parentAnimations,
        })
        for (const h of [removed, adopted, animated]) h.releaseTrack = track
        f.reads.readHolds()
        for (const h of [removed, adopted, animated]) {
            expect(h.state).toBe('invalidated')
            expect(h.releaseTrack).toBeNull()
            await expect(h.outcome.completion()).resolves.toBe('invalidated')
        }
        expect(removed.invalidReason).toBeNull()
        expect(adopted.invalidReason).toBeNull()
        expect(animated.invalidReason).toBe('unsupported')
        expect(childAnimations).toHaveBeenCalledExactlyOnceWith({
            subtree: true,
        })
        expect(parentAnimations).toHaveBeenCalledExactlyOnceWith(undefined)
        expect(f.stats.rects).toBe(0)
        expect(f.model.log).toEqual([])
    })

    it('takes a screen-only shift with two counted offsets; a key-restored frame leaves the last one standing', () => {
        const f = fixture()
        const p = f.add()
        const h = f.addHold(p)
        const last = h.lastDrawn
        f.place(p, { ...box, x: 17, y: 16 }, [box.x, box.y])
        h.keyRebase = true
        const standing = [h.shiftX, h.shiftY]
        f.reads.readHolds()
        expect([h.shiftX, h.shiftY]).toEqual(standing)
        expect(h.keyRebase).toBe(false)
        f.reads.readHolds()
        expect([h.shiftX, h.shiftY]).toEqual([7, -4])
        expect(standing).not.toEqual([7, -4])
        expect(h.lastDrawn).toBe(last)
        expect(f.stats).toEqual({
            rects: 2,
            styles: 0,
            offsets: 0,
            layoutOffsets: 4,
        })
        expect(f.layoutRead.mock.calls).toEqual([
            ['left'],
            ['top'],
            ['left'],
            ['top'],
        ])
        expect(f.frame.replace).not.toHaveBeenCalled()
    })

    it('adopts a moved and resized layout with only camera motion removed, retaining other frame nodes', () => {
        const f = fixture()
        const p = f.add()
        const h = f.addHold(p)
        h.size.track = track
        const original = node(p)
        const other = node(f.add())
        const initial = [other, original]
        f.setNodes(initial)
        const next = { x: 45, y: 32, w: 120, h: 60 }
        f.place(p, next, [40, 35])
        f.reads.readHolds()
        // A joins the view space of the frame it is replaced in: the camera's
        // (5, -3) since is not in it
        expect(p.geometry!.a).toEqual({ ...next, x: 40, y: 35 })
        expect(h.size).toMatchObject({
            w: 120,
            h: 60,
            targetW: 120,
            targetH: 60,
            track: null,
            vw: 0,
            vh: 0,
        })
        expect([h.layoutLeft, h.layoutTop, h.shiftX, h.shiftY]).toEqual([
            40, 35, 5, -3,
        ])
        expect(f.stats).toEqual({
            rects: 1,
            styles: 1,
            offsets: 1,
            layoutOffsets: 2,
        })
        expect(f.frame.replace).toHaveBeenCalledTimes(1)
        expect(f.frame.nodes[0]).toBe(other)
        expect(f.frame.nodes[1]).not.toBe(original)
        expect(f.frame.nodes[1]!.geometry).toBe(p.geometry)
        expect(original.geometry.a).toEqual(box)
        expect(h.lastDrawn).toEqual(box)
    })

    it('adopts a resize in place, including the sub-tolerance change, without an extra rect', () => {
        const f = fixture()
        const p = f.add()
        const h = f.addHold(p)
        f.place(p, { ...box, w: 120, h: 60 })
        f.reads.readHolds()
        expect(p.geometry!.a).toEqual({ ...box, w: 120, h: 60 })
        expect([h.size.w, h.size.h, h.size.targetW, h.size.targetH]).toEqual([
            120, 60, 120, 60,
        ])
        expect([h.shiftX, h.shiftY]).toEqual([0, 0])
        expect(f.stats).toEqual({
            rects: 1,
            styles: 1,
            offsets: 1,
            layoutOffsets: 2,
        })
        h.lastDrawn = { ...p.geometry!.a }
        f.place(p, { ...box, w: 120.25, h: 60 })
        f.reads.readHolds()
        expect(p.geometry!.a.w).toBe(120.25)
        expect(h.size.w).toBe(120.25)
        expect(h.size.targetW).toBe(120.25)
        expect(f.stats).toEqual({
            rects: 2,
            styles: 2,
            offsets: 2,
            layoutOffsets: 4,
        })
    })

    it('invalidates an unsupported resized hold, without adopting geometry or reading layout offsets', async () => {
        const f = fixture()
        const p = f.add()
        const h = f.addHold(p)
        h.releaseTrack = track
        const was = p.geometry
        p.element.style.rotate = '15deg'
        f.place(p, { ...box, w: 120 })
        f.reads.readHolds()
        expect(h.state).toBe('invalidated')
        expect(h.invalidReason).toBe('unsupported')
        expect(h.releaseTrack).toBeNull()
        await expect(h.outcome.completion()).resolves.toBe('invalidated')
        expect(p.geometry).toBe(was)
        expect(f.stats).toEqual({
            rects: 1,
            styles: 1,
            offsets: 1,
            layoutOffsets: 0,
        })
        expect(f.frame.engineState).not.toHaveBeenCalled()
    })

    it('checks known and unmeasured participant ancestor scales but rejects an unowned map', () => {
        const f = fixture()
        const parent = f.add({ x: 0, y: 0, w: 200, h: 100 })
        const p = f.add(box, parent)
        parent.element.style.scale = '2'
        parent.geometry = {
            ...parent.geometry!,
            inner: { x: { k: 2, b: 0 }, y: { k: 2, b: 0 } },
        }
        const rect = f.model.rect(p.element)
        expect(f.reads.heldRectSupported(p, rect)).not.toBeNull()
        expect(f.stats.styles).toBe(1)
        parent.geometry = null
        expect(f.reads.heldRectSupported(p, rect)).not.toBeNull()
        expect(f.stats.styles).toBe(3)
        p.parent = null
        expect(f.reads.heldRectSupported(p, rect)).toBeNull()
        expect(f.stats).toEqual({
            rects: 0,
            styles: 4,
            offsets: 3,
            layoutOffsets: 0,
        })
    })

    it('uses the live engine pose for a measured participant ancestor', () => {
        const f = fixture()
        const parent = f.add({ x: 0, y: 0, w: 200, h: 100 })
        const p = f.add(box, parent)
        parent.element.style.scale = '2 3'
        f.engine.poses.set(parent, { tx: 0, ty: 0, sx: 2, sy: 3 })
        const rect = f.model.rect(p.element)
        expect(f.reads.heldRectSupported(p, rect)).not.toBeNull()
        expect(f.stats.styles).toBe(1)
        f.engine.poses.delete(parent)
        expect(f.reads.heldRectSupported(p, rect)).toBeNull()
        expect(f.frame.engineState).toHaveBeenCalledTimes(2)
    })

    it('does not unpose an invalid written or measured scale', () => {
        const f = fixture()
        const p = f.add()
        p.drive!.written.set('scale', '0 1')
        const read = unposedRead(p, box, measured, IDENTITY_MAP, 1)
        expect(read.rect).toBe(box)
        expect(read.measured).toBe(measured)
        p.drive!.written.clear()
        const invalid: Measured = { ...measured, scale: [-1, 1] }
        const negative = unposedRead(p, box, invalid, IDENTITY_MAP, 1)
        expect(negative.rect).toBe(box)
        expect(negative.measured).toBe(invalid)
    })

    it('divides the written pose around the new origin and the parent map, retaining authored transforms', () => {
        const f = fixture()
        const p = f.add()
        p.drive = { ...p.drive!, authored: { tx: 4, ty: 2, sx: 1, sy: 1 } }
        p.drive!.written.set('translate', '20px 12px')
        p.drive!.written.set('scale', '2 3')
        const parent: Map2 = { x: { k: 2, b: 5 }, y: { k: 3, b: -10 } }
        const current: Measured = {
            ...measured,
            translate: [
                { px: 20, pct: 0 },
                { px: 12, pct: 0 },
            ],
            scale: [2, 3],
        }
        const rect = mapBox(parent, { x: -20, y: -18, w: 200, h: 150 })
        const read = unposedRead(p, rect, current, parent, 1)
        expect(read.rect).toEqual(
            mapBox(parent, { x: 14, y: 22, w: 100, h: 50 })
        )
        expect(read.measured).toEqual({
            ...current,
            translate: [
                { px: 4, pct: 0 },
                { px: 2, pct: 0 },
            ],
            scale: [1, 1],
        })
        expect(current.scale).toEqual([2, 3])
        p.drive = null
        const resting = unposedRead(p, rect, current, parent, 1)
        expect(resting.rect).toBe(rect)
        expect(resting.measured).toBe(current)
    })

    it('adopts A with the solved parent map, not the presented scaled size, preserving its size continuation', () => {
        const f = fixture()
        const parent = f.add({ x: 0, y: 0, w: 200, h: 100 })
        const p = f.add(box, parent)
        const h = f.addHold(p)
        h.size.track = track
        p.drive!.written.set('scale', '2 2')
        const parentNode = node(parent)
        const childNode = node(p, 0)
        f.setNodes([parentNode, childNode])
        const a = parent.geometry!.a
        f.frame.solveNodes.mockReturnValue([
            {
                parent: -1,
                a,
                box: a,
                ox: 100,
                oy: 50,
                inner: IDENTITY_MAP,
                track: null,
                elapsed: 0,
                follow: -1,
                fade: null,
                radius: null,
                override: {
                    box: { x: 30, y: 40, w: 400, h: 200 },
                    velocity: ZERO_VELOCITY,
                },
            },
        ])
        const parentFull: Map2 = { x: { k: 2, b: 30 }, y: { k: 2, b: 40 } }
        const rect = mapBox(parentFull, { x: -40, y: -5, w: 200, h: 100 })
        h.shiftX = 0
        h.shiftY = 0
        const g = f.reads.adoptPresented(
            p,
            h,
            rect,
            { ...measured, scale: [2, 2] },
            true,
            [0, 0]
        )
        expect(g.a).toEqual(box)
        expect(h.size.track).toBe(track)
        expect(h.size.targetW).toBe(100)
        expect(f.frame.solveNodes).toHaveBeenCalledExactlyOnceWith([
            parentNode,
            childNode,
        ])
        expect(f.frame.nodes[1]!.geometry).toBe(g)
    })

    it('uses the live frame index after solveNodes replaces the frame', () => {
        const f = fixture()
        const parent = f.add({ x: 0, y: 0, w: 200, h: 100 })
        const p = f.add(box, parent)
        const h = f.addHold(p)
        const parentNode = node(parent)
        const childNode = node(p, 0)
        const initial = [parentNode, childNode]
        f.setNodes(initial)
        const a = parent.geometry!.a
        const input: SolveNode = {
            parent: -1,
            a,
            box: a,
            ox: 100,
            oy: 50,
            inner: IDENTITY_MAP,
            track: null,
            elapsed: 0,
            follow: -1,
            fade: null,
            radius: null,
        }
        f.frame.solveNodes.mockImplementationOnce((at) => {
            expect(at).toBe(initial)
            f.setNodes([childNode, parentNode])
            return [
                input,
                {
                    ...input,
                    override: {
                        box: { x: 30, y: 40, w: 400, h: 200 },
                        velocity: ZERO_VELOCITY,
                    },
                },
            ]
        })
        const full: Map2 = { x: { k: 2, b: 30 }, y: { k: 2, b: 40 } }
        h.shiftX = 0
        h.shiftY = 0
        const g = f.reads.adoptPresented(
            p,
            h,
            mapBox(full, box),
            measured,
            true,
            [0, 0]
        )
        expect(g.a).toEqual(box)
        expect(f.frame.nodes[0]!.geometry).toBe(g)
        expect(f.frame.nodes[1]).toBe(parentNode)
    })

    it('uses the parent solved scale and written own scale when separating origin motion', () => {
        const f = fixture()
        const parent = f.add()
        const p = f.add(box, parent)
        p.drive!.written.set('scale', '2 3')
        const parentNode = node(parent)
        parentNode.solved = {
            drawn: box,
            pose: IDENTITY_POSE,
            map: { x: { k: 2, b: 7 }, y: { k: 3, b: 9 } },
            opacity: null,
            radius: null,
        }
        f.setNodes([parentNode, node(p, 0)])
        const shift = f.reads.heldCameraShift(
            p,
            { x: 30, y: 50, w: 120, h: 90 },
            box,
            5,
            4,
            { fx: 0.5, fy: 0.2 },
            { fx: 0.25, fy: 0.5 }
        )
        expect(shift).toEqual({ x: 0, y: 30 + 35 - 12 - 35 / 3 })
    })

    it('inserts only the necessary live ancestor chain in depth/order order, retaining frozen geometry and scratch', () => {
        const f = fixture()
        const root = f.add()
        const sibling = f.add(box, root)
        const middle = f.add(box, root)
        const target = f.add(box, middle)
        const existing = node(sibling)
        existing.solveNode = {} as SolveNode
        existing.solved = {
            drawn: box,
            pose: IDENTITY_POSE,
            map: IDENTITY_MAP,
            opacity: null,
            radius: null,
        }
        sibling.geometry = geometry({ ...box, x: 999 })
        f.setNodes([existing])
        expect(chainOf(target)).toEqual([root, middle])
        f.reads.ensureFrameFor(target)
        expect(f.frame.nodes.map((n) => n.p)).toEqual([
            root,
            sibling,
            middle,
            target,
        ])
        expect(f.frame.nodes.map((n) => n.parent)).toEqual([-1, 0, 0, 2])
        const kept = f.frame.nodes[1]!
        expect(kept.geometry).toBe(existing.geometry)
        expect(kept.ancestry).toBe(existing.ancestry)
        expect(kept.solveNode).toBe(existing.solveNode)
        expect(kept.solved).toBe(existing.solved)
        expect(f.frame.nodes[0]!.ancestry).toBe(NO_ANCESTRY)
        expect([...f.frame.nodes[3]!.ancestry.keys()]).toEqual([root, middle])
        const inserted = f.frame.nodes
        f.reads.ensureFrameFor(target)
        expect(f.frame.nodes).toBe(inserted)
        expect(f.frame.replace).toHaveBeenCalledTimes(1)
    })

    it('orders parents before earlier registrations, skips removed and unmeasured nodes, and does not invent relinks', () => {
        const f = fixture()
        const target = f.add()
        const root = f.add()
        target.parent = root
        f.reads.ensureFrameFor(target)
        expect(f.frame.nodes.map((n) => n.p)).toEqual([root, target])
        expect(f.frame.nodes.map((n) => n.parent)).toEqual([-1, 0])
        const removed = f.add(box, root)
        removed.removed = true
        const unmeasured = f.add(box, removed)
        unmeasured.geometry = null
        target.parent = unmeasured
        f.setNodes([])
        f.reads.ensureFrameFor(target)
        expect(f.frame.nodes.map((n) => n.p)).toEqual([target, root])
        expect(f.frame.nodes.map((n) => n.parent)).toEqual([-1, -1])
        expect([...f.frame.nodes[0]!.ancestry.keys()]).toEqual([root, removed])
        f.setNodes([])
        target.drive = null
        f.reads.ensureFrameFor(target)
        expect(f.frame.nodes).toEqual([])
    })

    it('aligns only a fresh nested fade pair to its enclosing clock, preserving each role and starting opacity', () => {
        const f = fixture()
        const outerLead = f.add()
        const innerLead = f.add(box, outerLead)
        const outerFollower = f.add()
        const innerFollower = f.add(box, outerFollower)
        const list = [outerLead, innerLead, outerFollower, innerFollower]
        const parents = [-1, 0, -1, 2]
        const index = new Map(list.map((p, i) => [p, i]))
        const outer: DriveFade = {
            role: 'lead',
            from: 0.1,
            elapsed: 0.6,
            origin: 2,
            law,
        }
        const freshLaw = { ...law, duration: 4 }
        const inner: DriveFade = {
            role: 'lead',
            from: 0.3,
            elapsed: 0,
            origin: 7,
            law: freshLaw,
        }
        outerLead.drive!.fade = outer
        innerLead.drive!.fade = inner
        outerFollower.drive!.kind = 'follow'
        outerFollower.drive!.lead = outerLead
        outerFollower.drive!.fade = { ...outer, role: 'follower', from: 0.9 }
        innerFollower.drive!.kind = 'follow'
        innerFollower.drive!.lead = innerLead
        innerFollower.drive!.fade = { ...inner, role: 'follower', from: 0.8 }
        const followerBefore = innerFollower.drive!.fade
        const actions = list.map(() => ({ kind: 'track', fadeLead: false }))
        alignNestedFades(list, parents, index, actions)
        expect(innerLead.drive!.fade).toBe(inner)
        expect(innerFollower.drive!.fade).toBe(followerBefore)
        actions[1]!.fadeLead = true
        alignNestedFades(list, parents, index, actions)
        expect(outerLead.drive!.fade).toBe(outer)
        expect(innerLead.drive!.fade).toEqual({
            ...inner,
            elapsed: 0.6,
            origin: 2,
            law,
        })
        expect(innerFollower.drive!.fade).toEqual({
            ...followerBefore,
            elapsed: 0.6,
            origin: 2,
            law,
        })
        expect(innerLead.drive!.fade!.law).toBe(law)
        expect(innerFollower.drive!.fade!.law).toBe(law)
    })
})
