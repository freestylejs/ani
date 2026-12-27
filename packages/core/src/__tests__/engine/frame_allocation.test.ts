/**
 * A frame allocates no object per element (ARCHITECTURE C-6.3): a value and a
 * list draw an element whose keys are its styles from their numbers. One whose
 * rounded numbers did not change writes nothing and allocates nothing; one
 * that writes allocates only the text it writes.
 *
 * Method: the young-generation bytes per frame (AllocationProbe) of N bound
 * values, less the same frames of N unbound ones, per element. What a
 * value computes is outside the difference; what drawing adds is inside it. The frames
 * run on a frame source that keeps its one callback, so driving it allocates
 * nothing. A `render` function builds a style object per frame: it is the
 * control that fails each bound.
 */
import { describe, expect, it } from 'vitest'
import { ani, createClock } from '~/index'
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

type Render =
    | ((value: { translateX: number }) => { transform: string })
    | undefined

const RENDER: Render = ({ translateX }) => ({
    transform: `translateX(${translateX}px)`,
})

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

const START = { translateX: 0, opacity: 0 }
const slow = ani.curve({ duration: 1e7, ease: 'linear' })
/** `moving`: the numbers change by more than their grid every frame. */
const goal = (moving: boolean) =>
    moving
        ? { translateX: 3e9, opacity: 3e6 }
        : { translateX: 1e-4, opacity: 1e-5 }

function values(bind: boolean, moving: boolean, render?: Render) {
    const d = frames()
    for (let n = 0; n < N; n++) {
        const value = ani.value(START, { clock: d.clock })
        if (bind) value.bind(element() as never, render)
        value.to(goal(moving), slow)
    }
    return d
}

function lists(bind: boolean, moving: boolean, render?: Render) {
    const d = frames()
    // no two items show the same numbers, so none shares another's look
    const list = ani.list((i) => ({ translateX: i * 1e-9, opacity: 0 }), {
        clock: d.clock,
        count: N,
    })
    if (bind)
        for (let i = 0; i < N; i++) list.bindAt(i, element() as never, render)
    list.to(goal(moving), slow)
    return d
}

// Windows agree within 2 bytes per binding. The controls assert only that
// a `render` allocates more than a bound, and anything that corrupts a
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
    ['ani.value', values],
    ['ani.list', lists],
] as const

describe('frame allocation per element (C-6.3)', () => {
    for (const [name, make] of drivers) {
        it(`${name}: an element whose rounded numbers hold allocates nothing`, async () => {
            expect(await perBinding((bind) => make(bind, false))).toBeLessThan(
                NO_OBJECT
            )
        }, 60_000)

        it(`${name}: an element that moves allocates its text only`, async () => {
            expect(await perBinding((bind) => make(bind, true))).toBeLessThan(
                TEXT_ONLY
            )
        }, 60_000)

        it(`${name} control: a render function fails both bounds`, async () => {
            expect(
                await perBinding(
                    (bind) => make(bind, false, RENDER),
                    controlProbe
                )
            ).toBeGreaterThan(NO_OBJECT)
            expect(
                await perBinding(
                    (bind) => make(bind, true, RENDER),
                    controlProbe
                )
            ).toBeGreaterThan(TEXT_ONLY)
        }, 60_000)
    }
})
