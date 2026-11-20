import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ManualClock } from '~/ani/core/__tests__/manual_clock'
import { type AnimationNode, ani, parallel, sequence, stagger } from '~/nodes'
import { type TimingFunction, timing } from '~/timing'
import { rafTimeline } from '../timeline'

// A simple linear timing function for predictable tests
const linear: TimingFunction = timing.linear()

describe('Timeline Controller', () => {
    // Hand-driven clock: `clock.tick(dt)` advances every subscriber
    let clock: ManualClock

    beforeEach(() => {
        clock = new ManualClock()
    })

    it('should correctly calculate total duration upon creation', () => {
        const root = sequence([
            ani({ to: [1], duration: 1, timing: linear }),
            parallel([
                ani({ to: [1], duration: 2, timing: linear }),
                ani({ to: [1], duration: 1, timing: linear }),
            ]),
        ])
        const line = rafTimeline(root)
        // 1 (sequence) + 2 (longest in parallel) = 3
        expect(line.duration).toBe(3)
    })

    it('should play a simple sequence animation', () => {
        const root = sequence([
            ani({ to: [100], duration: 1, timing: linear }),
            ani({ to: [200], duration: 1, timing: linear }),
        ])
        const line = rafTimeline(root, { clock })
        const onUpdate = vi.fn()
        line.onUpdate(onUpdate)

        line.play({ from: [0] })
        expect(onUpdate).toHaveBeenCalledWith({
            state: [0],
            status: 'PLAYING',
        })

        clock.tick(0.5) // Halfway through first segment
        expect(onUpdate).toHaveBeenCalledWith({
            state: [50],
            status: 'PLAYING',
        })

        clock.tick(0.5) // End of first segment
        expect(onUpdate).toHaveBeenCalledWith({
            state: [100],
            status: 'PLAYING',
        })

        clock.tick(1) // End of second segment: one ENDED notification
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: [200],
            status: 'ENDED',
        })
    })

    it('should handle parallel animations with last-write-wins precedence', () => {
        const root = parallel([
            // race conflicts -> x/y removed
            ani({ to: { x: 100, y: 50 }, duration: 1, timing: linear }),
            ani({ to: { y: 100 }, duration: 1, timing: linear }),

            // race conflict -> last-write wins
            ani({ to: { x: 200 }, duration: 1, timing: linear }),
        ])

        // >> x = 200 / y = 100 wins
        const line = rafTimeline(root, { clock })
        const onUpdate = vi.fn()
        line.onUpdate((a) => {
            onUpdate(a)
        })

        line.play({ from: { x: 0, y: 0 } })
        expect(onUpdate).toHaveBeenCalledWith({
            state: { x: 0, y: 0 },
            status: 'PLAYING',
        })

        clock.tick(0.5)
        expect(onUpdate).toHaveBeenCalledWith({
            state: { x: 100, y: 50 },
            status: 'PLAYING',
        })

        clock.tick(0.5)
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: { x: 200, y: 100 },
            status: 'ENDED',
        })
    })

    it('should correctly capture from state in a stagger', () => {
        const root = stagger(
            [
                ani({ to: [100], duration: 1, timing: linear }), // 0s -> 1s
                ani({ to: [200], duration: 1, timing: linear }), // 0.75s -> 1.75s
            ],
            { offset: 0.75 }
        )
        const line = rafTimeline(root, { clock })
        const onUpdate = vi.fn()
        line.onUpdate((arg) => {
            onUpdate(arg)
        })

        line.play({ from: [0] })

        clock.tick(0.25)
        expect(onUpdate).toHaveBeenCalledWith({
            state: [25],
            status: 'PLAYING',
        })

        clock.tick(0.25)
        expect(onUpdate).toHaveBeenCalledWith({
            state: [50],
            status: 'PLAYING',
        })

        clock.tick(0.25)
        expect(onUpdate).toHaveBeenCalledWith({
            state: [75],
            status: 'PLAYING',
        })

        // 1s: the 2nd segment started at 0.75s from the 1st one's value then
        // (75), a fixed snapshot: 75 + (200 - 75) * 0.25 = 106.25
        clock.tick(0.25)
        expect(onUpdate).toHaveBeenCalledWith({
            state: [106.25],
            status: 'PLAYING',
        })
    })

    it('should pause and resume correctly', () => {
        const root = ani({ to: [100], duration: 2, timing: linear })
        const line = rafTimeline(root, { clock })
        const onUpdate = vi.fn()
        line.onUpdate(onUpdate)

        line.play({ from: [0] })
        clock.tick(0.5)
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: [25],
            status: 'PLAYING',
        })

        line.pause()
        clock.tick(1) // Time passes, but animation is paused
        expect(onUpdate).toHaveBeenCalledTimes(2) // play() + first tick

        line.resume()
        clock.tick(0.5) // Animation continues
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: [50],
            status: 'PLAYING',
        })
    })

    it('should seek to a position correctly', () => {
        const root = sequence([
            ani({ to: [100], duration: 1, timing: linear }),
            ani({ to: [0], duration: 1, timing: linear }),
        ])
        const line = rafTimeline(root, { clock })
        const onUpdate = vi.fn()
        line.onUpdate(onUpdate)

        line.play({ from: [0] }) // Must play once to set initial state

        line.seek(1.5)
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: [50],
            status: 'PAUSED',
        })

        line.seek(0.5)
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: [50],
            status: 'PAUSED',
        })

        line.seek(2)
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: [0],
            status: 'PAUSED',
        })
    })

    it('should resume correctly after a seek', () => {
        const root = ani({ to: [100], duration: 2, timing: linear })
        const line = rafTimeline(root, { clock })
        const onUpdate = vi.fn()
        line.onUpdate(onUpdate)

        line.play({ from: [0] })
        line.seek(1)
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: [50],
            status: 'PAUSED',
        })

        line.resume()
        clock.tick(0.5) // Advance time by 0.5s from the 1s mark
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: [75],
            status: 'PLAYING',
        })
    })

    it('should handle zero-duration segments correctly', () => {
        const root = sequence([
            ani({ to: { y: 0 }, duration: 1, timing: linear }),
            ani({ to: { y: 200 }, duration: 0, timing: linear }), // Jumps instantly
            ani({ to: { y: 200 }, duration: 1, timing: linear }),
        ])
        const line = rafTimeline(root, { clock })
        const onUpdate = vi.fn()
        line.onUpdate((a) => {
            onUpdate(a)
        })

        expect(line.duration).toBe(2)

        line.play({ from: { y: 0 } })
        expect(onUpdate).toHaveBeenCalledWith({
            state: { y: 0 },
            status: 'PLAYING',
        })

        clock.tick(1.0)
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: { y: 200 },
            status: 'PLAYING',
        })

        clock.tick(0.5)
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: { y: 200 },
            status: 'PLAYING',
        })
    })

    it('should resolve property conflicts in parallel nodes using last-write-wins', () => {
        const root = parallel([
            ani({
                to: { x: 100, y: 100, z: 0 },
                duration: 1,
                timing: linear,
            }),
            ani({ to: { y: 200, z: 200 }, duration: 1, timing: linear }),
            ani({ to: { z: 300 }, duration: 1, timing: linear }),
        ])

        const line = rafTimeline(root, { clock })
        const onUpdate = vi.fn()
        line.onUpdate(onUpdate)

        line.play({ from: { x: 0, y: 0, z: 0 } })

        clock.tick(1)
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: { x: 100, y: 200, z: 300 },
            status: 'ENDED',
        })
    })

    it('should propagate state correctly through a sequence of parallel blocks', () => {
        const root = sequence([
            parallel([
                ani({
                    to: { x: 100, y: 200 },
                    duration: 1,
                    timing: linear,
                }),
                ani({ to: { y: 200 }, duration: 1, timing: linear }),
            ]),
            parallel([
                ani({ to: { x: 0, y: 100 }, duration: 1, timing: linear }),
                ani({ to: { y: 100 }, duration: 1, timing: linear }),
            ]),
        ])
        const line = rafTimeline(root, { clock })
        const onUpdate = vi.fn()
        line.onUpdate(onUpdate)

        line.play({ from: { x: 0, y: 0 } })
        expect(line.duration).toBe(2)

        clock.tick(1)
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: { x: 100, y: 200 },
            status: 'PLAYING',
        })

        clock.tick(0.5)
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: { x: 50, y: 150 },
            status: 'PLAYING',
        })
    })

    it('should seek and resume correctly in a complex nested timeline', () => {
        const root: AnimationNode<{ a: number; b: number }> = sequence([
            stagger(
                [
                    ani({
                        to: { a: 10, b: 0 },
                        duration: 0.5,
                        timing: linear,
                    }),
                    ani({ to: { b: 20 }, duration: 0.5, timing: linear }),
                ],
                { offset: 0.2 }
            ),
            parallel([
                ani({ to: { a: 0, b: 0 }, duration: 1, timing: linear }),
                ani({ to: { b: 0 }, duration: 1, timing: linear }),
            ]),
        ])
        const line = rafTimeline(root, { clock })
        const onUpdate = vi.fn()
        line.onUpdate(onUpdate)

        expect(line.duration).toBeCloseTo(1.7)

        line.play({ from: { a: 0, b: 0 } })
        line.seek(1.25)
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: { a: 4.5, b: 9 },
            status: 'PAUSED',
        })

        line.resume()
        clock.tick(0.25) // t=1.5
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: { a: 2, b: 4 },
            status: 'PLAYING',
        })
    })

    it('should handle empty composition nodes gracefully', () => {
        const root = sequence([
            ani({ to: [100], duration: 1, timing: linear }),
            parallel([]),
            stagger([], { offset: 0.1 }),
            sequence([]),
            ani({ to: [200], duration: 1, timing: linear }),
        ])
        const line = rafTimeline(root, { clock })
        const onUpdate = vi.fn()
        line.onUpdate(onUpdate)

        expect(line.duration).toBe(2)

        line.play({ from: [0] })
        clock.tick(1)
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: [100],
            status: 'PLAYING',
        })
        clock.tick(1)
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: [200],
            status: 'ENDED',
        })
    })

    it('should reset and play again with a different from state', () => {
        const root = ani({ to: [100], duration: 1, timing: linear })
        const line = rafTimeline(root, { clock })
        const onUpdate = vi.fn()
        line.onUpdate(onUpdate)

        line.play({ from: [0] })
        clock.tick(0.5)
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: [50],
            status: 'PLAYING',
        })
        line.pause()

        line.play({ from: [1000] })
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: [1000],
            status: 'PLAYING',
        })
        clock.tick(0.5)
        expect(onUpdate).toHaveBeenLastCalledWith({
            state: [550],
            status: 'PLAYING',
        })
    })

    it('should not have transitionTo method for non-state nodes', () => {
        const root = ani({ to: { x: 1 }, duration: 1 })
        const line = rafTimeline(root, { clock })
        // @ts-expect-error transitionTo should not exist
        expect(line.transitionTo).toBeUndefined()
    })

    describe('`ENDED` state behavior', () => {
        it('should have status "ENDED" and hold the final state upon completion', () => {
            const root = ani({ to: [100], duration: 1, timing: linear })
            const line = rafTimeline(root, { clock })
            const onUpdate = vi.fn()
            line.onUpdate(onUpdate)

            line.play({ from: [0] })
            clock.tick(1)

            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [100],
                status: 'ENDED',
            })

            // Further ticks should not trigger updates
            const callCount = onUpdate.mock.calls.length
            clock.tick(1)
            expect(onUpdate).toHaveBeenCalledTimes(callCount)
        })

        it('should return the final state as value after ending', () => {
            const root = ani({ to: { x: 50 }, duration: 1, timing: linear })
            const line = rafTimeline(root, { clock })

            expect(line.value).toBeNull()

            line.play({ from: { x: 0 } })
            clock.tick(1)

            expect(line.value).toEqual({ x: 50 })
        })

        it('should allow seeking after the timeline has ended', () => {
            const root = ani({ to: [100], duration: 1, timing: linear })
            const line = rafTimeline(root, { clock })
            const onUpdate = vi.fn()
            line.onUpdate(onUpdate)

            line.play({ from: [0] })
            clock.tick(1)
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [100],
                status: 'ENDED',
            })

            line.seek(0.5)
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [50],
                status: 'PAUSED',
            })
        })

        it('should allow playing a new animation after the previous one has ended', () => {
            const root = ani({ to: [100], duration: 1, timing: linear })
            const line = rafTimeline(root, { clock })
            const onUpdate = vi.fn()
            line.onUpdate(onUpdate)

            // First run
            line.play({ from: [0] })
            clock.tick(1)
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [100],
                status: 'ENDED',
            })

            // Second run
            line.play({ from: [500] })
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [500],
                status: 'PLAYING',
            })

            clock.tick(0.5)
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [300], // 500 + (100 - 500) * 0.5
                status: 'PLAYING',
            })
        })
    })

    describe('Dynamic Keyframes', () => {
        it('should override default `to` values when keyframes are provided', () => {
            const root = sequence([
                ani({ to: { x: 100 }, duration: 1, timing: linear }),
                ani({ to: { x: 200 }, duration: 1, timing: linear }),
            ])
            const line = rafTimeline(root, { clock })
            const onUpdate = vi.fn()
            line.onUpdate(onUpdate)

            line.play({
                from: { x: 0 },
                keyframes: [{ x: 1000 }, { x: 2000 }],
            })

            clock.tick(1)
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: { x: 1000 },
                status: 'PLAYING',
            })

            clock.tick(1)
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: { x: 2000 },
                status: 'ENDED',
            })
        })

        it('should throw an error if the number of keyframes does not match the number of segments', () => {
            const root = sequence([
                ani({ to: { x: 100 }, duration: 1 }),
                ani({ to: { x: 200 }, duration: 1 }),
            ])
            const line = rafTimeline(root, { clock })

            const playWithWrongKeyframes = () => {
                line.play({
                    from: { x: 0 },
                    keyframes: [{ x: 1000 }],
                })
            }

            expect(playWithWrongKeyframes).toThrow(
                '[Timeline] Keyframe mismatch: Expected 2, received 1.'
            )
        })

        it('should end immediately when duration is overridden to zero', () => {
            const root = ani({ to: [100], duration: 1, timing: linear })
            const line = rafTimeline(root, { clock })
            const onUpdate = vi.fn()
            line.onUpdate(onUpdate)

            line.play({
                from: [0],
                durations: [0],
            })

            clock.tick(0.01)
            expect(line.duration).toBe(0)
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [100],
                status: 'ENDED',
            })
        })
    })

    describe('Repeat Behavior', () => {
        it('should treat repeat as additional runs after the first play', () => {
            const root = ani({ to: [100], duration: 1, timing: linear })
            const line = rafTimeline(root, { clock })
            const onUpdate = vi.fn()
            line.onUpdate(onUpdate)

            line.play({ from: [0], repeat: 1 })

            // End first run -> starts second run immediately: one
            // notification per frame, with the post-wrap value.
            onUpdate.mockClear()
            clock.tick(1)
            expect(onUpdate).toHaveBeenCalledTimes(1)
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [0],
                status: 'PLAYING',
            })

            // End second run.
            clock.tick(1)
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [100],
                status: 'ENDED',
            })
        })
    })

    describe('Delay Behavior', () => {
        it('should delay the start of the animation', () => {
            const root = ani({ to: [100], duration: 1, timing: linear })
            const line = rafTimeline(root, { clock })
            const onUpdate = vi.fn()
            line.onUpdate(onUpdate)

            line.play({ from: [0], delay: 0.5 })

            // Initial state should be set immediately
            expect(onUpdate).toHaveBeenCalledWith({
                state: [0],
                status: 'PLAYING',
            })

            // During the delay, state should not change
            clock.tick(0.25)
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [0],
                status: 'PLAYING',
            })

            // Delay finishes exactly on this frame; state stays at start.
            clock.tick(0.25)
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [0],
                status: 'PLAYING',
            })

            // After delay, animation starts
            clock.tick(0.5) // Halfway through animation
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [50],
                status: 'PLAYING',
            })

            clock.tick(0.5) // Animation finishes
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [100],
                status: 'ENDED',
            })
        })

        it('should handle a delay of zero correctly', () => {
            const root = ani({ to: [100], duration: 1, timing: linear })
            const line = rafTimeline(root, { clock })
            const onUpdate = vi.fn()
            line.onUpdate(onUpdate)

            line.play({ from: [0], delay: 0 }), clock.tick(0.5)
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [50],
                status: 'PLAYING',
            })
        })

        it('should pause and resume during the delay period', () => {
            const root = ani({ to: [100], duration: 1, timing: linear })
            const line = rafTimeline(root, { clock })
            const onUpdate = vi.fn()
            line.onUpdate(onUpdate)

            line.play({ from: [0], delay: 1 })

            clock.tick(0.5) // Halfway through delay
            line.pause()

            // Tick while paused, nothing should happen
            const callCount = onUpdate.mock.calls.length
            clock.tick(1)
            expect(onUpdate).toHaveBeenCalledTimes(callCount)

            line.resume()
            clock.tick(0.25) // Tick for half of the remaining delay
            expect(onUpdate).toHaveBeenCalledTimes(callCount) // Still in delay

            clock.tick(0.25) // Remaining delay finishes
            clock.tick(0.5) // Animation is halfway
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [50],
                status: 'PLAYING',
            })
        })

        it('should reset correctly during the delay period', () => {
            const root = ani({ to: [100], duration: 1, timing: linear })
            const line = rafTimeline(root, { clock })
            const onUpdate = vi.fn()
            line.onUpdate(onUpdate)

            line.play({ from: [0], delay: 1 })
            clock.tick(0.5)

            line.reset()
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [],
                status: 'IDLE',
            })

            // Ensure clock subscription is removed
            const callCount = onUpdate.mock.calls.length
            clock.tick(1)
            expect(onUpdate).toHaveBeenCalledTimes(callCount)
        })

        it('should bypass the delay when seeking', () => {
            const root = ani({ to: [100], duration: 1, timing: linear })
            const line = rafTimeline(root, { clock })
            const onUpdate = vi.fn()
            line.onUpdate(onUpdate)

            line.play({ from: [0], delay: 1 })
            line.seek(0.5)

            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [50],
                status: 'PAUSED',
            })

            // Resuming after seek must not re-apply the pending delay.
            line.resume()
            clock.tick(0.1)
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [60],
                status: 'PLAYING',
            })
        })

        it('should only apply the delay on the first run, not on repetitions', () => {
            const root = ani({ to: [100], duration: 1, timing: linear })
            const line = rafTimeline(root, { clock })
            const onUpdate = vi.fn()
            line.onUpdate(onUpdate)

            line.play({ from: [0], delay: 0.5, repeat: 1 })

            // Initial delay
            clock.tick(0.5)

            // First run: the wrap frame notifies once, post-wrap
            onUpdate.mockClear()
            clock.tick(1)
            expect(onUpdate).toHaveBeenCalledTimes(1)
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [0],
                status: 'PLAYING',
            })

            // Second run should start immediately (no extra delay).
            clock.tick(0.5)
            expect(onUpdate).toHaveBeenLastCalledWith({
                state: [50],
                status: 'PLAYING',
            })
        })
    })
})

