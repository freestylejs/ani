import { describe, expect, it } from 'vitest'
import { channel } from '~/engine/channel'
import { sampleRun, thinRun } from '../sampler'

const springs = [
    { duration: 0.5, bounce: 0 },
    { duration: 0.3, bounce: 0 },
    { duration: 0.6, bounce: 0.25 },
    { duration: 0.8, bounce: 0.4 },
    { duration: 1, bounce: 0.6 },
]

function runOf(
    spring: { duration: number; bounce: number },
    deltas: number[],
    velocity = 0
) {
    const motion = { kind: 'spring' as const, spring }
    const channels = deltas.map((d) => {
        const c = channel(0, { position: 1e-3, speed: 1e-3 })
        c.launch(d, 0, motion, { value: 0, velocity })
        return c
    })
    return sampleRun(channels)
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
