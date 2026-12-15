import { describe, expect, it } from 'vitest'
import { createValueStylePlan } from '../../style/create_sheet'
import { createStyleWriter } from '../../style/writer'
import { frameWritten } from '../../testing'

/** One key of every kind the frame clock writes (ARCHITECTURE C-12.2). */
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
    'zIndex',
] as const

const TRANSFORM_PART = /([A-Za-z0-9]+)\((-?[\d.e+-]+)[a-z%]*\)/g

/** Every number the writer put on the element, by style key. */
function writeAndRead(keys: readonly string[], values: readonly number[]) {
    const written = new Map<string, string>()
    const style = new Proxy({} as Record<string, unknown>, {
        set(_t, prop, value) {
            written.set(String(prop), String(value))
            return true
        },
        get(_t, prop) {
            return prop === 'setProperty'
                ? (name: string, value: string) => written.set(name, value)
                : undefined
        },
    }) as unknown as CSSStyleDeclaration
    createStyleWriter({ style }).writeValues(createValueStylePlan(keys), values)
    const read: Record<string, number> = {}
    for (const [key, text] of written) {
        if (key === 'transform') {
            for (const part of text.matchAll(TRANSFORM_PART)) {
                read[part[1]!] = Number.parseFloat(part[2]!)
            }
        } else read[key] = Number.parseFloat(text)
    }
    return read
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
    it('predicts the number the writer puts on the element, for every key kind', () => {
        for (const key of KEYS) {
            for (const value of numbers(key.length * 7919, 400)) {
                const read = writeAndRead([key], [value])
                const [name] = Object.keys(read)
                // -0 formats as "0": a style holds no sign on zero.
                expect(read[name!]! + 0, `${key} = ${value}`).toBe(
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
        expect(frameWritten('opacity', v)).toBe(1.2346)
        expect(frameWritten('--progress', v)).toBe(1.234568)
        expect(frameWritten('zIndex', v)).toBe(1.234568)
    })

    it('passes values that carry no fraction as they are', () => {
        expect(frameWritten('translateX', 2 ** 60)).toBe(2 ** 60)
        expect(frameWritten('translateX', Number.NaN)).toBeNaN()
    })
})
