import { describe, expect, it } from 'vitest'
import {
    createStyleSheet,
    createValueStylePlan,
    quantize,
} from '../create_sheet'
import { createStyleWriter, TransformText } from '../writer'

function fakeStyle() {
    const calls: [string, unknown][] = []
    const style = new Proxy({} as Record<string, unknown>, {
        set(_target, prop, value) {
            calls.push([String(prop), value])
            return true
        },
        get(_target, prop) {
            if (prop === 'setProperty') {
                return (name: string, value: string) => {
                    calls.push([name, value])
                }
            }
            return undefined
        },
    })
    return { style: style as unknown as CSSStyleDeclaration, calls }
}

describe('createStyleWriter.writeValues', () => {
    it('writes every declaration on the first frame, in plan order', () => {
        const plan = createValueStylePlan(['translateX', 'opacity'])
        const { style, calls } = fakeStyle()
        createStyleWriter({ style }).writeValues(plan, [10, 0.5])
        expect(calls).toEqual([
            ['opacity', 0.5],
            ['transform', 'translateX(10px)'],
        ])
    })

    it('writes only the declarations whose values changed', () => {
        const plan = createValueStylePlan(['translateX', 'opacity'])
        const { style, calls } = fakeStyle()
        const writer = createStyleWriter({ style })
        writer.writeValues(plan, [10, 0.5])
        calls.length = 0
        writer.writeValues(plan, [10, 0.5])
        expect(calls).toEqual([])
        writer.writeValues(plan, [20, 0.5])
        expect(calls).toEqual([['transform', 'translateX(20px)']])
        calls.length = 0
        writer.writeValues(plan, [20, 0.7])
        expect(calls).toEqual([['opacity', 0.7]])
    })

    it('formats px, custom and hyphenated declarations', () => {
        const plan = createValueStylePlan([
            'width',
            '--shift',
            'background-color',
        ])
        const { style, calls } = fakeStyle()
        createStyleWriter({ style }).writeValues(plan, [12, 3, 4])
        expect(calls).toEqual([
            ['width', '12px'],
            ['--shift', '3'],
            ['background-color', '4'],
        ])
    })

    it('uses the shared transform string without rebuilding it', () => {
        const plan = createValueStylePlan(['translateX', 'rotate', 'opacity'])
        const values = [10, 45, 0.5]
        const shared = new TransformText(plan)
        const text = shared.of(values)
        expect(text).toBe('translateX(10px) rotate(45deg)')
        const { style, calls } = fakeStyle()
        createStyleWriter({ style }).writeValues(plan, values, shared)
        expect(calls).toContainEqual(['transform', text])
    })

    it('resets the written cache when the plan signature changes', () => {
        const opacityPlan = createValueStylePlan(['opacity'])
        const widthPlan = createValueStylePlan(['width'])
        const { style, calls } = fakeStyle()
        const writer = createStyleWriter({ style })
        writer.writeValues(opacityPlan, [0.5])
        writer.writeValues(widthPlan, [10])
        expect(calls).toEqual([
            ['opacity', 0.5],
            ['width', '10px'],
        ])
    })

    it('treats NaN as equal across frames', () => {
        const plan = createValueStylePlan(['opacity'])
        const { style, calls } = fakeStyle()
        const writer = createStyleWriter({ style })
        writer.writeValues(plan, [Number.NaN])
        calls.length = 0
        writer.writeValues(plan, [Number.NaN])
        expect(calls).toEqual([])
    })

    it('does not write a transform when the plan has no transform parts', () => {
        const plan = createValueStylePlan(['opacity'])
        const { style, calls } = fakeStyle()
        createStyleWriter({ style }).writeValues(plan, [0.5])
        expect(calls).toEqual([['opacity', 0.5]])
    })
})

