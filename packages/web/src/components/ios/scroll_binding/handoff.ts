/**
 * The handoff of one finger's travel between consumers (ARCHITECTURE.md
 * G-7.2), as pure functions over `ScrollModel`s. No DOM, no time source.
 *
 * Consumers are listed in their finger-up order (for a sheet with a list: the
 * sheet, then the list); a finger moving down offers its delta in the reverse
 * order. Each consumer's `drag` applies what fits and returns the rest to the
 * next; the last one takes what remains through its rubber band. A delta no
 * consumer takes is dropped: a touch never chains to the page.
 */
import type { ScrollModel } from '@freestylejs/ani-gesture'

/** What the handoff needs of a scroll axis: `ScrollModel` itself, or a stand-in in a test. */
export type ScrollAxis = Pick<
    ScrollModel,
    | 'offset'
    | 'settled'
    | 'drag'
    | 'release'
    | 'stop'
    | 'step'
    | 'set'
    | 'setBounds'
>

/** One consumer of the finger's vertical travel. */
export interface Consumer {
    readonly model: ScrollAxis
    /**
     * `1` when the model's offset grows as the finger moves down (a sheet's
     * top), `-1` when it grows as the finger moves up (a list's `scrollTop`).
     */
    readonly sign: 1 | -1
}

/** How one finger increment was shared (finger px, signed like the increment). */
export interface Allocation {
    /** Per consumer (in the consumers' own order), the part taken inside its bounds. */
    readonly taken: readonly number[]
    /** The part the last consumer took past its bound (through its rubber band). */
    readonly overscroll: number
    /** The consumer that took the last non-zero part of this increment, or −1. */
    readonly taker: number
}

/** The order in which `delta` is offered: finger up as listed, finger down reversed. */
export function handoffOrder(count: number, delta: number): number[] {
    const order = Array.from({ length: count }, (_, i) => i)
    return delta < 0 ? order : order.reverse()
}

/**
 * Offers the finger increment `delta` (px, positive down) to `consumers` in
 * the handoff order. Every consumer but the last takes what fits inside its
 * bounds; the last takes what fits, then the rest past its bound
 * (`drag(rest, { overscroll: true })`), which is the overscroll. Consumed
 * plus overscroll equals `delta` (G-7.2 property 1).
 */
export function allocate(
    consumers: readonly Consumer[],
    delta: number
): Allocation {
    const taken = consumers.map(() => 0)
    let overscroll = 0
    let taker = -1
    if (delta === 0 || consumers.length === 0)
        return { taken, overscroll, taker }
    const order = handoffOrder(consumers.length, delta)
    let rest = delta
    order.forEach((index, at) => {
        const { model, sign } = consumers[index]!
        const before = rest
        rest = sign * model.drag(sign * rest)
        if (before !== rest) {
            taken[index] = before - rest
            taker = index
        }
        if (at === order.length - 1 && rest !== 0) {
            model.drag(sign * rest, { overscroll: true })
            overscroll = rest
            rest = 0
            taker = index
        }
    })
    return { taken, overscroll, taker }
}

/** How one consumer leaves a drag at the lift (G-7.2). */
export type Lift =
    /** It took the last non-zero part: the finger's velocity, in its own units. */
    | { readonly kind: 'fling'; readonly velocity: number }
    /** Another consumer took the last part. */
    | { readonly kind: 'stop' }
    /** No consumer took anything (a press without a drag, or a cancel). */
    | { readonly kind: 'rest' }

const STOP: Lift = Object.freeze({ kind: 'stop' })
const REST: Lift = Object.freeze({ kind: 'rest' })

/**
 * The lift of each consumer (G-7.2): the consumer that took the last
 * non-zero delta of the drag flings with the finger's velocity (px/s,
 * positive down) in its own units; the others stop. With no taker, every
 * consumer rests.
 */
export function liftsOf(
    consumers: readonly Consumer[],
    taker: number,
    velocity: number
): Lift[] {
    return consumers.map(({ sign }, index) =>
        taker < 0
            ? REST
            : index === taker
              ? { kind: 'fling', velocity: sign * velocity }
              : STOP
    )
}

/**
 * A scroll model's lift: a fling releases it with the velocity, a stop
 * freezes it, a rest releases it at 0 so one left past a bound still returns.
 */
export function liftModel(model: ScrollAxis, lift: Lift, now: number): void {
    if (lift.kind === 'stop') model.stop()
    else model.release(lift.kind === 'fling' ? lift.velocity : 0, now)
}

/** The release (G-7.2) of plain scroll models: {@link liftsOf}, each applied by {@link liftModel}. */
export function releaseConsumers(
    consumers: readonly Consumer[],
    taker: number,
    velocity: number,
    now: number
): void {
    liftsOf(consumers, taker, velocity).forEach((lift, index) =>
        liftModel(consumers[index]!.model, lift, now)
    )
}
