// @vitest-environment jsdom

import { ani } from '@freestylejs/ani-core/next'
import {
    type Accessor,
    createComponent,
    createRenderEffect,
    createSignal,
    For,
    Show,
} from 'solid-js'
import h from 'solid-js/h'
import { createStore } from 'solid-js/store'
import { render, style } from 'solid-js/web'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
    createAni,
    createAniEngine,
    createAniList,
    createAniValue,
} from '../../next'
import { createManualClock } from '../clock'

const line = (duration: number) => ani.curve({ duration, ease: 'linear' })
const closed = { opacity: 0, translateY: 20 }
const open = { opacity: 1, translateY: 0 }

function mount(component: () => unknown) {
    const container = document.createElement('div')
    document.body.append(container)
    const unmount = render(() => h(component) as never, container)
    return { container, unmount }
}
const opacities = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLElement>('i')].map((el) =>
        Number(el.style.opacity)
    )

afterEach(() => {
    document.body.innerHTML = ''
})

describe('createAni', () => {
    it('goes where `to` says', async () => {
        const mc = createManualClock()
        const [isOpen, setOpen] = createSignal(false)
        const { container, unmount } = mount(() => {
            const card = createAni(closed, {
                to: () => (isOpen() ? open : closed),
                transition: line(1),
                clock: mc.clock,
            })
            return h('i', { ref: card.ref, style: card.style })
        })
        const el = container.querySelector('i')!
        expect(el.style.transform).toBe('translateY(20px)')
        expect(mc.clock.size).toBe(0)
        setOpen(true)
        mc.frames(5, 100)
        expect(el.style.opacity).toBe('0.5')
        setOpen(false)
        mc.frames(5, 100)
        expect(el.style.opacity).toBe('0.25')
        unmount()
        expect(mc.clock.size).toBe(0)
    })

    it('`parts`, and functions that read state', () => {
        const mc = createManualClock()
        const [width, setWidth] = createSignal(100)
        let runs = 0
        const { container, unmount } = mount(() => {
            const m = createAni(
                { p: 0.5 },
                {
                    to: () => {
                        runs++
                        return { p: 1 }
                    },
                    transition: line(1),
                    clock: mc.clock,
                    parts: {
                        dim: ({ p }) => ({ opacity: p }),
                        bar: ({ p }) => ({ width: `${p * width()}px` }),
                    },
                }
            )
            return [h('i', m.part('dim')), h('b', m.part('bar'))]
        })
        const bar = container.querySelector('b')!
        expect(bar.style.width).toBe('50px')
        mc.frames(10, 100)
        setWidth(300)
        expect(bar.style.width).toBe('300px')
        expect(opacities(container)).toEqual([1])
        // what the drawing reads is not what `to` reads
        expect(runs).toBe(1)
        unmount()
    })
})

describe('createAniList', () => {
    it('rows of a For that move, come and go', async () => {
        const mc = createManualClock()
        const [items, setItems] = createSignal(['a', 'b', 'c'])
        let rows!: ReturnType<typeof createAniList<{ opacity: number }>>
        const { container, unmount } = mount(() => {
            rows = createAniList(
                { opacity: 0 },
                {
                    to: () => ani.stagger(ani.to({ opacity: 1 }, line(1)), 0.5),
                    clock: mc.clock,
                }
            )
            // what compiled JSX does: a row makes its element, which it owns
            return createComponent(For, {
                get each() {
                    return items()
                },
                children: (_item: string, i: Accessor<number>) => {
                    const el = document.createElement('i')
                    rows.ref(i)(el)
                    style(el, rows.style(i) as Record<string, string>)
                    return el
                },
            })
        })
        await Promise.resolve()
        expect(rows.count).toBe(3)
        mc.frames(10, 100)
        expect(opacities(container)).toEqual([1, 0.5, 0])
        setItems(['b', 'c'])
        await Promise.resolve()
        expect(rows.count).toBe(2)
        expect(opacities(container)).toEqual([1, 0.5])
        mc.frames(5, 100)
        setItems(['c', 'b', 'd', 'e'])
        await Promise.resolve()
        expect(opacities(container)).toEqual([1, 1, 0, 0])
        mc.frames(5, 100)
        expect(opacities(container)).toEqual([1, 1, 0.5, 0])
        rows.set((i) => ({ opacity: i / 10 }))
        expect(opacities(container)).toEqual([0, 0.1, 0.2, 0.3])
        unmount()
        expect(mc.clock.size).toBe(0)
    })

    it('plain indices and parts', () => {
        const mc = createManualClock()
        const { container, unmount } = mount(() => {
            const rows = createAniList((i) => ({ x: i }), {
                to: () => (i) => ({ x: i + 1 }),
                transition: line(1),
                clock: mc.clock,
                parts: { dot: ({ x }) => ({ opacity: x }) },
            })
            return [0, 1].map((i) => h('i', rows.part('dot', i)))
        })
        expect(opacities(container)).toEqual([0, 1])
        mc.frames(5, 100)
        expect(opacities(container)).toEqual([0.5, 1.5])
        unmount()
    })
})

