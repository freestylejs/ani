import { describe, expect, it } from 'vitest'

import { compilePlan } from '~/ani/core/plan_runtime'
import {
    finishGroupPreparation,
    groupDuration,
    prepareGroupPrelude,
    resolveGroupCount,
    resolveGroupVelocitySeed,
} from '../group_prepare'

describe('group preparation', () => {
    it('resolves explicit and bound counts with the existing validation', () => {
        expect(resolveGroupCount(3, 0)).toBe(3)
        expect(resolveGroupCount(undefined, 4)).toBe(4)

        expect(() => resolveGroupCount(0, 4)).toThrow(
            '[ANI_INVALID_CONFIG] [Group] `count` must be a positive integer, received 0.'
        )
        expect(() => resolveGroupCount(undefined, 0)).toThrow(
            '[ANI_INVALID_CONFIG] [Group] `count` is required when no array of targets is bound; `bindAt` bindings do not set the count.'
        )
    })

    it('keeps delay then stagger then from validation order', () => {
        let staggerCalls = 0
        let fromCalls = 0
        const from = () => {
            fromCalls++
            return null as never
        }
        const stagger = () => {
            staggerCalls++
            return Number.NaN
        }

        expect(() =>
            prepareGroupPrelude({ from, delay: -1 }, 2, stagger)
        ).toThrow(
            '[ANI_INVALID_CONFIG] [Group] `delay` must be a finite number >= 0 (seconds), received -1.'
        )
        expect(staggerCalls).toBe(0)
        expect(fromCalls).toBe(0)

        expect(() => prepareGroupPrelude({ from }, 2, stagger)).toThrow(
            '[ANI_INVALID_CONFIG] [Group] `stagger` must be a finite number >= 0 (seconds), received NaN for target 0.'
        )
        expect(staggerCalls).toBe(1)
        expect(fromCalls).toBe(0)

        expect(() => prepareGroupPrelude({ from }, 2, 0)).toThrow(
            '[ANI_INVALID_CONFIG] [Group] `from` must be an array or a record of numbers (or a function returning one).'
        )
        expect(fromCalls).toBe(1)
    })

    it('deduplicates runtimes, packs members, and reads from once per target', () => {
        const calls: number[] = []
        const prelude = prepareGroupPrelude(
            {
                from: (index) => {
                    calls.push(index)
                    return { x: index < 2 ? 1 : 2 }
                },
            },
            3,
            (index) => (index === 2 ? 1 : 0)
        )
        const compiled = compilePlan([], prelude.keys, prelude.laneCount)
        const duration = groupDuration(2, prelude.offsets)

        const prepared = finishGroupPreparation(
            prelude,
            compiled,
            2,
            duration,
            null,
            null,
            1,
            2
        )

        expect(calls).toEqual([0, 1, 2])
        expect(duration).toBe(3)
        expect(prepared.repeat).toBe(2)
        expect(prepared.run.runtimes).toHaveLength(2)
        expect([...prepared.run.runtimeOf]).toEqual([0, 0, 1])
        expect([...prepared.run.members]).toEqual([0, 1, 2])
        expect([...prepared.run.memberStart]).toEqual([0, 2, 3])
        expect([...prepared.run.offsets]).toEqual([0, 1])
    })

    it('copies inherited seeds before speed scaling', () => {
        const prelude = prepareGroupPrelude({ from: { x: 0 } }, 1, 0)
        const compiled = compilePlan([], prelude.keys, prelude.laneCount)
        const inherited = [4]

        const prepared = finishGroupPreparation(
            prelude,
            compiled,
            1,
            1,
            null,
            () => ({ seed: inherited, key: '4' }),
            2,
            undefined
        )

        expect(inherited).toEqual([4])
        expect(prepared.run.runtimes).toHaveLength(1)
    })

    it('retains the group velocity seed key and null rejection', () => {
        expect(resolveGroupVelocitySeed({ x: 3 }, ['x'], 1)).toEqual({
            seed: [3],
            key: '3',
        })
        expect(() => resolveGroupVelocitySeed(null, ['x'], 1)).toThrow(
            '[ANI_INVALID_CONFIG] [Group] `velocity` must be an array or record shaped like `from`.'
        )
    })
})
