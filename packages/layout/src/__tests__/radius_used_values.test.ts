// @vitest-environment jsdom
import { timing } from '@freestylejs/ani-core/adapter'
import { describe, expect, it } from 'vitest'
import { type Len, type Measured, readRadius } from '../dom'
import { type Box, IDENTITY_MAP } from '../geometry'
import { resolveMotion } from '../motion'
import { resolveGeometry } from '../scope/read/geometry'
import { solve } from '../solve'
import { rootNode, trackOf } from './nodes'
import { participant } from './scope/fixtures'

const RADIUS_PROPERTIES = [
    'border-top-left-radius',
    'border-top-right-radius',
    'border-bottom-right-radius',
    'border-bottom-left-radius',
] as const

function box(x: number, y: number, w: number, h: number): Box {
    return { x, y, w, h }
}

function computedStyle(
    width: number,
    height: number,
    corners: readonly string[]
): CSSStyleDeclaration {
    const values = new Map<string, string>(
        RADIUS_PROPERTIES.map((property, index) => [property, corners[index]!])
    )
    return {
        width: `${width}px`,
        height: `${height}px`,
        boxSizing: 'border-box',
        getPropertyValue: (property: string) => values.get(property) ?? '',
    } as unknown as CSSStyleDeclaration
}

function measured(radii: readonly number[]): Measured {
    const radius: Len[] = radii.map((px) => ({ px, pct: 0 }))
    return {
        unsupported: null,
        translate: [
            { px: 0, pct: 0 },
            { px: 0, pct: 0 },
        ],
        scale: [1, 1],
        matrix: { a: 1, d: 1, e: 0, f: 0 },
        origin: [50, 50],
        originPct: null,
        radius,
    }
}

function geometryFor(radii: readonly number[]) {
    const p = participant(document.createElement('div'), 1)
    return resolveGeometry(
        p,
        box(0, 0, 100, 100),
        measured(radii),
        IDENTITY_MAP,
        IDENTITY_MAP,
        1
    ).geometry
}

describe('CSS used border radii', () => {
    it('normalizes four overlapping 100px corners to 50px', () => {
        const style = computedStyle(100, 100, [
            '100px',
            '100px',
            '100px',
            '100px',
        ])
        const expected = Array<number>(8).fill(50)

        expect(readRadius(style)).toEqual(expected)
        expect(geometryFor(Array<number>(8).fill(100))?.radius).toEqual(
            expected
        )
    })

    it('uses one overlap factor for elliptical corners and leaves non-overlap unchanged', () => {
        const elliptical = [80, 40, 80, 60, 30, 80, 20, 80]
        const expected = [50, 25, 50, 37.5, 18.75, 50, 12.5, 50]
        const style = computedStyle(100, 100, [
            '80px 40px',
            '80px 60px',
            '30px 80px',
            '20px 80px',
        ])

        expect(readRadius(style)).toEqual(expected)
        expect(geometryFor(elliptical)?.radius).toEqual(expected)

        const nonOverlapping = [20, 10, 30, 15, 25, 20, 10, 5]
        const nonOverlappingStyle = computedStyle(100, 100, [
            '20px 10px',
            '30px 15px',
            '25px 20px',
            '10px 5px',
        ])
        expect(readRadius(nonOverlappingStyle)).toEqual(nonOverlapping)
        expect(geometryFor(nonOverlapping)?.radius).toEqual(nonOverlapping)
    })

    it('keeps the painted radius at 50px while the normalized box is drawn at 150px', () => {
        const geometry = geometryFor(Array<number>(8).fill(100))!
        const motion = resolveMotion([{ duration: 1, timing: timing.linear() }])
        const track = trackOf(
            box(0, 0, 150, 150),
            geometry.a,
            null,
            0.5,
            0.5,
            true,
            motion,
            null
        )
        const solved = solve([
            rootNode(geometry.a, {
                fx: 0.5,
                fy: 0.5,
                track,
                elapsed: 0,
                radius: geometry.radius,
            }),
        ])[0]!

        expect(solved.drawn.w).toBeCloseTo(150)
        expect(solved.drawn.h).toBeCloseTo(150)
        expect(solved.radius).not.toBeNull()
        expect(
            (solved.radius![0]! * solved.drawn.w) / geometry.a.w
        ).toBeCloseTo(50)
    })
})