it('createAniValue runs again when what it selects changes', () => {
    const mc = createManualClock()
    const seen: unknown[] = []
    const { container, unmount } = mount(() => {
        const card = createAni(
            { opacity: 0 },
            { to: { opacity: 1 }, transition: line(1), clock: mc.clock }
        )
        const half = createAniValue(card, (v) => ({
            half: Math.floor(v.opacity * 2),
        }))
        expect(createAniValue(card)()).toEqual({ opacity: 0 })
        return h('p', () => {
            seen.push(half())
            return half().half
        })
    })
    mc.frames(10, 100)
    expect(container.textContent).toBe('2')
    expect(seen).toEqual([{ half: 0 }, { half: 1 }, { half: 2 }])
    unmount()
})

it('createAniEngine owns what it is given', () => {
    const dispose = vi.fn()
    const { unmount } = mount(() => {
        createAniEngine(() => ({ dispose }))
        return null
    })
    unmount()
    expect(dispose).toHaveBeenCalledTimes(1)
})

describe('what Solid watches', () => {
    /** What compiled JSX does: the ref first, and the style in an effect after it. */
    const compiled = (
        given: () => { ref: (el: HTMLElement) => void; style: object }
    ) => {
        const el = document.createElement('i')
        given().ref(el)
        createRenderEffect((before) =>
            style(el, given().style as never, before as never)
        )
        return el
    }
    const settle = () => new Promise((resolve) => setTimeout(resolve))

    it('a goal a row: rows that come react, those that left are not asked', async () => {
        const mc = createManualClock()
        const [state, set] = createStore({ items: [] as { on: boolean }[] })
        const { container, unmount } = mount(() => {
            const rows = createAniList(
                { opacity: 0 },
                {
                    to: () => (i) => ({ opacity: state.items[i]!.on ? 1 : 0 }),
                    transition: line(1),
                    clock: mc.clock,
                }
            )
            return createComponent(For, {
                get each() {
                    return state.items
                },
                children: ((_: unknown, i: Accessor<number>) =>
                    compiled(() => ({
                        ref: rows.ref(i),
                        style: rows.style(i),
                    }))) as never,
            })
        })
        const seen = async () => {
            await settle()
            mc.frames(10, 100)
            return opacities(container)
        }
        set('items', [{ on: false }, { on: false }])
        expect(await seen()).toEqual([0, 0])
        set('items', 2, { on: false })
        await settle()
        set('items', 2, 'on', true)
        expect(await seen()).toEqual([0, 0, 1])
        set('items', (all) => all.slice(1))
        expect(await seen()).toEqual([0, 1])
        set('items', [])
        await settle()
        set('items', [{ on: true }])
        expect(await seen()).toEqual([1])
        unmount()
    })

    it('an element made again shows the value as it is', () => {
        const mc = createManualClock()
        const [shown, show] = createSignal(true)
        const { container, unmount } = mount(() => {
            const card = createAni(
                { opacity: 0 },
                { to: { opacity: 1 }, transition: line(1), clock: mc.clock }
            )
            return createComponent(Show, {
                get when() {
                    return shown() as true
                },
                keyed: true,
                get children() {
                    return compiled(() => card) as never
                },
            })
        })
        mc.frames(10, 100)
        show(false)
        show(true)
        expect(opacities(container)).toEqual([1])
        unmount()
    })

    it('a goal in a store, and state that only some values read', async () => {
        const mc = createManualClock()
        const [goal, setGoal] = createStore({ p: 0 })
        const [height, setHeight] = createSignal(100)
        const { container, unmount } = mount(() => {
            const m = createAni(
                { p: 0 },
                {
                    to: () => goal,
                    render: ({ p }) => ({
                        height: p === 0 ? '0px' : `${p * height()}px`,
                    }),
                    transition: line(1),
                    clock: mc.clock,
                }
            )
            return compiled(() => m)
        })
        const i = container.querySelector('i')!
        await settle()
        setGoal('p', 1)
        await settle()
        mc.frames(10, 100)
        expect(i.style.height).toBe('100px')
        setHeight(300)
        expect(i.style.height).toBe('300px')
        unmount()
    })
})
