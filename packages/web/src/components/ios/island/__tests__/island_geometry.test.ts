import { describe, expect, it } from 'vitest'
import {
    compactSides,
    expandedCenterWidth,
    expandedWidth,
    restShape,
    shapeTransition,
    slotCentres,
    splitEdges,
} from '../island_geometry'
import { bridgePath, continuousRectPath } from '../island_path'
import { ISLAND_METRICS as M } from '../island_tables'

const W = 353

describe('restShape', () => {
    it('idle is the sensor capsule', () => {
        const s = restShape('idle', { main: {} }, W)
        expect(s.right - s.left).toBeCloseTo(M.idle.width, 9)
        expect(s.height).toBe(M.idle.height)
        expect(s.radius).toBe(M.idle.height / 2)
        expect(s.bubbleHeight).toBe(0)
    })

    it('compact fits each side and balances the shorter one', () => {
        const main = { leading: { w: 23, h: 23 }, trailing: { w: 42, h: 22 } }
        const sides = compactSides(main)
        expect(sides.trailing).toBeCloseTo(
            M.compact.innerPadding.trailing + 42 + M.compact.edgePadding,
            9
        )
        expect(sides.leading).toBeCloseTo(
            Math.max(
                M.compact.innerPadding.leading + 23 + M.compact.edgePadding,
                sides.trailing * M.compact.balance
            ),
            9
        )
        const s = restShape('compact', { main }, W)
        expect(s.left).toBeCloseTo(
            -(M.compact.sensorWidth / 2 + sides.leading),
            9
        )
        expect(s.right).toBeCloseTo(
            M.compact.sensorWidth / 2 + sides.trailing,
            9
        )
        // a side with nothing in it stays at the sensor
        expect(compactSides({ leading: { w: 23, h: 23 } }).trailing).toBe(0)
    })

    it('the split ends the pill at the sensor and floats a fixed-width capsule', () => {
        const edges = splitEdges({
            main: { leading: { w: 23, h: 23 }, trailing: { w: 42, h: 22 } },
        })
        expect(edges.right).toBeCloseTo(M.compact.sensorWidth / 2, 9)
        expect(edges.bubbleLeft - edges.right).toBeCloseTo(M.split.gap, 9)
        expect(edges.bubbleRight - edges.bubbleLeft).toBeCloseTo(
            M.split.detached.width,
            9
        )
        const s = restShape(
            'minimal',
            { main: { leading: { w: 23, h: 23 } } },
            W
        )
        expect(s.bubbleHeight).toBe(M.split.height)
    })

    it('expanded spans the screen inset and clamps its height', () => {
        const small = restShape(
            'expanded',
            { main: { leading: { w: 52, h: 20 } } },
            W
        )
        expect(small.right - small.left).toBeCloseTo(expandedWidth(W), 9)
        expect(small.height).toBe(M.expanded.minHeight)
        const tall = restShape(
            'expanded',
            { main: { leading: { w: 52, h: 52 }, bottom: { w: 300, h: 400 } } },
            W
        )
        expect(tall.height).toBe(M.expanded.maxHeight)
        const music = restShape(
            'expanded',
            { main: { leading: { w: 200, h: 52 }, bottom: { w: 280, h: 72 } } },
            W
        )
        expect(music.height).toBeCloseTo(
            M.expanded.padding.top +
                52 +
                M.expanded.rowGap +
                72 +
                M.expanded.padding.bottom,
            9
        )
        expect(expandedCenterWidth(W, 52, 26)).toBeCloseTo(
            expandedWidth(W) -
                M.expanded.padding.side -
                M.expanded.padding.trailing -
                78 -
                2 * M.expanded.regionGap,
            9
        )
    })
})

describe('slotCentres', () => {
    const main = { leading: { w: 23, h: 23 }, trailing: { w: 42, h: 22 } }
    it('compact slots hold the outer edges, vertically centred', () => {
        const s = restShape('compact', { main }, W)
        const c = slotCentres('compact', s, main)
        expect(c.leading!.x).toBeCloseTo(
            s.left + M.compact.edgePadding + 11.5,
            9
        )
        expect(c.trailing!.x).toBeCloseTo(
            s.right - M.compact.edgePadding - 21,
            9
        )
        expect(c.leading!.y).toBeCloseTo(s.top + s.height / 2, 9)
    })
    it('the capsule centres its trailing slot in the room after its leading one', () => {
        const sizes = { leading: { w: 23, h: 23 }, trailing: { w: 18, h: 18 } }
        const s = restShape('minimal', { main, bubble: sizes }, W)
        const c = slotCentres('bubble', s, sizes)
        const d = M.split.detached
        const start = d.outerPadding + 23 + d.slotGap
        const end = d.width - d.slotEnd
        expect(c.trailing!.x).toBeCloseTo(s.bubbleLeft + (start + end) / 2, 9)
        expect(c.leading!.x).toBeCloseTo(
            s.bubbleLeft + d.outerPadding + 11.5,
            9
        )
    })
    it('expanded: top row top-aligned, bottom below the tallest region', () => {
        const sizes = {
            leading: { w: 200, h: 52 },
            trailing: { w: 26, h: 24 },
            bottom: { w: 280, h: 72 },
        }
        const s = restShape('expanded', { main: sizes }, W)
        const c = slotCentres('expanded', s, sizes)
        const y0 = s.top + M.expanded.padding.top
        expect(c.leading!.y).toBeCloseTo(y0 + 26, 9)
        expect(c.trailing!.y).toBeCloseTo(y0 + 12, 9)
        expect(c.bottom!.y).toBeCloseTo(y0 + 52 + M.expanded.rowGap + 36, 9)
        expect(c.bottom!.x).toBeCloseTo(0, 9)
    })
})

