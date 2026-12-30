import { type AniValue, ani } from '@freestylejs/ani-core'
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

    it('only what can be drawn is given an element', () => {
        const check = () => {
            const data = useAni({ n: 0 })
            // @ts-expect-error -- `n` is no style, and nobody says how to draw it
            const ref: (...given: never[]) => unknown = data.ref
            const lift = useAni(
                { lift: 0 },
                { render: ({ lift }) => ({ top: lift, opacity: 1 }) }
            )
            const own: (...given: never[]) => unknown = lift.ref
            useAni(
                { n: 0 },
                // @ts-expect-error -- a slip in a style
                { render: ({ n }) => ({ opactiy: n, opacity: 1 }) }
            )
            useAni(
                { n: 0 },
                // @ts-expect-error -- a slip in the style of a part
                { parts: { dot: ({ n }) => ({ opactiy: n, opacity: 1 }) } }
            )
            const native = useAni({ opacity: 0 }, { engine: ani.browser })
            // @ts-expect-error -- no input scrubs what the browser draws
            native.scrub({ opacity: 1 }, () => 1)
            return [ref, own]
        }
        expectTypeOf(check).toBeFunction()
    })

    it('`transition` and `count` may be asked for', () => {
        const check = () => {
            const way = ani.spring({ duration: 0.3 })
            const many = ref(3)
            useAni({ opacity: 0 }, { transition: () => way })
            useAni({ opacity: 0 }, { transition: ref(way) })
            useAniList({ opacity: 0 }, { count: many })
            useAniList({ opacity: 0 }, { count: () => many.value })
            // @ts-expect-error -- a text is no count
            useAniList({ opacity: 0 }, { count: () => '3' })
        }
        expectTypeOf(check).toBeFunction()
    })
})
