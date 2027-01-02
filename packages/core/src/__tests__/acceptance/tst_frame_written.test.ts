import { describe, expect, it } from 'vitest'
import { ani } from '../../index'
import { frameWritten } from '../../testing'

/** One key of every kind the frame clock writes (ARCHITECTURE C-7.1). */
const KEYS = [
    'translateX',
    'translateY',
    'scale',
    'scaleY',
    'rotate',
    'skewX',
    'opacity',
    'width',
    'top',
    '--progress',
    'gap',
    'lineHeight',
    'zIndex',
] as const

/** The number a value puts on an element it is bound to. */
function written(key: string, value: number): number {
    let text = ''
    const style = new Proxy({} as Record<string, unknown>, {
        set(_t, _prop, value) {
            text = String(value)
            return true
        },
        get(_t, prop) {
            return prop === 'setProperty'
                ? (_name: string, value: string) => {
                      text = value
                  }
                : undefined
        },
    }) as unknown as CSSStyleDeclaration
    ani.value({ [key]: value }).bind({ style } as never)
    return Number.parseFloat(/^\w+\((.*)\)$/.exec(text)?.[1] ?? text)
}

/** Seeded, so a failure replays. */
function* numbers(seed: number, count: number) {
    let s = seed >>> 0
    for (let i = 0; i < count; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0
        const unit = s / 2 ** 32
        yield (unit - 0.5) * 10 ** ((i % 9) - 3)
    }
}

describe('TST: frameWritten', () => {
    it('predicts the number a value puts on the element, for every key kind', () => {
        for (const key of KEYS) {
            for (const value of numbers(key.length * 7919, 400)) {
                // -0 formats as "0": a style holds no sign on zero.
                expect(written(key, value) + 0, `${key} = ${value}`).toBe(
                    frameWritten(key, value) + 0
                )
            }
        }
    })

    it('keeps each kind on its own grid', () => {
        const v = 1.23456789
        expect(frameWritten('translateX', v)).toBe(1.235)
        expect(frameWritten('width', v)).toBe(1.235)
        expect(frameWritten('rotate', v)).toBe(1.23457)
        expect(frameWritten('scale', v)).toBe(1.234568)
        expect(frameWritten('opacity', v - 1)).toBe(0.2346)
        expect(frameWritten('--progress', v)).toBe(1.234568)
        expect(frameWritten('lineHeight', v)).toBe(1.234568)
        expect(frameWritten('gap', v)).toBe(1.235)
        // CSS takes no fraction of it
        expect(frameWritten('zIndex', v)).toBe(1)
    })

    it('keeps to what CSS takes', () => {
        expect(frameWritten('opacity', 1.2)).toBe(1)
        expect(frameWritten('opacity', -0.2)).toBe(0)
        expect(frameWritten('width', -3)).toBe(0)
        expect(frameWritten('marginLeft', -3)).toBe(-3)
    })

    it('passes values that carry no fraction as they are', () => {
        expect(frameWritten('translateX', 2 ** 60)).toBe(2 ** 60)
        expect(frameWritten('translateX', Number.NaN)).toBeNaN()
    })
})
