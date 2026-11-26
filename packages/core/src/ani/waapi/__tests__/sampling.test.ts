import { describe, expect, it } from 'vitest'
import type { ExecutionPlan, Groupable } from '~/ani/core/interface/core_types'
import { type AnimationNode, ani } from '~/nodes'
import { physics } from '~/physics'
import { TimingFunction, type TimingFunctionContext, timing } from '~/timing'
import { compileToKeyframes } from '../compiler/keyframe_compiler'
import { SAMPLE_RATE } from '../sampling'

const planOf = (node: AnimationNode<Groupable>): ExecutionPlan<Groupable> => {
    const plan: ExecutionPlan<Groupable> = []
    node.construct(plan, 0)
    return plan
}

/** Displacement path of a C-3.1 spring from `-distance` (target 0). */
function springPath(
    distance: number,
    duration: number,
    bounce: number,
    velocity = 0
): (t: number) => number {
    const s = physics.spring({ duration, bounce })
    return (t) => s.at(t, -distance, velocity)
}

/**
 * Largest chord error and keyframe-slope velocity error of `pos` sampled every
 * `step` over `[0, horizon)`, with `probes` points per interval, ends included
 * (the method of the proposal's §6, revision 2).
 */
function chordErrors(
    pos: (t: number) => number,
    step: number,
    horizon = 1.2,
    probes = 1000
): { chord: number; velocity: number; peak: number } {
    const e = 1e-7
    const vel = (t: number) => (pos(t + e) - pos(t - e)) / (2 * e)
    let chord = 0
    let velocity = 0
    let peak = 0
    for (let k = 0; k * step < horizon; k++) {
        const a = k * step
        const b = a + step
        const pa = pos(a)
        const pb = pos(b)
        const slope = (pb - pa) / step
        for (let i = 0; i <= probes; i++) {
            const t = a + (step * i) / probes
            chord = Math.max(chord, Math.abs(pa + slope * (t - a) - pos(t)))
            const v =
                i === 0
                    ? (pos(a + e) - pa) / e
                    : i === probes
                      ? (pb - pos(b - e)) / e
                      : vel(t)
            velocity = Math.max(velocity, Math.abs(slope - v))
            peak = Math.max(peak, Math.abs(v))
        }
    }
    return { chord, velocity, peak }
}

const CANONICAL = [
    { name: '400 px · 0.5 s · bounce 0', d: 400, T: 0.5, b: 0, v: 0 },
    {
        name: '400 px · 0.5 s · bounce 0.2 · 2000 px/s',
        d: 400,
        T: 0.5,
        b: 0.2,
        v: 2000,
    },
    { name: '120 px · 0.35 s · bounce 0.3', d: 120, T: 0.35, b: 0.3, v: 0 },
] as const

