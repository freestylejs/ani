import { timing } from '@freestylejs/ani-core'
import { ani } from '@freestylejs/ani-core/next'
import { describe, expect, it } from 'vitest'
import { curveOf, resolveMotion, sameLayoutMotion } from '../motion'
import { createLayoutGroup, viewTransition } from '../next'
import { motioned } from '../transition'

const resolved = (options: Parameters<typeof motioned>[0]) =>
    resolveMotion([motioned(options).motion])

describe('`transition` and `delay` are what `motion` says', () => {
    it('springs, with their delay', () => {
        expect(
            resolved({
                transition: ani.spring({ duration: 0.4, bounce: 0.2 }),
                delay: 0.1,
            })
        ).toEqual(
            resolveMotion([
                { type: 'spring', duration: 0.4, bounce: 0.2, delay: 0.1 },
            ])
        )
        expect(resolved({ delay: 0.2 })).toEqual(
            resolveMotion([{ delay: 0.2 }])
        )
        expect(motioned({ layoutId: 'a' })).toEqual({ layoutId: 'a' })
    })

    it('curves by name, by numbers and by function', () => {
        const pairs = [
            [ani.curve({ duration: 1, ease: 'linear' }), timing.linear()],
            [ani.curve({ duration: 1, ease: 'out' }), timing.easeOut()],
            [
                ani.curve({ duration: 1, ease: [0.2, 0, 0, 1] }),
                timing.bezier({ p2: { x: 0.2, y: 0 }, p3: { x: 0, y: 1 } }),
            ],
        ] as const
        for (const [transition, old] of pairs)
            expect(
                sameLayoutMotion(motioned({ transition }).motion, {
                    duration: 1,
                    timing: old,
                })
            ).toBe(true)
        const ease = (p: number) => p * p
        const own = resolved({ transition: ani.curve({ duration: 2, ease }) })
        expect(own.duration).toBe(2)
        if (own.kind !== 'timing') throw new Error('a curve')
        expect(curveOf(own.timing).value(0.5)).toBe(0.25)
        expect(curveOf(own.timing).slope(0.5)).toBeCloseTo(1, 5)
        // written again in a render, it is the same movement
        expect(
            sameLayoutMotion(
                motioned({ transition: ani.curve({ duration: 2, ease }) })
                    .motion,
                motioned({ transition: ani.curve({ duration: 2, ease }) })
                    .motion
            )
        ).toBe(true)
    })

    it('rejects `motion`, and what is no way of moving', async () => {
        expect(() => motioned({ motion: {} } as object)).toThrow('transition')
        expect(() =>
            createLayoutGroup({ transition: { duration: 1 } as never })
        ).toThrow('ani.spring(...) or ani.curve(...)')
        await expect(
            viewTransition(() => undefined, { transition: ani.spring() })
        ).rejects.toThrow('ani.curve')
        let ran = 0
        expect(
            await viewTransition(() => void ran++, { transition: ani.curve() })
        ).toBe('unsupported')
        expect(ran).toBe(1)
    })
})
