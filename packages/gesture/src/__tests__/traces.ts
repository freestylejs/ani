/**
 * Pointer traces with closed-form release velocities: the estimator's
 * reference set (unit tests) and the browser replay case's paths
 * (tests/browser/cases/gesture.ts).
 *
 * They are synthetic, not recordings of a finger: each is a motion law sampled
 * at a real input cadence (60 Hz mouse, 120 Hz coalesced touch, irregular
 * intervals), and `expected` is the contract's value computed by hand from
 * the law: the mean velocity between the newest sample and the oldest sample
 * at most 80 ms older (and at least 8 ms older), the release event included.
 */
import type { PointerSample, Velocity } from '../velocity'

export interface PointerTrace {
    readonly name: string
    /** `pointerdown` first, `pointerup` last, moves between (event times, ms). */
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
        // 0.625 px/ms to the right at a 16 ms mouse cadence
        name: 'steady-60hz-x',
        samples: sampled(range(1000, 1240, 16), (t) => ({
            x: 100 + 0.625 * (t - 1000),
            y: 300,
        })),
        expected: { x: 625, y: 0 },
    },
    {
        // (300, -400) px/s, 8 ms cadence (a coalesced 120 Hz-like stream)
        name: 'steady-8ms-diagonal',
        samples: sampled(range(500, 700, 8), (t) => ({
            x: 50 + 0.3 * (t - 500),
            y: 400 - 0.4 * (t - 500),
        })),
        expected: { x: 300, y: -400 },
    },
    {
        // x = a t² / 2 from rest, a = 0.02 px/ms², lift at t = 200 ms (rel.):
        // mean velocity over [120, 200] = a · 160 ms = 3.2 px/ms
        name: 'accelerate-into-lift',
        samples: sampled(range(0, 200, 10), (t) => ({
            x: 0.01 * t * t,
            y: 0,
        })),
        expected: { x: 3200, y: 0 },
    },
    {
        // steady 1 px/ms down, then the finger rests 100 ms before the lift:
        // a mouse sends no moves while still, so only the lift is in the window
        name: 'rest-before-lift',
        samples: [
            ...sampled(range(0, 160, 16), (t) => ({ x: 20, y: t })),
            { x: 20, y: 160, time: 260 },
        ],
        expected: { x: 0, y: 0 },
    },
    {
        // moving left at 2 px/ms, reversing at t = 160 (rel.) to +1 px/ms;
        // window [120, 200]: x(120) = -240, x(200) = -320 + 40 = -280
        name: 'reversal-before-lift',
        samples: sampled(range(0, 200, 8), (t) =>
            t <= 160 ? { x: -2 * t, y: 0 } : { x: -320 + (t - 160), y: 0 }
        ),
        expected: { x: -500, y: 0 },
    },
    {
        // irregular intervals; the newest move and the lift share a timer
        // bucket: the lift's position replaces it (x = 1.5 px/ms · t, lift at
        // t = 97 with x = 150 instead of 145.5). Window from t = 17 (span 80):
        // (150 - 25.5) / 80 ms
        name: 'final-up-same-bucket',
        samples: [
            ...[0, 9, 17, 31, 44, 52, 66, 79, 88, 97].map((time) => ({
                x: 1.5 * time,
                y: 0,
                time,
            })),
            { x: 150, y: 0, time: 97 },
        ],
        expected: { x: ((150 - 25.5) / 80) * 1000, y: 0 },
    },
    {
        // two events 5 ms apart: shorter than the 8 ms minimum span
        name: 'too-short',
        samples: [
            { x: 0, y: 0, time: 0 },
            { x: 30, y: 0, time: 5 },
        ],
        expected: { x: 0, y: 0 },
    },
]