// API.md "Errors" (`ANI_INVALID_CONFIG`: a wrong `play` config: shape,
// `velocity`) and rafTimeline lifecycle: "`play()` throws synchronously for
// malformed configs (... array/record mismatch, record `timing` missing a
// property ...). The timeline stays untouched."
describe('rafTimeline: invalid play() config (ANI_INVALID_CONFIG)', () => {
    function rejected(run: () => unknown): { error: unknown } {
        try {
            run()
        } catch (error) {
            return { error }
        }
        return { error: undefined }
    }

    it('rejects a record velocity for an array from', () => {
        const clock = new ManualClock()
        const t = rafTimeline(ani({ to: [100], duration: 1, timing: linear }), {
            clock,
        })
        const { error } = rejected(() =>
            t.play({ from: [0], velocity: { x: 1 } as never })
        )
        expect(error).toBeInstanceOf(TypeError)
        expect((error as { code?: string }).code).toBe('ANI_INVALID_CONFIG')
        expect(t.status).toBe('IDLE')
        expect(clock.size).toBe(0)
    })

    it('rejects an array timing with no function for an animated value', () => {
        const clock = new ManualClock()
        const t = rafTimeline(
            ani({ to: [1, 2], duration: 1, timing: [linear] as never }),
            { clock }
        )
        const { error } = rejected(() => t.play({ from: [0, 0] }))
        expect(error).toBeInstanceOf(TypeError)
        expect((error as { code?: string }).code).toBe('ANI_INVALID_CONFIG')
        expect(t.status).toBe('IDLE')
        expect(t.value).toBeNull()
        expect(clock.size).toBe(0)
    })
})

