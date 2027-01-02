import { describe, expect, it } from 'vitest'
import { ownedAnimationIn, readTransform } from '../dom'

const style = (given: Partial<CSSStyleDeclaration>) =>
    ({
        translate: 'none',
        scale: 'none',
        rotate: 'none',
        transform: 'none',
        ...given,
    }) as CSSStyleDeclaration

describe("an element's own map (§4.2)", () => {
    it('reads a translate of a length and a percentage', () => {
        expect(
            readTransform(style({ translate: 'calc(5% + 10px) 4px' }))
        ).toMatchObject({
            translate: [
                { px: 10, pct: 0.05 },
                { px: 4, pct: 0 },
            ],
        })
        expect(
            readTransform(style({ translate: '-2px calc(50% - 3px)' }))
        ).toMatchObject({
            translate: [
                { px: -2, pct: 0 },
                { px: -3, pct: 0.5 },
            ],
        })
        expect(
            readTransform(style({ translate: '1px 2px calc(1% + 3px)' }))
        ).toBeTypeOf('string')
    })

    it('reads nothing of an element out of the document: empty strings', () => {
        expect(readTransform(style({ translate: '' }))).toBeTypeOf('string')
    })

    it('owns no zoom: WebKit shows it in no measurement', () => {
        expect(readTransform(style({ zoom: '1.25' }))).toBe('zoom 1.25')
        for (const zoom of ['1', 'normal', ''])
            expect(readTransform(style({ zoom }))).toBeTypeOf('object')
    })
})

describe('an animation of an element (§6)', () => {
    const on = (effect: object): Element => {
        const element = {} as Element
        const animation = {
            animationName: 'spin',
            effect: {
                target: element,
                getKeyframes: () => [{ translate: '1px' }],
                ...effect,
            },
        }
        element.getAnimations = () => [animation as unknown as Animation]
        return element
    }

    it('is not one of its ::before', () => {
        expect(ownedAnimationIn(on({ pseudoElement: null }), false)).toBe(true)
        expect(ownedAnimationIn(on({ pseudoElement: '::before' }), false)).toBe(
            false
        )
    })
})