describe('per-kind rounding before the same-value compare (ARCHITECTURE C-12.2)', () => {
    it('rounds each kind to its own grid', () => {
        const plan = createValueStylePlan([
            'translateX',
            'scale',
            'rotate',
            'opacity',
            'width',
            'lineHeight',
            '--depth',
        ])
        const { style, calls } = fakeStyle()
        createStyleWriter({ style }).writeValues(
            plan,
            [
                10.123456789, 1.123456789, 45.123456789, 0.123456789,
                3.14159265, 1.123456789, 2.123456789,
            ]
        )
        expect(calls).toEqual([
            ['opacity', 0.1235],
            ['width', '3.142px'],
            ['lineHeight', 1.123457],
            ['--depth', '2.123457'],
            [
                'transform',
                'translateX(10.123px) scale(1.123457) rotate(45.12346deg)',
            ],
        ])
    })

    it('keeps a scale exact to 1/1000 px on a 1000 px box, where 3 decimals would not', () => {
        const plan = createValueStylePlan(['scale'])
        const steps = plan.parts[0]!.steps
        // a 1000 px edge moves by the scale error times 1000
        for (const value of [1.0004999, 0.9995001, 1.23456789, 0.000123456]) {
            const error = Math.abs(quantize(value, steps) - value) * 1000
            expect(error).toBeLessThanOrEqual(5e-4)
        }
        // the 3-decimal rounding this replaces moves the edge by up to 0.5 px
        expect(
            Math.abs(Number((1.0004999).toFixed(3)) - 1.0004999) * 1000
        ).toBeGreaterThan(0.49)
    })

    it('bounds every kind at 5e-4 px within 1000 px of the origin', () => {
        const plan = createValueStylePlan([
            'translateX',
            'scale',
            'rotate',
            'opacity',
            'width',
        ])
        const radians = Math.PI / 180
        for (let i = 0; i < 2000; i++) {
            const value = (i * 7.31) / 13 - 300.000123
            const px = plan.parts.find((p) => p.open === 'translateX(')!
            const scale = plan.parts.find((p) => p.open === 'scale(')!
            const rotate = plan.parts.find((p) => p.open === 'rotate(')!
            const width = plan.declarations.find((d) => d.key === 'width')!
            expect(
                Math.abs(quantize(value, px.steps) - value)
            ).toBeLessThanOrEqual(5e-4 + 1e-12)
            expect(
                Math.abs(quantize(value, width.steps) - value)
            ).toBeLessThanOrEqual(5e-4 + 1e-12)
            expect(
                Math.abs(quantize(value, scale.steps) - value) * 1000
            ).toBeLessThanOrEqual(5e-4 + 1e-9)
            expect(
                Math.abs(quantize(value, rotate.steps) - value) * radians * 1000
            ).toBeLessThanOrEqual(5e-4)
        }
    })

    it('writes nothing while a settling tail stays on the same grid step', () => {
        const plan = createValueStylePlan(['translateX', 'opacity'])
        const { style, calls } = fakeStyle()
        const writer = createStyleWriter({ style })
        writer.writeValues(plan, [100, 1])
        calls.length = 0
        // an exponential approach: the change per frame falls below each grid
        let x = 99.9
        let o = 0.999
        let writes = 0
        for (let frame = 0; frame < 120; frame++) {
            x = 100 - (100 - x) * 0.8
            o = 1 - (1 - o) * 0.8
            const before = calls.length
            writer.writeValues(plan, [x, o])
            writes += calls.length - before
        }
        // unrounded, every one of the 120 frames would write both declarations
        expect(writes).toBeLessThan(40)
        expect(calls.filter(([key]) => key === 'opacity').at(-1)).toEqual([
            'opacity',
            1,
        ])
        expect(calls.filter(([key]) => key === 'transform').at(-1)).toEqual([
            'transform',
            'translateX(100px)',
        ])
    })

    it('formats the shared transform on the same grid as the writer', () => {
        const plan = createValueStylePlan(['translateX', 'rotate'])
        const values = [1.00049, 2.000004]
        expect(new TransformText(plan).of(values)).toBe(
            'translateX(1px) rotate(2deg)'
        )
    })

    it('builds the shared transform again only when a rounded part moved', () => {
        const plan = createValueStylePlan(['translateX', 'scale'])
        const shared = new TransformText(plan)
        expect(shared.text).toBeUndefined()
        const first = shared.of([10, 1])
        expect(shared.of([10.0001, 1.0000001])).toBe(first)
        expect(shared.text).toBe(first)
        expect(shared.of([10.002, 1])).toBe('translateX(10.002px) scale(1)')
    })

    it('passes NaN, infinities and values beyond 2^52 steps through unrounded', () => {
        expect(quantize(Number.NaN, 1e3)).toBeNaN()
        expect(quantize(Number.POSITIVE_INFINITY, 1e3)).toBe(
            Number.POSITIVE_INFINITY
        )
        expect(quantize(1e300, 1e6)).toBe(1e300)
        expect(quantize(-1e300, 1e6)).toBe(-1e300)
        expect(String(quantize(-0.0001, 1e3))).toBe('0')
        // rounding there would move a value by an ulp: (v·s)/s is not v
        const huge = 45661264051408.5
        expect(Math.round(huge * 1e3) / 1e3).not.toBe(huge)
        expect(quantize(huge, 1e3)).toBe(huge)
        const plan = createValueStylePlan(['left'])
        const { style, calls } = fakeStyle()
        createStyleWriter({ style }).writeValues(plan, [huge])
        expect(calls).toEqual([['left', '45661264051408.5px']])
    })

    it('leaves the sheet path exact: createStyleSheet does not round', () => {
        expect(
            createStyleSheet({ translateX: 10.123456789, opacity: 0.123456789 })
        ).toEqual({
            opacity: 0.123456789,
            transform: 'translateX(10.123456789px)',
        })
        // every kind: lengths, scale, angles, other numbers and custom values
        const third = 1 / 3
        expect(
            createStyleSheet({
                left: third,
                scale: third,
                rotate: third,
                zIndex: third,
                '--p': third,
            })
        ).toEqual({
            left: `${third}px`,
            zIndex: third,
            '--p': third,
            transform: `scale(${third}) rotate(${third}deg)`,
        })
    })
})

