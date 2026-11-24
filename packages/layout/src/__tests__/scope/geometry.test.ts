// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Measured } from '../../dom'
import { snapsReferenceBox } from '../../feature'
import { IDENTITY_MAP, type Map2 } from '../../geometry'
import type { Drive, Participant } from '../../scope/model'
import { measureGeometry, resolveGeometry } from '../../scope/read/geometry'
import { createRectModel } from '../rect_model'

afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

const zero = { px: 0, pct: 0 }
const matrix = { a: 1, d: 1, e: 0, f: 0 }
const measured: Measured = {
    unsupported: null,
    translate: [zero, zero],
    scale: [1, 1],
    matrix,
    origin: [0, 0],
    originPct: null,
    radius: null,
}

function participant(
    element = document.createElement('div'),
    parent: Participant | null = null
): Participant {
    return {
        element,
        parent,
        options: {},
        drive: null,
        geometry: null,
    } as unknown as Participant
}

function map(kx: number, bx: number, ky: number, by: number): Map2 {
    return { x: { k: kx, b: bx }, y: { k: ky, b: by } }
}

describe('scope/read/geometry', () => {
    it('keeps a top-level identity box and resolves radii on the CSS size', () => {
        const rect = { x: 10, y: 20, w: 100, h: 40 }
        const radius = Array.from({ length: 4 }, () => [
            { px: 0, pct: 0.1 },
            { px: 0, pct: 0.25 },
        ]).flat()
        const { geometry, full } = resolveGeometry(
            participant(),
            rect,
            {
                ...measured,
                origin: [50, 20],
                radius,
            },
            IDENTITY_MAP,
            IDENTITY_MAP,
            1
        )
        expect(full).toEqual(IDENTITY_MAP)
        expect(geometry).toEqual({
            a: rect,
            box: rect,
            ox: 60,
            oy: 40,
            inner: IDENTITY_MAP,
            rest: IDENTITY_MAP,
            fx: 0.5,
            fy: 0.5,
            authored: { tx: 0, ty: 0, sx: 1, sy: 1 },
            radius: [10, 10, 10, 10, 10, 10, 10, 10],
            radiusSource: radius,
            matrix,
            unsupported: null,
        })
    })

    it('divides the drawn pose and translated parent out but retains the saved authored map', () => {
        const p = participant()
        const authored = { tx: 3, ty: 2, sx: 1, sy: 1 }
        p.drive = { authored } as Drive
        const { geometry, full } = resolveGeometry(
            p,
            { x: 100, y: 80, w: 200, h: 50 },
            {
                ...measured,
                translate: [
                    { px: 10, pct: 0 },
                    { px: 4, pct: 0 },
                ],
                scale: [2, 1],
            },
            map(1, 40, 1, -10),
            map(1, 5, 1, 3),
            1
        )
        expect(full).toEqual(map(2, 0, 1, -6))
        expect(geometry.authored).toBe(authored)
        expect(geometry.box).toEqual({ x: 53, y: 88, w: 100, h: 50 })
        expect(geometry.a).toEqual({ x: 58, y: 91, w: 100, h: 50 })
        expect(geometry.inner).toEqual(map(1, 3, 1, 2))
        expect(geometry.rest).toEqual(map(1, 8, 1, 5))
    })

    it('uses the full inverse for scaled parents and propagates unsupported transforms', () => {
        const { geometry, full } = resolveGeometry(
            participant(),
            { x: 30, y: 55, w: 40, h: 60 },
            measured,
            map(2, 10, 3, -5),
            map(0.5, 1, 2, 8),
            1
        )
        expect(full).toEqual(map(2, 10, 3, -5))
        expect(geometry.box).toEqual({ x: 10, y: 20, w: 20, h: 20 })
        expect(geometry.a).toEqual({ x: 6, y: 48, w: 10, h: 40 })
        const unsupported = resolveGeometry(
            participant(),
            { x: 0, y: 0, w: 10, h: 10 },
            { ...measured, scale: [0, 1] },
            IDENTITY_MAP,
            IDENTITY_MAP,
            1
        )
        expect(unsupported.geometry.unsupported).toBe(
            'a zero or negative scale'
        )
    })

    it('measures the parent then child, counts each read once, and retains their geometry', () => {
        const model = createRectModel()
        const parent = document.createElement('div')
        const child = document.createElement('div')
        document.body.append(parent)
        parent.append(child)
        model.place(parent, { x: 10, y: 20, w: 100, h: 40 })
        model.place(child, { x: 20, y: 30, w: 20, h: 10 })
        snapsReferenceBox(document)
        model.reset()
        const p = participant(parent)
        const q = participant(child, p)
        const stats = { rects: 0, styles: 0 }
        const result = measureGeometry(stats, q)
        expect(result?.a).toEqual({ x: 20, y: 30, w: 20, h: 10 })
        expect(p.geometry?.a).toEqual({ x: 10, y: 20, w: 100, h: 40 })
        expect(q.geometry).toBe(result)
        expect(stats).toEqual({ rects: 2, styles: 2 })
        expect(model.log).toEqual(['rect', 'style', 'rect', 'style'])
        expect(measureGeometry(stats, q)).toBe(result)
        expect(stats).toEqual({ rects: 2, styles: 2 })
        expect(model.log).toEqual(['rect', 'style', 'rect', 'style'])
    })

    it('returns null for unsupported or empty geometry after counting its reads', () => {
        const model = createRectModel()
        const p = participant()
        document.body.append(p.element)
        model.place(p.element, { x: 0, y: 0, w: 0, h: 10 })
        snapsReferenceBox(document)
        const stats = { rects: 0, styles: 0 }
        expect(measureGeometry(stats, p)).toBeNull()
        expect(p.geometry).toBeNull()
        p.element.style.rotate = '20deg'
        model.place(p.element, { x: 0, y: 0, w: 20, h: 10 })
        expect(measureGeometry(stats, p)).toBeNull()
        expect(p.geometry).toBeNull()
        expect(stats).toEqual({ rects: 2, styles: 2 })
    })
})
