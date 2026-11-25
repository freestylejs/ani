// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest'
import type { Action } from '../../plan'
import { NO_ANCESTRY } from '../../scope/constants'
import { rebuildFrame } from '../../scope/flush/apply/frame'
import type {
    Drive,
    FrameNode,
    Matrix,
    Participant,
    Timeline,
} from '../../scope/model'
import {
    box,
    drive,
    frameNode,
    geometry,
    participant,
    track,
} from './flush_sample_fixtures'

const NONE: Action = { kind: 'none' }
const KEEP: Action = { kind: 'keep' }
const STATIC: Action = { kind: 'static' }
const TRACK: Action = {
    kind: 'track',
    track,
    fadeLead: false,
    handoffFrom: undefined,
}
const FOLLOW = (lead: number, start: boolean): Action => ({
    kind: 'follow',
    lead,
    start,
})

function fixture(parents: number[], actions: Action[]) {
    const list = parents.map((_, i) => participant(13 + i * 7))
    const topology = {
        list,
        parents,
        index: new Map(list.map((p, i) => [p, i])),
    }
    const scratch = {
        geometry: list.map((_, i) => geometry(box(100 + i * 11, 50 + i * 3))),
    }
    const frozen = new Map<Participant, FrameNode>()
    const nodes: ({ planned: ReturnType<typeof box> | null } | null)[] =
        list.map(() => null)
    const visualKeeps = new Set<number>()
    const replace = vi.fn((_next: FrameNode[]) => undefined)
    const rebuild = () =>
        rebuildFrame(
            { topology, scratch },
            { frozen, nodes },
            { actions },
            visualKeeps,
            { replace }
        )
    return {
        list,
        topology,
        scratch,
        frozen,
        nodes,
        visualKeeps,
        replace,
        rebuild,
    }
}

function timeline(): Timeline {
    return {
        ghost: {
            nodes: [],
            timelines: [],
            elapsed: [],
            origins: [],
            solved: null,
        },
        at: 0,
        ox: 31,
        oy: 43,
        deps: [],
        done: false,
    }
}

function fading(
    role: 'lead' | 'follower',
    elapsed: number,
    origin: number
): NonNullable<Drive['fade']> {
    return { role, from: 0.37, elapsed, origin, law: track.law }
}

