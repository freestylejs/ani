import { springOracle } from './oracle'

/**
 * Last exit from the position/speed tolerances for the A4 from-rest fixtures.
 * Scan the independent closed form backwards on a 0.1 ms grid (these fixtures
 * settle well inside 10 s), then bisect the final crossing. This numerical
 * fixture oracle is not the runtime's analytic settle algorithm.
 */
export function waapiSpringSettle(
    duration: number,
    bounce: number,
    displacement: number
): number {
    const outside = (t: number) => {
        const { d, v } = springOracle(duration, bounce, displacement, 0, t)
        return Math.abs(d) > 0.1 || Math.abs(v) > 1
    }
    const probes = 100_000
    const horizon = 10
    if (outside(horizon)) throw new Error('fixture exceeds settle cap')
    for (let i = probes - 1; i >= 0; i--) {
        let lo = (i * horizon) / probes
        if (!outside(lo)) continue
        let hi = ((i + 1) * horizon) / probes
        for (let j = 0; j < 64; j++) {
            const mid = (lo + hi) / 2
            if (outside(mid)) lo = mid
            else hi = mid
        }
        return hi
    }
    return 0
}
