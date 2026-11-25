// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { IDENTITY_MAP, still } from '../../geometry'
import type { Action } from '../../plan'
import { sampleTimelines } from '../../scope/flush/apply/timelines'
import type { FlushEntry, FlushReadState } from '../../scope/flush/pass'
import type { FrameNode, Timeline } from '../../scope/model'
import type { SolveNode } from '../../solve'
import {
    box,
    drive,
    frameNode,
    geometry,
    participant,
    track,
} from './flush_sample_fixtures'

type Mutable<T> = { -readonly [K in keyof T]: T[K] }
const NONE: Action = { kind: 'none' }
const KEEP: Action = { kind: 'keep' }
const map = { x: { k: 2, b: 7 }, y: { k: 3, b: 13 } }
const map2 = { x: { k: 5, b: 17 }, y: { k: 7, b: 23 } }

function priorTimeline(): Timeline {
    return {
        ghost: {
            nodes: [],
            timelines: [],
            elapsed: [],
            origins: [],
            solved: null,
        },
        at: 0,
        ox: 47,
        oy: 59,
        deps: [],
        done: false,
    }
}

function fixture() {
    const old = Array.from({ length: 7 }, (_, i) => participant(i))
    for (const p of old) p.drive = drive()
    // Drawn order has two irrelevant nodes and a follower of another child.
    const parents = [-1, -1, -1, 1, 1, 4, 1]
    const drawnFrame = old.map((p, i) =>
        frameNode(p, parents[i]!, {
            ...geometry(box(i * 11, i * 7)),
            ox: 100 + i * 3,
            oy: 200 + i * 5,
        })
    )
    // Current topology deliberately differs in both order and parent index.
    const list = [old[1]!, old[6]!, old[5]!, old[3]!, old[4]!, old[0]!, old[2]!]
    const decision = { actions: [NONE, KEEP, KEEP, NONE, NONE, NONE, NONE] }
    const entry = {
        topology: { list, parents: [-1, 0, 0, 0, 0, -1, -1] },
        scratch: { unmeasured: list.map(() => false) },
        drawnFrame,
        drawnState: old.map((_, i): FlushEntry['drawnState'][number] => ({
            origin: i === 3 ? null : 31 + i * 11,
            timeline: null,
        })),
    }
    const read: Pick<FlushReadState, 'reexpress'> = {
        reexpress: list.map(() => ({
            path: 'unchanged',
            exact: true,
            dx: 0,
            dy: 0,
        })),
    }
    const solved: Mutable<SolveNode>[] = drawnFrame.map((n, i) => ({
        parent: n.parent,
        a: n.geometry.a,
        box: n.geometry.box,
        ox: 300 + i * 2,
        oy: 400 + i * 4,
        inner: IDENTITY_MAP,
        fx: 0.25,
        fy: 0.75,
        track,
        elapsed: (i + 1) / 16,
        follow: i === 4 ? 3 : -1,
        fade: { role: 'follower', from: 0.8, elapsed: 0.2, law: track.law },
        radius: [3, 5, 7, 11, 13, 17, 19, 23],
        radiusBlend: { from: [11], to: [31], elapsed: 0.2, track },
        posed: still(map2),
    }))
    solved[5]!.layers = [
        { at: 1, map },
        { at: 4, map: map2 },
    ]
    solved[6]!.layers = []
    const frame = { solveNodes: vi.fn((_at: readonly FrameNode[]) => solved) }
    const sample = () => sampleTimelines(entry, read, decision, frame)
    return { old, list, entry, read, decision, solved, frame, sample }
}

