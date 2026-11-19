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
 */
import { getHeapSpaceStatistics, setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { channel } from '~/index'

setFlagsFromString('--expose_gc')
const gc = runInNewContext('gc') as () => void

const WINDOW = 2000
const ROUNDS = 6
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
        const sink = new Float64Array(1)
        const read = (n: number) => {
            for (let i = 0; i < n; i++) {
                const t = (i % 600) * 0.002
                sink[0] = sink[0]! + c.valueAt(t) + c.velocityAt(t)
            }
        }
        // warm, then yield so concurrent optimization can land before measuring
        for (let round = 0; round < 5; round++) {
            read(200_000)
            await new Promise((resolve) => setTimeout(resolve, 20))
        }
        const empty = (() => {
            let least = Number.POSITIVE_INFINITY
            for (let r = 0; r < ROUNDS; r++) {
                gc()
                const before = young()
                read(0)
                least = Math.min(least, young() - before)
            }
            return least
        })()
        let least = Number.POSITIVE_INFINITY
        for (let r = 0; r < ROUNDS; r++) {
            gc()
            const before = young()
            read(WINDOW)
            least = Math.min(least, young() - before - empty)
        }
        expect(least / WINDOW).toBeLessThan(NO_OBJECT)
    })
})
