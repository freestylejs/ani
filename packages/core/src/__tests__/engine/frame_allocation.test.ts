/**
 * A frame of the frame-clock drivers allocates no object per binding
 * (ARCHITECTURE C-12.1, C-12.4): `rafTimeline`, `rafGroup` and `follow` write a
 * binding without a resolver through the compiled value path. A binding whose
 * rounded values did not change writes nothing and allocates nothing; one
 * that writes allocates only the declaration text it writes.
 *
 * Method: the young-generation bytes per frame (AllocationProbe) of N bound
 * drivers, less the same frames of N unbound drivers, per binding. What a
 * driver computes is outside the difference (its numbers may be boxed where
 * a call is not inlined, C-4.5); what a binding adds is inside it. The frames
 * run on a frame source that keeps its one callback, so driving it allocates
 * nothing. A binding with a resolver keeps the sheet path, which builds a
 * record and a style object per frame: it is the control that fails each
 * bound.
 */
import { describe, expect, it } from 'vitest'
import { follow } from '~/ani/raf/follow'
import { rafGroup } from '~/ani/raf/group'
import { rafTimeline } from '~/ani/raf/timeline'
import { createClock } from '~/loop'
import { ani } from '~/nodes'
import { timing } from '~/timing'
import { AllocationProbe } from '../support/allocation_probe'

const N = 32
/** Bytes per binding per frame below which a binding allocates no object (a boxed number is 16). */
const NO_OBJECT = 12
/**
 * Bytes per binding per frame a moving binding may allocate: the text of
 * `translateX(…px)` (a number's text and two joins, about 96 bytes) and no
 * object besides.
 */
const TEXT_ONLY = 128

type Resolved =
    | {
          resolver: {
              translateX: (x: number) => { key: string; value: string }
          }
      }
    | undefined

const RESOLVED: Resolved = {
    resolver: {
        translateX: (x) => ({ key: 'transform', value: `translateX(${x}px)` }),
    },
}

/** A frame source that keeps its one pending callback. */
function frames() {
    let pending: ((timestamp: number) => void) | null = null
    let time = 0
    const clock = createClock({
        requestFrame: (callback) => {
            pending = callback
            return 1
        },
        cancelFrame: () => {
            pending = null
        },
        now: () => time,
    })
    return {
        clock,
        frame(): number {
            time += 8
            const run = pending!
            pending = null
            run(time)
            return 0
        },
    }
}

const element = () => ({
    style: { transform: '', opacity: 0 } as unknown as CSSStyleDeclaration,
})

/** `moving`: the values change by more than their grid every frame. */
function timelines(
    bind: boolean,
    moving: boolean,
    options: Resolved = undefined
) {
    const d = frames()
    const to = moving
        ? { translateX: 3e9, opacity: 3e6 }
        : { translateX: 0, opacity: 0 }
    for (let n = 0; n < N; n++) {
        const line = rafTimeline(
            ani({ to, duration: 1e7, timing: timing.linear() }),
            { clock: d.clock }
        )
        if (bind) line.bind(element(), options)
        void line.play({ from: { translateX: 0, opacity: 0 } })
    }
    return d
}

function groups(bind: boolean, moving: boolean, options: Resolved = undefined) {
    const d = frames()
    const to = moving
        ? { translateX: 3e9, opacity: 3e6 }
        : { translateX: 0, opacity: 0 }
    const group = rafGroup(
        ani({ to, duration: 1e7, timing: timing.linear() }),
        { clock: d.clock }
    )
    if (bind) for (let i = 0; i < N; i++) group.bindAt(i, element(), options)
    // one runtime per target, so no two bindings share a sheet or a transform
    void group.play({
        from: (i) => ({ translateX: i * 1e-9, opacity: 0 }),
        count: N,
    })
    return d
}

function followers(
    bind: boolean,
    moving: boolean,
    options: Resolved = undefined
) {
    const d = frames()
    for (let n = 0; n < N; n++) {
        // a slow spring, for longer than the measurement: far per frame
        // (moving), or never half a grid step from its start (quiet)
        const f = follow(
            { translateX: 0, opacity: 0 },
            {
                clock: d.clock,
                spring: { duration: 5000 },
                tolerance: { position: 1e-9, speed: 1e-9 },
            }
        )
        if (bind) f.bind(element(), options)
        void f.set(
            moving
                ? { translateX: 1e12, opacity: 1e9 }
                : { translateX: 1e-4, opacity: 1e-5 }
        )
    }
    return d
}

// Windows agree within 2 bytes per binding. The controls assert only that
// the sheet path allocates more than a bound, and anything that corrupts a
// window (a scavenge inside it) reads low, so their least window is a sound
// lower bound whether or not the windows agree.
const probe = new AllocationProbe({
    window: 400,
    warm: 1500,
    cycles: 6,
    agreement: 2 * N,
})
const controlProbe = new AllocationProbe({
    window: 40,
    warm: 1500,
    cycles: 2,
    agreement: Number.POSITIVE_INFINITY,
})

async function perBinding(
    make: (bind: boolean) => { frame(): number },
    using = probe
): Promise<number> {
    const unbound = make(false)
    const bound = make(true)
    const floor = await using.bytesPerCall(() => unbound.frame())
    return ((await using.bytesPerCall(() => bound.frame())) - floor) / N
}

const drivers = [
    ['rafTimeline', timelines],
    ['rafGroup', groups],
    ['follow', followers],
] as const

describe('frame allocation per binding (C-12.4)', () => {
    for (const [name, make] of drivers) {
        it(`${name}: a binding whose rounded values hold allocates nothing`, async () => {
            expect(await perBinding((bind) => make(bind, false))).toBeLessThan(
                NO_OBJECT
            )
        }, 60_000)

        it(`${name}: a moving binding allocates its declaration text only`, async () => {
            expect(await perBinding((bind) => make(bind, true))).toBeLessThan(
                TEXT_ONLY
            )
        }, 60_000)

        it(`${name} control: a resolver binding (sheet path) fails both bounds`, async () => {
            expect(
                await perBinding(
                    (bind) => make(bind, false, RESOLVED),
                    controlProbe
                )
            ).toBeGreaterThan(NO_OBJECT)
            expect(
                await perBinding(
                    (bind) => make(bind, true, RESOLVED),
                    controlProbe
                )
            ).toBeGreaterThan(TEXT_ONLY)
        }, 60_000)
    }
})
