import { describe, expect, it } from 'vitest'
import { settleOracle, springOracle } from './oracle'

/**
 * The independent oracle's own proof: its analytic settle time agrees with a
 * dense scan of its closed-form oscillator, for every damping regime and with a
 * launch velocity (the underdamped speed envelope depends on it).
 */
function scannedSettle(
    D: number,
    b: number,
    x0: number,
    v0: number,
    posTol = 0.1,
    speedTol = 1
): number {
    const step = 1e-4
    let last = 0
    for (let t = 0; t <= 20; t += step) {
        const { d, v } = springOracle(D, b, x0, v0, t)
        if (Math.abs(d) > posTol || Math.abs(v) > speedTol) last = t
    }
    return last
}

describe('settleOracle', () => {
    const cases: [string, number, number, number, number][] = [
        [
            'underdamped, launch velocity against the offset',
            0.45,
            0.3,
            120,
            -900,
        ],
        ['underdamped, launch velocity with the offset', 0.5, 0.4, -80, -1200],
        ['underdamped, velocity only', 0.4, 0.25, 0, 1500],
        ['underdamped, offset only', 0.45, 0.2, 200, 0],
        ['critically damped, launch velocity', 0.45, 0, 150, -700],
        ['overdamped, launch velocity', 0.5, -0.4, 90, 600],
    ]
    for (const [name, D, b, x0, v0] of cases) {
        it(name, () => {
            const scanned = scannedSettle(D, b, x0, v0)
            expect(scanned).toBeGreaterThan(0)
            // the scan brackets the last violation within one step
            expect(Math.abs(settleOracle(D, b, x0, v0) - scanned)).toBeLessThan(
                2e-4
            )
        })
    }
})
