/**
 * ScrollModel (ARCHITECTURE.md §7, D-G47), tested from the specification alone
 * against the independent oracle of `scroll_model_oracle.ts`. Units: offsets in
 * px, velocities in px/s, times in ms.
 *
 * Geometry used throughout unless stated: bounds [0, 1000] and `size` 550, so the
 * rubber band's limit `size / 0.55` is 1000 and a pull of 100 px past a bound
 * shows exactly 50 px (0.55 · 1000·100/1100), a pull of 1000 px shows 275 px.
 */
import { describe, expect, it, vi } from 'vitest'
import type { GestureRangeError } from '../errors'
import { ScrollModel } from '../index'
import { propertyRuns, seeded } from './harness'
import {
    type Bounds,
    bounce,
    bounceRests,
    clearlyActive,
    clearlyAtRest,
    crossingTime,
    decel,
    dragRaw,
    motion,
    offsetOfRaw,
    omega,
    type Reading,
    rawOfOffset,
    restOffset,
    restTime,
    type Start,
} from './scroll_model_oracle'

const BOUNDS: Bounds = { min: 0, max: 1000 }
const SIZE = 550

type Options = ConstructorParameters<typeof ScrollModel>[0]
const make = (extra: Partial<Options> = {}) =>
    new ScrollModel({ min: 0, max: 1000, size: SIZE, ...extra })

/** A model at rest at `x`. */
function at(x: number, extra: Partial<Options> = {}): ScrollModel {
    const model = make(extra)
    model.set(x)
    return model
}

const close = (actual: number, expected: number, digits = 9) =>
    expect(actual).toBeCloseTo(expected, digits)

/**
 * The model's reading at `now` equals the oracle's. A bounce's rest is checked
 * at each step (§7.1) and is final: the model rests at the first step where
 * `|y| ≤ 0.5` and the speed is at most 1 px/s hold, which for a bounce that
 * starts slowly can be a step the closed form later leaves again (its speed
 * dips to 0 near the peak and rises once more). So the memo records that the
 * model rested, requires the rule to hold at that step, and from then on asks
 * for the bound exactly; while it has not rested the rule must not hold.
 */
function expectReading(
    model: ScrollModel,
    reading: Reading,
    now: number,
    label: string,
    memo: { rested: boolean }
): void {
    const got = model.step(now)
    const tag = `${label} t=${now.toFixed(3)} ${reading.phase}`
    if (reading.bound !== undefined) {
        if (memo.rested) {
            expect(got, tag).toBe(reading.bound)
            expect(model.settled, tag).toBe(true)
            return
        }
        if (model.settled && got === reading.bound) {
            // it rested at this step: the rule held here (up to rounding)
            expect(Math.abs(reading.y!), tag).toBeLessThanOrEqual(0.5 + 1e-6)
            expect(reading.speed!, tag).toBeLessThanOrEqual(1 + 1e-6)
            memo.rested = true
            return
        }
        // still bouncing: the rule must not clearly hold, and the offset is the closed form
        expect(clearlyAtRest(reading.y!, reading.speed!), tag).toBe(false)
        expect(Math.abs(got - reading.offset), tag).toBeLessThanOrEqual(1e-9)
        expect(model.settled, tag).toBe(false)
        return
    }
    expect(Math.abs(got - reading.offset), tag).toBeLessThanOrEqual(1e-9)
    expect(model.settled, tag).toBe(reading.phase === 'rest')
}

/** Steps `model` through increasing `times`, comparing each reading with the oracle's motion of `start`. */
function expectMotion(
    model: ScrollModel,
    start: Start,
    bounds: Bounds,
    times: readonly number[],
    options: { rate?: number; bounceMs?: number } = {},
    label = ''
): void {
    const memo = { rested: false }
    for (const t of times)
        expectReading(model, motion(start, bounds, t, options), t, label, memo)
}

const every = (from: number, to: number, step: number): number[] => {
    const out: number[] = []
    for (let t = from; t <= to + 1e-9; t += step) out.push(t)
    return out
}

function thrown(call: () => unknown): GestureRangeError {
    try {
        call()
    } catch (error) {
        return error as GestureRangeError
    }
    throw new Error('expected a throw')
}

const INVALID = 'ANI_GESTURE_INVALID_OPTIONS'

// ---------------------------------------------------------------------------
// 1. Validation (G-6.5, §7.1 Options)
// ---------------------------------------------------------------------------
describe('validation: every RangeError carries ANI_GESTURE_INVALID_OPTIONS', () => {
    const GOOD = { min: 0, max: 100, size: 50 }
    const badOptions: [string, Record<string, unknown>][] = [
        ['min > max', { min: 5, max: 1 }],
        ['min NaN', { min: Number.NaN }],
        ['min Infinity', { min: Infinity }],
        ['min -Infinity', { min: -Infinity }],
        ['max NaN', { max: Number.NaN }],
        ['max Infinity', { max: Infinity }],
        ['size 0', { size: 0 }],
        ['size negative', { size: -1 }],
        ['size NaN', { size: Number.NaN }],
        ['size Infinity', { size: Infinity }],
        ['rate 0', { rate: 0 }],
        ['rate 1', { rate: 1 }],
        ['rate negative', { rate: -0.5 }],
        ['rate above 1', { rate: 1.5 }],
        ['rate NaN', { rate: Number.NaN }],
        ['bounceDuration 0', { bounceDuration: 0 }],
        ['bounceDuration negative', { bounceDuration: -0.4 }],
        ['bounceDuration NaN', { bounceDuration: Number.NaN }],
        ['bounceDuration Infinity', { bounceDuration: Infinity }],
        // milliseconds by mistake (G-1.5): durations are in seconds
        ['bounceDuration 400 (a millisecond value)', { bounceDuration: 400 }],
        ['bounceDuration 30.001', { bounceDuration: 30.001 }],
    ]
    it.each(badOptions)('the constructor rejects %s', (_name, bad) => {
        const error = thrown(
            () => new ScrollModel({ ...GOOD, ...bad } as never)
        )
        expect(error).toBeInstanceOf(RangeError)
        expect(error.code).toBe(INVALID)
    })

    it('accepts the edges: min equal to max, rate and bounceDuration at their defaults and beside them', () => {
        expect(() => new ScrollModel({ min: 3, max: 3, size: 1 })).not.toThrow()
        expect(() => new ScrollModel({ ...GOOD, rate: 0.001 })).not.toThrow()
        expect(() => new ScrollModel({ ...GOOD, rate: 0.9999 })).not.toThrow()
        expect(
            () => new ScrollModel({ ...GOOD, bounceDuration: 0.001 })
        ).not.toThrow()
        expect(
            () => new ScrollModel({ ...GOOD, bounceDuration: 30 })
        ).not.toThrow()
        expect(
            () => new ScrollModel({ min: -50, max: 50, size: 1e-3 })
        ).not.toThrow()
    })

    it('the initial offset is min; construction touches no timer, no clock and no global', () => {
        const timers = [
            vi.spyOn(globalThis, 'setTimeout'),
            vi.spyOn(globalThis, 'setInterval'),
            vi.spyOn(globalThis.performance, 'now'),
        ]
        const model = new ScrollModel({ min: -50, max: 50, size: 100 })
        expect(model.offset).toBe(-50)
        expect(model.settled).toBe(true)
        expect(model.step(123)).toBe(-50)
        for (const spy of timers) expect(spy).not.toHaveBeenCalled()
        vi.restoreAllMocks()
        expect(new ScrollModel({ min: 7, max: 9, size: 1 }).offset).toBe(7)
    })

    const calls: [string, (m: ScrollModel) => unknown][] = [
        ['set(NaN)', (m) => m.set(Number.NaN)],
        ['set(Infinity)', (m) => m.set(Infinity)],
        ['set(-Infinity)', (m) => m.set(-Infinity)],
        ['setBounds min > max', (m) => m.setBounds(10, 5, 0)],
        ['setBounds min NaN', (m) => m.setBounds(Number.NaN, 5, 0)],
        ['setBounds max Infinity', (m) => m.setBounds(0, Infinity, 0)],
        ['setBounds now NaN', (m) => m.setBounds(0, 5, Number.NaN)],
        ['setBounds now Infinity', (m) => m.setBounds(0, 5, Infinity)],
        ['drag(NaN)', (m) => m.drag(Number.NaN)],
        ['drag(Infinity)', (m) => m.drag(Infinity)],
        [
            'drag(-Infinity, overscroll)',
            (m) => m.drag(-Infinity, { overscroll: true }),
        ],
        ['release velocity NaN', (m) => m.release(Number.NaN, 0)],
        ['release velocity Infinity', (m) => m.release(Infinity, 0)],
        ['release now NaN', (m) => m.release(100, Number.NaN)],
        ['release now Infinity', (m) => m.release(100, Infinity)],
        ['step(NaN)', (m) => m.step(Number.NaN)],
        ['step(Infinity)', (m) => m.step(Infinity)],
    ]
    it.each(calls)('%s throws, and changes nothing', (_name, call) => {
        const model = at(300)
        const error = thrown(() => call(model))
        expect(error).toBeInstanceOf(RangeError)
        expect(error.code).toBe(INVALID)
        expect(model.offset).toBe(300)
        expect(model.settled).toBe(true)
        // the model still works afterwards
        model.drag(10)
        expect(model.offset).toBe(310)
    })

    it('a rejected release leaves a live deceleration as it was', () => {
        const model = at(100)
        model.release(500, 0)
        expect(() => model.release(Number.NaN, 10)).toThrow(RangeError)
        expect(model.settled).toBe(false)
        close(model.step(100), decel(100, 500, 100).x)
    })
})

