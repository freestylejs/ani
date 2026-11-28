import { describe, expect, it } from 'vitest'
import type { ExecutionPlan, Groupable } from '~/ani/core/interface/core_types'
import { evaluatePlanAt } from '~/ani/core/plan_runtime'
import type { AnimationNode } from '~/nodes'
import {
    BezierTimingFunction,
    LinearTimingFunction,
    type TimingFunctionContext,
} from '~/timing'
import * as a from '../../../index'
import {
    compileToKeyframes,
    type WebAniKeyframe,
} from '../compiler/keyframe_compiler'

describe('WebAni Compiler', () => {
    const constructExecutionPlan = (
        rootNode: AnimationNode<Groupable>
    ): ExecutionPlan<Groupable> => {
        const plan: ExecutionPlan<Groupable> = []
        rootNode.construct(plan, 0)
        return plan
    }
    it('should compile a simple segment', () => {
        const node = a.ani({
            to: { translateX: 100 },
            duration: 1,
        })
        const initialFrom = { translateX: 0 }

        const keyframes = compileToKeyframes(
            constructExecutionPlan(node),
            initialFrom
        )

        expect(keyframes).toHaveLength(2)
        // offset 0
        expect(keyframes[0]!.offset).toBe(0)
        expect(keyframes[0]!['transform']).toBe('translateX(0px)')

        // offset 1
        expect(keyframes[1]!.offset).toBe(1)
        expect(keyframes[1]!['transform']).toBe('translateX(100px)')
    })

    it('should compile a sequence with offsets', () => {
        const node = a.sequence([
            a.ani({ to: { translateX: 100 }, duration: 1 }), // 0-1s
            a.ani({ to: { translateX: 200 }, duration: 1 }), // 1-2s
        ])
        const initialFrom = { translateX: 0 }

        const keyframes = compileToKeyframes(
            constructExecutionPlan(node),
            initialFrom
        )

        // Total duration = 2
        // Keyframes should be at:
        // t=0 (offset 0): x=0
        // t=1 (offset 0.5): x=100
        // t=2 (offset 1): x=200

        expect(keyframes).toHaveLength(3)
        expect(keyframes[0]).toMatchObject({
            offset: 0,
            transform: 'translateX(0px)',
        })
        expect(keyframes[1]).toMatchObject({
            offset: 0.5,
            transform: 'translateX(100px)',
        })
        expect(keyframes[2]).toMatchObject({
            offset: 1,
            transform: 'translateX(200px)',
        })
    })

    it('samples timing subclasses whose step method overrides a built-in', () => {
        const quadraticStep = (
            time: number,
            context: TimingFunctionContext
        ) => {
            const progress = Math.max(0, Math.min(time / context.duration, 1))
            return {
                value:
                    context.from + (context.to - context.from) * progress ** 2,
                endOfAnimation: time >= context.duration,
            }
        }

        class QuadraticLinear extends LinearTimingFunction {
            public override step(time: number, context: TimingFunctionContext) {
                return quadraticStep(time, context)
            }
        }

        class QuadraticBezier extends BezierTimingFunction {
            public constructor() {
                super({
                    p2: { x: 0.25, y: 0.1 },
                    p3: { x: 0.25, y: 1 },
                })
            }

            public override step(time: number, context: TimingFunctionContext) {
                return quadraticStep(time, context)
            }
        }

        for (const timing of [new QuadraticLinear(), new QuadraticBezier()]) {
            const plan = constructExecutionPlan(
                a.ani({ to: { opacity: 1 }, duration: 1, timing })
            )
            const frames = compileToKeyframes(plan, { opacity: 0 })
            const midpoint = frames.find((frame) => frame.offset === 0.5)

            expect(frames.length).toBeGreaterThan(2)
            expect(midpoint!.opacity).toBeCloseTo(
                evaluatePlanAt(plan, [0], ['opacity'], 0.5)[0]!
            )
            expect(midpoint!.opacity).toBeCloseTo(0.25)
        }

        const builtIn = compileToKeyframes(
            constructExecutionPlan(
                a.ani({
                    to: { opacity: 1 },
                    duration: 1,
                    timing: new LinearTimingFunction(),
                })
            ),
            { opacity: 0 }
        )
        expect(builtIn).toHaveLength(2)
        expect(builtIn[0]!.easing).toBe('linear')
    })

    it('rejects a resolver declaration that collides with keyframe offset', () => {
        const plan = constructExecutionPlan(
            a.ani({ to: { x: 10 }, duration: 1 })
        )

        expect(() =>
            compileToKeyframes(
                plan,
                { x: 0 },
                {
                    x: (value) => ({ key: 'offset', value }),
                }
            )
        ).toThrowError(
            expect.objectContaining({
                code: 'ANI_INVALID_OPTIONS',
                message: expect.stringContaining('offset'),
            })
        )

        const ordinary = compileToKeyframes(
            plan,
            { x: 0 },
            {
                x: (value) => ({ key: 'left', value: `${value}px` }),
            }
        )
        expect(ordinary.map((frame) => frame.offset)).toEqual([0, 1])
        expect(ordinary.map((frame) => frame.left)).toEqual(['0px', '10px'])
    })

    it('should compile a parallel block', () => {
        const node = a.parallel([
            a.ani({ to: { translateX: 100 }, duration: 1 }),
            a.ani({ to: { translateY: 100 }, duration: 1 }),
        ])
        const initialFrom = { translateX: 0, translateY: 0 }

        const keyframes = compileToKeyframes(
            constructExecutionPlan(node),
            initialFrom
        )

        // Total duration 1.
        // t=0: x=0, y=0
        // t=1: x=100, y=100

        expect(keyframes).toHaveLength(2)
        expect(keyframes[0]).toMatchObject({
            offset: 0,
            transform: 'translateX(0px) translateY(0px)',
        })
        expect(keyframes[1]).toMatchObject({
            offset: 1,
            transform: 'translateX(100px) translateY(100px)',
        })
    })

    it('should handle overlapping parallel animations (complex)', () => {
        // A: x -> 100 (0-2s)
        // B: y -> 100 (0.5-1.5s)
        const _node = a.parallel([
            a.ani({ to: { translateX: 100 }, duration: 2 }),
            a.delay(0.5), // Just to offset? No delay in parallel just extends duration.
            // Parallel children start at 0.
            // We need to use sequence inside parallel to offset B.
        ])

        const complexNode = a.parallel([
            a.ani({ to: { translateX: 200 }, duration: 2 }), // 0-2s
            a.sequence([
                a.delay(0.5),
                a.ani({ to: { translateY: 100 }, duration: 1 }), // 0.5-1.5s
            ]),
        ])
        const initialFrom = { translateX: 0, translateY: 0 }

        const keyframes = compileToKeyframes(
            constructExecutionPlan(complexNode),
            initialFrom
        )

        // Critical points:
        // 0 (start of all)
        // 0.5 (start of y)
        // 1.5 (end of y)
        // 2.0 (end of x)

        // Total duration: 2.0.

        // Expect 4 keyframes.
        expect(keyframes).toHaveLength(4)

        // t=0 (offset 0)
        expect(keyframes[0]!.offset).toBe(0)
        expect(keyframes[0]!['transform']).toContain('translateX(0px)')
        expect(keyframes[0]!['transform']).toContain('translateY(0px)')

        // t=0.5 (offset 0.25)
        // x should be interpolated (linear). 0->200 in 2s. At 0.5s -> 50.
        // y is 0.
        expect(keyframes[1]!.offset).toBe(0.25)
        expect(keyframes[1]!['transform']).toContain('translateX(50px)')
        expect(keyframes[1]!['transform']).toContain('translateY(0px)')

        // t=1.5 (offset 0.75)
        // x at 1.5s -> 150.
        // y at 1.5s -> 100 (finished).
        expect(keyframes[2]!.offset).toBe(0.75)
        expect(keyframes[2]!['transform']).toContain('translateX(150px)')
        expect(keyframes[2]!['transform']).toContain('translateY(100px)')

        // t=2.0 (offset 1.0)
        // x -> 200.
        // y -> 100 (remains).
        expect(keyframes[3]!.offset).toBe(1)
        expect(keyframes[3]!['transform']).toContain('translateX(200px)')
        expect(keyframes[3]!['transform']).toContain('translateY(100px)')
    })

    it('should extract bezier easing', () => {
        const node = a.ani({
            to: { translateX: 100 },
            duration: 1,
            timing: a.timing.bezier({
                p2: { x: 0.4, y: 0 },
                p3: { x: 0.2, y: 1 },
            }),
        })

        const keyframes = compileToKeyframes(constructExecutionPlan(node), {
            translateX: 0,
        })
        expect(keyframes).toHaveLength(2)
        // CSS bezier: cubic-bezier(x1, y1, x2, y2)
        // Our p2 is x1,y1. p3 is x2,y2.
        expect(keyframes[0]!.easing).toBe('cubic-bezier(0.4, 0, 0.2, 1)')
    })

    it('should compile a stagger block', () => {
        const node = a.stagger(
            [
                a.ani({ to: { translateX: 100 }, duration: 1 }),
                a.ani({ to: { translateX: 200 }, duration: 1 }),
            ],
            { offset: 0.5 }
        )
        const initialFrom = { translateX: 0 }

        const keyframes = compileToKeyframes(
            constructExecutionPlan(node),
            initialFrom
        )

        // Stagger offset 0.5.
        // Item 1: 0-1s. x -> 100.
        // Item 2: 0.5-1.5s. x -> 200, starting from x=50 (Item 1's value
        // at Item 2's start: a fixed snapshot, not a moving origin).

        // Critical points:
        // 0, 0.5, 1.0, 1.5. Total 1.5.

        expect(keyframes).toHaveLength(4)

        // t=0
        expect(keyframes[0]!.offset).toBe(0)
        expect(keyframes[0]!['transform']).toBe('translateX(0px)')

        // t=0.5 (Item 1 is at 50%. Item 2 starts)
        // x = 50.
        expect(keyframes[1]!.offset).toBeCloseTo(0.5 / 1.5)
        expect(keyframes[1]!['transform']).toBe('translateX(50px)')

        expect(keyframes[2]!.offset).toBeCloseTo(1.0 / 1.5)
        // 50 + (200 - 50) * 0.5
        expect(keyframes[2]!['transform']).toBe('translateX(125px)')

        // t=1.5.
        // Item 1 finished (100).
        // Item 2 finished (200).
        expect(keyframes[3]!.offset).toBe(1)
        expect(keyframes[3]!['transform']).toBe('translateX(200px)')
    })

    it('should compile a loop block', () => {
        // Loop a 1s animation 3 times. Total duration = 3s.
        const node = a.loop(a.ani({ to: { translateX: 100 }, duration: 1 }), 3)
        const initialFrom = { translateX: 0 }

        const keyframes = compileToKeyframes(
            constructExecutionPlan(node),
            initialFrom
        )

        expect(keyframes).toHaveLength(4) // 0, 1, 2, 3

        // t=0 (start)
        expect(keyframes[0]!.offset).toBe(0)
        expect(keyframes[0]!['transform']).toBe('translateX(0px)')

        // t=1 (end of loop 1)
        expect(keyframes[1]!.offset).toBeCloseTo(1 / 3)
        expect(keyframes[1]!['transform']).toBe('translateX(100px)')

        // t=2 (end of loop 2)

        // Let's test with a reset sequence inside loop for clarity.
        const pingPong = a.loop(
            a.sequence([
                a.ani({ to: { translateX: 100 }, duration: 0.5 }),
                a.ani({ to: { translateX: 0 }, duration: 0.5 }),
            ]),
            2
        )
        // Total duration 2s.
        // 0 -> 100 (0.5s)
        // 100 -> 0 (1.0s)
        // 0 -> 100 (1.5s)
        // 100 -> 0 (2.0s)

        const pingPongKeyframes = compileToKeyframes(
            constructExecutionPlan(pingPong),
            {
                translateX: 0,
            }
        )

        expect(pingPongKeyframes).toHaveLength(5) // 0, 0.5, 1, 1.5, 2

        expect(pingPongKeyframes[0]!.offset).toBe(0)
        expect(pingPongKeyframes[0]!['transform']).toBe('translateX(0px)')

        expect(pingPongKeyframes[1]!.offset).toBe(0.25)
        expect(pingPongKeyframes[1]!['transform']).toBe('translateX(100px)')

        expect(pingPongKeyframes[2]!.offset).toBe(0.5)
        expect(pingPongKeyframes[2]!['transform']).toBe('translateX(0px)')

        expect(pingPongKeyframes[3]!.offset).toBe(0.75)
        expect(pingPongKeyframes[3]!['transform']).toBe('translateX(100px)')

        expect(pingPongKeyframes[4]!.offset).toBe(1)
        expect(pingPongKeyframes[4]!['transform']).toBe('translateX(0px)')
    })

    it('compiles every iteration of a folded finite loop', () => {
        const node = a.loop(
            a.sequence([
                a.ani({ to: { translateX: 100 }, duration: 0.5 }),
                a.ani({ to: { translateX: 0 }, duration: 0.5 }),
            ]),
            4
        )
        const keyframes = compileToKeyframes(constructExecutionPlan(node), {
            translateX: 0,
        })

        expect(node.duration).toBe(4)
        expect(
            keyframes
                .filter((frame) => frame.transform === 'translateX(100px)')
                .map((frame) => frame.offset)
        ).toEqual([0.125, 0.375, 0.625, 0.875])
        expect(keyframes.at(-1)!.offset).toBe(1)
    })

    it('expands nested finite loops like an explicit sequence and PlanRuntime', () => {
        const cycle = () =>
            a.sequence([
                a.ani({ to: { translateX: 100 }, duration: 0.5 }),
                a.ani({ to: { translateX: 0 }, duration: 0.5 }),
            ])
        const prefix = () => a.ani({ to: { opacity: 1 }, duration: 0.25 })
        const suffix = () => a.ani({ to: { opacity: 0 }, duration: 0.5 })
        const folded = a.sequence([
            prefix(),
            a.loop(a.loop(cycle(), 4), 4),
            suffix(),
        ])
        const expanded = a.sequence([
            prefix(),
            ...Array.from({ length: 16 }, cycle),
            suffix(),
        ])
        const foldedPlan = constructExecutionPlan(folded)
        const expandedPlan = constructExecutionPlan(expanded)

        expect(
            compileToKeyframes(foldedPlan, { translateX: 0, opacity: 0 })
        ).toEqual(
            compileToKeyframes(expandedPlan, { translateX: 0, opacity: 0 })
        )

        for (let time = 0; time <= folded.duration; time += 0.25) {
            expect(
                evaluatePlanAt(
                    foldedPlan,
                    [0, 0],
                    ['translateX', 'opacity'],
                    time
                )[0]
            ).toBeCloseTo(
                evaluatePlanAt(
                    expandedPlan,
                    [0, 0],
                    ['translateX', 'opacity'],
                    time
                )[0]!,
                8
            )
        }
    })

    it('keeps an endless loop at its existing three-iteration preview', () => {
        const node = a.loop(
            a.sequence([
                a.ani({ to: { translateX: 100 }, duration: 0.5 }),
                a.ani({ to: { translateX: 0 }, duration: 0.5 }),
            ]),
            Infinity
        )
        const keyframes = compileToKeyframes(constructExecutionPlan(node), {
            translateX: 0,
        })

        expect(
            keyframes
                .filter((frame) => frame.transform === 'translateX(100px)')
                .map((frame) => frame.offset)
        ).toEqual([1 / 6, 0.5, 5 / 6])
        expect(keyframes.at(-1)!.offset).toBe(1)
    })

    it('should compile a delay node', () => {
        const node = a.sequence([
            a.ani({ to: { translateX: 100 }, duration: 1 }),
            a.delay(1), // Hold for 1s
            a.ani({ to: { translateX: 200 }, duration: 1 }),
        ])

        const keyframes = compileToKeyframes(constructExecutionPlan(node), {
            translateX: 0,
        })

        // Total 3s.
        // 0-1: 0->100
        // 1-2: 100 (hold)
        // 2-3: 100->200

        expect(keyframes).toHaveLength(4) // 0, 1, 2, 3

        // t=1 (offset 0.33)
        expect(keyframes[1]!.offset).toBeCloseTo(1 / 3)
        expect(keyframes[1]!['transform']).toBe('translateX(100px)')

        // t=2 (offset 0.66) - should still be 100
        expect(keyframes[2]!.offset).toBeCloseTo(2 / 3)
        expect(keyframes[2]!['transform']).toBe('translateX(100px)')

        // t=3 (offset 1)
        expect(keyframes[3]!.offset).toBe(1)
        expect(keyframes[3]!['transform']).toBe('translateX(200px)')
    })

    it('should sample spring animations', () => {
        const node = a.ani({
            to: { translateX: 100 },
            duration: 1,
            timing: a.timing.spring({ duration: 0.628319, bounce: 0.5 }),
        })

        const keyframes = compileToKeyframes(constructExecutionPlan(node), {
            translateX: 0,
        })

        // Should be many keyframes due to sampling (every 1/120 s, C-7.1)
        expect(keyframes.length).toBeGreaterThan(10)

        // Verify start and end
        expect(keyframes[0]!.offset).toBe(0)
        expect(keyframes[0]!['transform']).toBe('translateX(0px)')

        const last = keyframes[keyframes.length - 1]!
        expect(last.offset).toBe(1)
        expect(last['transform']).toBe('translateX(100px)')

        // Verify easing is linear for sampled frames
        expect(keyframes[5]!.easing).toBe('linear')
    })

    describe('zero-length segments', () => {
        const x = (k: WebAniKeyframe) => String(k['transform'])
        const from = { translateX: 0 }

        it('emits left limit then post-jump value at the same offset', () => {
            const node = a.sequence([
                a.ani({ to: { translateX: 100 }, duration: 1 }),
                a.ani({ to: { translateX: 0 }, duration: 0 }),
            ])
            const keyframes = compileToKeyframes(
                constructExecutionPlan(node),
                from
            )

            expect(keyframes.map((k) => k.offset)).toEqual([0, 1, 1])
            expect(x(keyframes[1]!)).toBe('translateX(100px)')
            expect(x(keyframes[2]!)).toBe('translateX(0px)')
        })

        it('starts a leading jump from the initial value', () => {
            const node = a.sequence([
                a.ani({ to: { translateX: 40 }, duration: 0 }),
                a.ani({ to: { translateX: 100 }, duration: 1 }),
            ])
            const keyframes = compileToKeyframes(
                constructExecutionPlan(node),
                from
            )

            expect(keyframes.map((k) => k.offset)).toEqual([0, 0, 1])
            expect(x(keyframes[0]!)).toBe('translateX(0px)')
            expect(x(keyframes[1]!)).toBe('translateX(40px)')
        })

        it('collapses consecutive jumps at one time', () => {
            const node = a.sequence([
                a.ani({ to: { translateX: 100 }, duration: 1 }),
                a.ani({ to: { translateX: 10 }, duration: 0 }),
                a.ani({ to: { translateX: 20 }, duration: 0 }),
                a.ani({ to: { translateX: 0 }, duration: 1 }),
            ])
            const keyframes = compileToKeyframes(
                constructExecutionPlan(node),
                from
            )

            expect(keyframes.map((k) => k.offset)).toEqual([0, 0.5, 0.5, 1])
            expect(x(keyframes[1]!)).toBe('translateX(100px)')
            expect(x(keyframes[2]!)).toBe('translateX(20px)')
        })

        it('keeps a delegated bezier on the interval before the jump', () => {
            const node = a.sequence([
                a.ani({
                    to: { translateX: 100 },
                    duration: 1,
                    timing: a.timing.easeIn(),
                }),
                a.ani({ to: { translateX: 0 }, duration: 0 }),
            ])
            const keyframes = compileToKeyframes(
                constructExecutionPlan(node),
                from
            )

            expect(keyframes).toHaveLength(3)
            expect(keyframes[0]!.easing).toMatch(/^cubic-bezier/)
            expect(x(keyframes[1]!)).toBe('translateX(100px)')
        })

        it('does not duplicate a keyframe when the value is unchanged', () => {
            const node = a.sequence([
                a.ani({ to: { translateX: 100 }, duration: 1 }),
                a.ani({ to: { translateX: 100 }, duration: 0 }),
            ])
            const keyframes = compileToKeyframes(
                constructExecutionPlan(node),
                from
            )

            expect(keyframes.map((k) => k.offset)).toEqual([0, 1])
        })

        it('detects small jumps in the raw or resolver-produced declaration domain', () => {
            const plan = constructExecutionPlan(
                a.sequence([
                    a.delay(1),
                    a.ani({ to: { x: 5e-7 }, duration: 0 }),
                    a.delay(1),
                ])
            )

            const raw = compileToKeyframes(plan, { x: 0 })
            expect(raw.filter((frame) => frame.offset === 0.5)).toHaveLength(2)

            const resolved = compileToKeyframes(
                plan,
                { x: 0 },
                {
                    x: (value) => ({
                        key: 'transform',
                        value: `translateX(${value * 1e8}px)`,
                    }),
                }
            )
            expect(
                resolved
                    .filter((frame) => frame.offset === 0.5)
                    .map((frame) => frame.transform)
            ).toEqual(['translateX(0px)', 'translateX(50px)'])

            const unchanged = compileToKeyframes(
                plan,
                { x: 0 },
                {
                    x: (value) => ({
                        key: 'left',
                        value: `${Math.round(value * 1e5)}px`,
                    }),
                }
            )
            expect(
                unchanged.filter((frame) => frame.offset === 0.5)
            ).toHaveLength(1)
        })
    })
})
