import {
    type Channel,
    type ChannelMotion,
    type ChannelState,
    JUMP,
    physics,
    type Spring,
} from '@freestylejs/ani-core'

/**
 * The beds' motion vocabulary: SwiftUI's spring, in which the islandcn tables
 * and the UIKit references are written. It maps onto Ani's one spring
 * vocabulary (`{ duration, bounce }`, core ARCHITECTURE C-3.1) by the docs
 * table: `response` is `duration`, `dampingFraction ζ` is `bounce = 1 − ζ` up
 * to critical damping and `1/ζ − 1` past it. Design data, not a library input.
 */

/** SwiftUI `.spring(response:dampingFraction:)`: `response` is the undamped period (s). */
export interface SwiftSpring {
    readonly response: number
    readonly dampingFraction: number
}

export interface DelayedSwiftSpring extends SwiftSpring {
    readonly delay: number
}

/** Ani's `bounce` for a damping fraction (the SwiftUI table of core C-3.1). */
export function bounceOf(dampingFraction: number): number {
    if (!(dampingFraction > 0) || !Number.isFinite(dampingFraction))
        throw new RangeError(
            `dampingFraction must be finite and > 0, got ${dampingFraction}`
        )
    return dampingFraction <= 1 ? 1 - dampingFraction : 1 / dampingFraction - 1
}

/** A channel motion on a SwiftUI spring, after `delay` seconds; a zero response lands at once. */
export function swiftSpring(config: SwiftSpring, delay = 0): ChannelMotion {
    if (config.response <= 0) return JUMP
    return {
        kind: 'spring',
        spring: {
            duration: config.response,
            bounce: bounceOf(config.dampingFraction),
        },
        delay,
    }
}

/** Ani's physical spring for a SwiftUI spring (what its channel legs evaluate). */
export function physicalOf(config: SwiftSpring): Spring {
    return physics.spring({
        duration: config.response,
        bounce: bounceOf(config.dampingFraction),
    })
}

/** A channel's value and velocity at `time` (a release or a fold reads both). */
export function stateOf(c: Channel, time: number): ChannelState {
    return { value: c.valueAt(time), velocity: c.velocityAt(time) }
}

/**
 * Heads `c` for `to` at `at`: from `from` when a change folds a state in (a
 * swell, a release), else from the drawn state (a command). The beds' fold is
 * optional; the two cases are core's `launch` and `retarget`.
 */
export function headFor(
    c: Channel,
    to: number,
    at: number,
    motion: ChannelMotion,
    from: ChannelState | undefined
): void {
    if (from) c.launch(to, at, motion, from)
    else c.retarget(to, at, motion)
}
