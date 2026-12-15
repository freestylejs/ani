import { describe, expect, it, vi } from 'vitest'
import { IDENTITY_MAP } from '../../geometry'
import { IDENTITY_MATRIX, IDENTITY_POSE } from '../../scope/constants'
import { FrameList } from '../../scope/execution/frame_list'
import type {
    Drive,
    DriveHold,
    FrameNode,
    Geometry,
    Ghost,
    Participant,
    Timeline,
} from '../../scope/model'
import type { Track } from '../../solve'

const geometry: Geometry = {
    a: { x: 0, y: 0, w: 100, h: 50 },
    box: { x: 0, y: 0, w: 100, h: 50 },
    ox: 50,
    oy: 25,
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
const track: Track = {
    b: [30, 25, 100, 50],
    a: [50, 25, 100, 50],
    seed: [0, 0, 0, 0],
    delay: 0,
    fx: 0.5,
    fy: 0.5,
    law: {
        kind: 'timing',
        duration: 2,
        curve: { value: (t) => t, slope: () => 1, slope0: 1 },
    },
    anchor: null,
    moving: false,
}

function drive(kind: Drive['kind'] = 'track'): Drive {
    return {
        kind,
        track: kind === 'track' ? track : null,
        elapsed: 0,
        timeline: null,
        fade: null,
        lead: null,
        radiusBlend: null,
        frozen: null,
        authored: geometry.authored,
        written: new Map(),
    } as Drive
}

function node(
    parent = -1,
    ancestor: Participant | null = null,
    d: Drive | null = null
): FrameNode {
    const p = {
        drive: d,
        parent: ancestor,
        hold: null,
        ride: null,
        options: {},
        geometry,
        removed: false,
    } as Participant
    return {
        p,
        parent,
        geometry,
        ancestry: new Map(),
        solveNode: null,
        solved: null,
    }
}

function list(waapi = false, syncElapsed = vi.fn()): FrameList {
    return new FrameList({ syncElapsed }, { waapi })
}

describe('scope/frame_list', () => {
    it('prunes only undriven subtrees and relinks shifted ancestor indices', () => {
        const frame = list()
        const dropped = node()
        const ancestor = node()
        const child = node(1, ancestor.p, drive())
        const grandchild = node(2, child.p, drive('static'))
        const unused = node(1, ancestor.p)
        const initial = [dropped, ancestor, child, grandchild, unused]
        frame.replace(initial)
        frame.prune()
        expect(frame.nodes).toEqual([ancestor, child, grandchild])
        expect(frame.nodes.map((n) => n.parent)).toEqual([-1, 0, 1])
        expect(frame.nodes[1]).toBe(child)
        expect(frame.tracks).toBe(1)
        expect(frame.ancestorAnimates(grandchild.p)).toBe(true)
        expect(frame.ancestorAnimates(child.p)).toBe(false)
        const kept = frame.nodes
        frame.prune()
        expect(frame.nodes).toBe(kept)
        child.p.drive = null
        grandchild.p.drive = null
        frame.prune()
        expect(frame.nodes).toEqual([])
    })

    it('keeps a held exiting follower: presence still owns it at its last pose', () => {
        const frame = list()
        const settled = node()
        const held = node(-1, null, drive('held'))
        frame.replace([settled, held])
        frame.prune()
        expect(frame.nodes).toEqual([held])
    })

    it('rebuilds through removed ancestors and preserves frozen geometry and solve scratch', () => {
        const frame = list()
        const root = node()
        const middle = node(0, root.p)
        const child = node(1, middle.p, drive())
        const detached = node()
        frame.replace([root, middle, child, detached])
        const solved = frame.solveNodes(frame.nodes)
        const childSolve = solved[2]
        middle.p.removed = true
        frame.rebuild()
        expect(frame.nodes.map((n) => n.p)).toEqual([root.p, child.p])
        expect(frame.nodes.map((n) => n.parent)).toEqual([-1, 0])
        expect(frame.nodes[1]).not.toBe(child)
        expect(frame.nodes[1]?.geometry).toBe(child.geometry)
        expect(frame.nodes[1]?.ancestry).toBe(child.ancestry)
        expect(frame.nodes[1]?.solveNode).toBe(childSolve)
    })

    it('reuses the layer memo for one array and invalidates by array identity', () => {
        const frame = list()
        const parent = node()
        const child = node(0, parent.p)
        child.ancestry = new Map([[parent.p, { ...IDENTITY_MATRIX, e: 10 }]])
        const initial = [parent, child]
        frame.replace(initial)
        const a = frame.solveNodes(frame.nodes)[1]!.layers
        expect(a).toHaveLength(1)
        expect(a?.[0]?.map.x.b).toBe(10)
        expect(frame.solveNodes(frame.nodes)[1]!.layers).toBe(a)
        frame.dropStaleLayers()
        expect(frame.solveNodes(frame.nodes)[1]!.layers).toBe(a)
        frame.replace([...initial])
        frame.dropStaleLayers()
        const b = frame.solveNodes(initial)[1]!.layers
        expect(b).not.toBe(a)
        const replacement = frame.nodes
        const c = frame.solveNodes(replacement)[1]!.layers
        expect(c).not.toBe(b)
        frame.clearEpochs()
        expect(frame.solveNodes(replacement)[1]!.layers).not.toBe(c)
        frame.clear()
        expect(frame.nodes).toEqual([])
    })

    it('keeps one live held set and independent key-restored marks', () => {
        const frame = list()
        const a = node().p
        const b = node().p
        const holding = frame.holding
        frame.hold(a)
        frame.hold(a)
        frame.hold(b)
        expect([...holding]).toEqual([a, b])
        frame.markKeyRestored(a)
        expect(frame.isKeyRestored([b, a])).toBe(true)
        expect(frame.isKeyRestored([b])).toBe(false)
        expect(frame.unmarkKeyRestored(a)).toBe(true)
        expect(frame.unmarkKeyRestored(a)).toBe(false)
        frame.markKeyRestored(b)
        frame.release(a)
        expect([...holding]).toEqual([b])
        frame.releaseAll()
        expect(holding.size).toBe(0)
        expect(frame.isKeyRestored([b])).toBe(true)
        frame.clearKeyRestored()
        expect(frame.isKeyRestored([a, b])).toBe(false)
    })

    it('solves held geometry into reusable overrides with screen shift removed', () => {
        const frame = list()
        const held = node(-1, null, drive('held'))
        const hold = {
            state: 'held',
            hx: 100,
            hy: 70,
            shiftX: 10,
            shiftY: -5,
            size: { w: 40, h: 20, vw: 8, vh: -4 },
        } as DriveHold
        held.p.hold = hold
        frame.replace([held])
        const input = frame.solveNodes(frame.nodes)[0]!
        expect(input.track).toBeNull()
        expect(input.override).toEqual({
            box: { x: 70, y: 65, w: 40, h: 20 },
            velocity: { x: -4, y: 2, w: 8, h: -4 },
        })
        const override = input.override
        hold.hx = 110
        const next = frame.solveNodes(frame.nodes)[0]!
        expect(next).toBe(input)
        expect(next.override).toBe(override)
        expect(next.override?.box.x).toBe(80)
    })

    it('advances the ghost solve epoch only at the clock tick', () => {
        const frame = list()
        const n = node(-1, null, drive())
        frame.replace([n])
        const ghost: Ghost = {
            nodes: frame.solveNodes(frame.nodes).map((s) => ({ ...s })),
            timelines: [null],
            elapsed: [0],
            origins: [null],
            solved: null,
        }
        const timeline: Timeline = {
            ghost,
            at: 0,
            ox: geometry.ox,
            oy: geometry.oy,
            deps: [0],
            done: false,
        }
        n.p.drive!.timeline = timeline
        frame.solveNodes(frame.nodes)
        const first = ghost.solved
        expect(first?.tick).toBe(0)
        frame.solveNodes(frame.nodes)
        expect(ghost.solved).toBe(first)
        frame.advanceTick()
        frame.solveNodes(frame.nodes)
        expect(ghost.solved).not.toBe(first)
        expect(ghost.solved?.tick).toBe(1)
    })

    it('samples native time only for a nonempty WAAPI frame and freezes the lazy rate sample', () => {
        const n = node(-1, null, drive())
        const syncElapsed = vi.fn(() => {
            n.p.drive!.elapsed = 1
        })
        const frame = list(true, syncElapsed)
        expect(frame.engineState().poses.size).toBe(0)
        expect(syncElapsed).not.toHaveBeenCalled()
        frame.replace([n])
        const state = frame.engineState()
        expect(syncElapsed).toHaveBeenCalledTimes(1)
        expect(n.p.drive!.elapsed).toBe(1)
        expect(state.moving.has(n.p)).toBe(true)
        expect(state.poses.get(n.p)?.tx).toBe(-10)
        const next = node()
        frame.replace([next])
        expect(state.poseRates.has(n.p)).toBe(true)
        expect(state.poseRates.has(next.p)).toBe(false)
        expect(state.poseRates).toBe(state.poseRates)
        const raf = list(false, syncElapsed)
        raf.replace([n])
        expect(raf.engineState().poses.get(n.p)).toEqual(IDENTITY_POSE)
        expect(syncElapsed).toHaveBeenCalledTimes(1)
    })

    it('carries velocity through changed parent presence layers but leaves an unchanged sample alone', () => {
        const frame = list()
        const parent = node()
        const child = node(0, parent.p, drive())
        frame.replace([parent, child])
        const index = new Map([
            [parent.p, 0],
            [child.p, 1],
        ])
        const rate = { x: 10, y: 3, w: 0, h: 0 }
        const rates = new Map([[child.p, rate]])
        frame.carryRates(index, [geometry, geometry], rates)
        expect(rates.get(child.p)).toBe(rate)
        frame.carryRates(
            index,
            [{ ...geometry, matrix: { ...IDENTITY_MATRIX, a: 2 } }, geometry],
            rates
        )
        expect(rates.get(child.p)).toEqual({ x: 20, y: 3, w: 0, h: 0 })
    })
})
