// @vitest-environment jsdom

import { ani } from '@freestylejs/ani-core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
    createApp,
    defineComponent,
    effectScope,
    h,
    nextTick,
    reactive,
    ref,
    shallowRef,
} from 'vue'
// @ts-expect-error -- the build with the compiler, which has no types
import { compile } from 'vue/dist/vue.cjs.js'
import { useAni, useAniEngine, useAniList, useAniValue } from '../index'
import { createManualClock } from './clock'

const line = (duration: number) => ani.curve({ duration, ease: 'linear' })
const closed = { opacity: 0, translateY: 20 }
const open = { opacity: 1, translateY: 0 }

function mount(component: object, onError?: (error: unknown) => void) {
    const container = document.createElement('div')
    document.body.append(container)
    const app = createApp(component)
    if (onError) app.config.errorHandler = onError
    app.mount(container)
    return { container, unmount: () => app.unmount() }
}
/** A component of `template`, with the patch flags Vue's compiler gives it. */
const of = (template: string, setup: () => object) =>
    defineComponent({ setup, render: compile(template) as never })
const opacities = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLElement>('i')].map((el) =>
        Number(el.style.opacity)
    )

afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
})

describe('useAni of Vue', () => {
    it('goes where `to` says, and a render on the way changes nothing', async () => {
        const mc = createManualClock()
        const isOpen = ref(false)
        const label = ref('a')
        const { container, unmount } = mount(
            of(
                '<div :ref="card.ref" :style="card.style">{{ label }}</div>',
                () => ({
                    label,
                    card: useAni(closed, {
                        to: () => (isOpen.value ? open : closed),
                        transition: line(1),
                        clock: mc.clock,
                    }),
                })
            )
        )
        const el = container.firstElementChild as HTMLElement
        expect(el.style.transform).toBe('translateY(20px)')
        expect(mc.clock.size).toBe(0)
        isOpen.value = true
        await nextTick()
        mc.frames(5, 100)
        expect(el.style.opacity).toBe('0.5')
        label.value = 'b'
        await nextTick()
        expect(el.textContent).toBe('b')
        expect(el.style.opacity).toBe('0.5')
        mc.frames(5, 100)
        label.value = 'c'
        await nextTick()
        expect(el.style.opacity).toBe('1')
        expect(el.style.transform).toBe('translateY(0px)')
        unmount()
        expect(mc.clock.size).toBe(0)
    })

    it('`to` as a ref, `parts`, and functions that read state', async () => {
        const mc = createManualClock()
        const goal = ref<{ p: number }>({ p: 0 })
        const props = reactive({ width: 100 })
        const { container, unmount } = mount(
            of(
                '<i v-bind="m.part(\'dim\')"></i><b v-bind="m.part(\'bar\')"></b>',
                () => ({
                    m: useAni(
                        { p: 0 },
                        {
                            to: goal,
                            transition: line(1),
                            clock: mc.clock,
                            parts: {
                                dim: ({ p }) => ({ opacity: p / 2 }),
                                bar: ({ p }) => ({
                                    width: `${p * props.width}px`,
                                }),
                            },
                        }
                    ),
                })
            )
        )
        const bar = container.querySelector('b')!
        goal.value = { p: 1 }
        await nextTick()
        mc.frames(10, 100)
        expect(opacities(container)).toEqual([0.5])
        expect(bar.style.width).toBe('100px')
        props.width = 300
        await nextTick()
        expect(bar.style.width).toBe('300px')
        unmount()
    })

    it('a part kept in setup is where the value is, whatever renders', async () => {
        const mc = createManualClock()
        const label = ref('a')
        const { container, unmount } = mount(
            of(
                `<i v-bind="dim" />
                <i class="dim" v-bind="dim" />
                <i style="left: 0" :ref="dim.ref" :style="dim.style" />
                <i class="dot" v-bind="dot" />
                <p>{{ label }}</p>`,
                () => {
                    const options = {
                        to: { p: 1 },
                        transition: line(1),
                        clock: mc.clock,
                    }
                    const parts = {
                        dim: ({ p }: { p: number }) => ({ opacity: p }),
                    }
                    const one = useAni({ p: 0 }, { ...options, parts })
                    const many = useAniList({ p: 0 }, { ...options, parts })
                    return {
                        label,
                        dim: one.part('dim'),
                        dot: many.part('dim', 0),
                    }
                }
            )
        )
        expect(opacities(container)).toEqual([0, 0, 0, 0])
        for (const [frames, opacity] of [
            [5, 0.5],
            [5, 1],
        ] as const) {
            await nextTick()
            mc.frames(frames, 100)
            label.value += 'b'
            await nextTick()
            expect(opacities(container)).toEqual(Array(4).fill(opacity))
        }
        unmount()
    })

    it('`transition` as a getter or a ref: the next motion goes by it', async () => {
        const mc = createManualClock()
        const goal = ref({ opacity: 0 })
        const quick = ref(false)
        const way = shallowRef(line(2))
        const { container, unmount } = mount(
            of(
                '<i :ref="a.ref" :style="a.style" /><i :ref="b.ref" :style="b.style" />',
                () => ({
                    a: useAni(
                        { opacity: 0 },
                        {
                            to: goal,
                            transition: () => line(quick.value ? 0.5 : 2),
                            clock: mc.clock,
                        }
                    ),
                    b: useAni(
                        { opacity: 0 },
                        { to: goal, transition: way, clock: mc.clock }
                    ),
                })
            )
        )
        // the way alone moves nothing
        quick.value = true
        way.value = line(0.5)
        await nextTick()
        expect(mc.clock.size).toBe(0)
        goal.value = { opacity: 1 }
        await nextTick()
        mc.frames(4, 100)
        expect(opacities(container)).toEqual([0.8, 0.8])
        unmount()
    })

    it('an element that comes and goes', async () => {
        const mc = createManualClock()
        const shown = ref(true)
        let card!: ReturnType<typeof useAni<{ opacity: number }>>
        const { container, unmount } = mount(
            of(
                '<i v-if="shown" :ref="card.ref" :style="card.style" /><i v-else data-other :ref="card.ref" :style="card.style" />',
                () => {
                    card = useAni({ opacity: 0.5 }, { clock: mc.clock })
                    return { shown, card }
                }
            )
        )
        const first = container.querySelector('i')!
        shown.value = false
        await nextTick()
        card.set({ opacity: 1 })
        expect(first.style.opacity).toBe('0.5')
        expect(opacities(container)).toEqual([1])
        unmount()
    })

    it('in a scope of your own, and outside of any', () => {
        const mc = createManualClock()
        const scope = effectScope()
        const card = scope.run(() =>
            useAni({ x: 0 }, { to: { x: 1 }, clock: mc.clock })
        )!
        expect(mc.clock.size).toBe(1)
        scope.stop()
        expect(card.disposed).toBe(true)
        const free = useAni({ x: 0 }, { clock: mc.clock })
        free.to({ x: 1 })
        free.dispose()
        expect(mc.clock.size).toBe(0)
    })
})

