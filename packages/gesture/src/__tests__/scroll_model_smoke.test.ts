// Director's smoke checks of ScrollModel (G-7.1, D-G47); the full matrix with
// an independent oracle lives in scroll_model.test.ts.
import { expect, it } from 'vitest'
import { decayPosition, rubberBand, ScrollModel } from '../index'

it('decelerates on the closed form, at any frame rate, and rests at 1 px/s', () => {
    const at60 = new ScrollModel({ min: 0, max: 10_000, size: 600 })
    const at30 = new ScrollModel({ min: 0, max: 10_000, size: 600 })
    for (const model of [at60, at30]) {
        model.set(100)
        model.release(2000, 0)
    }
    for (let t = 0; t <= 1000; t += 1000 / 60) at60.step(t)
    for (let t = 0; t <= 1000; t += 1000 / 30) at30.step(t)
    expect(at60.step(1000)).toBeCloseTo(
        decayPosition(100, 2000, 0.998, 1000),
        9
    )
    expect(at30.step(1000)).toBe(at60.step(1000))
    // speed 2000·0.998^t reaches 1 px/s at t = ln(1/2000)/ln(0.998)
    const restAt = Math.log(1 / 2000) / Math.log(0.998)
    expect(at60.step(restAt + 1)).toBeCloseTo(
        decayPosition(100, 2000, 0.998, restAt),
        9
    )
    expect(at60.settled).toBe(true)
})

it('a deceleration that reaches a bound bounces from the exact crossing and rests on the bound', () => {
    const model = new ScrollModel({ min: 0, max: 200, size: 600 })
    model.set(150)
    model.release(3000, 0)
    // r^t = 1 + 50·1000·ln r / 3000
    const crossing =
        Math.log(1 + (50 * 1000 * Math.log(0.998)) / 3000) / Math.log(0.998)
    expect(model.step(crossing - 1e-9)).toBeCloseTo(200, 6)
    expect(model.step(crossing + 50)).toBeGreaterThan(200)
    let t = crossing + 50
    while (!model.settled && t < 10_000) model.step((t += 16))
    expect(model.settled).toBe(true)
    expect(model.offset).toBe(200)
})

it('a drag past a bound follows the rubber band and a reversal returns exactly', () => {
    const model = new ScrollModel({ min: 0, max: 100, size: 400 })
    model.set(90)
    expect(model.drag(30)).toBe(20) // 10 fits, 20 is returned
    expect(model.offset).toBe(100)
    expect(model.drag(40, { overscroll: true })).toBe(0)
    expect(model.offset).toBeCloseTo(
        100 + 0.55 * rubberBand(40, 400 / 0.55),
        12
    )
    model.drag(-40, { overscroll: true })
    expect(model.offset).toBe(100)
    // without overscroll an offset past a bound only moves back toward it
    model.drag(40, { overscroll: true })
    const out = model.offset
    expect(model.drag(5)).toBe(5)
    expect(model.offset).toBe(out)
    model.drag(-10)
    expect(model.offset).toBeLessThan(out)
})

it('stop freezes a bounce, and the next drag continues from it with no jump', () => {
    const model = new ScrollModel({ min: 0, max: 100, size: 400 })
    model.set(100)
    model.drag(80, { overscroll: true })
    model.release(0, 0)
    const shown = model.step(100)
    model.stop()
    expect(model.offset).toBe(shown)
    model.drag(0, { overscroll: true })
    expect(model.offset).toBeCloseTo(shown, 9)
})

it('setBounds with a size rescales the rubber band (a viewport resize), and rejects a size of 0', () => {
    const model = new ScrollModel({ min: 0, max: 100, size: 400 })
    model.set(100)
    model.setBounds(0, 100, 0, 800)
    model.drag(40, { overscroll: true })
    expect(model.offset).toBeCloseTo(
        100 + 0.55 * rubberBand(40, 800 / 0.55),
        12
    )
    // while dragging, a new size recomputes the shown offset from the same raw travel
    model.setBounds(0, 100, 0, 200)
    expect(model.offset).toBeCloseTo(
        100 + 0.55 * rubberBand(40, 200 / 0.55),
        12
    )
    expect(() => model.setBounds(0, 100, 0, 0)).toThrow(RangeError)
    // without a size the extent stays
    model.setBounds(0, 100, 0)
    expect(model.offset).toBeCloseTo(
        100 + 0.55 * rubberBand(40, 200 / 0.55),
        12
    )
})
