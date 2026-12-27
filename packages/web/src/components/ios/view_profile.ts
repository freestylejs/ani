import { ani } from '@freestylejs/ani-core/next'

/**
 * Fixed App Store snapshot choreography, calibrated against the PUBLIC live
 * example's native effects (2026-11-04). This is a finite sampled timing curve,
 * not a velocity-native layout spring or a second physics engine.
 * Core supplies every displacement and the time it settles.
 */
function profile(
    visualDuration: number,
    bounce: number,
    durationMs: number,
    timing: { handoff: number; scrimMs: number }
) {
    const progress = ani.value(
        { p: 0 },
        { tolerance: { position: 0.005, speed: 0.02 } }
    )
    const flight = progress.timeline(
        { p: 1 },
        ani.spring({ duration: visualDuration * 1.2, bounce })
    )
    const count = Math.ceil(durationMs / 10)
    const samples = Array.from({ length: count }, (_, index) => {
        const time = ((index / (count - 1)) * durationMs) / 1000
        flight.seek(time)
        const displacement = progress.value.p - 1
        return index === count - 1 || time >= flight.duration
            ? 1
            : Number((1 + displacement).toFixed(4))
    })
    progress.dispose()
    return Object.freeze({
        durationMs,
        samples: Object.freeze(samples),
        easing: `linear(${samples.join(',')})`,
        /** The part of the flight over which the leaving side fades out. */
        handoff: timing.handoff,
        /** The scrim's own fade, in ms. */
        scrimMs: timing.scrimMs,
    })
}
const OPEN = profile(0.4, 0.3, 650, { handoff: 0.35, scrimMs: 400 })
const CLOSED = profile(0.3, 0.2, 550, { handoff: 0.5, scrimMs: 350 })
export function storeViewProfile(open: boolean) {
    return open ? OPEN : CLOSED
}
