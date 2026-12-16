import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { type Channel, channel } from '~/engine/channel'
import { isAniError } from '~/error'
import { MAX_HORIZON, sampleRun } from '../sampler'
import { SAMPLE_RATE } from '../sampling'

const TOLERANCE = { position: 1e-3, speed: 1e-3 }

function launched(
    from: number,
    velocity: number,
    to: number,
    spring: { duration: number; bounce: number }
): Channel {
    const c = channel(from, TOLERANCE)
    c.launch(to, 0, { kind: 'spring', spring }, { value: from, velocity })
    return c
}

/** Largest distance between the drawn chord path and the Channel, probing each interval. */
function chord(
    c: Channel,
    times: readonly number[],
    values: readonly number[]
): number {
    let worst = 0
    for (let i = 0; i < times.length - 1; i++) {
        const t0 = times[i]!
        const t1 = times[i + 1]!
        for (let p = 0; p <= 200; p++) {
            const t = t0 + ((t1 - t0) * p) / 200
            const drawn =
                values[i]! +
                ((values[i + 1]! - values[i]!) * (t - t0)) / (t1 - t0)
            worst = Math.max(worst, Math.abs(drawn - c.valueAt(t)))
        }
    }
    return worst
}

describe('C-11.6: the run sampler', () => {
    it('samples every Channel on the 1/120 s grid and at the horizon; the last frame is the targets', () => {
        const a = launched(0, 2000, 400, { duration: 0.5, bounce: 0.2 })
        const b = launched(1, 0, 0, { duration: 0.35, bounce: 0.3 })
        const run = sampleRun([a, b])
        expect(run.horizon).toBe(Math.max(a.settlesAt, b.settlesAt))
        expect(run.times[0]).toBe(0)
        expect(run.times.at(-1)).toBe(run.horizon)
        expect(run.frames.at(-1)).toEqual([400, 0])
        for (let k = 0; k < run.times.length - 1; k++) {
            expect(run.times[k]).toBe(k * SAMPLE_RATE)
            expect(run.frames[k]![0]).toBeCloseTo(a.valueAt(run.times[k]!), 9)
            expect(run.frames[k]![1]).toBeCloseTo(b.valueAt(run.times[k]!), 9)
        }
        // no near-duplicate keyframe before the horizon
        expect(run.horizon - run.times.at(-2)!).toBeGreaterThan(1e-9)
        expect(run.horizon - run.times.at(-2)!).toBeLessThanOrEqual(
            SAMPLE_RATE + 1e-12
        )
    })

    it('keeps the canonical set within 0.5 px of the Channel (acceptance level, §6)', () => {
        const set = [
            launched(0, 0, 400, { duration: 0.5, bounce: 0 }),
            launched(0, 2000, 400, { duration: 0.5, bounce: 0.2 }),
            launched(0, 0, 120, { duration: 0.35, bounce: 0.3 }),
        ]
        for (const c of set) {
            const run = sampleRun([c])
            const error = chord(
                c,
                run.times,
                run.frames.map((f) => f[0]!)
            )
            expect(error).toBeLessThanOrEqual(0.5)
            expect(error).toBeGreaterThan(0.1)
        }
    })

    it('has a zero horizon when every Channel already rests on its target', () => {
        const run = sampleRun([launched(5, 0, 5, { duration: 0.5, bounce: 0 })])
        expect(run.horizon).toBe(0)
        expect(run.times).toEqual([0])
        expect(run.frames).toEqual([[5]])
    })

    it('keeps the launch sample of a positive run however short (trial J-14)', () => {
        const c = launched(0, 0, 1, { duration: 1e-11, bounce: 0 })
        const run = sampleRun([c])
        expect(run.horizon).toBeGreaterThan(0)
        expect(run.horizon).toBeLessThan(1e-9)
        expect(run.times).toEqual([0, run.horizon])
        expect(run.frames).toEqual([[0], [1]])
    })

    it(`throws RangeError ANI_INVALID_CONFIG for a horizon above ${MAX_HORIZON} s`, () => {
        let caught: unknown
        try {
            sampleRun([launched(0, 0, 1000, { duration: 3, bounce: 0.6 })])
        } catch (error) {
            caught = error
        }
        expect(caught).toBeInstanceOf(RangeError)
        expect(isAniError(caught) && caught.code).toBe('ANI_INVALID_CONFIG')
    })
})

describe('C-1.1 / C-1.3: the native follower never reaches the frame-clock backend', () => {
    it('imports nothing from ani/raf', () => {
        for (const file of [
            'follow.ts',
            'follow_leg.ts',
            'composition.ts',
            'slots.ts',
            'slot_format.ts',
            'follow_binding.ts',
            'sampler.ts',
            '../core/follow_input.ts',
        ]) {
            const source = readFileSync(
                new URL(`../${file}`, import.meta.url),
                'utf8'
            )
            expect(source).not.toMatch(/from '~\/ani\/raf|from '\.\.\/raf/)
            expect(source).not.toMatch(/\.subscribe\(/)
            // the only loop import is the reduced-motion preference
            for (const m of source.matchAll(
                /import \{([^}]*)\} from '~\/loop'/g
            ))
                expect(m[1]!.trim()).toBe('defaultClock')
        }
    })
})
