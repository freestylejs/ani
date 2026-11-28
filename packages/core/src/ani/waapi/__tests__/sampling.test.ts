import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ExecutionPlan, Groupable } from '~/ani/core/interface/core_types'
import { type AnimationNode, ani } from '~/nodes'
import { physics } from '~/physics'
import { timing } from '~/timing'
import { compileToKeyframes } from '../compiler/keyframe_compiler'
import { SAMPLE_RATE } from '../sampling'

const planOf = (node: AnimationNode<Groupable>): ExecutionPlan<Groupable> => {
    const plan: ExecutionPlan<Groupable> = []
    node.construct(plan, 0)
    return plan
}

/** A C-3.1 spring launched from `-distance` (target 0): exact position and velocity. */
function springPath(
    distance: number,
    duration: number,
    bounce: number,
    velocity = 0
): { x(t: number): number; v(t: number): number } {
    const s = physics.spring({ duration, bounce })
    return {
        x: (t) => s.at(t, -distance, velocity),
        v: (t) => s.velocity(t, -distance, velocity),
    }
}

/**
 * The proposal's §6 method (revision 2): over `[0, horizon)` in intervals of
 * `step`, 1,000 probes per interval with both ends included, the largest
 * chord error, the largest keyframe-slope velocity error (against the
 * analytic velocity) and the peak speed.
 */
function chordErrors(
    path: { x(t: number): number; v(t: number): number },
    step: number,
    horizon = 1.2,
    probes = 1000
): { chord: number; velocity: number; peak: number; intervals: number } {
    let chord = 0
    let velocity = 0
    let peak = 0
    let intervals = 0
    for (let k = 0; k * step < horizon; k++) {
        intervals++
        const a = k * step
        const pa = path.x(a)
        const slope = (path.x(a + step) - pa) / step
        for (let i = 0; i <= probes; i++) {
            const t = a + (step * i) / probes
            chord = Math.max(chord, Math.abs(pa + slope * (t - a) - path.x(t)))
            const v = path.v(t)
            velocity = Math.max(velocity, Math.abs(slope - v))
            peak = Math.max(peak, Math.abs(v))
        }
    }
    return { chord, velocity, peak, intervals }
}

/** The canonical set of C-11.6 / proposal §6. */
const CANONICAL = [
    { d: 400, T: 0.5, b: 0, v: 0 },
    { d: 400, T: 0.5, b: 0.2, v: 2000 },
    { d: 120, T: 0.35, b: 0.3, v: 0 },
] as const

describe('C-7.1 / C-11.6: the native sampling step', () => {
    it('is 1/120 s', () => {
        expect(SAMPLE_RATE).toBe(1 / 120)
    })

    it('reproduces the proposal §6 canonical table: chord, velocity error (px/s and % of peak), keyframes per 1.2 s', () => {
        // [chord px, velocity error px/s, % of peak, keyframes] at 60 Hz, then at 120 Hz
        const expected = [
            [
                [1.776, 458, 24.8, 72],
                [0.494, 246, 13.3, 144],
            ],
            [
                [0.59, 158, 6.5, 72],
                [0.172, 87, 3.6, 144],
            ],
            [
                [1.08, 280, 28.3, 72],
                [0.302, 150, 15.2, 144],
            ],
        ] as const
        CANONICAL.forEach((c, i) => {
            const path = springPath(c.d, c.T, c.b, c.v)
            ;[1 / 60, 1 / 120].forEach((step, r) => {
                const [chord, error, percent, count] = expected[i]![r]!
                const got = chordErrors(path, step)
                expect(got.chord).toBeCloseTo(chord, 2)
                expect(Math.abs(got.velocity - error)).toBeLessThan(1)
                expect((100 * got.velocity) / got.peak).toBeCloseTo(percent, 1)
                expect(got.intervals).toBe(count)
            })
            // the acceptance level holds at 1/120 s for the canonical set
            expect(chordErrors(path, SAMPLE_RATE).chord).toBeLessThanOrEqual(
                0.5
            )
        })
        // and fixed 1/60 s misses it for the ordinary spring
        expect(
            chordErrors(springPath(400, 0.5, 0), 1 / 60).chord
        ).toBeGreaterThan(0.5)
    })

    it('states the scope of the bound: the scaling table D·(Δt/T)² at 60, 120 and 240 Hz', () => {
        const rows = [
            [400, 0.5, [1.78, 0.49, 0.13]],
            [800, 0.5, [3.55, 0.99, 0.26]],
            [400, 0.25, [5.73, 1.78, 0.49]],
            [400, 0.1, [18.4, 8.04, 2.63]],
        ] as const
        for (const [d, T, values] of rows) {
            const path = springPath(d, T, 0)
            ;[60, 120, 240].forEach((rate, r) => {
                const chord = chordErrors(path, 1 / rate).chord
                // the table's precision: two decimals, three significant figures for 18.4
                expect(Math.abs(chord - values[r]!)).toBeLessThan(
                    values[r]! >= 10 ? 0.05 : 0.005
                )
            })
        }
    })

    it('compiles each canonical from-rest spring on the 1/120 s grid; every keyframe, the last included, is exact until the settle and the target after it', () => {
        const tolerance = { position: 1e-3, speed: 1e-3 }
        for (const c of CANONICAL.filter((x) => x.v === 0)) {
            const node = ani({
                to: { translateX: c.d },
                duration: 3,
                timing: timing.spring(
                    { duration: c.T, bounce: c.b },
                    { tolerance }
                ),
            })
            const keyframes = compileToKeyframes(planOf(node), {
                translateX: 0,
            })
            const times = keyframes.map((k) => k.offset * 3)
            const values = keyframes.map((k) =>
                Number(/translateX\((.*)px\)/.exec(String(k.transform))![1])
            )
            const path = springPath(c.d, c.T, c.b)
            const settle = physics
                .spring({ duration: c.T, bounce: c.b })
                .settleTime(-c.d, 0, tolerance)
            let grid = 0
            for (let i = 1; i < times.length; i++) {
                const dt = times[i]! - times[i - 1]!
                expect(dt).toBeLessThanOrEqual(SAMPLE_RATE + 1e-9)
                if (Math.abs(dt - SAMPLE_RATE) < 1e-9) grid++
            }
            expect(grid).toBeGreaterThanOrEqual(
                Math.floor(settle / SAMPLE_RATE) - 1
            )
            let chord = 0
            for (let i = 0; i < times.length; i++) {
                const t = times[i]!
                if (t < settle - 1e-9) {
                    expect(
                        Math.abs(values[i]! - (c.d + path.x(t)))
                    ).toBeLessThanOrEqual(1e-9)
                } else {
                    expect(values[i]).toBe(c.d)
                }
                if (i === times.length - 1 || times[i + 1]! - t < 1e-9) continue
                const t1 = times[i + 1]!
                for (let p = 1; p < 200; p++) {
                    const u = t + ((t1 - t) * p) / 200
                    const drawn =
                        values[i]! +
                        ((values[i + 1]! - values[i]!) * (u - t)) / (t1 - t)
                    const exact = u < settle ? c.d + path.x(u) : c.d
                    chord = Math.max(chord, Math.abs(drawn - exact))
                }
            }
            expect(values.at(-1)).toBe(c.d)
            expect(chord).toBeLessThanOrEqual(0.5)
        }
    })
})