// ---------------------------------------------------------------------------
// 2. Drag (§7.1 "Drag", G-7.2 properties 1 and 2)
// ---------------------------------------------------------------------------
describe('drag: clamped take, rubber band, return', () => {
    it('takes what fits and returns the rest, at both bounds', () => {
        const m = make({ max: 100 })
        expect(m.drag(30)).toBe(0)
        expect(m.offset).toBe(30)
        expect(m.drag(100)).toBe(30) // 70 fit
        expect(m.offset).toBe(100)
        expect(m.drag(-250)).toBe(-150) // 100 fit
        expect(m.offset).toBe(0)
        expect(m.drag(-5)).toBe(-5)
        expect(m.offset).toBe(0)
        expect(m.drag(0)).toBe(0)
    })

    it('works over negative and offset bounds', () => {
        const m = new ScrollModel({ min: -50, max: 50, size: 100 })
        expect(m.offset).toBe(-50)
        expect(m.drag(80)).toBe(0)
        expect(m.offset).toBe(30)
        expect(m.drag(80)).toBe(60)
        expect(m.offset).toBe(50)
    })

    it('is not a release: it leaves the model settled, and stops a motion', () => {
        const m = at(100)
        m.release(800, 0)
        expect(m.settled).toBe(false)
        m.drag(0)
        expect(m.settled).toBe(true)
    })

    it('overscroll takes all of d and shows 0.55 · rubberBand(over, size / 0.55): +50 for 100 px, +275 for 1000 px (hand numbers)', () => {
        const high = at(1000)
        expect(high.drag(100, { overscroll: true })).toBe(0)
        close(high.offset, 1050)
        const higher = at(1000)
        higher.drag(1000, { overscroll: true })
        close(higher.offset, 1275)
        const low = make()
        expect(low.drag(-100, { overscroll: true })).toBe(0)
        close(low.offset, -50)
        const lower = make()
        lower.drag(-1000, { overscroll: true })
        close(lower.offset, -275)
    })

    it('the resistance follows the oracle for any size, over and bound, on both bounds', () => {
        const rng = seeded(11)
        for (let n = 0; n < 200; n++) {
            const min = (rng() - 0.5) * 400
            const max = min + rng() * 800
            const size = 50 + rng() * 900
            const m = new ScrollModel({ min, max, size })
            const over = rng() * 1500
            if (rng() < 0.5) {
                m.set(max)
                m.drag(over, { overscroll: true })
                close(m.offset, offsetOfRaw(max + over, min, max, size))
            } else {
                m.drag(-over, { overscroll: true })
                close(m.offset, offsetOfRaw(min - over, min, max, size))
            }
        }
    })

    it('a single overscroll drag from inside the bounds passes the bound through the band: raw, then resistance', () => {
        const m = at(900)
        m.drag(300, { overscroll: true }) // raw 1200: 200 past
        close(m.offset, 1000 + 0.55 * ((1000 * 200) / 1200))
    })

    it('overscroll is bounded by the rubber band: no pull shows more than 0.55 · size past the bound', () => {
        const m = at(1000)
        m.drag(1e9, { overscroll: true })
        expect(m.offset).toBeLessThan(1000 + 0.55 * (SIZE / 0.55))
        expect(m.offset).toBeGreaterThan(1000)
    })

    it('moving back from past a bound without overscroll is taken; further out is not', () => {
        const m = at(1000)
        m.drag(300, { overscroll: true }) // raw 1300
        const out = m.offset
        expect(m.drag(10)).toBe(10) // outward, no overscroll: nothing fits
        expect(m.offset).toBe(out)
        expect(m.drag(-100)).toBe(0) // back toward the bound: all taken
        close(m.offset, offsetOfRaw(1200, 0, 1000, SIZE))
        expect(m.drag(-150)).toBe(0)
        close(m.offset, offsetOfRaw(1050, 0, 1000, SIZE))
    })

    it('mirrors at the lower bound', () => {
        const m = make()
        m.drag(-300, { overscroll: true })
        expect(m.drag(-10)).toBe(-10)
        expect(m.drag(100)).toBe(0)
        close(m.offset, offsetOfRaw(-200, 0, 1000, SIZE))
    })

    // SPEC-GAP probe: §7.1 says the offset past a bound "may move back toward it" and,
    // for a reversal, returns "to the offset it left exactly". Whether a single drag
    // that travels back past the bound and on into the content is taken in full is
    // not spelled out; the reading that keeps the reversal exact is tested.
    it('probe: a drag back through the bound into the content is taken in full, and a reversal returns exactly', () => {
        const m = at(900)
        m.drag(300, { overscroll: true }) // raw 1200
        expect(m.drag(-500)).toBe(0) // raw 700
        expect(m.offset).toBe(700)
        m.drag(500, { overscroll: true })
        close(m.offset, offsetOfRaw(1200, 0, 1000, SIZE))
    })

    it('a reversal returns exactly the offset it left: inside, and through the band', () => {
        const rng = seeded(21)
        for (let n = 0; n < 100; n++) {
            const m = at(rng() * 1000)
            const start = m.offset
            const deltas = Array.from({ length: 12 }, () => (rng() - 0.5) * 600)
            for (const d of deltas) m.drag(d, { overscroll: true })
            for (const d of deltas.reverse()) m.drag(-d, { overscroll: true })
            close(m.offset, start, 9)
        }
    })

    it('a reversal that goes out through the band and comes back without the flag also returns', () => {
        const m = at(800)
        m.drag(500, { overscroll: true }) // raw 1300
        m.drag(-500) // back, no flag
        expect(m.offset).toBe(800)
    })

    it('G-7.2 property 1: consumed plus overscroll equals the finger travel; the offset is the oracle of the cumulative raw', () => {
        const rng = seeded(31)
        for (let n = 0; n < 60; n++) {
            const size = 100 + rng() * 800
            const m = new ScrollModel({ min: 0, max: 600, size })
            let raw = 0
            let travel = 0
            for (let i = 0; i < 40; i++) {
                const d = (rng() - 0.5) * 300
                travel += d
                // inside the bounds without the flag: consumed is d minus the return
                const overscroll = rng() < 0.5
                const expected = dragRaw(raw, d, 0, 600, overscroll)
                const rest = m.drag(d, overscroll ? { overscroll: true } : {})
                expect(rest, `n=${n} i=${i}`).toBeCloseTo(expected.rest, 9)
                raw = expected.raw
                close(m.offset, offsetOfRaw(raw, 0, 600, size))
                // consumed + returned = d, and what was consumed is exactly raw's travel
                travel -= expected.rest
            }
            // the cumulative consumed travel is the raw position (it started at 0)
            expect(travel).toBeCloseTo(raw, 6)
        }
    })

    it('G-7.2 property 2: within a phase the offset is monotone in the delta sum (same-sign deltas)', () => {
        const rng = seeded(41)
        for (let n = 0; n < 60; n++) {
            const m = at(rng() * 1000)
            const sign = rng() < 0.5 ? 1 : -1
            const overscroll = rng() < 0.5
            let previous = m.offset
            for (let i = 0; i < 30; i++) {
                m.drag(
                    sign * rng() * 120,
                    overscroll ? { overscroll: true } : {}
                )
                const now = m.offset
                expect(
                    sign * (now - previous),
                    `n=${n} i=${i}`
                ).toBeGreaterThanOrEqual(-1e-12)
                previous = now
            }
        }
    })

    it('the offset is strictly increasing in raw past the bound (no plateau where a finger still moves)', () => {
        const m = at(1000)
        let previous = m.offset
        for (let i = 0; i < 50; i++) {
            m.drag(20, { overscroll: true })
            expect(m.offset).toBeGreaterThan(previous)
            previous = m.offset
        }
    })
})

