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
})
