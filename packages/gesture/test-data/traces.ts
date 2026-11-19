/**
 * Pointer traces with closed-form release velocities: the estimator's
 * reference set (unit tests) and the browser replay case's paths
 * (tests/browser/cases/gesture.ts).
 *
 * They are synthetic, not recordings of a finger: each is a motion law sampled
 * at a real input cadence (60 Hz mouse, 120 Hz coalesced touch, irregular
 * intervals), and `expected` is the contract's value computed by hand from
 * the law under G-6.1: the mean velocity between the newest sample (the lift
 * included) and the oldest sample that is at least 8 ms and at most 32 ms older;
 * with none in that range, the nearest sample at least 8 ms older when it is at
 * most 100 ms older (the fallback); otherwise 0. Equal times keep the latest
 * position; a history keeps what is within 100 ms of the newest sample.
 *
 * This file is shared test data (`packages/gesture/test-data/`): not shipped,
 * and outside `src/__tests__`, the path no other package may import. The
 * browser replay case indexes this list (0 to 6) and counts 7 entries: the
 * order and the length are part of its contract. Further contract traces live
 * in `velocity.test.ts`.
 */
import type { PointerSample } from '../src/kinematics/velocity'
import type { Velocity } from '../src/types'

export interface PointerTrace {
    readonly name: string
    /** The press sample first, the lift sample last, moves between (event times, ms). */
    readonly samples: readonly PointerSample[]
    /** The release velocity the contract gives (px/s). */
    readonly expected: Velocity
}

function sampled(
    times: readonly number[],
    law: (t: number) => { x: number; y: number }
): PointerSample[] {
    return times.map((time) => ({ ...law(time), time }))
}

const range = (from: number, to: number, step: number): number[] => {
    const out: number[] = []
    for (let t = from; t <= to + 1e-9; t += step) out.push(t)
    return out
}

export const TRACES: readonly PointerTrace[] = [
    {
        // 0.625 px/ms to the right at a 16 ms mouse cadence. On a constant-speed
        // line every base sample gives the law's velocity (base t = 1208, span 32).
        name: 'steady-60hz-x',
        samples: sampled(range(1000, 1240, 16), (t) => ({
            x: 100 + 0.625 * (t - 1000),
            y: 300,
        })),
        expected: { x: 625, y: 0 },
    },
    {
        // (300, -400) px/s, 8 ms cadence (a coalesced 120 Hz-like stream); constant
        // velocity, so the 32 ms window (base t = 668) gives the law's value.
        name: 'steady-8ms-diagonal',
        samples: sampled(range(500, 700, 8), (t) => ({
            x: 50 + 0.3 * (t - 500),
            y: 400 - 0.4 * (t - 500),
        })),
        expected: { x: 300, y: -400 },
    },
    {
        // x = 0.01 t² (a = 0.02 px/ms² from rest), 10 ms cadence, lift at
        // t = 200. Spans from the lift: 10, 20, 30 are in the window, 40 is not,
        // so the base is t = 170. The mean velocity of x = 0.01 t² over [t1, t2]
        // is 0.01 (t1 + t2) = 0.01 · 370 = 3.7 px/ms. (The old 80 ms window gave
        // 3.2: that is the named mutation of velocity.test.ts.)
        name: 'accelerate-into-lift',
        samples: sampled(range(0, 200, 10), (t) => ({
            x: 0.01 * t * t,
            y: 0,
        })),
        expected: { x: 3700, y: 0 },
    },
    {
        // steady 1 px/ms down to y = 160 at t = 160, then the finger rests and the
        // lift comes at t = 260 at the same position (a mouse sends no moves
        // while still). The move at t = 160 is exactly 100 ms older: kept by the
        // memory rule, outside the 32 ms window, so the fallback uses it, and
        // the displacement from it is 0: 0 / 0.1 s = 0.
        name: 'rest-before-lift',
        samples: [
            ...sampled(range(0, 160, 16), (t) => ({ x: 20, y: t })),
            { x: 20, y: 160, time: 260 },
        ],
        expected: { x: 0, y: 0 },
    },
    {
        // moving left at 2 px/ms, reversing at t = 160 to +1 px/ms, 8 ms cadence,
        // lift at t = 200. Window: spans 8..32, base t = 168, which is already
        // past the reversal: x(168) = -320 + 8 = -312, x(200) = -320 + 40 = -280,
        // so 32 px / 32 ms = +1 px/ms. (An 80 ms window would have read the
        // reversal as -0.5 px/ms.)
        name: 'reversal-before-lift',
        samples: sampled(range(0, 200, 8), (t) =>
            t <= 160 ? { x: -2 * t, y: 0 } : { x: -320 + (t - 160), y: 0 }
        ),
        expected: { x: 1000, y: 0 },
    },
    {
        // irregular intervals; the newest move and the lift share a timer
        // bucket: the lift's position replaces it (x = 1.5 px/ms · t, lift at
        // t = 97 with x = 150 instead of 145.5). Spans from t = 97: 88 -> 9,
        // 79 -> 18, 66 -> 31 are in the window, 52 -> 45 is not: the base is
        // t = 66 (x = 99), so (150 - 99) px / 31 ms
        name: 'final-up-same-bucket',
        samples: [
            ...[0, 9, 17, 31, 44, 52, 66, 79, 88, 97].map((time) => ({
                x: 1.5 * time,
                y: 0,
                time,
            })),
            { x: 150, y: 0, time: 97 },
        ],
        expected: { x: (51 / 31) * 1000, y: 0 },
    },
    {
        // two events 5 ms apart: shorter than the 8 ms minimum span, so there
        // is no base sample at all (neither window nor fallback)
        name: 'too-short',
        samples: [
            { x: 0, y: 0, time: 0 },
            { x: 30, y: 0, time: 5 },
        ],
        expected: { x: 0, y: 0 },
    },
]