// ---------------------------------------------------------------------------
// 3. Release and deceleration (§6.2, §7.1 "Release", "Rest", "Frames")
// ---------------------------------------------------------------------------
describe('release and deceleration', () => {
    const T0 = 1000

    it('equals the closed form x0 + v0 (r^t − 1) / (1000 ln r) from the release instant, for both directions and rates', () => {
        for (const [x0, v0, rate] of [
            [200, 800, undefined],
            [800, -600, undefined],
            [300, 1500, 0.99],
            [500, -90, 0.9],
        ] as const) {
            const m = at(x0, rate ? { rate } : {})
            m.release(v0, T0)
            for (const dt of [0, 1, 7, 16.7, 50, 200, 450]) {
                const r = rate ?? 0.998
                // the motion rests when its speed falls to 1 px/s: the closed form is read up to there
                const t = Math.min(dt, restTime(v0, r))
                const x = x0 + (v0 * (r ** t - 1)) / (1000 * Math.log(r))
                close(m.step(T0 + dt), x)
            }
        }
    })

    it('hand number: 1000 px/s at 0.998 coasts 499.0 px to rest at 1 px/s (−(1 − 1000)/(1000 ln 0.998))', () => {
        const m = at(0, { max: 100000 })
        m.release(1000, T0)
        expect(m.settled).toBe(false)
        const rest = m.step(T0 + 10_000)
        expect(rest).toBeCloseTo((1 - 1000) / (1000 * Math.log(0.998)), 9)
        expect(rest).toBeCloseTo(499.0, 0)
        expect(m.settled).toBe(true)
        expect(m.step(T0 + 60_000)).toBe(rest)
    })

    it('release continues the finger speed with no step: the first frame after the release is a tiny move', () => {
        const m = at(400)
        m.release(900, T0)
        close(m.step(T0), 400)
        close(m.step(T0 + 1), decel(400, 900, 1).x)
        expect(m.step(T0 + 16)).toBeGreaterThan(400)
    })

    it('frame-rate independence: the same offset at the same time at 30, 60 and 120 Hz and at random intervals', () => {
        const x0 = 150
        const v0 = 1800
        const oracle = (t: number) => decel(x0, v0, t - T0).x
        const run = (times: number[]) => {
            const m = at(x0, { max: 1e6 }) // the coast (about 900 px) stays inside the bounds
            m.release(v0, T0)
            return times.map((t) => m.step(t))
        }
        for (const hz of [30, 60, 120]) {
            const times = every(T0, T0 + 600, 1000 / hz)
            const got = run(times)
            got.forEach((value, i) => close(value, oracle(times[i]!), 8))
        }
        // the three agree at the instants they share
        const a = run([T0 + 300, T0 + 600])
        const b = run(every(T0, T0 + 600, 1000 / 60))
        close(a[1]!, b.at(-1)!, 8)
        // random intervals
        const rng = seeded(51)
        for (let k = 0; k < 20; k++) {
            const times: number[] = []
            let t = T0
            while (t < T0 + 1500) {
                t += 1 + rng() * 60
                times.push(t)
            }
            run(times).forEach((value, i) => close(value, oracle(times[i]!), 8))
        }
    })

    it('a single large step equals many small ones (step is a function of now alone)', () => {
        const small = at(100)
        small.release(1200, T0)
        for (const t of every(T0, T0 + 900, 3)) small.step(t)
        const big = at(100)
        big.release(1200, T0)
        close(big.step(T0 + 900), small.step(T0 + 900), 8)
        close(big.step(T0 + 900), decel(100, 1200, 900).x, 8)
    })

    it('rests when its speed falls to 1 px/s, at the closed-form offset there, in both directions and at another rate', () => {
        for (const [x0, v0, rate] of [
            [500, 1000, 0.998],
            [500, -1000, 0.998],
            [400, 640, 0.99],
            [600, -3000, 0.9],
        ] as const) {
            const m = at(x0, { rate })
            m.release(v0, T0)
            const tr = restTime(v0, rate)
            expect(restOffset(x0, v0, rate)).toBeCloseTo(
                x0 + (Math.sign(v0) - v0) / (1000 * Math.log(rate)),
                9
            )
            // just before: still moving
            const before = m.step(T0 + tr - 5)
            expect(m.settled).toBe(false)
            close(before, decel(x0, v0, tr - 5, rate).x)
            close(m.step(T0 + tr + 5), restOffset(x0, v0, rate))
            expect(m.settled).toBe(true)
            close(m.step(T0 + tr + 5000), restOffset(x0, v0, rate))
        }
    })

    it('at the default rate the travel left at rest is under half a pixel', () => {
        for (const v0 of [50, 300, 1000, 8000]) {
            const left = Math.abs(project(v0) - (restOffset(0, v0) - 0))
            expect(left).toBeLessThan(0.5)
        }
    })

    it('a release of at most 1 px/s rests at once, whichever way and whatever now', () => {
        for (const v of [0, 0.5, -0.9, 1, -1]) {
            const m = at(321)
            m.release(v, T0)
            expect(m.settled, `v=${v}`).toBe(true)
            expect(m.offset).toBe(321)
            expect(m.step(T0 + 100)).toBe(321)
            expect(m.step(T0 + 100000)).toBe(321)
        }
    })

    it('a release just over 1 px/s is a motion: it rests after a moment (a speed of 1.5 px/s lasts 203 ms)', () => {
        const m = at(321)
        m.release(1.5, T0)
        expect(m.settled).toBe(false)
        m.step(T0 + 50)
        expect(m.settled).toBe(false)
        const done = m.step(T0 + 400)
        expect(m.settled).toBe(true)
        close(done, restOffset(321, 1.5))
    })

    it('a now before the start reads the start', () => {
        const m = at(250)
        m.release(700, T0)
        expect(m.step(T0 - 500)).toBe(250)
        expect(m.step(T0 - 1)).toBe(250)
        close(m.step(T0), 250)
        close(m.step(T0 + 100), decel(250, 700, 100).x)
    })

    it('a release is not affected by the clock being large or negative', () => {
        const m = at(250)
        m.release(700, -5000)
        close(m.step(-4900), decel(250, 700, 100).x)
        const far = at(250)
        far.release(700, 1e9)
        close(far.step(1e9 + 100), decel(250, 700, 100).x, 6)
    })

    it('a new release replaces the motion from where it is now', () => {
        const m = at(100)
        m.release(900, T0)
        const mid = m.step(T0 + 120)
        m.release(-400, T0 + 120)
        close(m.step(T0 + 120), mid)
        close(m.step(T0 + 220), decel(mid, -400, 100).x)
    })

    it('release from the bound inward decelerates inward, with no bounce', () => {
        const m = at(1000)
        m.release(-800, T0)
        close(m.step(T0 + 100), decel(1000, -800, 100).x)
        expect(m.step(T0 + 100)).toBeLessThan(1000)
    })
})