// API.md "Errors": a count that differs is a `RangeError`, a structure that
// differs (array vs record, another key set, another lane count between a
// segment and `from`) a `TypeError`. The count rule is `keyframes` /
// `durations` against the nodes and a group `from` array against the target
// count (group.test.ts).
describe('rafTimeline: a structure that differs is a TypeError (ANI_INVALID_CONFIG)', () => {
    it.each([
        ['an array to with a record from', { to: [1] }, { x: 0 }],
        ['a record to with an array from', { to: { x: 1 } }, [0]],
        ['an array to with another lane count than from', { to: [1] }, [0, 0]],
        ['a property missing from from', { to: { x: 1, y: 1 } }, { x: 0 }],
    ])('rejects %s', (_, props, from) => {
        const t = rafTimeline(
            ani({ ...props, duration: 1, timing: timing.linear() } as never),
            { clock: new ManualClock() }
        )
        let caught: unknown
        try {
            t.play({ from: from as never })
        } catch (error) {
            caught = error
        }
        expect(caught).toBeInstanceOf(TypeError)
        expect(caught).not.toBeInstanceOf(RangeError)
        expect((caught as { code?: string }).code).toBe('ANI_INVALID_CONFIG')
        expect(t.status).toBe('IDLE')
    })
})

// API.md "Errors": a wrong type is a `TypeError`, a value out of range a
// `RangeError`; `ANI_INVALID_CONFIG` covers a wrong `play` config (`keyframes`,
// `durations`) and the seek time; invalid input throws synchronously and
// changes nothing.
describe('rafTimeline: error classes and play overrides', () => {
    const lin = timing.linear()
    function thrown(run: () => unknown): [string, string | undefined] | null {
        try {
            run()
        } catch (error) {
            return [
                (error as Error).constructor.name,
                (error as { code?: string }).code,
            ]
        }
        return null
    }

    const make = () =>
        rafTimeline(ani({ to: { x: 1 }, duration: 1, timing: lin }), {
            clock: new ManualClock(),
        })

    it('rejects a string seek time with a TypeError and changes nothing', () => {
        const t = make()
        t.play({ from: { x: 0 } })
        const before = t.value
        expect(thrown(() => t.seek('1' as never))).toEqual([
            'TypeError',
            'ANI_INVALID_CONFIG',
        ])
        expect(t.status).toBe('PLAYING')
        expect(t.value).toEqual(before)
    })

    it.each([
        ['durations: [-1]', { durations: [-1] }, 'RangeError'],
        ['durations: [NaN]', { durations: [Number.NaN] }, 'RangeError'],
        ['durations: ["1"]', { durations: ['1'] }, 'TypeError'],
        ['durations: [1, 1] (length)', { durations: [1, 1] }, 'RangeError'],
        ['durations: 1 (not an array)', { durations: 1 }, 'TypeError'],
        [
            'keyframes: [{ x: NaN }]',
            { keyframes: [{ x: Number.NaN }] },
            'RangeError',
        ],
        ['keyframes: [{ x: "1" }]', { keyframes: [{ x: '1' }] }, 'TypeError'],
        ['keyframes: [5]', { keyframes: [5] }, 'TypeError'],
        ['keyframes: [] (length)', { keyframes: [] }, 'RangeError'],
    ])('rejects play({ %s }) as ANI_INVALID_CONFIG and changes nothing', (_, override, kind) => {
        const t = make()
        expect(
            thrown(() => t.play({ from: { x: 0 }, ...(override as object) }))
        ).toEqual([kind, 'ANI_INVALID_CONFIG'])
        expect(t.status).toBe('IDLE')
        expect(t.value).toBeNull()
    })

    it('still accepts valid overrides and "keep"', () => {
        const t = make()
        expect(() =>
            t.play({
                from: { x: 0 },
                keyframes: [{ x: 2 }],
                durations: ['keep'],
            })
        ).not.toThrow()
        expect(t.status).toBe('PLAYING')
    })
})
