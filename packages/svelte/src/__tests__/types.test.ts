import type { AniValue } from '@freestylejs/ani-core'
import type { Readable } from 'svelte/store'
import { writable } from 'svelte/store'
import { describe, expectTypeOf, it } from 'vitest'
import { useAni, useAniEngine, useAniList, useAniValue } from '../index'

// Compile-time contract (checked by `pnpm ts:typecheck`).
describe('svelte public types', () => {
    it('a value keeps the type of its numbers', () => {
        const check = () => {
            const card = useAni(
                { x: 0, y: 0 },
                {
                    to: writable({ x: 1 }),
                    parts: { dot: ({ x }) => ({ opacity: x }) },
                }
            )
            expectTypeOf(card).toExtend<AniValue<{ x: number; y: number }>>()
            card.part('dot')
            // @ts-expect-error -- no such part
            card.part('dim')
            useAni({ x: 0 }, { to: () => ({ x: 1 }) })
            // @ts-expect-error -- a key it does not have
            useAni({ x: 0 }, { to: () => ({ z: 1 }) })
            expectTypeOf(useAniValue(card, (v) => v.x)).toEqualTypeOf<
                Readable<number>
            >()
            const rows = useAniList((i) => ({ x: i }), {
                to: () => (i, count) => ({ x: i * count }),
            })
            expectTypeOf(useAniValue(rows)).toEqualTypeOf<
                Readable<readonly Readonly<{ x: number }>[]>
            >()
            expectTypeOf(
                useAniEngine(() => ({ dispose: () => undefined, a: 1 })).a
            ).toEqualTypeOf<number>()
        }
        expectTypeOf(check).toBeFunction()
    })
})
