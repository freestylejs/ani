import { describe, expect, it } from 'vitest'

async function math() {
    const module = await import('../interaction_math').catch(() => null)
    expect(
        module,
        'the iOS interaction contract must be implemented'
    ).not.toBeNull()
    return module!
}

describe('iOS interaction math (independent of DOM/animation)', () => {
    it('slider returns semantic bounds while its separate elastic pose stretches', async () => {
        const { sliderPose } = await math()
        expect(sliderPose(0.5, 225)).toEqual({
            value: 0.5,
            pull: 0,
            sx: 1,
            sy: 1,
        })
        const above = sliderPose(2, 225)
        const below = sliderPose(-1, 225)
        expect(above.value).toBe(1)
        expect(below.value).toBe(0)
        expect(above.pull).toBeLessThan(0)
        expect(below.pull).toBeGreaterThan(0)
        expect(above.sx).toBeGreaterThanOrEqual(0.92)
        expect(above.sy).toBeLessThanOrEqual(1.08)
        expect(above.sx).toBe(below.sx)
        expect(above.sy).toBe(below.sy)
        expect(above.pull).toBe(-below.pull)
    })

    it('swipe releases select a side or retract; a projected fling alone cannot commit', async () => {
        const { swipeRelease } = await math()
        expect(swipeRelease(10, 0, 384, 192)).toEqual({
            target: 0,
            action: null,
        })
        expect(swipeRelease(-110, 0, 384, 192)).toEqual({
            target: -192,
            action: null,
        })
        expect(swipeRelease(110, 0, 384, 192)).toEqual({
            target: 192,
            action: null,
        })
        expect(swipeRelease(-20, -1500, 384, 192)).toEqual({
            target: -192,
            action: null,
        })
        expect(swipeRelease(-320, 0, 384, 192)).toEqual({
            target: -384,
            action: 'right',
        })
        expect(swipeRelease(320, 0, 384, 192)).toEqual({
            target: 384,
            action: 'left',
        })
    })

    it('exposure brightness and value are bounded and reversible', async () => {
        const { exposureBrightness, exposureAt } = await math()
        expect(exposureAt(0, -200, 2)).toBe(100)
        expect(exposureAt(0, 200, 2)).toBe(-100)
        expect(exposureAt(0, 0, 2)).toBe(0)
        expect(exposureBrightness(0)).toBe(1)
        expect(exposureBrightness(100)).toBe(2)
        expect(exposureBrightness(-100)).toBe(0.5)
    })

    it('public mass/stiffness/damping map to the existing Ani physical spring', async () => {
        const { layoutSpring } = await math()
        const profile = layoutSpring(200, 22)
        expect(profile.type).toBe('spring')
        expect(profile.duration).toBeCloseTo((2 * Math.PI) / Math.sqrt(200), 12)
        expect(profile.bounce).toBeCloseTo(1 - 22 / (2 * Math.sqrt(200)), 12)
    })

    it('long press: ready after the delay inside the slop, cancelled by moving past it first', async () => {
        const { LONG_PRESS, longPress } = await math()
        expect(longPress(0, 0)).toBe('pending')
        expect(longPress(LONG_PRESS.delayMs - 1, 0)).toBe('pending')
        expect(longPress(LONG_PRESS.delayMs, LONG_PRESS.slopPx)).toBe('ready')
        expect(longPress(LONG_PRESS.delayMs, LONG_PRESS.slopPx + 0.01)).toBe(
            'cancelled'
        )
        expect(longPress(10, LONG_PRESS.slopPx + 1)).toBe('cancelled')
        expect(() => longPress(Number.NaN, 0)).toThrow(RangeError)
        expect(() => longPress(-1, 0)).toThrow(RangeError)
        expect(() => longPress(1, 0, { delayMs: 0, slopPx: 4 })).toThrow(
            RangeError
        )
    })

    it('menu hit test: the item under the point, edges half-open, none outside', async () => {
        const { menuItemAt } = await math()
        const rects = [
            { x: 0, y: 0, w: 100, h: 40 },
            { x: 0, y: 40, w: 100, h: 40 },
        ]
        expect(menuItemAt(rects, 50, 20)).toBe(0)
        expect(menuItemAt(rects, 50, 40)).toBe(1)
        expect(menuItemAt(rects, 100, 20)).toBe(-1)
        expect(menuItemAt(rects, -1, 20)).toBe(-1)
        expect(menuItemAt([], 5, 5)).toBe(-1)
        expect(() => menuItemAt(rects, Number.NaN, 0)).toThrow(RangeError)
    })

    it('menu keys: from none, wrap at both ends, Home and End', async () => {
        const { menuStep } = await math()
        expect(menuStep(-1, 4, 'ArrowDown')).toBe(0)
        expect(menuStep(-1, 4, 'ArrowUp')).toBe(3)
        expect(menuStep(1, 4, 'ArrowDown')).toBe(2)
        expect(menuStep(3, 4, 'ArrowDown')).toBe(0)
        expect(menuStep(0, 4, 'ArrowUp')).toBe(3)
        expect(menuStep(2, 4, 'ArrowRight')).toBe(3)
        expect(menuStep(2, 4, 'ArrowLeft')).toBe(1)
        expect(menuStep(2, 4, 'Home')).toBe(0)
        expect(menuStep(0, 4, 'End')).toBe(3)
        expect(() => menuStep(4, 4, 'Home')).toThrow(RangeError)
        expect(() => menuStep(0, 0, 'Home')).toThrow(RangeError)
    })

    it('menu placement: a bubble with room keeps its place; near an edge the group slides inside the stage', async () => {
        const { menuPlacement } = await math()
        const stage = { w: 353, h: 758 }
        const bar = 44
        const menu = 176
        const kept = menuPlacement(
            { x: 20, y: 300, w: 200, h: 40 },
            stage,
            bar,
            menu
        )
        expect(kept).toEqual({
            top: 300,
            barTop: 300 - bar - 8,
            menuTop: 300 + 40 + 8,
        })
        const low = menuPlacement(
            { x: 20, y: 740, w: 200, h: 40 },
            stage,
            bar,
            menu
        )
        expect(low.menuTop + menu).toBeLessThanOrEqual(stage.h - 12)
        expect(low.top).toBeLessThan(740)
        const high = menuPlacement(
            { x: 20, y: 5, w: 200, h: 40 },
            stage,
            bar,
            menu
        )
        expect(high.barTop).toBeGreaterThanOrEqual(12)
        // a stage too short for the group keeps the bar on screen
        const tiny = menuPlacement(
            { x: 0, y: 50, w: 100, h: 40 },
            { w: 300, h: 100 },
            bar,
            menu
        )
        expect(tiny.barTop).toBeGreaterThanOrEqual(12)
        expect(() =>
            menuPlacement({ x: 0, y: 0, w: 0, h: 0 }, stage, bar, menu)
        ).toThrow(RangeError)
    })
})
