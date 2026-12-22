import { describe, expect, it } from 'vitest'
import { createManualClock } from '../../../testing'
import { follow } from '../follow'

type Trace = { values: number[]; endedAt: number | null; result: string | null }

/** Runs one `set` frame by frame and records the value and when it ended. */
async function run(
    completion: 'settled' | 'rest' | undefined,
    spring = { duration: 0.4, bounce: 0.3 },
    retargetAt = -1
): Promise<Trace> {
    const m = createManualClock()
    const f = follow(
        { x: 0, y: 0 },
        completion === undefined
            ? { clock: m.clock, spring }
            : { clock: m.clock, spring, completion }
    )
    const trace: Trace = { values: [], endedAt: null, result: null }
    let frame = 0
    const settle = (promise: Promise<string>) =>
        promise.then((result) => {
            if (result === 'interrupted') return
            trace.result = result
            trace.endedAt = frame
        })
    void settle(f.set({ x: 100, y: -40 }))
    for (frame = 1; frame <= 600 && trace.endedAt === null; frame++) {
        if (frame === retargetAt) void settle(f.set({ x: 20 }))
        m.frame(16)
        trace.values.push(f.value.x, f.value.y)
        await Promise.resolve()
        await Promise.resolve()
    }
    expect(f.status).toBe('IDLE')
    expect(f.value).toEqual(f.target)
    return trace
}

describe("follow({ completion: 'rest' })", () => {
    it('ends sooner than the settle time, on the target', async () => {
        const settled = await run('settled')
        const rest = await run('rest')
        expect(rest.result).toBe('ended')
        expect(rest.endedAt!).toBeLessThan(settled.endedAt!)
        // the same trajectory until it rests, then exactly the target
        const restLength = rest.values.length
        expect(rest.values.slice(0, restLength - 2)).toEqual(
            settled.values.slice(0, restLength - 2)
        )
        expect(rest.values.slice(-2)).toEqual([100, -40])
    })

    it('rests within the tolerance it was given', async () => {
        const m = createManualClock()
        const f = follow(
            { x: 0 },
            {
                clock: m.clock,
                spring: { duration: 0.5, bounce: 0.4 },
                tolerance: { position: 0.5, speed: 5 },
                completion: 'rest',
            }
        )
        let before = 0
        let ended = false
        void f.set({ x: 100 }).then(() => {
            ended = true
        })
        for (let i = 0; i < 600 && f.status !== 'IDLE'; i++) {
            before = f.value.x
            m.frame(16)
        }
        await Promise.resolve()
        expect(ended).toBe(true)
        expect(f.value.x).toBe(100)
        expect(Math.abs(before - 100)).toBeLessThan(5)
    })

    it('follows a new target mid-motion as the default does', async () => {
        const settled = await run('settled', undefined, 8)
        const rest = await run('rest', undefined, 8)
        expect(rest.endedAt!).toBeLessThan(settled.endedAt!)
        expect(rest.values.slice(0, 20)).toEqual(settled.values.slice(0, 20))
    })

    it("treats an omitted completion as 'settled'", async () => {
        const omitted = await run(undefined)
        const settled = await run('settled')
        expect(omitted).toEqual(settled)
    })

    it('rejects an unknown completion', () => {
        const { clock } = createManualClock()
        expect(() =>
            follow({ x: 0 }, { clock, completion: 'soon' as never })
        ).toThrow(TypeError)
        expect(clock.size).toBe(0)
    })
})
