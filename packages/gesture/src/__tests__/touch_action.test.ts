import { describe, expect, it } from 'vitest'
import {
    allowedBy,
    reservedAxes,
    satisfies,
    type TouchActionNeed,
    touchActionFor,
} from '../lease/touch_action'

describe('touchActionFor: the combination rules of G-5.4', () => {
    const cases: [string, TouchActionNeed[], TouchActionNeed | null][] = [
        ['an empty set needs nothing', [], null],
        ['Tap or LongPress alone', ['manipulation'], 'manipulation'],
        [
            'several Taps and LongPresses',
            ['manipulation', 'manipulation'],
            'manipulation',
        ],
        ['manipulation yields to pan-x', ['manipulation', 'pan-x'], 'pan-x'],
        ['manipulation yields to pan-y', ['pan-y', 'manipulation'], 'pan-y'],
        ['manipulation yields to none', ['manipulation', 'none'], 'none'],
        ['none beats pan-x', ['pan-x', 'none'], 'none'],
        ['none beats pan-y', ['none', 'pan-y'], 'none'],
        ['none beats both pans', ['pan-x', 'none', 'pan-y'], 'none'],
        ['pan-x alone', ['pan-x'], 'pan-x'],
        ['pan-y alone', ['pan-y'], 'pan-y'],
        ['pan-x twice', ['pan-x', 'pan-x'], 'pan-x'],
        ['pan-x with pan-y gives none', ['pan-x', 'pan-y'], 'none'],
        [
            'pan-x, pan-y and a tap give none',
            ['manipulation', 'pan-x', 'pan-y'],
            'none',
        ],
    ]
    it.each(cases)('%s', (_name, needs, expected) => {
        expect(touchActionFor(needs)).toBe(expected)
    })

    it('does not depend on the order of the needs', () => {
        const all: TouchActionNeed[] = [
            'none',
            'manipulation',
            'pan-x',
            'pan-y',
        ]
        const orders: TouchActionNeed[][] = [
            ['manipulation', 'pan-x', 'none'],
            ['none', 'pan-x', 'manipulation'],
            ['pan-x', 'none', 'manipulation'],
        ]
        for (const order of orders) expect(touchActionFor(order)).toBe('none')
        // every subset, in both orders, gives the same value
        for (let mask = 0; mask < 16; mask++) {
            const subset = all.filter((_, i) => mask & (1 << i))
            expect(touchActionFor(subset)).toBe(
                touchActionFor([...subset].reverse())
            )
        }
    })

    it('takes any iterable, and always returns one of the four values or null', () => {
        expect(touchActionFor(new Set<TouchActionNeed>(['pan-y']))).toBe(
            'pan-y'
        )
        expect(
            touchActionFor(
                (function* (): Generator<TouchActionNeed> {
                    yield 'manipulation'
                    yield 'pan-x'
                })()
            )
        ).toBe('pan-x')
    })
})