describe('shapeTransition', () => {
    const t = (
        from: Parameters<typeof shapeTransition>[0],
        to: Parameters<typeof shapeTransition>[1],
        o: Partial<{ swap: boolean; swelling: boolean; alert: boolean }> = {}
    ) =>
        shapeTransition(from, to, {
            swap: false,
            swelling: false,
            alert: false,
            ...o,
        })
    it('picks the fitted transition for each change', () => {
        expect(t('idle', 'compact')).toBe('appear')
        expect(t('compact', 'expanded')).toBe('expand')
        expect(t('compact', 'expanded', { swelling: true })).toBe('pressExpand')
        expect(t('compact', 'expanded', { swap: true })).toBe('swap')
        expect(t('idle', 'expanded')).toBe('appearExpand')
        expect(t('minimal', 'expanded')).toBe('swap')
        expect(t('expanded', 'compact')).toBe('collapse')
        expect(t('expanded', 'compact', { alert: true })).toBe('alertCollapse')
        expect(t('expanded', 'minimal')).toBe('collapseSplit')
        expect(t('expanded', 'idle')).toBe('dismiss')
        expect(t('compact', 'idle')).toBe('dismiss')
        expect(t('compact', 'minimal')).toBe('split')
        expect(t('minimal', 'compact')).toBe('unsplit')
        expect(t('compact', 'compact')).toBe('resize')
        expect(t('expanded', 'expanded', { swap: true })).toBe('swap')
    })
})

describe('island_path', () => {
    /** Every point (endpoints and control points) of an M/L/C/A/H/V/Z path. */
    const points = (d: string) => {
        const tokens = d.match(/[MLCAHVZ]|-?\d+(\.\d+)?/g) ?? []
        const out: { x: number; y: number }[] = []
        let i = 0
        let cmd = ''
        let last = { x: 0, y: 0 }
        const n = () => Number(tokens[i++])
        while (i < tokens.length) {
            const tok = tokens[i]!
            if (/[MLCAHVZ]/.test(tok)) {
                cmd = tok
                i++
                if (cmd === 'Z') continue
            }
            if (cmd === 'M' || cmd === 'L') last = { x: n(), y: n() }
            else if (cmd === 'C') {
                for (let k = 0; k < 3; k++) {
                    last = { x: n(), y: n() }
                    if (k < 2) out.push(last)
                }
            } else if (cmd === 'A') {
                i += 5
                last = { x: n(), y: n() }
            } else if (cmd === 'H') last = { x: n(), y: last.y }
            else if (cmd === 'V') last = { x: last.x, y: n() }
            out.push(last)
        }
        return out
    }

    it('draws a continuous rectangle inside its box, empty for no area', () => {
        expect(continuousRectPath(0, 0, 0, 10, 4, 0.72)).toBe('')
        for (const [w, h, r] of [
            [100, 40, 20],
            [200, 150, 47.9],
            [94.85, 36.84, 18.42],
        ] as const) {
            const d = continuousRectPath(10, 5, w, h, r, 0.72)
            expect(d.startsWith('M ')).toBe(true)
            expect(d.endsWith('Z')).toBe(true)
            const pts = points(d)
            expect(pts.length).toBeGreaterThan(8)
            for (const p of pts) {
                expect(p.x).toBeGreaterThanOrEqual(10 - 1e-3)
                expect(p.x).toBeLessThanOrEqual(10 + w + 1e-3)
                expect(p.y).toBeGreaterThanOrEqual(5 - 1e-3)
                expect(p.y).toBeLessThanOrEqual(5 + h + 1e-3)
            }
            // the straight edges reach the box (a capsule keeps its exact height)
            expect(Math.min(...pts.map((p) => p.y))).toBeCloseTo(5, 3)
            expect(Math.max(...pts.map((p) => p.y))).toBeCloseTo(5 + h, 3)
        }
    })
    it('the neck exists only while the gap is under maxGap, and thins to nothing', () => {
        const a = { x: 0, y: 0, r: 18 }
        expect(bridgePath(a, { x: 36 + 6, y: 0, r: 18 }, M.bridge)).toBe('')
        expect(bridgePath(a, { x: 36 + 2, y: 0, r: 18 }, M.bridge)).not.toBe('')
        expect(bridgePath(a, { x: 36 + 4.9999, y: 0, r: 18 }, M.bridge)).toBe(
            ''
        )
    })
})