/** `project` written out (§6.3): the rest offset of a release at v, −v / (1000 ln r). */
const project = (v: number, rate = 0.998): number =>
    -v / (1000 * Math.log(rate))

// ---------------------------------------------------------------------------
// 4. Crossing (§7.1 "Release": a deceleration that reaches a bound continues as a bounce)
// ---------------------------------------------------------------------------
describe('crossing: momentum reaching a bound continues as a bounce from the exact time', () => {
    const T0 = 500
    const cases: [string, number, number, number, 'max' | 'min'][] = [
        ['upper bound', 900, 1500, 1000, 'max'],
        ['lower bound', 100, -1500, 0, 'min'],
        ['a long run', 20, 6000, 1000, 'max'],
        ['close to the bound', 995, 400, 1000, 'max'],
    ]

    for (const [name, x0, v0, bound, side] of cases) {
        const tc = crossingTime(x0, v0, bound, side)!
        const start: Start = { x: x0, v: v0, t0: T0 }
        const vc = decel(x0, v0, tc).v

        it(`${name}: the crossing is at ${tc.toFixed(2)} ms with ${vc.toFixed(1)} px/s there (closed form)`, () => {
            expect(tc).not.toBeNull()
            expect(tc).toBeGreaterThanOrEqual(0)
            close(decel(x0, v0, tc).x, bound, 6)
            // step to the crossing and a moment past it: the offset is continuous there
            const m = at(x0)
            m.release(v0, T0)
            const before = m.step(T0 + tc - 0.001)
            const after = m.step(T0 + tc + 0.001)
            expect(Math.abs(after - before)).toBeLessThan(
                Math.abs(v0 / 1000) * 0.0021 + 1e-6
            )
            close(m.step(T0 + tc), bound, 6)
        })

        it(`${name}: stepping at 30, 60 and 120 Hz and at random intervals reads the oracle, bounce and rest included`, () => {
            for (const hz of [30, 60, 120]) {
                const m = at(x0)
                m.release(v0, T0)
                expectMotion(
                    m,
                    start,
                    BOUNDS,
                    every(T0, T0 + tc + 5000, 1000 / hz),
                    {},
                    `${hz} Hz`
                )
            }
            const rng = seeded(61)
            const m = at(x0)
            m.release(v0, T0)
            const times: number[] = []
            let t = T0
            while (t < T0 + tc + 5000) {
                t += rng() * 90
                times.push(t)
            }
            expectMotion(m, start, BOUNDS, times, {}, 'random')
        })

        it(`${name}: one big step across the crossing equals the oracle (the crossing is at its exact time, not at the step)`, () => {
            const m = at(x0)
            m.release(v0, T0)
            // stepping once, well into the bounce, from before it began
            const t = T0 + tc + 120
            const reading = motion(start, BOUNDS, t)
            expect(reading.phase).toBe('bounce')
            close(m.step(t), reading.offset, 9)
        })

        it(`${name}: the bounce never exceeds its analytic peak ${(Math.abs(vc) / (1000 * omega(400) * Math.E)).toFixed(2)} px, reached at 1/ω after the crossing`, () => {
            const peak = Math.abs(vc) / (1000 * omega(400) * Math.E)
            const m = at(x0)
            m.release(v0, T0)
            let farthest = 0
            for (const t of every(T0, T0 + tc + 2500, 1)) {
                // the excursion past the bound, outward positive (inside the bounds before the crossing)
                const out = (m.step(t) - bound) * Math.sign(v0)
                farthest = Math.max(farthest, out)
                expect(out).toBeLessThanOrEqual(peak + 1e-6)
            }
            close(farthest, peak, 2)
        })

        it(`${name}: it rests exactly at the bound under the rule (|y| ≤ 0.5 and speed ≤ 1 px/s)`, () => {
            const m = at(x0)
            m.release(v0, T0)
            // while the bounce is clearly active it has not rested
            m.step(T0 + tc + 100)
            expect(m.settled).toBe(false)
            expect(m.step(T0 + tc + 100)).not.toBe(bound)
            // long after the rule holds
            expect(m.step(T0 + tc + 8000)).toBe(bound)
            expect(m.settled).toBe(true)
            expect(m.step(T0 + tc + 20000)).toBe(bound)
        })
    }

    it('a motion that rests short of the bound never bounces', () => {
        const m = at(0)
        m.release(100, T0) // travels about 50 px
        const rest = project(100) - 0
        expect(rest).toBeLessThan(1000)
        close(m.step(T0 + 20000), restOffset(0, 100))
        expect(m.settled).toBe(true)
    })

    it('a motion that would rest within half a pixel past the bound... rests inside, short of it, at speed 1', () => {
        // the rest offset is where the speed is 1 px/s, a hair before the asymptote: a bound
        // between the rest offset and the asymptote is not crossed
        const v0 = 100
        const x0 = 0
        const rest = restOffset(x0, v0)
        const bound = (rest + project(v0)) / 2
        expect(bound).toBeGreaterThan(rest)
        const m = new ScrollModel({ min: -1000, max: bound, size: SIZE })
        m.set(x0)
        m.release(v0, T0)
        close(m.step(T0 + 30000), rest)
        expect(m.settled).toBe(true)
    })

    it('a release at the bound, outward, bounces at once from the bound with the release velocity', () => {
        const m = at(1000)
        m.release(900, T0)
        for (const dt of [0, 20, 60, 63.66, 120, 300]) {
            const b = bounce(0, 900, dt)
            close(m.step(T0 + dt), 1000 + b.y, 9)
        }
        const lower = make()
        lower.release(-900, T0)
        close(
            lower.step(T0 + 63.662),
            0 - (900 / 1000 / omega(400)) * Math.exp(-1),
            6
        )
    })

    it('hand number: at 1000 px/s outward the bounce peaks 400/(2π e) × 1 px/ms = 23.42 px, at 63.66 ms', () => {
        const m = at(1000)
        m.release(1000, T0)
        close(
            m.step(T0 + 400 / (2 * Math.PI)),
            1000 + 400 / (2 * Math.PI) / Math.E,
            9
        )
        expect(m.step(T0 + 400 / (2 * Math.PI)) - 1000).toBeCloseTo(23.42, 2)
    })
})