describe('rebuildFrame (A13)', () => {
    it('reuses frame nodes, preserves kept matrices and planned A, refreshes each other action and keeps the follower lead and ancestors', () => {
        const f = fixture(
            [-1, 0, 1, 1, 1, 1, 1, -1, -1, 8, 1, 1, -1, 1],
            [
                NONE,
                STATIC,
                KEEP,
                KEEP,
                KEEP,
                FOLLOW(9, false),
                FOLLOW(9, true),
                KEEP,
                NONE,
                NONE,
                TRACK,
                KEEP,
                NONE,
                FOLLOW(12, false),
            ]
        )
        const p = f.list
        for (const i of [2, 3, 4, 5, 6, 7, 10, 11, 13]) p[i]!.drive = drive()
        p[1]!.drive = { ...drive(), kind: 'static', track: null }
        for (const i of [5, 6])
            p[i]!.drive = { ...drive(), kind: 'follow', lead: p[9]! }
        // A lead absent from the topology is ignored, but its follower remains.
        p[13]!.drive = { ...drive(), kind: 'follow', lead: participant(401) }
        const matrix: Matrix = { a: 1, d: 1, e: 17, f: 19 }
        const grand: Matrix = { a: 1, d: 1, e: 23, f: 29 }
        f.scratch.geometry[0] = { ...f.scratch.geometry[0]!, matrix: grand }
        // The immediate ancestor is identity; only the grandparent matrix is stored.
        for (const i of [2, 3, 4, 5, 6, 7, 10, 11]) {
            const old = frameNode(p[i]!, -1, {
                ...geometry(box(500 + i * 13, 600 + i * 7)),
                matrix,
            })
            old.ancestry = new Map([[p[1]!, matrix]])
            f.frozen.set(p[i]!, old)
        }
        f.nodes[2] = { planned: box(83, 97, 113, 127) }
        f.nodes[5] = { planned: null }
        f.visualKeeps.add(3)
        p[4]!.drive!.timeline = timeline()
        // 11 has no frozen frame, despite a continuing nested keep.
        f.frozen.delete(p[11]!)
        const reused = frameNode(p[2]!, 41, geometry(box(901)))
        p[2]!.frameNode = reused
        f.rebuild()

        expect(f.replace).toHaveBeenCalledTimes(1)
        const next = f.replace.mock.calls[0]![0]
        const included = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13]
        expect(next.map((n) => n.p)).toEqual(included.map((i) => p[i]))
        expect(next.map((n) => n.parent)).toEqual([
            -1, 0, 1, 1, 1, 1, 1, -1, -1, 8, 1, 1, 1,
        ])
        for (const [j, i] of included.entries()) {
            expect(p[i]!.frameNode).toBe(next[j])
            expect(p[i]!.frameIndex).toBe(j)
        }
        expect(p[12]!.frameNode).toBeNull()
        expect(p[12]!.frameIndex).toBe(-1)
        expect(next[2]).toBe(reused)
        expect(reused.geometry.a).toBe(f.nodes[2]!.planned)
        expect(reused.geometry.box).toEqual(box(139, 75))
        expect(reused.geometry.matrix).toBe(matrix)
        expect(reused.ancestry).toBe(f.frozen.get(p[2]!)!.ancestry)
        expect(next[5]!.geometry.a).toBe(f.frozen.get(p[5]!)!.geometry.a)
        expect(next[5]!.geometry.box).toEqual(box(172, 84))
        expect(next[5]!.ancestry).toBe(f.frozen.get(p[5]!)!.ancestry)
        for (const i of [0, 1, 3, 4, 6, 7, 8, 9, 10, 11, 13]) {
            expect(p[i]!.frameNode!.geometry).toBe(f.scratch.geometry[i])
        }
        for (const i of [1, 3, 4, 6, 10, 11, 13]) {
            expect([...p[i]!.frameNode!.ancestry]).toEqual([[p[0], grand]])
        }
        for (const i of [0, 7, 8, 9])
            expect(p[i]!.frameNode!.ancestry).toBe(NO_ANCESTRY)
        expect(next[3]).toMatchObject({ solveNode: null, solved: null })
        expect([...f.visualKeeps]).toEqual([3])
    })

    it('reads each kept drive live when assigning its frame slot, not from an early drive snapshot', () => {
        const f = fixture([-1, 0, 0], [NONE, KEEP, KEEP])
        const readsOf = new Map<Participant, number[]>()
        for (const i of [1, 2]) {
            const p = f.list[i]!
            const initial = drive()
            const live = { ...drive(), timeline: timeline() }
            const old = frameNode(p, 0, geometry(box(701 + i)))
            f.frozen.set(p, old)
            const reads: number[] = []
            Object.defineProperty(p, 'drive', {
                get() {
                    reads.push(p.frameIndex)
                    return p.frameIndex >= 0 ? live : initial
                },
            })
            // Each node is read once more after its own index is assigned.
            f.nodes[i] = { planned: box(901 + i) }
            readsOf.set(p, reads)
        }
        f.rebuild()
        for (const i of [1, 2]) {
            const p = f.list[i]!
            expect(p.frameNode!.geometry).toBe(f.scratch.geometry[i])
            expect(readsOf.get(p)).toContain(i)
        }
    })

    it('aligns fresh nested fades before any frame slot is assigned', () => {
        const freshTrack: Action = {
            kind: 'track',
            track,
            fadeLead: true,
            handoffFrom: undefined,
        }
        const f = fixture(
            [-1, 0, -1, 2],
            [KEEP, freshTrack, FOLLOW(0, false), FOLLOW(1, true)]
        )
        const [outer, inner, oldOuter, oldInner] = f.list as [
            Participant,
            Participant,
            Participant,
            Participant,
        ]
        outer.drive = { ...drive(), fade: fading('lead', 0.37, 73) }
        inner.drive = { ...drive(), fade: fading('lead', 0.11, 17) }
        oldOuter.drive = {
            ...drive(),
            kind: 'follow',
            lead: outer,
            fade: fading('follower', 0.37, 73),
        }
        oldInner.drive = {
            ...drive(),
            kind: 'follow',
            lead: inner,
            fade: fading('follower', 0.19, 29),
        }
        let slot = -1
        const sampled: (number | undefined)[][] = []
        Object.defineProperty(outer, 'frameIndex', {
            get: () => slot,
            set: (i: number) => {
                sampled.push([
                    inner.drive?.fade?.elapsed,
                    oldInner.drive?.fade?.origin ?? undefined,
                ])
                slot = i
            },
        })
        f.rebuild()
        expect(sampled).toEqual([[0.37, 73]])
        expect(inner.drive.fade?.law).toBe(outer.drive.fade?.law)
        expect(oldInner.drive.fade).toMatchObject({
            elapsed: 0.37,
            origin: 73,
            role: 'follower',
            from: 0.37,
        })
        expect(f.replace.mock.calls[0]![0].map((n) => n.parent)).toEqual([
            -1, 0, -1, 2,
        ])
    })

    it('publishes exactly one empty array when no participant is driven', () => {
        const f = fixture([-1, 0], [NONE, NONE])
        f.rebuild()
        expect(f.replace).toHaveBeenCalledExactlyOnceWith([])
        expect(f.list.map((p) => p.frameIndex)).toEqual([-1, -1])
    })
})