describe('useAniList of Vue', () => {
    it('`count` as a getter: rows it takes in later go where the others went', async () => {
        const mc = createManualClock()
        const many = ref(2)
        let rows!: ReturnType<typeof useAniList<{ opacity: number }>>
        const { container, unmount } = mount(
            of(
                '<i v-for="i in 4" :key="i" :ref="rows.ref(i - 1)" :style="rows.style(i - 1)" />',
                () => {
                    rows = useAniList(
                        { opacity: 0 },
                        {
                            to: () => ({ opacity: 1 }),
                            transition: line(1),
                            count: () => many.value,
                            clock: mc.clock,
                        }
                    )
                    return { rows }
                }
            )
        )
        await nextTick()
        mc.frames(10, 100)
        expect(rows.count).toBe(2)
        expect(opacities(container)).toEqual([1, 1, 0, 0])
        many.value = 4
        await nextTick()
        mc.frames(10, 100)
        expect(rows.count).toBe(4)
        expect(opacities(container)).toEqual([1, 1, 1, 1])
        many.value = 1
        await nextTick()
        expect(rows.count).toBe(1)
        unmount()
        expect(mc.clock.size).toBe(0)
    })

    it('keyed rows that move, come and go', async () => {
        const mc = createManualClock()
        const items = ref(['a', 'b', 'c'])
        let rows!: ReturnType<typeof useAniList<{ opacity: number }>>
        const { container, unmount } = mount(
            of(
                '<i v-for="(item, i) in items" :key="item" :ref="rows.ref(i)" :style="rows.style(i)">{{ item }}</i>',
                () => {
                    rows = useAniList(
                        { opacity: 0 },
                        {
                            to: () =>
                                ani.stagger(
                                    ani.to({ opacity: 1 }, line(1)),
                                    0.5
                                ),
                            clock: mc.clock,
                        }
                    )
                    return { items, rows }
                }
            )
        )
        await nextTick()
        expect(rows.count).toBe(3)
        mc.frames(10, 100)
        expect(opacities(container)).toEqual([1, 0.5, 0])
        // the first goes: the others take the items before them
        items.value = ['b', 'c']
        await nextTick()
        await nextTick()
        expect(rows.count).toBe(2)
        expect(opacities(container)).toEqual([1, 0.5])
        mc.frames(5, 100)
        expect(opacities(container)).toEqual([1, 1])
        items.value = ['c', 'b', 'd', 'e']
        await nextTick()
        await nextTick()
        expect(opacities(container)).toEqual([1, 1, 0, 0])
        mc.frames(5, 100)
        expect(opacities(container)).toEqual([1, 1, 0.5, 0])
        rows.set((i) => ({ opacity: i / 10 }))
        expect(opacities(container)).toEqual([0, 0.1, 0.2, 0.3])
        unmount()
        expect(mc.clock.size).toBe(0)
    })

    it('`to` as a getter of a function of the item, and parts', async () => {
        const mc = createManualClock()
        const picked = ref(0)
        const { container, unmount } = mount(
            defineComponent(() => {
                const rows = useAniList(
                    { x: 0 },
                    {
                        to: () => (i) => ({ x: i === picked.value ? 1 : 0 }),
                        transition: line(1),
                        clock: mc.clock,
                        parts: { dot: ({ x }) => ({ opacity: x }) },
                    }
                )
                return () => [0, 1].map((i) => h('i', rows.part('dot', i)))
            })
        )
        mc.frames(10, 100)
        expect(opacities(container)).toEqual([1, 0])
        picked.value = 1
        await nextTick()
        mc.frames(5, 100)
        expect(opacities(container)).toEqual([0.5, 0.5])
        unmount()
    })
})