// ---------------------------------------------------------------------------
// 5. Bounce (§7.1 "Bounce")
// ---------------------------------------------------------------------------
describe('bounce: y(t) = (y0 + (v0 + ω y0) t) e^(−ωt), ω = 2π / (1000 · bounceDuration)', () => {
    const T0 = 2000
    /** A model dragged `over` px past `bound` through the band, then released. */
    function pulled(
        over: number,
        side: 'max' | 'min',
        v: number,
        extra: Partial<Options> = {}
    ) {
        const m = make(extra)
        const bound = side === 'max' ? 1000 : 0
        if (side === 'max') m.set(1000)
        m.drag(side === 'max' ? over : -over, { overscroll: true })
        const y0 = m.offset - bound
        m.release(v, T0)
        return { m, y0, bound }
    }

    it('release from past a bound bounces at once, at rest, inward and outward, at both bounds', () => {
        for (const [side, v] of [
            ['max', 0],
            ['max', -400],
            ['max', 800],
            ['min', 0],
            ['min', 400],
            ['min', -800],
        ] as const) {
            const { m, y0, bound } = pulled(300, side, v)
            expect(Math.abs(y0)).toBeGreaterThan(1)
            const start: Start = { x: bound + y0, v, t0: T0 }
            expect(m.settled).toBe(false)
            expectMotion(
                m,
                start,
                BOUNDS,
                every(T0, T0 + 4000, 1000 / 60),
                {},
                `${side} v=${v}`
            )
        }
    })

    it('release from past a bound at once: the first step at the release reads the pulled offset', () => {
        const { m, y0, bound } = pulled(200, 'max', 0)
        close(m.step(T0), bound + y0)
    })

    it('a strong inward velocity dips back inside the bound and returns, as the formula says', () => {
        const { m, y0, bound } = pulled(100, 'max', -3000)
        const lowest = Math.min(
            ...every(0, 400, 1).map((dt) => bounce(y0, -3000, dt).y)
        )
        expect(lowest).toBeLessThan(0) // the formula goes inside the bound
        let seen = Number.POSITIVE_INFINITY
        for (const dt of every(0, 400, 1))
            seen = Math.min(seen, m.step(T0 + dt))
        close(seen, bound + lowest, 6)
        expect(m.step(T0 + 9000)).toBe(bound)
    })

    it('hand number, units: from rest at the bound with 1000 px/s, y(63.66 ms) = 23.42 px (v in px/s, t in ms)', () => {
        // y = (v/1000) t e^(−ω t) with ω = 2π/400 per ms is 63.66·e^(−1)
        const { y } = bounce(0, 1000, 400 / (2 * Math.PI))
        expect(y).toBeCloseTo(23.4199, 3)
    })

    it('the bounceDuration option (seconds) sets the response: 0.2, 0.4 (default) and 0.8 s', () => {
        const traces = new Map<number, number[]>()
        for (const bounceMs of [200, 400, 800]) {
            const { m, y0, bound } = pulled(250, 'max', 0, {
                bounceDuration: bounceMs / 1000,
            })
            const start: Start = { x: bound + y0, v: 0, t0: T0 }
            const times = every(T0, T0 + 3000, 25)
            expectMotion(
                m,
                start,
                BOUNDS,
                times,
                { bounceMs },
                `bounceMs ${bounceMs}`
            )
            traces.set(
                bounceMs,
                times.map((t) => motion(start, BOUNDS, t, { bounceMs }).offset)
            )
        }
        // a shorter response is nearer the bound at 200 ms than a longer one
        const index = 8
        expect(traces.get(200)![index]! - 1000).toBeLessThan(
            traces.get(400)![index]! - 1000
        )
        expect(traces.get(400)![index]! - 1000).toBeLessThan(
            traces.get(800)![index]! - 1000
        )
        // the default is 400
        const dflt = pulled(250, 'max', 0)
        const explicit = pulled(250, 'max', 0, { bounceDuration: 0.4 })
        for (const dt of [10, 90, 300, 900])
            close(dflt.m.step(T0 + dt), explicit.m.step(T0 + dt), 12)
    })

    it('the rate option sets the coast: 0.99 stops sooner than the default 0.998, and a bounce is unaffected', () => {
        const fast = at(100, { rate: 0.99 })
        fast.release(800, T0)
        const normal = at(100)
        normal.release(800, T0)
        close(fast.step(T0 + 200), decel(100, 800, 200, 0.99).x)
        close(normal.step(T0 + 200), decel(100, 800, 200, 0.998).x)
        expect(fast.step(T0 + 30000)).toBeLessThan(normal.step(T0 + 30000))
        const a = pulled(200, 'max', 0, { rate: 0.99 })
        const b = pulled(200, 'max', 0)
        for (const dt of [10, 100, 400])
            close(a.m.step(T0 + dt), b.m.step(T0 + dt), 12)
    })

    it('crossing a bound with the fast rate uses that rate for the closed-form velocity at the crossing', () => {
        const x0 = 900
        const v0 = 1500
        const start: Start = { x: x0, v: v0, t0: T0 }
        const m = at(x0, { rate: 0.99, bounceDuration: 0.3 })
        m.release(v0, T0)
        expectMotion(m, start, BOUNDS, every(T0, T0 + 3000, 1000 / 60), {
            rate: 0.99,
            bounceMs: 300,
        })
    })

    it('rests exactly at the bound once |y| ≤ 0.5 and the speed is at most 1 px/s: not before, always after', () => {
        const { m, y0, bound } = pulled(300, 'max', 0)
        const grid = every(0, 6000, 5)
        let firstRest: number | null = null
        for (const dt of grid) {
            const b = bounce(y0, 0, dt)
            const got = m.step(T0 + dt)
            if (clearlyActive(b.y, b.speed)) {
                expect(got).not.toBe(bound)
                expect(m.settled).toBe(false)
            } else if (firstRest === null && bounceRests(b.y, b.speed))
                firstRest = dt
            if (firstRest !== null && dt > firstRest + 50) {
                expect(got).toBe(bound)
                expect(m.settled).toBe(true)
            }
        }
        expect(firstRest).not.toBeNull()
    })

    it('the 0.5 px distance binds near the peak, where the speed is 0: a 1 px peak has not rested there, a 0.4 px peak has', () => {
        // release at the bound outward: y = (v/1000) t e^(−ωt), peak v / (1000 ω e) at t = 1/ω, speed 0 there
        const peakAt = 1 / omega(400)
        const v = (peak: number) => peak * 1000 * omega(400) * Math.E
        const wide = at(1000)
        wide.release(v(1), T0)
        close(wide.step(T0 + peakAt), 1001, 6)
        expect(wide.settled).toBe(false)
        expect(wide.step(T0 + peakAt)).not.toBe(1000)
        const narrow = at(1000)
        narrow.release(v(0.4), T0)
        narrow.step(T0 + peakAt / 2)
        expect(narrow.settled).toBe(false) // still 6 px/s at a quarter of the way
        expect(narrow.step(T0 + peakAt)).toBe(1000) // y = 0.4 ≤ 0.5 and the speed is 0: at rest
        expect(narrow.settled).toBe(true)
    })

    it('a bounce whose offset is within 0.5 px but still moving faster than 1 px/s has not rested', () => {
        // outward release at the bound: at t = 1/ω the offset is large; late on |y| < 0.5 while the
        // speed is above 1 px/s only for a strong release, so use a fast release
        const m = at(1000)
        m.release(60000, T0)
        let sawFast = false
        for (const dt of every(0, 6000, 2)) {
            const b = bounce(0, 60000, dt)
            m.step(T0 + dt)
            if (Math.abs(b.y) < 0.4 && b.speed > 1.2) {
                sawFast = true
                expect(m.settled, `dt=${dt}`).toBe(false)
            }
        }
        expect(sawFast).toBe(true)
    })
})