describe('sampleTimelines (A4)', () => {
    it('uses one sampled frame and a shared minimal ghost, remapping parents, follows, layers and each dependency set', () => {
        const f = fixture()
        const earlier = priorTimeline()
        f.entry.drawnState[3] = { origin: 73, timeline: earlier }
        f.entry.drawnState[4] = { origin: null, timeline: null }
        // Live drives may already have a different time origin or timeline.
        f.old[3]!.drive!.timeline = priorTimeline()
        f.old[3]!.drive!.origin = 999
        const result = f.sample()
        expect(f.frame.solveNodes).toHaveBeenCalledExactlyOnceWith(
            f.entry.drawnFrame
        )
        expect(f.frame.solveNodes.mock.calls[0]![0]).toBe(f.entry.drawnFrame)
        expect([...result.keys()]).toEqual([1, 2])
        const a = result.get(1)!
        const b = result.get(2)!
        expect(a.ghost).toBe(b.ghost)
        expect(a).toMatchObject({
            at: 4,
            ox: 118,
            oy: 230,
            deps: [4, 0],
            done: false,
        })
        expect(b).toMatchObject({
            at: 3,
            ox: 115,
            oy: 225,
            deps: [3, 2, 1, 0],
            done: false,
        })
        const ghost = a.ghost
        const order = [1, 3, 4, 5, 6]
        expect(ghost.nodes.map((n) => n.parent)).toEqual([-1, 0, 0, 2, 0])
        expect(ghost.nodes.map((n) => n.follow)).toEqual([-1, -1, 1, -1, -1])
        expect(ghost.nodes.map((n) => n.a)).toEqual(
            order.map((i) => f.solved[i]!.a)
        )
        expect(ghost.nodes.map((n) => n.ox)).toEqual([302, 306, 308, 310, 312])
        expect(ghost.nodes.map((n) => n.oy)).toEqual([404, 412, 416, 420, 424])
        expect(ghost.timelines).toEqual([null, earlier, null, null, null])
        expect(ghost.timelines[1]).toBe(earlier)
        expect(ghost.origins).toEqual([42, 73, null, 86, 97])
        expect(ghost.elapsed).toEqual([2 / 16, 4 / 16, 5 / 16, 6 / 16, 7 / 16])
        expect(ghost.solved).toBeNull()
        expect(ghost.nodes.map((n) => n.layers)).toEqual([
            null,
            null,
            null,
            [
                { at: 0, map },
                { at: 2, map: map2 },
            ],
            [],
        ])
        expect(ghost.nodes[3]!.layers![0]!.map).toBe(map)
        for (const [k, i] of order.entries()) {
            const copy = ghost.nodes[k]!
            const original = f.solved[i]!
            expect(copy).not.toBe(original)
            expect(copy.track).toBe(track)
            expect(copy.inner).toBe(IDENTITY_MAP)
            expect(copy).toMatchObject({
                fade: null,
                radius: null,
                radiusBlend: null,
                posed: null,
                fx: 0.25,
                fy: 0.75,
            })
            expect(original.fade).not.toBeNull()
            expect(original.radius).not.toBeNull()
            expect(original.radiusBlend).not.toBeNull()
            expect(original.posed).not.toBeNull()
        }
        // Subsequent solves reuse and mutate SolveNodes and the sampled FrameNodes.
        const node = f.solved[5]!
        expect(ghost.nodes[3]!.layers).not.toBe(node.layers)
        expect(ghost.nodes[3]!.layers![0]).not.toBe(node.layers![0])
        node.elapsed = 0.9
        node.parent = -1
        node.follow = 6
        node.layers = null
        node.a = box(777)
        f.entry.drawnState[3] = { origin: 999, timeline: null }
        f.entry.drawnFrame[5]!.geometry = geometry(box(123))
        expect(ghost.nodes[3]).toMatchObject({
            elapsed: 6 / 16,
            parent: 2,
            follow: -1,
            a: box(55, 35),
        })
        expect(ghost.nodes[3]!.layers).toEqual([
            { at: 0, map },
            { at: 2, map: map2 },
        ])
        expect(ghost.timelines[1]).toBe(earlier)
        expect(ghost.origins[1]).toBe(73)
        expect(b.ox).toBe(115)
        expect(b.oy).toBe(225)
    })

    it.each([
        'no keep',
        'non-keep action',
        'top level',
        'drive missing',
        'existing timeline',
        'ended track',
        'null track',
        'static drive',
        'measured translation',
        'absent from drawn frame',
    ] as const)('does not solve for %s', (reason) => {
        const f = fixture()
        f.decision.actions[2] = NONE
        const d = f.list[1]!.drive!
        switch (reason) {
            case 'no keep':
                f.decision.actions[1] = NONE
                break
            case 'non-keep action':
                f.decision.actions[1] = {
                    kind: 'track',
                    track,
                    fadeLead: false,
                    handoffFrom: undefined,
                }
                f.decision.actions[0] = KEEP
                break
            case 'top level':
                f.entry.topology.parents[1] = -1
                break
            case 'drive missing':
                f.list[1]!.drive = null
                break
            case 'existing timeline':
                d.timeline = priorTimeline()
                break
            case 'ended track':
                d.elapsed = 1
                break
            case 'null track':
                d.track = null
                break
            case 'static drive':
                d.kind = 'static'
                break
            case 'measured translation':
                f.read.reexpress[1] = {
                    path: 'translate',
                    exact: true,
                    dx: 2,
                    dy: 3,
                }
                break
            case 'absent from drawn frame':
                f.entry.drawnFrame.pop()
                break
            default:
                throw new Error(reason)
        }
        expect(f.sample().size).toBe(0)
        expect(f.frame.solveNodes).not.toHaveBeenCalled()
    })

    it.each([
        'translate',
        'unchanged',
        'retarget',
        null,
    ] as const)('keeps an unmeasured nested track with path %s, excluding it from the measured-translate bypass', (path) => {
        const f = fixture()
        f.decision.actions[2] = NONE
        f.entry.scratch.unmeasured[1] = true
        f.read.reexpress[1] = { path, exact: true, dx: 2, dy: 3 }
        const m = f.sample()
        expect(f.frame.solveNodes).toHaveBeenCalledTimes(1)
        expect([...m.keys()]).toEqual([1])
        expect(m.get(1)).toMatchObject({
            at: 1,
            deps: [1, 0],
            ox: 118,
            oy: 230,
        })
    })

    it('does not resample a running pose timeline under a participant ancestor', () => {
        const f = fixture()
        f.decision.actions[2] = NONE
        const timeline: Timeline = {
            ...priorTimeline(),
            ghost: {
                nodes: [f.solved[1]!],
                timelines: [null],
                elapsed: [0.25],
                origins: [31],
                solved: null,
            },
            deps: [0],
        }
        const d = f.list[1]!.drive!
        d.track = null
        d.timeline = timeline
        expect(f.sample().size).toBe(0)
        expect(f.frame.solveNodes).not.toHaveBeenCalled()
        expect(d.timeline).toBe(timeline)

        f.decision.actions[2] = KEEP
        expect([...f.sample().keys()]).toEqual([2])
        expect(f.frame.solveNodes).toHaveBeenCalledExactlyOnceWith(
            f.entry.drawnFrame
        )
    })

    it('uses a missing reexpression as no measured translation, and excludes a measured translation beside a wanted track', () => {
        const f = fixture()
        f.read.reexpress[1] = { path: 'translate', exact: true, dx: 2, dy: 3 }
        f.read.reexpress[2] = null
        const m = f.sample()
        expect(f.frame.solveNodes).toHaveBeenCalledTimes(1)
        expect([...m.keys()]).toEqual([2])
        expect(m.get(2)?.deps).toEqual([3, 2, 1, 0])
    })
})