/** The compiler and its node/timing modules, loaded fresh with `SAMPLE_RATE` replaced. */
async function compilerAt(rate: number) {
    vi.resetModules()
    vi.doMock('../sampling', () => ({ SAMPLE_RATE: rate }))
    const [{ compileToKeyframes: compile }, nodes, timings] = await Promise.all(
        [
            import('../compiler/keyframe_compiler'),
            import('~/nodes'),
            import('~/timing'),
        ]
    )
    /** A stepped custom timing: it quantizes its progress to two steps of `dt`. */
    class SteppedTiming extends timings.TimingFunction {
        readonly seen: number[] = []
        step(time: number, context: import('~/timing').TimingFunctionContext) {
            this.seen.push(context.dt)
            const u = Math.min(1, time / context.duration)
            const q = Math.floor(u / (2 * context.dt)) * 2 * context.dt
            return {
                value:
                    context.from + (context.to - context.from) * Math.min(1, q),
                endOfAnimation: time >= context.duration,
            }
        }
    }
    const stepped = new SteppedTiming()
    const node = nodes.ani({ to: { opacity: 1 }, duration: 1, timing: stepped })
    const plan: ExecutionPlan<{ opacity: number }> = []
    node.construct(plan, 0)
    const keyframes = compile(plan, { opacity: 0 })
    return { seen: stepped.seen, keyframes }
}

describe('C-7.1: the dt handed to stepped timings (the A1b changeset note)', () => {
    afterEach(() => {
        vi.doUnmock('../sampling')
        vi.resetModules()
    })

    it('a dt-reading custom timing, compiled at 1/60 s and at 1/120 s, gives different keyframes at a common offset', async () => {
        const old = await compilerAt(1 / 60)
        const now = await compilerAt(1 / 120)
        expect(new Set(old.seen)).toEqual(new Set([1 / 60]))
        expect(new Set(now.seen)).toEqual(new Set([1 / 120]))
        const at = (
            keyframes: { offset: number; opacity?: unknown }[],
            offset: number
        ) => {
            const k = keyframes.find((x) => Math.abs(x.offset - offset) < 1e-9)
            expect(k, `a keyframe at offset ${offset}`).toBeDefined()
            return Number(k!.opacity)
        }
        // offset 0.05 is on both grids: quantized to 1/30 at 1/60 s, to 1/60 at 1/120 s
        expect(at(old.keyframes as never, 0.05)).toBeCloseTo(
            Math.floor(0.05 * 30) / 30,
            12
        )
        expect(at(now.keyframes as never, 0.05)).toBeCloseTo(
            Math.floor(0.05 * 60) / 60,
            12
        )
        expect(at(now.keyframes as never, 0.05)).not.toBeCloseTo(
            at(old.keyframes as never, 0.05),
            6
        )
        // and the production constant is the 1/120 s one
        expect(now.keyframes.length).toBeGreaterThan(old.keyframes.length)
    })
})