// ---------------------------------------------------------------------------
// 6. Interruption (§7.1 "Interruption")
// ---------------------------------------------------------------------------
describe('interruption: stop, drag after stop, set, setBounds', () => {
    const T0 = 3000

    it('stop() freezes the offset at the last value step returned', () => {
        const m = at(100)
        m.release(900, T0)
        const last = m.step(T0 + 130)
        m.stop()
        expect(m.offset).toBe(last)
        expect(m.step(T0 + 500)).toBe(last)
        expect(m.step(T0 + 50000)).toBe(last)
    })

    it('stop() needs no time: with no step since the release it freezes at the release offset', () => {
        const m = at(100)
        m.release(900, T0)
        m.stop()
        expect(m.offset).toBe(100)
        expect(m.step(T0 + 300)).toBe(100)
    })

    it('stop() while at rest or dragging changes nothing', () => {
        const m = at(321)
        m.stop()
        expect(m.offset).toBe(321)
        m.drag(10)
        m.stop()
        expect(m.offset).toBe(331)
    })

    it('stop() leaves the model with nothing to step', () => {
        const m = at(100)
        m.release(900, T0)
        m.step(T0 + 50)
        m.stop()
        expect(m.settled).toBe(true)
    })

    it('drag() implies stop(): it continues from the last stepped value, inside the bounds', () => {
        const m = at(100)
        m.release(900, T0)
        const last = m.step(T0 + 90)
        expect(m.drag(15)).toBe(0)
        close(m.offset, last + 15)
        expect(m.settled).toBe(true)
        expect(m.step(T0 + 900)).toBe(m.offset)
    })

    it('a drag after stop() during a bounce continues through the rubber band inverse: no jump, any direction', () => {
        for (const [d, flag] of [
            [0, false],
            [25, true],
            [-25, false],
            [-25, true],
            [400, true],
        ] as const) {
            const m = at(1000)
            m.drag(260, { overscroll: true })
            m.release(0, T0)
            const frozen = m.step(T0 + 80)
            expect(frozen).toBeGreaterThan(1000)
            m.stop()
            const rest = m.drag(d, flag ? { overscroll: true } : {})
            const raw = rawOfOffset(frozen, 0, 1000, SIZE)
            const expected = dragRaw(raw, d, 0, 1000, flag)
            close(m.offset, offsetOfRaw(expected.raw, 0, 1000, SIZE), 9)
            expect(rest).toBeCloseTo(expected.rest, 9)
            if (d === 0) expect(m.offset).toBe(frozen)
        }
    })

    it('the inverse is exact: a zero-sum there-and-back after stop() returns to the frozen offset', () => {
        const m = at(0)
        m.drag(-150, { overscroll: true })
        m.release(-300, T0)
        const frozen = m.step(T0 + 60)
        m.stop()
        m.drag(-70, { overscroll: true })
        m.drag(70, { overscroll: true })
        close(m.offset, frozen, 9)
    })

    it('set() stops and restores', () => {
        const m = at(100)
        m.release(900, T0)
        m.step(T0 + 50)
        m.set(640)
        expect(m.offset).toBe(640)
        expect(m.settled).toBe(true)
        expect(m.step(T0 + 4000)).toBe(640)
        // and from a bounce
        const b = at(1000)
        b.drag(200, { overscroll: true })
        b.release(0, T0)
        b.step(T0 + 30)
        b.set(10)
        expect(b.step(T0 + 4000)).toBe(10)
        expect(b.settled).toBe(true)
        // and while dragging
        const d = at(100)
        d.drag(50)
        d.set(700)
        expect(d.offset).toBe(700)
        d.drag(5)
        expect(d.offset).toBe(705)
    })

    it('setBounds during a deceleration re-bases it at now against the new bounds (the closed form composes)', () => {
        const m = at(900)
        m.release(1500, T0)
        const t1 = T0 + 12
        m.setBounds(0, 4000, t1)
        // the bound that would have bounced it is gone: it coasts as an unbounded release would
        const expected = (t: number) => decel(900, 1500, t - T0).x
        for (const dt of [12, 30, 100, 400, 1000])
            close(m.step(T0 + dt), expected(T0 + dt), 8)
        expect(m.settled).toBe(false)
        // re-based at t1: the motion from (x(t1), v(t1)) against the new bounds is the oracle's
        const at1 = decel(900, 1500, 12)
        const start: Start = { x: at1.x, v: at1.v, t0: t1 }
        const m2 = at(900)
        m2.release(1500, T0)
        m2.setBounds(0, 1005, t1)
        expectMotion(
            m2,
            start,
            { min: 0, max: 1005 },
            every(t1, t1 + 4000, 1000 / 60),
            {},
            'rebased'
        )
    })

    it('setBounds at rest inside the new bounds changes nothing; past a new bound it starts a bounce at now, from rest', () => {
        const m = at(500)
        m.setBounds(0, 800, 10)
        expect(m.offset).toBe(500)
        expect(m.settled).toBe(true)
        // the content shrank: the offset is 100 past the new top
        m.setBounds(0, 400, T0)
        expect(m.settled).toBe(false)
        expectMotion(
            m,
            { x: 500, v: 0, t0: T0 },
            { min: 0, max: 400 },
            every(T0, T0 + 4000, 1000 / 60),
            {},
            'at rest'
        )
        // and past the lower bound
        const low = at(50)
        low.setBounds(120, 900, T0)
        expectMotion(
            low,
            { x: 50, v: 0, t0: T0 },
            { min: 120, max: 900 },
            every(T0, T0 + 4000, 1000 / 60),
            {},
            'low'
        )
    })

    it('setBounds while decelerating past a new bound starts a bounce at now with the current velocity', () => {
        const m = at(300)
        m.release(1200, T0)
        const t1 = T0 + 40
        const now = decel(300, 1200, 40)
        const newMax = now.x - 3 // the offset is 3 px past the new bound at t1
        m.setBounds(0, newMax, t1)
        expectMotion(
            m,
            { x: now.x, v: now.v, t0: t1 },
            { min: 0, max: newMax },
            every(t1, t1 + 4000, 1000 / 60),
            {},
            'moving'
        )
    })

    it('setBounds on a frozen offset past a new bound bounces from rest', () => {
        const m = at(100)
        m.release(900, T0)
        const frozen = m.step(T0 + 100)
        m.stop()
        m.setBounds(0, frozen - 20, T0 + 200)
        expectMotion(
            m,
            { x: frozen, v: 0, t0: T0 + 200 },
            { min: 0, max: frozen - 20 },
            every(T0 + 200, T0 + 4000, 1000 / 60),
            {},
            'frozen'
        )
    })

    it('setBounds while dragging recomputes the offset from raw and the new bounds', () => {
        const m = at(1000)
        m.drag(100, { overscroll: true }) // raw 1100
        close(m.offset, offsetOfRaw(1100, 0, 1000, SIZE))
        m.setBounds(0, 1200, 0) // raw is now inside
        close(m.offset, 1100)
        m.setBounds(0, 1050, 0) // 50 past
        close(m.offset, offsetOfRaw(1100, 0, 1050, SIZE))
        // the raw position was kept: back to the old bounds, the old offset
        m.setBounds(0, 1000, 0)
        close(m.offset, offsetOfRaw(1100, 0, 1000, SIZE))
        expect(m.settled).toBe(true)
        // below the new minimum too
        m.setBounds(1300, 2000, 0)
        close(m.offset, offsetOfRaw(1100, 1300, 2000, SIZE))
    })

    it('setBounds rejects a bad pair and keeps the old bounds', () => {
        const m = at(500)
        expect(() => m.setBounds(10, 5, 0)).toThrow(RangeError)
        m.drag(10_000)
        expect(m.offset).toBe(1000)
    })

    it('setBounds with the same bounds while decelerating does not disturb the motion', () => {
        const m = at(100)
        m.release(900, T0)
        m.setBounds(0, 1000, T0 + 50)
        close(m.step(T0 + 300), decel(100, 900, 300).x, 8)
    })
})

describe('probes of what the specification leaves open (reported as SPEC-GAP, asserted as the natural reading)', () => {
    const T0 = 4000
    it('set() past a bound restores it as given; a drag continues through the band inverse with no jump', () => {
        const m = at(1000)
        m.set(1200)
        expect(m.offset).toBe(1200)
        m.drag(0, { overscroll: true })
        close(m.offset, 1200)
        m.drag(10, { overscroll: true })
        close(
            m.offset,
            offsetOfRaw(rawOfOffset(1200, 0, 1000, SIZE) + 10, 0, 1000, SIZE)
        )
    })

    it('an offset left at or beyond the band edge (a violent bounce, then stop) still drags: finite, no NaN', () => {
        const m = at(1000)
        m.release(60000, T0) // peaks about 1400 px past the bound, farther than the band can show
        let farthest = 1000
        for (const dt of every(0, 120, 1))
            farthest = Math.max(farthest, m.step(T0 + dt))
        expect(farthest).toBeGreaterThan(1000 + SIZE)
        m.stop()
        for (const d of [0, 5, -5]) {
            m.drag(d, { overscroll: true })
            expect(Number.isFinite(m.offset)).toBe(true)
        }
    })

    it('after a release that rested, step and stop change nothing', () => {
        const m = at(100)
        m.release(300, T0)
        const rest = m.step(T0 + 20000)
        m.stop()
        expect(m.offset).toBe(rest)
        expect(m.step(T0 + 30000)).toBe(rest)
    })
})

