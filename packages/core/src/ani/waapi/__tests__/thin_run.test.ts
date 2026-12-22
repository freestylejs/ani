import { describe, expect, it } from 'vitest'
import { channel } from '~/engine/channel'
import { curveAt, fitRun, sampleRun, thinRun } from '../sampler'

const springs = [
    { duration: 0.5, bounce: 0 },
    { duration: 0.3, bounce: 0 },
    { duration: 0.6, bounce: 0.25 },
    { duration: 0.8, bounce: 0.4 },
    { duration: 1, bounce: 0.6 },
]

function channelsOf(
    spring: { duration: number; bounce: number },
    deltas: number[],
    velocity: number | number[] = 0
) {
    const motion = { kind: 'spring' as const, spring }
    return deltas.map((d, i) => {
        const c = channel(0, { position: 1e-3, speed: 1e-3 })
        const v = Array.isArray(velocity) ? velocity[i]! : velocity
        c.launch(d, 0, motion, { value: 0, velocity: v })
        return c
    })
}

function runOf(
    spring: { duration: number; bounce: number },
    deltas: number[],
    velocity = 0
) {
    return sampleRun(channelsOf(spring, deltas, velocity))
}

/** What `fit` draws at τ on lane `k`: its segment's chord or curve. */
function drawnAt(fit: ReturnType<typeof sampleRun>, t: number, k: number) {
    let j = 0
    while (j < fit.times.length - 2 && fit.times[j + 1]! <= t) j++
    const t0 = fit.times[j]!,
        t1 = fit.times[j + 1]!
    const x0 = fit.frames[j]![k]!,
        x1 = fit.frames[j + 1]![k]!
    if (t1 === t0) return x0
    const u = (t - t0) / (t1 - t0)
    const curve = fit.curves?.[j]
    return x0 + (x1 - x0) * (curve ? curveAt(curve, u) : u)
}

/** Max |chord chain of `thin` − chord chain of `full`| over the full run's times, per lane. */
function deviation(
    full: ReturnType<typeof sampleRun>,
    thin: ReturnType<typeof sampleRun>
) {
    const lanes = full.frames[0]!.length
    const out = new Array(lanes).fill(0)
    let j = 0
    for (let i = 0; i < full.times.length; i++) {
        const t = full.times[i]!
        while (j < thin.times.length - 2 && thin.times[j + 1]! <= t) j++
        const t0 = thin.times[j]!,
            t1 = thin.times[j + 1]!
        for (let k = 0; k < lanes; k++) {
            const x0 = thin.frames[j]![k]!,
                x1 = thin.frames[j + 1]![k]!
            const x = t1 === t0 ? x0 : x0 + ((x1 - x0) * (t - t0)) / (t1 - t0)
            out[k] = Math.max(out[k], Math.abs(x - full.frames[i]![k]!))
        }
    }
    return out
}

describe('thinRun (experimental keyframe tolerance)', () => {
    for (const spring of springs) {
        for (const limit of [0.05, 0.1, 0.5]) {
            it(`stays within ${limit} on ${spring.duration}/${spring.bounce}, two lanes, with velocity`, () => {
                const full = runOf(spring, [300, -120], 900)
                const thin = thinRun(full, [limit, limit])
                expect(thin.times[0]).toBe(full.times[0])
                expect(thin.times.at(-1)).toBe(full.times.at(-1))
                expect(thin.frames.at(-1)).toEqual(full.frames.at(-1))
                for (let i = 0; i < thin.times.length; i++) {
                    const at = full.times.indexOf(thin.times[i]!)
                    expect(at).toBeGreaterThanOrEqual(0)
                    expect(thin.frames[i]).toEqual(full.frames[at])
                }
                for (const d of deviation(full, thin))
                    expect(d).toBeLessThanOrEqual(limit * (1 + 1e-9))
                expect(thin.times.length).toBeLessThan(full.times.length)
            })
        }
    }
    it('keeps short runs as they are', () => {
        const full = { horizon: 0, times: [0], frames: [[1]] }
        expect(thinRun(full, [0.1])).toBe(full)
    })
})

describe('fitRun: chords and curved segments (C-11.6)', () => {
    const cases: [string, number[], number | number[]][] = [
        ['one lane from rest', [400], 0],
        ['one lane launched', [400], 2000],
        ['two lanes from rest (proportional)', [300, -120], 0],
        ['two lanes, one velocity', [300, -120], 900],
        [
            'two lanes, velocities along the move (proportional)',
            [300, -120],
            [-1500, 600],
        ],
        ['two lanes, crossed velocities', [300, -120], [-800, 1500]],
    ]
    for (const spring of springs) {
        for (const [name, deltas, velocity] of cases) {
            it(`${spring.duration}/${spring.bounce}, ${name}: within 0.1 at every sample and step middle`, () => {
                const channels = channelsOf(spring, deltas, velocity)
                const full = sampleRun(channels)
                const limits = deltas.map(() => 0.1)
                const fit = fitRun(full, limits, channels)
                expect(fit.times[0]).toBe(full.times[0])
                expect(fit.times.at(-1)).toBe(full.times.at(-1))
                expect(fit.frames.at(-1)).toEqual(full.frames.at(-1))
                for (let i = 0; i < fit.times.length; i++) {
                    const at = full.times.indexOf(fit.times[i]!)
                    expect(at).toBeGreaterThanOrEqual(0)
                    expect(fit.frames[i]).toEqual(full.frames[at])
                }
                if (fit.curves)
                    expect(fit.curves).toHaveLength(fit.times.length - 1)
                for (let i = 0; i < full.times.length; i++) {
                    const t = full.times[i]!
                    for (let k = 0; k < deltas.length; k++) {
                        expect(
                            Math.abs(drawnAt(fit, t, k) - full.frames[i]![k]!)
                        ).toBeLessThanOrEqual(0.1 * (1 + 1e-9))
                        if (i === full.times.length - 1) continue
                        // a curve also holds between samples, to the Channel
                        const mid = (t + full.times[i + 1]!) / 2
                        let j = 0
                        while (fit.times[j + 1]! <= t) j++
                        if (!fit.curves?.[j]) continue
                        expect(
                            Math.abs(
                                drawnAt(fit, mid, k) - channels[k]!.valueAt(mid)
                            )
                        ).toBeLessThanOrEqual(0.1 * (1 + 1e-9))
                    }
                }
                // never more keyframes than the chords alone keep
                expect(fit.times.length).toBeLessThanOrEqual(
                    thinRun(full, limits).times.length
                )
            })
        }
    }

    it('a spring from rest takes a few curved segments', () => {
        for (const spring of springs) {
            const channels = channelsOf(spring, [400])
            const full = sampleRun(channels)
            const fit = fitRun(full, [0.1], channels)
            expect(fit.curves?.some((c) => c !== null)).toBe(true)
            expect(fit.times.length).toBeLessThanOrEqual(
                thinRun(full, [0.1]).times.length / 3
            )
        }
    })

    it('keeps short runs as they are', () => {
        const full = { horizon: 0, times: [0], frames: [[1]] }
        expect(fitRun(full, [0.1], [])).toBe(full)
    })
})
