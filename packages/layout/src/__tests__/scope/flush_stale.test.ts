// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest'
import { readTransform } from '../../dom'
import type { Action, Plan, PlanNode } from '../../plan'
import type { FlushDecision } from '../../scope/flush/pass'
import { staleReports } from '../../scope/flush/stale'
import type { Mutable } from '../../scope/model'
import { ReadScratch } from '../../scope/read/scratch'
import {
    box,
    capture,
    drive,
    engine,
    geometry,
    participant,
} from './flush_sample_fixtures'

const NONE: Action = { kind: 'none' }
const KEEP: Action = { kind: 'keep' }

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

function fixture(actions: readonly Action[], parents: number[]) {
    const list = parents.map((_, i) => participant(i))
    const scratch = new ReadScratch().flush
    for (const parent of parents) {
        scratch.rects.push(box())
        scratch.offsets.push([101, 41])
        scratch.geometry.push(geometry())
        scratch.lastGeometry.push(geometry())
        scratch.lastBoxes.push(box())
        scratch.lastParent.push(list[parent] ?? null)
        scratch.unmeasured.push(true)
        scratch.bounds.push(undefined)
    }
    const nodes = parents.map(planNode)
    const styles = list.map((p) =>
        Object.assign(p.element.style, {
            width: '100px',
            height: '40px',
            boxSizing: 'border-box',
        })
    )
    const styleOf = Object.assign(
        vi.fn((i: number) => styles[i]!),
        {
            has: () => false,
            transform: (i: number) => readTransform(styles[i]!),
        }
    )
    const result: Plan = {
        status: 'run',
        actions,
        snapped: [],
        degraded: [],
        leads: new Map(),
        handoffs: new Map(),
        warnings: [],
        movers: 0,
    }
    const read: Mutable<Parameters<typeof staleReports>[1]> = {
        stale: true,
        engine: engine(),
        styleOf,
        reexpress: actions.map(() => ({
            dx: 0,
            dy: 0,
            exact: true,
            path: 'unchanged',
        })),
        nodes,
        result,
    }
    const entry: Mutable<Parameters<typeof staleReports>[0]> = {
        cap: null,
        fresh: null,
        topology: { list, parents },
        scratch,
    }
    const snapped: FlushDecision['snapped'] = []
    const at: number[] = []
    const config = { threshold: 1 }
    const sample = () => staleReports(entry, read, snapped, at, config)
    return {
        list,
        scratch,
        styles,
        styleOf,
        nodes,
        entry,
        read,
        snapped,
        at,
        config,
        sample,
    }
}

