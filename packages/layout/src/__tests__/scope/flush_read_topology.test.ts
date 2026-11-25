// @vitest-environment jsdom

import { describe, expect, it } from 'vitest'
import { flatTree } from '../../dom'
import { type Box, IDENTITY_MAP } from '../../geometry'
import { linkPresence } from '../../presence_link'
import { IDENTITY_MATRIX } from '../../scope/constants'
import type { FlushEntry } from '../../scope/flush/pass'
import { readTopology } from '../../scope/flush/read/topology'
import type {
    Capture,
    Drive,
    DriveHold,
    EngineState,
    FrameNode,
    Geometry,
    Participant,
    ParticipantTree,
} from '../../scope/model'
import { ReadScratch } from '../../scope/read/scratch'

type Entry = Pick<FlushEntry, 'scratch' | 'topology' | 'fresh'>

const box = (x: number): Box => ({ x, y: 0, w: 40, h: 20 })

function engine(): EngineState {
    return {
        poses: new Map(),
        rates: new Map(),
        poseRates: new Map(),
        moving: new Set(),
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

function geometry(x: number): Geometry {
    return {
        a: box(x),
        box: box(x),
        ox: x + 20,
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

function node(p: Participant): FrameNode {
    return {
        p,
        parent: -1,
        geometry: geometry(p.order),
        ancestry: new Map(),
        solveNode: null,
        solved: null,
    }
}

function fixture(
    list: Participant[],
    parents: number[],
    registeredThrough: number
) {
    const topology: ParticipantTree = {
        list,
        parents,
        index: new Map(list.map((p, i) => [p, i])),
        flat: list.map(() => null),
        tree: flatTree(new Map()),
    }
    const capture: Capture = {
        live: true,
        aged: false,
        capped: false,
        disarm: () => {
            // Not used by this read operation.
        },
        rects: new Map(),
        registeredThrough,
        added: new Set(),
        unsupported: new Map(),
        radius: new Map(),
        engine: engine(),
        support: null,
        scrolling: new Map(),
        flat: new Map(),
        tree: topology,
    }
    const entry: Entry = {
        topology,
        fresh: capture,
        scratch: new ReadScratch().flush,
    }
    const frame = { nodes: [], engineState: () => engine() }
    return { entry, capture, frame }
}

describe('scope/flush/topology', () => {
    it('propagates child and driven-subtree flags up the tree, not down or across roots', () => {
        const list = [1, 2, 3, 4, 5, 6].map(participant)
        const { entry, capture, frame } = fixture(list, [-1, 0, 1, 0, -1, 4], 6)
        // Only drive identity/non-nullness is read by this stage.
        list[2]!.drive = { kind: 'static' } as Drive
        for (const p of list) capture.rects.set(p, box(p.order))
        const { hasChild, subtreeDriven, unmeasured, beforeRects } =
            entry.scratch
        hasChild.push(...Array<boolean>(9).fill(true))
        subtreeDriven.push(...Array<boolean>(9).fill(true))
        unmeasured.push(...Array<boolean>(9).fill(true))
        beforeRects.push(...Array<Box>(9).fill(box(99)))

        const result = readTopology(entry, frame)
        expect(result).toEqual({
            anyHold: false,
            anyRide: false,
            anyDrive: true,
            stale: false,
            engine: capture.engine,
            frozen: new Map(),
        })
        expect(result.engine).toBe(capture.engine)
        expect(entry.scratch.hasChild).toBe(hasChild)
        expect(entry.scratch.subtreeDriven).toBe(subtreeDriven)
        expect(entry.scratch.unmeasured).toBe(unmeasured)
        expect(entry.scratch.beforeRects).toBe(beforeRects)
        expect(hasChild).toEqual([true, true, false, false, true, false])
        expect(subtreeDriven).toEqual([true, true, true, false, false, false])
        expect(unmeasured).toEqual([false, false, false, false, false, false])
        expect(beforeRects).toEqual([
            box(1),
            box(2),
            box(3),
            box(4),
            box(5),
            box(6),
        ])
        list.forEach((p, i) =>
            expect(beforeRects[i]).toBe(capture.rects.get(p))
        )
    })

    it('classifies registered, capture-added, changed-key, late and presence-enter nodes and propagates missing B', () => {
        const normal = participant(1)
        const missing = participant(2)
        const child = participant(3)
        const grandchild = participant(4)
        const keyed = participant(5)
        const keyedWithoutB = participant(6)
        const registeredPresence = participant(7)
        const added = participant(8)
        const late = participant(9)
        const enter = participant(10)
        const enterUnderMissing = participant(11)
        const lateKeyed = participant(12)
        const addedWithoutB = participant(13)
        const list = [
            normal,
            missing,
            child,
            grandchild,
            keyed,
            keyedWithoutB,
            registeredPresence,
            added,
            late,
            enter,
            enterUnderMissing,
            lateKeyed,
            addedWithoutB,
        ]
        const { entry, capture, frame } = fixture(
            list,
            [-1, -1, 1, 2, -1, -1, -1, -1, -1, -1, 1, -1, -1],
            7
        )
        for (const p of [
            normal,
            child,
            grandchild,
            keyed,
            added,
            late,
            lateKeyed,
        ])
            capture.rects.set(p, box(p.order))
        keyed.keyChanged = true
        keyedWithoutB.keyChanged = true
        lateKeyed.keyChanged = true
        capture.added.add(added)
        capture.added.add(addedWithoutB)
        const link = {
            exiting: false,
            opacity: true,
            hold: () => {
                // Not used by this read operation.
            },
        }
        const unlink = linkPresence(enter.element, link)
        const unlinkChild = linkPresence(enterUnderMissing.element, link)
        const unlinkRegistered = linkPresence(registeredPresence.element, link)
        try {
            const result = readTopology(entry, frame)
            expect(result.stale).toBe(true)
            expect(entry.scratch.unmeasured).toEqual([
                false,
                true,
                true,
                true,
                false,
                false,
                true,
                false,
                true,
                false,
                true,
                true,
                true,
            ])
            expect(entry.scratch.beforeRects).toEqual([
                box(1),
                null,
                null,
                null,
                null,
                null,
                null,
                box(8),
                null,
                null,
                null,
                null,
                null,
            ])
            expect(entry.scratch.beforeRects[0]).toBe(capture.rects.get(normal))
            expect(entry.scratch.beforeRects[7]).toBe(capture.rects.get(added))
            expect(result.anyDrive).toBe(false)
        } finally {
            unlinkRegistered()
            unlinkChild()
            unlink()
        }
    })

    it('does not report a late presence enter without B as stale on its own', () => {
        const p = participant(2)
        const { entry, frame } = fixture([p], [-1], 1)
        const unlink = linkPresence(p.element, {
            exiting: false,
            opacity: false,
            hold: () => {
                // Not used by this read operation.
            },
        })
        try {
            expect(readTopology(entry, frame).stale).toBe(false)
            expect(entry.scratch.unmeasured).toEqual([false])
            expect(entry.scratch.beforeRects).toEqual([null])
            expect(readTopology({ ...entry, fresh: null }, frame).stale).toBe(
                true
            )
            expect(entry.scratch.unmeasured).toEqual([true])
            expect(entry.scratch.beforeRects).toEqual([null])
        } finally {
            unlink()
        }
    })

    it.each([
        { state: 'held', live: true },
        { state: 'released', live: true },
        { state: 'cancelled', live: true },
        { state: 'invalidated', live: false },
        { state: null, live: false },
    ] as const)('reports hold state $state as live=$live independently of ride and drive', ({
        state,
        live,
    }) => {
        const owner = participant(1)
        const rider = participant(2)
        const { entry, frame, capture } = fixture([owner, rider], [-1, 0], 2)
        capture.rects.set(owner, box(1))
        capture.rects.set(rider, box(2))
        // Only state and ride non-nullness are inspected.
        owner.hold = state === null ? null : ({ state } as DriveHold)
        expect(readTopology(entry, frame)).toMatchObject({
            anyHold: live,
            anyRide: false,
            anyDrive: false,
            stale: false,
        })
        rider.ride = { state: 'invalidated' } as DriveHold
        expect(readTopology(entry, frame)).toMatchObject({
            anyHold: live,
            anyRide: true,
            anyDrive: false,
            stale: false,
        })
    })

    it('snapshots every node on a stale flush, trimming and borrowing the old arrays; leaves them alone when fresh', () => {
        const a = participant(1)
        const b = participant(2)
        const previousParent = participant(3)
        const { entry, capture, frame } = fixture([a, b], [-1, 0], 2)
        a.lastBox = box(10)
        a.geometry = geometry(20)
        a.parent = previousParent
        capture.rects.set(a, box(1))
        const { lastBoxes, lastGeometry, lastParent } = entry.scratch
        lastBoxes.push(box(90), box(91), box(92))
        lastGeometry.push(geometry(90), geometry(91), geometry(92))
        lastParent.push(previousParent, previousParent, previousParent)

        expect(readTopology(entry, frame).stale).toBe(true)
        expect(entry.scratch.lastBoxes).toBe(lastBoxes)
        expect(entry.scratch.lastGeometry).toBe(lastGeometry)
        expect(entry.scratch.lastParent).toBe(lastParent)
        expect(lastBoxes).toEqual([box(10), null])
        expect(lastGeometry).toEqual([a.geometry, null])
        expect(lastParent).toEqual([previousParent, null])
        const oldBox = a.lastBox
        const oldGeometry = a.geometry
        expect(lastBoxes[0]).toBe(oldBox)
        expect(lastGeometry[0]).toBe(oldGeometry)
        expect(lastParent[0]).toBe(previousParent)

        capture.rects.set(b, box(2))
        a.lastBox = box(30)
        a.geometry = geometry(40)
        a.parent = null
        lastBoxes.push(box(99))
        const extraGeometry = geometry(99)
        lastGeometry.push(extraGeometry)
        lastParent.push(b)
        expect(readTopology(entry, frame).stale).toBe(false)
        expect(entry.scratch.lastBoxes).toBe(lastBoxes)
        expect(entry.scratch.lastGeometry).toBe(lastGeometry)
        expect(entry.scratch.lastParent).toBe(lastParent)
        expect(lastBoxes).toEqual([oldBox, null, box(99)])
        expect(lastGeometry).toEqual([oldGeometry, null, extraGeometry])
        expect(lastParent).toEqual([previousParent, null, b])
    })

    it('uses fresh:null for an aged capture and freezes the live frame only after sampling its engine', () => {
        const a = participant(1)
        const b = participant(2)
        const { entry, capture } = fixture([a, b], [-1, 0], 2)
        capture.aged = true
        capture.rects.set(a, box(1))
        capture.rects.set(b, box(2))
        const old = node(a)
        const current = node(a)
        const child = node(b)
        const sample = engine()
        let live: readonly FrameNode[] = [old]
        const events: string[] = []
        const frame = {
            get nodes() {
                events.push('nodes')
                return live
            },
            engineState() {
                events.push('engine')
                live = [current, child]
                return sample
            },
        }
        const result = readTopology({ ...entry, fresh: null }, frame)
        expect(result.stale).toBe(true)
        expect(entry.scratch.unmeasured).toEqual([true, true])
        expect(entry.scratch.beforeRects).toEqual([null, null])
        expect(result.engine).toBe(sample)
        expect(result.frozen.size).toBe(2)
        expect(result.frozen.get(a)).toBe(current)
        expect(result.frozen.get(b)).toBe(child)
        expect(events).toEqual(['engine', 'nodes', 'nodes'])
        live = []
        expect(result.frozen.get(a)).toBe(current)
    })

    it('uses the capture engine without resampling and freezes the current frame nodes by identity', () => {
        const a = participant(1)
        const { entry, capture } = fixture([a], [-1], 1)
        capture.rects.set(a, box(1))
        const current = node(a)
        const result = readTopology(entry, {
            nodes: [current],
            engineState() {
                throw new Error('fresh capture must not sample the live engine')
            },
        })
        expect(result.engine).toBe(capture.engine)
        expect(result.frozen.size).toBe(1)
        expect(result.frozen.get(a)).toBe(current)
    })
})