describe('allowedBy: the native behaviours a computed value allows', () => {
    it('auto allows everything; an empty computed value reads as auto', () => {
        expect(allowedBy('auto')).toBe(allowedBy(''))
        expect(allowedBy('   ')).toBe(allowedBy('auto'))
    })

    it('none allows nothing', () => {
        expect(allowedBy('none')).toBe(0)
    })

    it('manipulation is auto without the double-tap zoom', () => {
        const doubleTapZoom = allowedBy('auto') & ~allowedBy('manipulation')
        expect(doubleTapZoom).not.toBe(0)
        // exactly one behaviour: a power of two
        expect(doubleTapZoom & (doubleTapZoom - 1)).toBe(0)
        expect(allowedBy('manipulation') & doubleTapZoom).toBe(0)
        expect(allowedBy('manipulation')).toBe(
            allowedBy('pan-x pan-y pinch-zoom')
        )
    })

    it('a compound value is the union of its tokens', () => {
        expect(allowedBy('pan-x pan-y')).toBe(
            allowedBy('pan-x') | allowedBy('pan-y')
        )
        expect(allowedBy('pan-y pinch-zoom')).toBe(
            allowedBy('pan-y') | allowedBy('pinch-zoom')
        )
        expect(allowedBy('pan-x pan-y')).not.toBe(allowedBy('none'))
        expect(allowedBy('pan-x pan-y')).not.toBe(allowedBy('pan-x'))
    })

    it('the directional tokens allow their axis', () => {
        expect(allowedBy('pan-left')).toBe(allowedBy('pan-x'))
        expect(allowedBy('pan-right')).toBe(allowedBy('pan-x'))
        expect(allowedBy('pan-up')).toBe(allowedBy('pan-y'))
        expect(allowedBy('pan-down')).toBe(allowedBy('pan-y'))
        expect(allowedBy('pan-left pan-down')).toBe(allowedBy('pan-x pan-y'))
    })

    it('is case- and whitespace-insensitive, and unknown tokens allow nothing', () => {
        expect(allowedBy('  PAN-X\n  Pan-Y ')).toBe(allowedBy('pan-x pan-y'))
        expect(allowedBy('bogus')).toBe(0)
        expect(allowedBy('pan-x bogus')).toBe(allowedBy('pan-x'))
    })
})

describe('satisfies(declared, needed): declared is at least as restrictive as needed', () => {
    const declared = [
        'auto',
        '',
        'manipulation',
        'pan-x',
        'pan-y',
        'pan-x pan-y',
        'pan-y pinch-zoom',
        'pan-x pinch-zoom',
        'pan-left',
        'pan-up pan-down',
        'pinch-zoom',
        'none',
    ]
    // The expected value per (needed, declared), from "declared allows nothing needed does not".
    const table: Record<TouchActionNeed, string[]> = {
        none: ['none'],
        manipulation: [
            'manipulation',
            'pan-x',
            'pan-y',
            'pan-x pan-y',
            'pan-y pinch-zoom',
            'pan-x pinch-zoom',
            'pan-left',
            'pan-up pan-down',
            'pinch-zoom',
            'none',
        ],
        'pan-x': ['pan-x', 'pan-left', 'none'],
        'pan-y': ['pan-y', 'pan-up pan-down', 'none'],
    }
    for (const needed of Object.keys(table) as TouchActionNeed[])
        for (const value of declared)
            it(`${JSON.stringify(value)} satisfies ${needed}: ${table[needed].includes(value)}`, () => {
                expect(satisfies(value, needed)).toBe(
                    table[needed].includes(value)
                )
            })

    it('auto, and an empty computed value, never satisfy a need', () => {
        for (const needed of [
            'none',
            'manipulation',
            'pan-x',
            'pan-y',
        ] as const) {
            expect(satisfies('auto', needed)).toBe(false)
            expect(satisfies('', needed)).toBe(false)
        }
    })

    it('a value that allows an extra axis or zoom does not satisfy a pan need', () => {
        expect(satisfies('pan-x pan-y', 'pan-x')).toBe(false)
        expect(satisfies('pan-x pinch-zoom', 'pan-x')).toBe(false)
        expect(satisfies('pan-y pinch-zoom', 'pan-y')).toBe(false)
        expect(satisfies('manipulation', 'pan-y')).toBe(false)
    })
})

describe('reservedAxes: the pan axes a value reserves to script', () => {
    const both = { x: true, y: true }
    const neither = { x: false, y: false }
    it.each([
        ['none', both],
        ['auto', neither],
        ['', neither],
        ['manipulation', neither],
        ['pan-x', { x: false, y: true }],
        ['pan-y', { x: true, y: false }],
        ['pan-x pan-y', neither],
        ['pan-y pinch-zoom', { x: true, y: false }],
        ['pan-x pinch-zoom', { x: false, y: true }],
        ['pan-left', { x: false, y: true }],
        ['pan-right pan-up', neither],
        ['pinch-zoom', both],
    ])('%j reserves %j', (value, expected) => {
        expect(reservedAxes(value)).toEqual(expected)
    })
})
