/**
 * Reading a channel allocates no object (ARCHITECTURE C-4.5): `valueAt` and
 * `velocityAt` are what an engine calls for every channel on every frame.
 *
 * Method: AllocationProbe, the young-generation bytes per reading pair in
 * the optimized steady state (a window counts only when the windows of its
 * cycle agree, so neither tier-up nor a scavenge inside a window decides the
 * reading). What remains without an object is the numbers V8 boxes when a
 * call is not inlined; a state object per reading (`{ value, velocity }`, the
 * P7 kit's `stateAt`, or the spring basis pair that `physics.spring` used to
 * return) adds at least 32 bytes per pair. No time is measured.
 */
import { describe, expect, it } from 'vitest'
import { channel } from '~/engine'
import { AllocationProbe } from '../support/allocation_probe'

/**
 * Bytes per reading pair below which the pair allocates no object. Without
 * one, a pair boxes at most five numbers (its time, passed to two calls, the
 * two results and their sum) of 16 B each: 48, 64 and 80 B were measured in
 * separate runs at the same commit (Node 24), as tiering decides which calls
 * are inlined, and within a run the reading is steady. The state object of
 * the control adds 40 B; it measured 120 to 136 B.
 */
const NO_OBJECT = 88

/** Windows of one cycle agree within one boxed number per 8 pairs. */
const probe = new AllocationProbe({ agreement: 2 })

const bytesPerPair = (
    c: Pick<ReturnType<typeof channel>, 'valueAt' | 'velocityAt'>,
    timeOf: (i: number) => number
): Promise<number> =>
    probe.bytesPerCall((i) => {
        const t = timeOf(i)
        return c.valueAt(t) + c.velocityAt(t)
    })

function springChannel() {
    const c = channel(0)
    c.launch(
        300,
        0,
        { kind: 'spring', spring: { duration: 0.5, bounce: 0.2 } },
        { value: 0, velocity: 1200 }
    )
    return c
}

describe('channel readings allocate no object (C-4.5)', () => {
    it('valueAt + velocityAt over a spring, a delayed leg and a tween', async () => {
        const c = springChannel()
        c.retarget(-40, 0.3, {
            kind: 'spring',
            spring: { duration: 0.4 },
            delay: 0.1,
        })
        c.retarget(10, 0.9, { kind: 'tween', duration: 0.3 })
        expect(await bytesPerPair(c, (i) => (i % 600) * 0.002)).toBeLessThan(
            NO_OBJECT
        )
    }, 60_000)

    it('every reading on a spring leg', async () => {
        const c = springChannel()
        expect(await bytesPerPair(c, (i) => (i % 600) * 0.0008)).toBeLessThan(
            NO_OBJECT
        )
    }, 60_000)

    it('control: a state object kept per reading pair fails the bound', async () => {
        const c = springChannel()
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
    }, 60_000)
})