it('useAniValue renders when what it selects changes', async () => {
    const mc = createManualClock()
    let renders = 0
    const { container, unmount } = mount(
        defineComponent(() => {
            const card = useAni(
                { opacity: 0 },
                { to: { opacity: 1 }, transition: line(1), clock: mc.clock }
            )
            const half = useAniValue(card, (v) => ({
                half: Math.floor(v.opacity * 2),
            }))
            const all = useAniValue(card)
            expect(all.value).toEqual({ opacity: 0 })
            return () => {
                renders++
                return h('p', half.value.half)
            }
        })
    )
    for (let i = 0; i < 10; i++) {
        mc.frames(1, 100)
        await nextTick()
    }
    expect(container.textContent).toBe('2')
    expect(renders).toBe(3)
    unmount()
})

it('useAniEngine owns what it is given', () => {
    const dispose = vi.fn()
    const { unmount } = mount(
        defineComponent(() => {
            useAniEngine(() => ({ dispose }))
            return () => null
        })
    )
    unmount()
    expect(dispose).toHaveBeenCalledTimes(1)
})

describe('what Vue watches', () => {
    const rowsOf = (setup: () => object) =>
        of(
            '<i v-for="(item, i) in items" :key="item.id" :ref="rows.ref(i)" :style="rows.style(i)" />',
            setup
        )

    it('a goal a row: rows that come react, those that left are not asked', async () => {
        const mc = createManualClock()
        const items = ref<{ id: number; on: boolean }[]>([])
        const errors = vi.spyOn(console, 'warn')
        const { container, unmount } = mount(
            rowsOf(() => ({
                items,
                rows: useAniList(
                    { opacity: 0 },
                    {
                        to: () => (i) => ({
                            opacity: items.value[i]!.on ? 1 : 0,
                        }),
                        transition: line(1),
                        clock: mc.clock,
                    }
                ),
            }))
        )
        const settle = async () => {
            await nextTick()
            await nextTick()
            mc.frames(10, 100)
            return opacities(container)
        }
        items.value = [1, 2].map((id) => ({ id, on: false }))
        expect(await settle()).toEqual([0, 0])
        items.value.push({ id: 3, on: false })
        await settle()
        items.value[2]!.on = true
        expect(await settle()).toEqual([0, 0, 1])
        items.value.splice(0, 1)
        expect(await settle()).toEqual([0, 1])
        items.value = []
        await settle()
        items.value = [{ id: 9, on: true }]
        expect(await settle()).toEqual([1])
        expect(errors).not.toHaveBeenCalled()
        unmount()
    })

    it('a getter that threw says something again later', async () => {
        const mc = createManualClock()
        const told = vi.fn()
        const user = ref<{ on: boolean } | null>({ on: false })
        const { container, unmount } = mount(
            of('<i :ref="c.ref" :style="c.style" />', () => ({
                c: useAni(
                    { opacity: 0 },
                    {
                        to: () => ({ opacity: user.value!.on ? 1 : 0 }),
                        transition: line(1),
                        clock: mc.clock,
                    }
                ),
            })),
            told
        )
        user.value = null
        await nextTick()
        expect(told).toHaveBeenCalledTimes(1)
        user.value = { on: true }
        await nextTick()
        mc.frames(10, 100)
        expect(opacities(container)).toEqual([1])
        unmount()
    })

    it('a goal that is changed in place, and a motion kept in a ref', async () => {
        const mc = createManualClock()
        const goal = ref<any>({ opacity: 0 })
        const { container, unmount } = mount(
            of('<i :ref="a.ref" /><i :ref="b.ref" />', () => {
                const options = { transition: line(1), clock: mc.clock }
                return {
                    a: useAni({ opacity: 0 }, { to: goal, ...options }),
                    b: useAni(
                        { opacity: 0 },
                        { to: () => goal.value, ...options }
                    ),
                }
            })
        )
        goal.value.opacity = 1
        await nextTick()
        mc.frames(10, 100)
        expect(opacities(container)).toEqual([1, 1])
        goal.value = ani.sequence([{ opacity: 0.2 }, { opacity: 0.4 }])
        await nextTick()
        mc.frames(20, 100)
        expect(opacities(container)).toEqual([0.4, 0.4])
        unmount()
    })

    it('state that only some values read, and state changed on the way', async () => {
        const mc = createManualClock()
        const isOpen = ref(false)
        const height = ref(100)
        const { container, unmount } = mount(
            of('<i :ref="m.ref" />', () => ({
                m: useAni(
                    { p: 0 },
                    {
                        to: () => ({ p: isOpen.value ? 1 : 0 }),
                        render: ({ p }) => ({
                            height: p === 0 ? '0px' : `${p * height.value}px`,
                        }),
                        transition: line(1),
                        clock: mc.clock,
                    }
                ),
            }))
        )
        const i = container.querySelector('i')!
        isOpen.value = true
        await nextTick()
        mc.frames(10, 100)
        expect(i.style.height).toBe('100px')
        height.value = 300
        await nextTick()
        expect(i.style.height).toBe('300px')
        isOpen.value = false
        await nextTick()
        mc.frames(5, 100)
        height.value = 100
        await nextTick()
        expect(i.style.height).toBe('50px')
        unmount()
    })

    it('a part by a name that changes', async () => {
        const mc = createManualClock()
        const which = ref('a')
        let c!: { set(v: { p: number }): void }
        const { container, unmount } = mount(
            of('<b v-bind="c.part(which)" />', () => {
                c = useAni(
                    { p: 0 },
                    {
                        clock: mc.clock,
                        parts: {
                            a: ({ p }) => ({ width: `${p}px` }),
                            b: ({ p }) => ({ height: `${p}px` }),
                        },
                    }
                )
                return { which, c }
            })
        )
        which.value = 'b'
        await nextTick()
        c.set({ p: 5 })
        const b = container.querySelector('b')!
        expect([b.style.width, b.style.height]).toEqual(['', '5px'])
        unmount()
    })

    it('`useAniValue` of a list that grows at rest, and of a `Date`', async () => {
        const mc = createManualClock()
        const n = ref(1)
        let rows!: { at(i: number): { set(v: object): void } }
        const { container, unmount } = mount(
            of(
                '<p>{{ count }} {{ at.getTime() }}</p><i v-for="k in n" :key="k" :ref="rows.ref(k - 1)" />',
                () => {
                    const own = useAniList({ x: 0 }, { clock: mc.clock })
                    rows = own
                    return {
                        n,
                        rows: own,
                        count: useAniValue(own, (all) => all.length),
                        at: useAniValue(own, (all) => new Date(all[0]?.x ?? 0)),
                    }
                }
            )
        )
        await nextTick()
        n.value = 3
        await nextTick()
        await nextTick()
        rows.at(0).set({ x: 5 })
        await nextTick()
        expect(container.querySelector('p')!.textContent).toBe('3 5')
        unmount()
    })
})
