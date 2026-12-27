import type { AniValue } from '@freestylejs/ani-core'
import { describe, expectTypeOf, it } from 'vitest'
import { type ComputedRef, ref } from 'vue'
import { useAni, useAniEngine, useAniList, useAniValue } from '../index'

// Compile-time contract (checked by `pnpm ts:typecheck`).
describe('vue public types', () => {
    it('a value keeps the type of its numbers', () => {
        const check = () => {
            const goal = ref({ x: 1 })
            const card = useAni(
                { x: 0, y: 0 },
                { to: goal, parts: { dot: ({ x }) => ({ opacity: x }) } }
            )
            expectTypeOf(card).toExtend<AniValue<{ x: number; y: number }>>()
            card.part('dot')
            // @ts-expect-error -- no such part
            card.part('dim')
            useAni({ x: 0 }, { to: () => ({ x: 1 }) })
            // @ts-expect-error -- a key it does not have
            useAni({ x: 0 }, { to: () => ({ z: 1 }) })
            expectTypeOf(useAniValue(card, (v) => v.x)).toEqualTypeOf<
                ComputedRef<number>
            >()
            const rows = useAniList((i) => ({ x: i }), {
                to: () => (i, count) => ({ x: i * count }),
            })
            expectTypeOf(useAniValue(rows)).toEqualTypeOf<
                ComputedRef<readonly Readonly<{ x: number }>[]>
            >()
            expectTypeOf(
                useAniEngine(() => ({ dispose: () => undefined, a: 1 })).a
            ).toEqualTypeOf<number>()
        }
        expectTypeOf(check).toBeFunction()
    })
})
