// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Box, Pose } from '../../geometry'
import type { Capture, Participant } from '../../scope/model'
import {
    styleReader,
    supportMatches,
    supportOf,
} from '../../scope/read/support'
import { createRectModel } from '../rect_model'

afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

function participant(): Participant {
    const element = document.createElement('div')
    document.body.append(element)
    return { element } as unknown as Participant
}

function box(w = 100, h = 40): Box {
    return { x: 10, y: 20, w, h }
}

const identity: Pose = { tx: 0, ty: 0, sx: 1, sy: 1 }

describe('scope/read/support', () => {
    it('reuses a clean support pass across position and translation changes, not identity, ancestry, size, offset or scale changes', () => {
        const p = participant()
        const q = participant()
        const list = [p, q]
        const rects = [box(), box(50, 20)]
        const parents = [-1, 0]
        const offsets = [
            [100, 40],
            [50, 20],
        ] as const
        const support: NonNullable<Capture['support']> = {
            list,
            index: new Map([
                [p, 0],
                [q, 1],
            ]),
            parents,
            rects,
            offsets,
            poses: [identity, identity],
            readFree: true,
        }
        const poses = new Map([[p, { ...identity, tx: 25, ty: -10 }]])
        expect(
            supportMatches(
                support,
                list,
                parents,
                [{ ...rects[0]!, x: 40, y: -100 }, rects[1]!],
                offsets,
                poses
            )
        ).toBe(true)
        expect(
            supportMatches(support, [q, p], parents, rects, offsets, poses)
        ).toBe(false)
        expect(
            supportMatches(support, list, [-1, -1], rects, offsets, poses)
        ).toBe(false)
        expect(
            supportMatches(
                support,
                list,
                parents,
                [box(101), rects[1]!],
                offsets,
                poses
            )
        ).toBe(false)
        expect(
            supportMatches(
                support,
                list,
                parents,
                [box(100, 41), rects[1]!],
                offsets,
                poses
            )
        ).toBe(false)
        expect(
            supportMatches(
                support,
                list,
                parents,
                rects,
                [[101, 40], offsets[1]],
                poses
            )
        ).toBe(false)
        expect(
            supportMatches(
                support,
                list,
                parents,
                rects,
                offsets,
                new Map([[p, { ...identity, sx: 2 }]])
            )
        ).toBe(false)
        expect(
            supportMatches(
                support,
                list,
                parents,
                rects,
                offsets,
                new Map([[q, { ...identity, sy: 2 }]])
            )
        ).toBe(false)
    })

    it('uses no style reads for a matching size model and skips unwanted nodes', () => {
        const model = createRectModel()
        const p = participant()
        const q = participant()
        model.place(p.element, box())
        model.place(q.element, box(20, 10))
        const stats = { styles: 0 }
        const reader = styleReader(stats, [p, q])
        const list = [p, q]
        const parents = [-1, 0]
        const offsets = [
            [100, 40],
            [20, 10],
        ] as const
        const rects = [box(), box(20, 10)]
        expect(
            supportOf(list, parents, rects, offsets, new Map(), reader)
        ).toEqual([null, null])
        expect(
            supportOf(
                list,
                parents,
                [box(400), box(200)],
                offsets,
                new Map(),
                reader,
                [false, false]
            )
        ).toEqual([null, null])
        expect(stats.styles).toBe(0)
        expect(model.log).toEqual([])
    })

    it('reads the actual unsupported ancestor cause once and reports it for the entire subtree', () => {
        const model = createRectModel()
        const p = participant()
        const q = participant()
        const r = participant()
        p.element.style.rotate = '20deg'
        const list = [p, q, r]
        const rects = [box(200, 80), box(100, 40), box(30, 20)]
        model.place(p.element, box())
        model.place(q.element, box(50, 20))
        model.place(r.element, box(30, 20))
        const stats = { styles: 0 }
        const reader = styleReader(stats, list)
        const expected = 'rotate "20deg"'
        expect(
            supportOf(
                list,
                [-1, 0, -1],
                rects,
                [
                    [100, 40],
                    [50, 20],
                    [30, 20],
                ],
                new Map(),
                reader
            )
        ).toEqual([expected, expected, null])
        expect(stats.styles).toBe(1)
        expect(model.log).toEqual(['style'])
        expect(reader.has(0)).toBe(true)
        expect(reader.has(1)).toBe(false)
    })

    it('classifies a cached style once per batch and never reuses it across batches', () => {
        const model = createRectModel()
        const p = participant()
        model.place(p.element, box())
        p.element.style.scale = '2 3'
        const stats = { styles: 0 }
        const first = styleReader(stats, [p])
        expect(first.has(0)).toBe(false)
        const transform = first.transform(0)
        expect(transform).toMatchObject({ scale: [2, 3] })
        expect(first.transform(0)).toBe(transform)
        expect(first(0)).toBe(first(0))
        expect(first.has(0)).toBe(true)
        expect(stats.styles).toBe(1)
        p.element.style.scale = '1 1'
        const second = styleReader(stats, [p])
        expect(second.transform(0)).toMatchObject({ scale: [1, 1] })
        expect(second.transform(0)).not.toBe(transform)
        expect(stats.styles).toBe(2)
        expect(model.log).toEqual(['style', 'style'])
    })
})
