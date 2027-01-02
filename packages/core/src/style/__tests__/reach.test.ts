import { describe, expect, it } from 'vitest'
import { reachOf, within } from '../reach'

const NONE = [Number.NEGATIVE_INFINITY, Number.POSITIVE_INFINITY]
const UP = [0, Number.POSITIVE_INFINITY]
const of = (style: string, before = '', after = '') => {
    const { least, most } = reachOf(style, before, after)
    return [least, most]
}

describe('the numbers a browser takes', () => {
    it('by the style they are the value of', () => {
        for (const style of [
            'width',
            'maxHeight',
            'padding',
            'paddingInlineStart',
            'borderRadius',
            'borderTopWidth',
            'fontSize',
            'gap',
            'flexGrow',
            'flexBasis',
            'outlineWidth',
            'r',
            'strokeWidth',
            'gridTemplateRows',
            'gridAutoColumns',
            'shapeMargin',
            'overflowClipMargin',
            'WebkitTextStroke',
            'animationDuration',
        ])
            expect(of(style), style).toEqual(UP)
        for (const style of [
            'margin',
            'left',
            'top',
            'translateX',
            'rotate',
            'scale',
            'letterSpacing',
            'outlineOffset',
            'zIndex',
            'strokeDashoffset',
            '--width',
            'gridRowStart',
            'animationDelay',
        ])
            expect(of(style), style).toEqual(NONE)
        expect(of('opacity')).toEqual([0, 1])
        expect(of('fontWeight')).toEqual([1, 1000])
        expect(of('columnCount')[0]).toBe(1)
    })

    it('and by what is written around them', () => {
        // a percentage is a hundredth of it
        expect(of('opacity', '', '%')).toEqual([0, 100])
        // a digit before it, or arithmetic around it: another number
        expect(of('opacity', '0.')).toEqual(NONE)
        expect(of('width', 'calc(100px - ', 'px)')).toEqual(NONE)
        expect(of('width', '-', 'px')).toEqual(NONE)
        expect(of('padding', '4px ', 'px')).toEqual(UP)
        expect(of('filter', 'blur(', 'px)')).toEqual(UP)
        expect(of('filter', 'blur(4px) saturate(', ')')).toEqual(UP)
        expect(of('filter', 'hue-rotate(', 'deg)')).toEqual(NONE)
        expect(of('filter', 'opacity(', ')')).toEqual([0, 1])
        expect(of('filter', 'grayscale(', '%)')).toEqual([0, 100])
        expect(of('clipPath', 'inset(', 'px)')).toEqual(NONE)
        expect(of('clipPath', 'inset(0 round ', 'px)')).toEqual(UP)
        expect(of('clipPath', 'circle(', 'px at 0 0)')).toEqual(UP)
        expect(of('clipPath', 'circle(4px at ', 'px 0)')).toEqual(NONE)
        expect(of('gridTemplateRows', 'minmax(', 'px, 1fr)')).toEqual(UP)
        expect(of('gridTemplateRows', 'minmax(0, ', 'fr)')).toEqual(UP)
        expect(of('gridTemplateColumns', 'repeat(3, ', 'fr)')).toEqual(UP)
        expect(of('background', 'red 1px 2px / ', 'px')).toEqual(UP)
        expect(of('background', 'red 1px 2px / 4px ', 'px')).toEqual(UP)
        expect(of('background', 'red 1px ', 'px')).toEqual(NONE)
        // of a shadow's lengths, the third
        expect(of('boxShadow', '0 ', 'px 8px red')).toEqual(NONE)
        expect(of('boxShadow', '0 4px ', 'px red')).toEqual(UP)
        expect(of('boxShadow', '0 4px 8px ', 'px red')).toEqual(NONE)
        expect(of('boxShadow', '0 4px 8px red, 0 1px ', 'px red')).toEqual(UP)
        expect(of('boxShadow', 'red 0px ', 'px 4px')).toEqual(NONE)
        expect(of('boxShadow', 'red 0px 4px ', 'px')).toEqual(UP)
        expect(of('filter', 'drop-shadow(0 4px ', 'px red)')).toEqual(UP)
    })

    it('those a browser does not draw halfway between two keyframes are said to be uneven', () => {
        const even = (style: string, before = '', after = '') =>
            reachOf(style, before, after).even
        expect(even('width')).toBe(true)
        expect(even('filter', 'blur(', 'px)')).toBe(true)
        expect(even('color', 'hsl(', ' 50% 50%)')).toBe(false)
        expect(even('background', 'linear-gradient(', 'deg, red, blue)')).toBe(
            false
        )
        expect(even('width', 'calc(2 * ', 'px)')).toBe(false)
        expect(even('--x')).toBe(false)
        expect(even('lineHeight')).toBe(false)
    })

    it('a number past them is the nearest', () => {
        const reach = reachOf('opacity')
        expect([-0.2, 0.4, 1.2].map((x) => within(reach, x))).toEqual([
            0, 0.4, 1,
        ])
    })
})