describe('the two write paths invalidate each other (ARCHITECTURE C-12.3)', () => {
    it('a sheet write between value writes makes the next value write write again', () => {
        const plan = createValueStylePlan(['translateX', 'opacity'])
        const { style, calls } = fakeStyle()
        const writer = createStyleWriter({ style })
        writer.writeValues(plan, [10, 0.5])
        writer.write({ transform: 'translateX(20px)', opacity: 0.7 })
        calls.length = 0
        // the value path's record (10, 0.5) is stale: the element shows 20, 0.7
        writer.writeValues(plan, [10, 0.5])
        expect(calls).toEqual([
            ['opacity', 0.5],
            ['transform', 'translateX(10px)'],
        ])
    })

    it('a value write between sheet writes makes the next sheet write write again', () => {
        const plan = createValueStylePlan(['translateX', 'opacity'])
        const { style, calls } = fakeStyle()
        const writer = createStyleWriter({ style })
        writer.write({ transform: 'translateX(20px)', opacity: 0.7 })
        writer.writeValues(plan, [10, 0.5])
        calls.length = 0
        // the sheet path's record ('translateX(20px)', 0.7) is stale
        writer.write({ transform: 'translateX(20px)', opacity: 0.7 })
        expect(calls).toEqual([
            ['transform', 'translateX(20px)'],
            ['opacity', 0.7],
        ])
    })

    it('each path keeps skipping unchanged declarations while it is the only one used', () => {
        const plan = createValueStylePlan(['opacity'])
        const { style, calls } = fakeStyle()
        const writer = createStyleWriter({ style })
        writer.write({ opacity: 0.2 })
        writer.write({ opacity: 0.2 })
        writer.writeValues(plan, [0.3])
        writer.writeValues(plan, [0.3])
        expect(calls).toEqual([
            ['opacity', 0.2],
            ['opacity', 0.3],
        ])
    })

    it('a shared transform text and the lane record never vouch for each other', () => {
        const plan = createValueStylePlan(['translateX', 'opacity'])
        const shared = new TransformText(plan)
        const { style, calls } = fakeStyle()
        const writer = createStyleWriter({ style })
        const transforms = () =>
            calls.filter(([key]) => key === 'transform').length

        const write = (values: number[], source = shared) => {
            source.of(values)
            writer.writeValues(plan, values, source)
        }
        write([5, 1])
        // the same revision of the same source skips, even when a part moved
        // by less than its grid; another source writes
        write([5.0001, 1])
        expect(transforms()).toBe(1)
        write([5, 1], new TransformText(plan))
        expect(transforms()).toBe(2)
        write([5, 1])
        expect(transforms()).toBe(3)
        // the lane path cannot know the shared write: it writes once
        writer.writeValues(plan, [5, 1])
        expect(transforms()).toBe(4)
        writer.writeValues(plan, [5, 1])
        expect(transforms()).toBe(4)
        // and the shared path cannot know the lane write: it writes once
        write([5, 1])
        expect(transforms()).toBe(5)
        write([6, 1])
        expect(calls.at(-1)).toEqual(['transform', 'translateX(6px)'])
    })

    it('a shared transform write makes the lane record of its parts stale', () => {
        const plan = createValueStylePlan(['translateX', 'opacity'])
        const shared = new TransformText(plan)
        const { style, calls } = fakeStyle()
        const writer = createStyleWriter({ style })
        // the lanes write and remember 5
        writer.writeValues(plan, [5, 1])
        // the shared text puts 6 inline
        shared.of([6, 1])
        writer.writeValues(plan, [6, 1], shared)
        expect(calls.at(-1)).toEqual(['transform', 'translateX(6px)'])
        calls.length = 0
        // back to the lanes at 5: the element shows 6, so it must write
        writer.writeValues(plan, [5, 1])
        expect(calls).toEqual([['transform', 'translateX(5px)']])
    })

    it('forget() drops both records', () => {
        const plan = createValueStylePlan(['opacity'])
        const { style, calls } = fakeStyle()
        const writer = createStyleWriter({ style })
        writer.writeValues(plan, [0.3])
        writer.forget()
        writer.writeValues(plan, [0.3])
        expect(calls).toEqual([
            ['opacity', 0.3],
            ['opacity', 0.3],
        ])
    })
})