describe('C-7.1 / C-11.6: the native sampling step', () => {
    it('is 1/120 s', () => {
        expect(SAMPLE_RATE).toBe(1 / 120)
    })

    it('reproduces the proposal §6 table (position binding, velocity reported)', () => {
        const table: [number, number, number, number, number][] = []
        for (const c of CANONICAL) {
            const pos = springPath(c.d, c.T, c.b, c.v)
            const at60 = chordErrors(pos, 1 / 60)
            const at120 = chordErrors(pos, 1 / 120)
            table.push([
                at60.chord,
                at120.chord,
                (100 * at60.velocity) / at60.peak,
                (100 * at120.velocity) / at120.peak,
                c.d,
            ])
        }
        // chord px at 60 / 120 Hz and velocity error % of peak at 60 / 120 Hz
        const expected = [
            [1.776, 0.494, 24.8, 13.3],
            [0.59, 0.172, 6.5, 3.6],
            [1.08, 0.302, 28.3, 15.2],
        ]
        for (let i = 0; i < expected.length; i++) {
            const [c60, c120, v60, v120] = table[i]!
            const [e60, e120, ev60, ev120] = expected[i]!
            expect(c60).toBeCloseTo(e60!, 2)
            expect(c120).toBeCloseTo(e120!, 2)
            expect(v60).toBeCloseTo(ev60!, 0)
            expect(v120).toBeCloseTo(ev120!, 0)
            // the binding acceptance level holds at 1/120 s, not at 1/60 s
            expect(c120).toBeLessThanOrEqual(0.5)
        }
        expect(table[0]![0]).toBeGreaterThan(0.5)
    })

    it('states the scope of the bound: the error scales as D·(Δt/T)²', () => {
        const at = (d: number, T: number) =>
            chordErrors(springPath(d, T, 0), SAMPLE_RATE).chord
        expect(at(800, 0.5)).toBeCloseTo(0.987, 2)
        expect(at(400, 0.25)).toBeCloseTo(1.776, 2)
        expect(at(400, 0.1)).toBeGreaterThan(8)
    })

    it('compiles a spring segment on the 1/120 s grid, each keyframe exact, chord ≤ 0.5 px', () => {
        for (const c of CANONICAL.filter((x) => x.v === 0)) {
            const node = ani({
                to: { translateX: c.d },
                duration: 3,
                timing: timing.spring({ duration: c.T, bounce: c.b }),
            })
            const keyframes = compileToKeyframes(planOf(node), {
                translateX: 0,
            })
            const times = keyframes.map((k) => k.offset * 3)
            const values = keyframes.map((k) =>
                Number(/translateX\((.*)px\)/.exec(String(k.transform))![1])
            )
            const path = springPath(c.d, c.T, c.b)
            // the grid: every interior step is SAMPLE_RATE until the spring lands
            let gridSteps = 0
            for (let i = 1; i < times.length; i++) {
                const dt = times[i]! - times[i - 1]!
                if (Math.abs(dt - SAMPLE_RATE) < 1e-9) gridSteps++
                expect(dt).toBeLessThanOrEqual(SAMPLE_RATE + 1e-9)
            }
            expect(gridSteps).toBeGreaterThan(60)
            // each keyframe is the closed form at its time (C-7.1 parity)
            let chord = 0
            for (let i = 0; i < times.length - 1; i++) {
                const t0 = times[i]!
                const t1 = times[i + 1]!
                // once landed (within the timing's 1e-3 tolerance) it is the target
                if (Math.abs(path(t0)) > 1e-3) {
                    expect(values[i]).toBeCloseTo(c.d + path(t0), 6)
                } else {
                    expect(Math.abs(values[i]! - c.d)).toBeLessThanOrEqual(1e-3)
                }
                if (t1 - t0 < 1e-9) continue
                for (let p = 1; p < 50; p++) {
                    const t = t0 + ((t1 - t0) * p) / 50
                    const drawn =
                        values[i]! +
                        ((values[i + 1]! - values[i]!) * (t - t0)) / (t1 - t0)
                    chord = Math.max(chord, Math.abs(drawn - (c.d + path(t))))
                }
            }
            expect(chord).toBeLessThanOrEqual(0.5)
        }
    })
})

/** A stepped custom timing: its output depends on the `dt` it is handed. */
class SteppedTiming extends TimingFunction {
    public readonly seen: number[] = []
    public step(
        time: number,
        context: TimingFunctionContext
    ): { value: number; endOfAnimation: boolean } {
        this.seen.push(context.dt)
        const u = Math.min(1, time / context.duration)
        // quantized to two steps of dt: a timing that integrates by dt
        const q = Math.floor(u / (2 * context.dt)) * 2 * context.dt
        return {
            value: context.from + (context.to - context.from) * Math.min(1, q),
            endOfAnimation: time >= context.duration,
        }
    }
}

describe('C-7.1: the dt handed to stepped timings (A1b changeset note)', () => {
    it('is SAMPLE_RATE for every evaluation, so a dt-reading custom timing changes with it', () => {
        const stepped = new SteppedTiming()
        const node = ani({ to: { opacity: 1 }, duration: 1, timing: stepped })
        const keyframes = compileToKeyframes(planOf(node), { opacity: 0 })
        expect(stepped.seen.length).toBeGreaterThan(0)
        expect(new Set(stepped.seen)).toEqual(new Set([1 / 120]))
        // at 1/60 s the same timing quantizes to 1/30, at 1/120 s to 1/60
        const at = (offset: number) =>
            keyframes.find((k) => Math.abs(k.offset - offset) < 1e-9)
        const k = at(0.025)
        if (k) expect(k.opacity).toBeCloseTo(Math.floor(0.025 * 60) / 60, 9)
        const sampleValues = keyframes.map((x) => Number(x.opacity))
        const quantum60 = sampleValues.filter(
            (v) => Math.abs(v * 30 - Math.round(v * 30)) > 1e-9
        )
        // values off the 1/30 grid exist only because dt is 1/120
        expect(quantum60.length).toBeGreaterThan(0)
    })
})
