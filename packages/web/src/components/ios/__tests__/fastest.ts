import { ani } from '@freestylejs/ani-core/next'
import { bounceOf, type SwiftSpring } from '../motion'

/** The steepest a spring moves a unit progress, per second. */
export function fastestOf({ response, dampingFraction }: SwiftSpring): number {
    const progress = ani.value({ p: 0 })
    const flight = progress.timeline(
        { p: 1 },
        ani.spring({ duration: response, bounce: bounceOf(dampingFraction) })
    )
    let fastest = 0
    let last = 0
    for (let t = 0.001; t <= 1; t += 0.001) {
        flight.seek(t)
        fastest = Math.max(fastest, Math.abs(progress.value.p - last) / 0.001)
        last = progress.value.p
    }
    progress.dispose()
    return fastest
}