describe('staleReports', () => {
    it('does nothing on a non-stale flush, leaving even pre-existing bounds and snaps untouched', () => {
        const f = fixture([KEEP], [-1])
        f.read.stale = false
        f.read.nodes[0] = null
        f.scratch.bounds[0] = 13
        const snap = { element: f.list[0]!.element, reason: 'reduced' as const }
        f.snapped.push(snap)
        f.sample()
        expect(f.snapped).toEqual([snap])
        expect(f.snapped[0]).toBe(snap)
        expect(f.at).toEqual([])
        expect(f.scratch.bounds).toEqual([13])
        expect(f.styleOf).not.toHaveBeenCalled()
    })

    it.each([
        0, 7,
    ])('uses the existing memo value %s, including zero, without even reading degenerate-parent style', (value) => {
        const f = fixture([NONE, KEEP], [-1, 0])
        f.scratch.unmeasured[0] = false
        f.scratch.offsets[0] = [1, 1]
        f.scratch.bounds[1] = value
        const memo = f.scratch.bounds
        f.sample()
        expect(f.scratch.bounds).toBe(memo)
        expect(memo).toEqual([undefined, value])
        expect(f.at).toEqual(value ? [1] : [])
        expect(f.snapped).toEqual(
            value ? [{ element: f.list[1]!.element, reason: 'stale' }] : []
        )
        expect(f.styleOf).not.toHaveBeenCalled()
    })

    it.each([
        'own geometry',
        'prior geometry',
        'parent changed',
        'parent geometry',
        'prior parent geometry',
        'parent box',
    ] as const)('returns an infinite bound for missing %s', (missing) => {
        const f = fixture([NONE, KEEP], [-1, 0])
        f.scratch.unmeasured[0] = false
        switch (missing) {
            case 'own geometry':
                f.scratch.geometry[1] = null
                break
            case 'prior geometry':
                f.scratch.lastGeometry[1] = null
                break
            case 'parent changed':
                f.scratch.lastParent[1] = null
                break
            case 'parent geometry':
                f.scratch.geometry[0] = null
                break
            case 'prior parent geometry':
                f.scratch.lastGeometry[0] = null
                break
            case 'parent box':
                f.scratch.lastBoxes[0] = null
                break
            default:
                throw new Error(`Unknown fixture: ${missing}`)
        }
        f.sample()
        expect(f.scratch.bounds).toEqual([undefined, Infinity])
        expect(f.at).toEqual([1])
        expect(f.snapped).toEqual([
            { element: f.list[1]!.element, reason: 'stale' },
        ])
        expect(f.styleOf).not.toHaveBeenCalled()
    })

    it.each([
        box(7, 0, 93, 40),
        box(0, 11, 100, 29),
        box(0, 0, 113, 40),
        box(0, 0, 100, 57),
    ])('uses the displaced parent edge rather than its origin only (%j)', (before) => {
        const f = fixture([NONE, KEEP], [-1, 0])
        f.scratch.unmeasured[0] = false
        f.scratch.lastBoxes[0] = before
        f.sample()
        expect(f.scratch.bounds).toEqual([
            undefined,
            Math.max(
                Math.abs(before.x),
                Math.abs(before.y),
                Math.abs(before.x + before.w - 100),
                Math.abs(before.y + before.h - 40)
            ),
        ])
        expect(f.at).toEqual([1])
    })

    it('uses the inverse own maps, sampled scale and non-centred origin for a root bound', () => {
        const f = fixture([KEEP], [-1])
        // Previous CSS box (0,0,50,20); new CSS box (4,3,52,20).
        // X edge bound = 4 + (1 + 2*2)*1.5*2 = 19; Y bound = 3.
        f.scratch.lastGeometry[0] = {
            ...geometry(box(7, 5, 100, 60)),
            inner: { x: { k: 2, b: 7 }, y: { k: 3, b: 5 } },
        }
        f.scratch.geometry[0] = {
            ...geometry(box(15, 14, 104, 60)),
            inner: { x: { k: 2, b: 7 }, y: { k: 3, b: 5 } },
            fx: 1.5,
        }
        f.read.engine.poses.set(f.list[0]!, { tx: 23, ty: 29, sx: 2, sy: 3 })
        f.config.threshold = 20
        f.sample()
        expect(f.scratch.bounds).toEqual([19])
        expect(f.at).toEqual([])
    })

    it('asks the parent drive and threshold after the lazy border read, and memoizes recursive reads', () => {
        const f = fixture([NONE, KEEP, KEEP, KEEP], [-1, 0, 1, 1])
        f.scratch.unmeasured[0] = false
        f.scratch.unmeasured[1] = false
        f.scratch.offsets[1] = [1, 41]
        f.scratch.offsets[0] = [101, 41]
        f.scratch.rects[1] = box(0, 0, 120, 40)
        f.scratch.geometry[1] = geometry(box(2))
        f.scratch.geometry[2] = geometry(box(3))
        f.scratch.geometry[3] = geometry(box(4))
        f.scratch.lastBoxes[1] = box(-80)
        f.styles[1]!.width = '30px'
        f.config.threshold = 1
        f.styleOf.mockImplementation((i) => {
            // The drive was absent before ownBound needed its parent's border.
            f.list[1]!.drive = drive()
            f.config.threshold = 12
            return f.styles[i]!
        })
        f.sample()
        // Parent β = 2*100/40 = 5; children add 120/30 times 1 or 2.
        expect(f.scratch.bounds).toEqual([undefined, 5, 9, 13])
        expect(f.styleOf.mock.calls).toEqual([[1], [1]])
        expect(f.at).toEqual([3])
        expect(f.snapped).toEqual([
            { element: f.list[3]!.element, reason: 'stale' },
        ])
    })

    it('uses a present aged-capture box even for an undriven parent and falls back to the saved box for another node', () => {
        const f = fixture([NONE, KEEP, NONE], [-1, 0, -1])
        f.entry.cap = capture()
        f.entry.cap.aged = true
        f.entry.cap.rects.set(f.list[0]!, box(-3))
        f.scratch.lastBoxes[0] = box(-80)
        f.scratch.lastBoxes[2] = box(-9)
        f.sample()
        expect(f.scratch.bounds).toEqual([undefined, 3, undefined])
        expect(f.at).toEqual([0, 1, 2])
    })
})
