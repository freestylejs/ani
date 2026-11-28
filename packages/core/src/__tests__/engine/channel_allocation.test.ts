/**
 * Reading a channel allocates no object (ARCHITECTURE C-4.5): `valueAt` and
 * `velocityAt` are what an engine calls for every channel on every frame.
 *
 * Method (as gesture's G-11.2 probe): the young generation's used-size delta
 * over a window started right after a forced full collection, the least of
 * several rounds after warming. A state object per reading (`{ value,
 * velocity }`, the P7 kit's `stateAt`, or the spring basis pair that
 * `physics.spring` used to return) costs about 100 bytes per reading pair;
 * what remains is the numbers V8 boxes when a call is not inlined (about 45).
 * The bound sits between them. No time is measured.
 *
 * Whether the optimizing compiler has landed when a window opens is up to
 * V8's concurrent tiering, not to the code under test: a mixed window read
 * 44.8 B per pair once optimized and 70–113 B before, at the same commit.
 * So the measurement repeats warm-then-measure cycles and keeps the least.
 * An object kept per reading survives optimization, so it still fails.
 */
import { getHeapSpaceStatistics, setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { channel } from '~/index'

setFlagsFromString('--expose_gc')
const gc = runInNewContext('gc') as () => void

const WINDOW = 2000
const ROUNDS = 6
/** Warm-then-measure cycles; the least is kept (optimization lands concurrently). */
const CYCLES = 6
/** Bytes per reading pair below which no object is allocated (boxed numbers fit). */
const NO_OBJECT = 64

function young(): number {
    let bytes = 0
    for (const space of getHeapSpaceStatistics())
        if (
            space.space_name === 'new_space' ||
            space.space_name === 'new_large_object_space'
        )
            bytes += space.space_used_size
    return bytes
}

/** The young-generation bytes per reading pair, least of several rounds after warming. */
async function bytesPerPair(
    c: Pick<ReturnType<typeof channel>, 'valueAt' | 'velocityAt'>,
    timeOf: (i: number) => number
): Promise<number> {
    const sink = new Float64Array(1)
    const read = (n: number) => {
        for (let i = 0; i < n; i++) {
            const t = timeOf(i)
            sink[0] = sink[0]! + c.valueAt(t) + c.velocityAt(t)
        }
    }
    const measure = (n: number) => {
        let least = Number.POSITIVE_INFINITY
        for (let r = 0; r < ROUNDS; r++) {
            gc()
            const before = young()
            read(n)
            least = Math.min(least, young() - before)
        }
        return least
    }
    let least = Number.POSITIVE_INFINITY
    for (let cycle = 0; cycle < CYCLES && least >= NO_OBJECT; cycle++) {
        // warm, then yield so concurrent optimization can land before measuring
        for (let round = 0; round < 5; round++) {
            read(200_000)
            await new Promise((resolve) => setTimeout(resolve, 20))
        }
        const empty = measure(0)
        least = Math.min(least, (measure(WINDOW) - empty) / WINDOW)
    }
    return least
}

describe('channel readings allocate no object (C-4.5)', () => {
    it('valueAt + velocityAt over a spring, a delayed leg and a tween', async () => {
        const c = channel(0)
        c.launch(
            300,
            0,
            { kind: 'spring', spring: { duration: 0.5, bounce: 0.2 } },
            { value: 0, velocity: 1200 }
        )
        c.retarget(-40, 0.3, {
            kind: 'spring',
            spring: { duration: 0.4 },
            delay: 0.1,
        })
        c.retarget(10, 0.9, { kind: 'tween', duration: 0.3 })
        expect(await bytesPerPair(c, (i) => (i % 600) * 0.002)).toBeLessThan(
            NO_OBJECT
        )
    })

    it('every reading on a spring leg: an object kept per reading is not diluted by cheaper legs', async () => {
        // The mixed window above spreads a small kept object over legs that
        // read through other code. Here every reading is the spring branch, so
        // the same object costs twice as much per pair: about 50 B without one
        // (boxed numbers), over 100 B with one ({ value, velocity }, 2 fields).
        const c = channel(0)
        c.launch(
            300,
            0,
            { kind: 'spring', spring: { duration: 0.5, bounce: 0.2 } },
            { value: 0, velocity: 1200 }
        )
        expect(await bytesPerPair(c, (i) => (i % 600) * 0.0008)).toBeLessThan(
            NO_OBJECT
        )
    })

    it('control: a state object kept per reading pair fails the bound after every cycle', async () => {
        const c = channel(0)
        c.launch(
            300,
            0,
            { kind: 'spring', spring: { duration: 0.5, bounce: 0.2 } },
            { value: 0, velocity: 1200 }
        )
        const kept: { last: { value: number; velocity: number } | null } = {
            last: null,
        }
        const reader = {
            valueAt(t: number) {
                const state = { value: c.valueAt(t), velocity: c.velocityAt(t) }
                kept.last = state
                return state.value
            },
            velocityAt: (_t: number) => kept.last!.velocity,
        }
        expect(
            await bytesPerPair(reader, (i) => (i % 600) * 0.0008)
        ).toBeGreaterThan(NO_OBJECT)
    })
})