// ---------------------------------------------------------------------------
// 7. settled (§7.1)
// ---------------------------------------------------------------------------
describe('settled: true at rest and while dragging, false while decelerating or bouncing', () => {
    const T0 = 10
    it('walks through every phase', () => {
        const m = at(100)
        expect(m.settled).toBe(true) // at rest
        m.drag(20)
        expect(m.settled).toBe(true) // dragging
        m.drag(5000, { overscroll: true })
        expect(m.settled).toBe(true) // dragging past the bound
        m.release(0, T0) // past a bound: bounces
        expect(m.settled).toBe(false)
        m.step(T0 + 100)
        expect(m.settled).toBe(false)
        m.step(T0 + 20000)
        expect(m.settled).toBe(true) // rested at the bound
        m.set(300)
        m.release(800, T0 + 30000) // decelerating
        expect(m.settled).toBe(false)
        m.step(T0 + 30000 + 40)
        expect(m.settled).toBe(false)
        m.step(T0 + 30000 + 60000)
        expect(m.settled).toBe(true)
        m.release(0.3, 0)
        expect(m.settled).toBe(true)
    })

    it('dragging a decelerating model settles it at once', () => {
        const m = at(100)
        m.release(800, T0)
        m.step(T0 + 100)
        m.drag(1)
        expect(m.settled).toBe(true)
    })
})

