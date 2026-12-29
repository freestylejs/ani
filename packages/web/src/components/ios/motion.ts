import { ani, type Clock, type Transition } from '@freestylejs/ani-core'

/**
 * The beds' motion vocabulary: SwiftUI's spring, in which the islandcn tables
 * and the UIKit references are written. It maps onto Ani's one spring
 * (`ani.spring({ duration, bounce })`) by the docs table: `response` is
 * `duration`, `dampingFraction ζ` is `bounce = 1 − ζ` up to critical damping
 * and `1/ζ − 1` past it. Design data, not a library input.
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

/** A SwiftUI spring as a way of moving. */
export const swift = (config: SwiftSpring): Transition =>
    ani.spring({
        duration: config.response,
        bounce: bounceOf(config.dampingFraction),
    })

/** What takes a spring's place under reduced motion: there after `duration` s, with no overshoot. */
export const eased = (duration: number): Transition =>
    ani.curve({ duration, ease: smootherstep })

const smootherstep = (u: number): number => u * u * u * (u * (6 * u - 15) + 10)

/**
 * Who draws a bed: the browser by itself, wherever the clock's time is the
 * page's. A clock of a test, one that is paused or runs at another speed
 * draws every frame itself. It is asked once, when the bed is made.
 */
export const engineOf = (clock: Clock) =>
    clock.onDocumentTimeline && typeof KeyframeEffect === 'function'
        ? ani.browser
        : undefined
