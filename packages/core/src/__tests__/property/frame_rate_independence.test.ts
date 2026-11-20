import { describe, expect, it } from 'vitest'
import { rafTimeline } from '~/ani/raf/timeline'
import { createManualClock } from '../integration/manual_clock'
import type { AnimationRecord } from './gen'
import { caseMessage, generateTree, mulberry32 } from './gen'
import { announceSeeds, propertyRuns, snapshot } from './helpers'

/**
 * P2: the value at a wall-clock timestamp must not depend on the frame
 * slicing that produced it. The same tree is played at 60 fps, at 144 fps and
 * with seeded irregular frames; every schedule must land on the shared
 * timestamps and agree with a fresh `seek` there.
 */

const CASES = propertyRuns(200)
const BASE_SEED = 0xa42001
announceSeeds('frame_rate_independence', BASE_SEED, CASES)
/** Relative to the value's magnitude (time accumulation noise). */
const TOLERANCE = 1e-9

interface Schedule {
    label: string
    nextDelta: () => number
}

function playSchedule(
    node: Parameters<typeof rafTimeline>[0],
    from: AnimationRecord,
    times: readonly number[],
    schedule: Schedule
): AnimationRecord[] {
    const { clock, frame } = createManualClock()
    const line = rafTimeline(node, { clock })
    line.play({ from })
    const out: AnimationRecord[] = []
    let elapsed = 0
    for (const target of times) {
        while (elapsed < target) {
            const step = Math.min(schedule.nextDelta(), target - elapsed)
            if (!(step > 0)) break
            frame(step * 1000)
            elapsed += step
        }
        out.push(snapshot(line.value!))
    }
    return out
}

function seekAt(
    node: Parameters<typeof rafTimeline>[0],
    from: AnimationRecord,
    times: readonly number[]
): AnimationRecord[] {
    const { clock } = createManualClock()
    const line = rafTimeline(node, { clock })
    line.play({ from })
    return times.map((time) => {
        line.seek(time)
        return snapshot(line.value!)
    })
}

describe('P2: frame-rate independence', () => {
    it('agrees at shared timestamps for 60/144 fps and irregular frames', () => {
        for (let i = 0; i < CASES; i++) {
            const seed = BASE_SEED + i
            const rng = mulberry32(seed)
            const { node, keys, from } = generateTree(rng)
            const duration = node.duration
            // A tree of only zero-length segments has no positive shared
            // timestamp to compare; the frame schedules never advance.
            if (duration <= 0) continue

            const fractions: number[] = []
            for (let j = 0; j < 5; j++) {
                fractions.push(rng.range(0.03, 0.97))
            }
            fractions.sort((a, b) => a - b)
            const times = fractions.map((fraction) => fraction * duration)

            const reference = seekAt(node, from, times)
            const schedules: Array<{
                schedule: Schedule
                values: AnimationRecord[]
            }> = [
                {
                    schedule: { label: '60fps', nextDelta: () => 1 / 60 },
                    values: [],
                },
                {
                    schedule: { label: '144fps', nextDelta: () => 1 / 144 },
                    values: [],
                },
                {
                    schedule: {
                        label: 'irregular',
                        nextDelta: () => rng.range(0.008, 0.04),
                    },
                    values: [],
                },
            ]
            for (const entry of schedules) {
                entry.values = playSchedule(node, from, times, entry.schedule)
            }

            for (const key of keys) {
                for (const entry of schedules) {
                    for (let j = 0; j < times.length; j++) {
                        const message = caseMessage(
                            seed,
                            `key "${key}" at t=${times[j]} (${entry.schedule.label})`
                        )
                        const expected = reference[j]![key]!
                        const difference = Math.abs(
                            entry.values[j]![key]! - expected
                        )
                        // schedules reach a timestamp by different sums of
                        // frame deltas: the time differs in its last bits
                        expect(difference, message).toBeLessThanOrEqual(
                            TOLERANCE * Math.max(1, Math.abs(expected))
                        )
                    }
                }
            }
        }
    })
})