// ---------------------------------------------------------------------------
// 8. G-7.2 handoff as pure functions
// ---------------------------------------------------------------------------
describe('handoff (G-7.2): a sheet and a list under one finger', () => {
    /**
     * The test-local allocator, in the documented order. The sheet's offset is its
     * position from its top (0, expanded) to its bottom (300); the list's is its
     * scroll offset (0, top, to 1000). A finger moving up (d < 0) moves the sheet
     * toward its top and then scrolls the list further (list offset += −d); a
     * finger moving down scrolls the list back to 0 and then pulls the sheet
     * down. The last consumer in the order overscrolls.
     */
    interface Consumer {
        readonly name: 'sheet' | 'list'
        readonly model: ScrollModel
        /** offset change per unit of finger travel */
        readonly sign: 1 | -1
        readonly min: number
        readonly max: number
        readonly size: number
        raw: number
    }

    function build(
        sheetAt: number,
        listAt: number,
        sizes = { sheet: 600, list: 500 }
    ) {
        const sheet = new ScrollModel({ min: 0, max: 300, size: sizes.sheet })
        sheet.set(sheetAt)
        const list = new ScrollModel({ min: 0, max: 1000, size: sizes.list })
        list.set(listAt)
        const consumers = {
            sheet: {
                name: 'sheet',
                model: sheet,
                sign: 1,
                min: 0,
                max: 300,
                size: sizes.sheet,
                raw: sheetAt,
            } as Consumer,
            list: {
                name: 'list',
                model: list,
                sign: -1,
                min: 0,
                max: 1000,
                size: sizes.list,
                raw: listAt,
            } as Consumer,
        }
        return consumers
    }

    interface Step {
        readonly dropped: number
        readonly consumed: Record<'sheet' | 'list', number>
    }

    /** Offers `d` (finger px) to the consumers in order; returns what was dropped and consumed per model. */
    function allocate(
        c: ReturnType<typeof build>,
        d: number,
        rubber: boolean,
        state: { lastTook: Consumer | null }
    ): Step {
        const order = d < 0 ? [c.sheet, c.list] : [c.list, c.sheet]
        let left = d
        const consumed = { sheet: 0, list: 0 }
        order.forEach((consumer, index) => {
            const last = index === order.length - 1
            if (last && rubber) {
                const rest = consumer.model.drag(consumer.sign * left, {
                    overscroll: true,
                })
                expect(rest).toBe(0)
                consumed[consumer.name] = left
                left = 0
            } else {
                const rest = consumer.model.drag(consumer.sign * left)
                const took = left - consumer.sign * rest
                consumed[consumer.name] = took
                left = consumer.sign * rest
            }
            if (consumed[consumer.name] !== 0) state.lastTook = consumer
        })
        return { dropped: left, consumed }
    }

    /** The same allocation on raw positions, from the oracle's drag rule. */
    function oracleAllocate(
        c: ReturnType<typeof build>,
        d: number,
        rubber: boolean
    ): Step {
        const order = d < 0 ? [c.sheet, c.list] : [c.list, c.sheet]
        let left = d
        const consumed = { sheet: 0, list: 0 }
        order.forEach((consumer, index) => {
            const last = index === order.length - 1
            const over = last && rubber
            const result = dragRaw(
                consumer.raw,
                consumer.sign * left,
                consumer.min,
                consumer.max,
                over
            )
            consumer.raw = result.raw
            const rest = consumer.sign * result.rest
            consumed[consumer.name] = left - rest
            left = rest
        })
        return { dropped: left, consumed }
    }

    const offsetOf = (c: Consumer) => offsetOfRaw(c.raw, c.min, c.max, c.size)

    it('finger up moves the sheet to its top first, then the list; finger down the list to 0, then the sheet', () => {
        const c = build(300, 0)
        const state = { lastTook: null as Consumer | null }
        allocate(c, -100, true, state)
        expect(c.sheet.model.offset).toBe(200)
        expect(c.list.model.offset).toBe(0)
        allocate(c, -250, true, state) // 200 to the sheet's top, 50 to the list
        expect(c.sheet.model.offset).toBe(0)
        expect(c.list.model.offset).toBe(50)
        expect(state.lastTook).toBe(c.list)
        allocate(c, 80, true, state) // 50 back to the list's 0, 30 to the sheet
        expect(c.list.model.offset).toBe(0)
        expect(c.sheet.model.offset).toBe(30)
        expect(state.lastTook).toBe(c.sheet)
    })

    it('the last consumer overscrolls: finger up past the list end, finger down past the sheet bottom', () => {
        const c = build(0, 1000)
        const state = { lastTook: null as Consumer | null }
        allocate(c, -100, true, state) // sheet at top, list at its end: the list overscrolls
        close(
            c.list.model.offset,
            1000 + (0.55 * ((500 / 0.55) * 100)) / (500 / 0.55 + 100)
        )
        expect(c.sheet.model.offset).toBe(0)
        const d = build(300, 0)
        allocate(d, 120, true, state) // list at 0, sheet at its bottom: the sheet overscrolls
        close(
            d.sheet.model.offset,
            300 + (0.55 * ((600 / 0.55) * 120)) / (600 / 0.55 + 120)
        )
        expect(d.list.model.offset).toBe(0)
    })

    it('a delta no consumer takes is dropped: nothing moves, nothing chains to the page', () => {
        const c = build(0, 1000)
        const state = { lastTook: null as Consumer | null }
        const step = allocate(c, -75, false, state) // without the rubber band at the end
        expect(step.dropped).toBe(-75)
        expect(step.consumed).toEqual({ sheet: 0, list: 0 })
        expect(c.sheet.model.offset).toBe(0)
        expect(c.list.model.offset).toBe(1000)
        expect(state.lastTook).toBeNull()
        // and the dropped part does not come back: reversing moves from the unchanged state
        allocate(c, 40, false, state)
        expect(c.list.model.offset).toBe(960)
        expect(c.sheet.model.offset).toBe(0)
    })

    it('a partly taken delta drops only the rest', () => {
        const c = build(20, 990)
        const state = { lastTook: null as Consumer | null }
        const step = allocate(c, -100, false, state) // 20 to the sheet, 10 to the list, 70 dropped
        expect(step.dropped).toBeCloseTo(-70, 12)
        expect(step.consumed.sheet).toBeCloseTo(-20, 12)
        expect(step.consumed.list).toBeCloseTo(-10, 12)
        expect(c.sheet.model.offset).toBe(0)
        expect(c.list.model.offset).toBe(1000)
    })

    it('seeded random finger scripts: properties 1, 2 and 3 (the oracle raw positions are the models offsets at every event)', () => {
        for (let seed = 1; seed <= propertyRuns(); seed++) {
            const rng = seeded(seed)
            const c = build(rng() * 300, rng() * 1000, {
                sheet: 200 + rng() * 600,
                list: 200 + rng() * 600,
            })
            const state = { lastTook: null as Consumer | null }
            const rubber = rng() < 0.8
            let travel = 0
            let consumedTotal = 0
            const events = 20 + Math.floor(rng() * 40)
            let direction = rng() < 0.5 ? 1 : -1
            let previous = {
                sheet: c.sheet.model.offset,
                list: c.list.model.offset,
            }
            for (let i = 0; i < events; i++) {
                if (rng() < 0.15) direction = -direction // a reversal: a new phase
                const d = direction * rng() * 90
                travel += d
                const step = allocate(c, d, rubber, state)
                const expected = oracleAllocate(c, d, rubber)
                const tag = `seed ${seed} event ${i}`
                // the models agree with the oracle on what was taken and dropped
                expect(step.dropped, tag).toBeCloseTo(expected.dropped, 9)
                expect(step.consumed.sheet, tag).toBeCloseTo(
                    expected.consumed.sheet,
                    9
                )
                expect(step.consumed.list, tag).toBeCloseTo(
                    expected.consumed.list,
                    9
                )
                // property 1: consumed (overscroll included) plus dropped is the finger's travel
                expect(
                    step.consumed.sheet + step.consumed.list + step.dropped,
                    tag
                ).toBeCloseTo(d, 9)
                consumedTotal += step.consumed.sheet + step.consumed.list
                if (rubber) expect(step.dropped, tag).toBe(0)
                close(c.sheet.model.offset, offsetOf(c.sheet), 9)
                close(c.list.model.offset, offsetOf(c.list), 9)
                // property 2: within a phase (same direction) each offset is monotone
                if (i > 0 && Math.sign(d) === direction) {
                    expect(
                        Math.sign(c.sheet.model.offset - previous.sheet) *
                            c.sheet.sign *
                            direction,
                        tag
                    ).toBeGreaterThanOrEqual(0)
                    expect(
                        Math.sign(c.list.model.offset - previous.list) *
                            c.list.sign *
                            direction,
                        tag
                    ).toBeGreaterThanOrEqual(0)
                }
                previous = {
                    sheet: c.sheet.model.offset,
                    list: c.list.model.offset,
                }
            }
            // with the band nothing is dropped: the models consumed the whole travel
            if (rubber) expect(consumedTotal).toBeCloseTo(travel, 6)
        }
    })

    /**
     * Property 3 at the allocator: a reversal returns to the state it left. It holds
     * when the consumer that serves the reversal first has nothing of its own to give
     * back beyond what the forward move gave it: the list starts at 0 for an upward
     * move (a reversal downward serves the list first), the sheet at its top for a
     * downward one (a reversal upward serves the sheet first). Otherwise the reversal
     * takes the first-served consumer's earlier travel too: that is the allocation
     * rule, not a failure to return.
     */
    it('property 3: a reversal returns to the state it left, including a pass through the rubber band', () => {
        const rng = seeded(77)
        for (let n = 0; n < propertyRuns(); n++) {
            const upward = rng() < 0.5
            const c = upward ? build(rng() * 300, 0) : build(0, rng() * 1000)
            const state = { lastTook: null as Consumer | null }
            const start = {
                sheet: c.sheet.model.offset,
                list: c.list.model.offset,
            }
            const sign = upward ? -1 : 1
            const deltas = Array.from({ length: 10 }, () => sign * rng() * 220)
            for (const d of deltas) allocate(c, d, true, state)
            for (const d of [...deltas].reverse()) allocate(c, -d, true, state)
            close(c.sheet.model.offset, start.sheet, 8)
            close(c.list.model.offset, start.list, 8)
        }
    })

    it('property 3, inside the bounds and without the band: the plain reversal', () => {
        const c = build(150, 0)
        const state = { lastTook: null as Consumer | null }
        const deltas = [-30, -40, -60, -25, -10, -55]
        for (const d of deltas) allocate(c, d, false, state)
        expect(c.sheet.model.offset).toBe(0)
        expect(c.list.model.offset).toBe(70) // 150 to the sheet's top, then the other 70 of the 220 into the list
        for (const d of [...deltas].reverse()) allocate(c, -d, false, state)
        close(c.sheet.model.offset, 150)
        close(c.list.model.offset, 0)
    })

    it('the reversal does serve the first consumer all it has: a list already scrolled gives its own travel back first', () => {
        const c = build(150, 200)
        const state = { lastTook: null as Consumer | null }
        allocate(c, -100, false, state) // the sheet takes it
        expect(c.sheet.model.offset).toBe(50)
        allocate(c, 100, false, state) // finger down: the list first, down from 200
        expect(c.list.model.offset).toBe(100)
        expect(c.sheet.model.offset).toBe(50) // not back at 150
    })

    it('property 4: release goes to the consumer that took the last non-zero delta, with the Pan end velocity; the others stop', () => {
        const T0 = 9000
        const rng = seeded(88)
        for (let n = 0; n < propertyRuns(); n++) {
            const c = build(rng() * 300, rng() * 1000)
            const state = { lastTook: null as Consumer | null }
            for (let i = 0; i < 12; i++)
                allocate(c, (rng() - 0.5) * 120, true, state)
            // a final zero delta takes nothing: the last non-zero stays the receiver
            allocate(c, 0, true, state)
            const taker = state.lastTook
            if (!taker) continue
            const other = taker === c.sheet ? c.list : c.sheet
            const velocity = (rng() - 0.5) * 3000 // the Pan's end velocity, finger px/s
            const before = {
                taker: taker.model.offset,
                other: other.model.offset,
            }
            // release: the taker gets the finger velocity in its own sign; the other stops
            taker.model.release(taker.sign * velocity, T0)
            other.model.stop()
            const start: Start = {
                x: before.taker,
                v: taker.sign * velocity,
                t0: T0,
            }
            expectMotion(
                taker.model,
                start,
                { min: taker.min, max: taker.max },
                every(T0, T0 + 3000, 1000 / 60),
                {},
                `n=${n} ${taker.name}`
            )
            // deceleration of the content never moves its partner
            for (const t of every(T0, T0 + 3000, 100))
                expect(other.model.step(t)).toBe(before.other)
            expect(other.model.settled).toBe(true)
        }
    })

    it('property 4, the velocity is the Pan end velocity: the first frames of the taker move at exactly that speed', () => {
        const c = build(100, 300)
        const state = { lastTook: null as Consumer | null }
        allocate(c, -60, true, state)
        expect(state.lastTook).toBe(c.sheet) // the sheet took it all
        const v = -1250 // finger px/s, upward
        c.sheet.model.release(c.sheet.sign * v, 500)
        c.list.model.stop()
        const x0 = c.sheet.model.offset
        // 1 ms later the sheet has moved by v/1000 px (to first order): its own sign, no scale
        close(c.sheet.model.step(501), x0 + (c.sheet.sign * v) / 1000, 2)
        expect(c.list.model.step(501)).toBe(300)
    })
})
