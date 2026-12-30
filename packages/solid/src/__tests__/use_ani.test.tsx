// @vitest-environment jsdom

// The tests of React's `useAni`, one by one: what a React component says
// again as it renders, a Solid component says as a function.
import { ani } from '@freestylejs/ani-core'
import { render } from '@solidjs/web'
import {
    createSignal,
    createStore,
    For,
    flush,
    onSettled,
    Show,
} from 'solid-js'
import { describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../core/src/testing/index'
import { useAni, useAniEngine, useAniList, useAniValue } from '../index'
import { act, hearsNothing, mount } from './helpers'

hearsNothing()

const line = (duration: number) => ani.curve({ duration, ease: 'linear' })
const closed = { opacity: 0, translateY: 20 }
const open = { opacity: 1, translateY: 0 }
const first = (view: { container: HTMLElement }) =>
    view.container.firstElementChild as HTMLElement
const all = (view: { container: HTMLElement }) =>
    [...view.container.querySelectorAll<HTMLElement>('i')].map((el) =>
        Number(el.style.opacity)
    )

describe('useAni', () => {
    it('starts as `initial`, goes where `to` says, and moves without rendering', async () => {
        const mc = createManualClock()
        let renders = 0
        function Card(props: { isOpen: boolean }) {
            renders++
            const card = useAni(closed, () => ({
                to: props.isOpen ? open : closed,
                transition: line(1),
                clock: mc.clock,
            }))
            return <div ref={card.ref} style={card.style} />
        }
        const view = await mount(Card, { isOpen: false })
        const el = first(view)
        expect(el.style.opacity).toBe('0')
        expect(el.style.transform).toBe('translateY(20px)')
        expect(mc.clock.size).toBe(0)

        await view.rerender({ isOpen: true })
        mc.frames(5, 100)
        expect(el.style.opacity).toBe('0.5')
        expect(el.style.transform).toBe('translateY(10px)')
        expect(renders).toBe(1)
        // half way: it turns back from there
        await view.rerender({ isOpen: false })
        mc.frames(5, 100)
        expect(el.style.opacity).toBe('0.25')
        mc.frames(5, 100)
        expect(el.style.opacity).toBe('0')
        expect(mc.clock.size).toBe(0)
        await view.unmount()
    })

    it('goes from `initial` to `to` when it mounts there', async () => {
        const mc = createManualClock()
        function Card() {
            const card = useAni(closed, {
                to: open,
                transition: line(1),
                clock: mc.clock,
            })
            return <div ref={card.ref} style={card.style} />
        }
        const view = await mount(Card)
        mc.frames(10, 100)
        expect(first(view).style.opacity).toBe('1')
        await view.unmount()
    })

    it('options that are the props of a component', async () => {
        const mc = createManualClock()
        function Card(props: { to: typeof open; clock: typeof mc.clock }) {
            const card = useAni(closed, {
                get to() {
                    return props.to
                },
                transition: line(1),
                clock: mc.clock,
            })
            return <div ref={card.ref} style={card.style} />
        }
        const view = await mount(Card, { to: closed, clock: mc.clock })
        await view.rerender({ to: open, clock: mc.clock })
        mc.frames(5, 100)
        expect(first(view).style.opacity).toBe('0.5')
        await view.unmount()
    })

    it('a `to` that says the same does not start again', async () => {
        const mc = createManualClock()
        function Card(props: { n: number }) {
            const card = useAni({ x: 0 }, () => {
                void props.n
                return {
                    to: ani.sequence([
                        ani.set({ x: 0 }),
                        ani.to({ x: 100 }, line(1)),
                    ]),
                    render: ({ x }) => ({ width: `${x}px` }),
                    clock: mc.clock,
                }
            })
            return <div ref={card.ref} style={card.style} data-n={props.n} />
        }
        const view = await mount(Card, { n: 0 })
        for (let n = 1; n <= 5; n++) {
            mc.frames(1, 100)
            await view.rerender({ n })
        }
        expect(first(view).style.width).toBe('50px')
        await view.unmount()
    })

    it('a goal that did not change leaves alone where an event sent the value', async () => {
        const mc = createManualClock()
        let card!: { to(goal: { opacity: number }): unknown }
        function Card(props: { to: typeof open }) {
            const own = useAni(closed, () => ({
                to: props.to,
                transition: line(1),
                clock: mc.clock,
            }))
            card = own
            return <div ref={own.ref} style={own.style} />
        }
        const view = await mount(Card, { to: open })
        mc.frames(10, 100)
        await act(() => void card.to({ opacity: 0.5 }))
        mc.frames(10, 100)
        // nothing new is said, by the same object or by another that says the same
        await view.rerender({ to: open })
        await view.rerender({ to: { ...open } })
        mc.frames(10, 100)
        expect(first(view).style.opacity).toBe('0.5')
        await view.rerender({ to: closed })
        mc.frames(10, 100)
        expect(first(view).style.opacity).toBe('0')
        await view.unmount()
    })

    it('a function of a goal is asked whenever what it reads changes', async () => {
        const mc = createManualClock()
        const [depth, setDepth] = createSignal(0.4)
        const goal = ani.stagger(() => ({ opacity: depth() }), 0)
        const Card = () => {
            const card = useAni(
                { opacity: 0 },
                { to: goal as never, transition: line(1), clock: mc.clock }
            )
            return <div ref={card.ref} style={card.style} />
        }
        const view = await mount(Card)
        for (const next of [0.4, 0.8, 0.2]) {
            await act(() => setDepth(next))
            mc.frames(10, 100)
            expect(first(view).style.opacity).toBe(String(next))
        }
        await view.unmount()
    })

    it('an element that comes with another `render` starts as that one draws', async () => {
        const mc = createManualClock()
        const small = ({ opacity }: { opacity: number }) => ({
            width: `${opacity * 10}px`,
        })
        const big = ({ opacity }: { opacity: number }) => ({
            width: `${opacity * 100}px`,
        })
        function Card(props: { shown: boolean; look: typeof big }) {
            const card = useAni(open, () => ({
                render: props.look,
                clock: mc.clock,
            }))
            return (
                <Show when={props.shown}>
                    <div ref={card.ref} />
                </Show>
            )
        }
        const view = await mount(Card, { shown: false, look: small })
        await view.rerender({ shown: true, look: big })
        expect(first(view).style.width).toBe('100px')
        await view.unmount()
    })

    it('`render` draws what the component knows now', async () => {
        const mc = createManualClock()
        const [unit, setUnit] = createSignal('px')
        function Bar() {
            const bar = useAni(
                { x: 3 },
                {
                    clock: mc.clock,
                    render: ({ x }) => ({ width: `${x}${unit()}` }),
                }
            )
            return <div ref={bar.ref} style={bar.style} />
        }
        const view = await mount(Bar)
        expect(first(view).style.width).toBe('3px')
        await act(() => setUnit('rem'))
        expect(first(view).style.width).toBe('3rem')
        expect(mc.clock.size).toBe(0)
        await view.unmount()
    })

    it('state that a drawing reads only where the value is going', async () => {
        const mc = createManualClock()
        const [height, setHeight] = createSignal(100)
        const [goal, setGoal] = createStore({ p: 0 })
        function Panel() {
            const m = useAni(
                { p: 0 },
                {
                    to: goal,
                    render: ({ p }) => ({
                        height: p === 0 ? '0px' : `${p * height()}px`,
                    }),
                    transition: line(1),
                    clock: mc.clock,
                }
            )
            return <div ref={m.ref} style={m.style} />
        }
        const view = await mount(Panel)
        await act(() =>
            setGoal((to) => {
                to.p = 1
            })
        )
        mc.frames(10, 100)
        expect(first(view).style.height).toBe('100px')
        await act(() => setHeight(300))
        expect(first(view).style.height).toBe('300px')
        await view.unmount()
    })

    it('`parts` draws several elements from one value', async () => {
        const mc = createManualClock()
        let made = 0
        function Modal(props: { to: number; label: string }) {
            const m = useAni({ shown: 0 }, () => ({
                to: { shown: props.to },
                transition: line(1),
                clock: mc.clock,
                parts: {
                    dim: ({ shown }) => ({ opacity: shown / 2 }),
                    card: ({ shown }) => ({
                        transform: `scale(${0.5 + shown / 2})`,
                    }),
                },
            }))
            made++
            return (
                <>
                    <i {...m.part('dim')} title={props.label} />
                    <b {...m.part('card')} />
                </>
            )
        }
        const view = await mount(Modal, { to: 0, label: 'a' })
        const dim = view.container.querySelector('i')!
        const card = view.container.querySelector('b')!
        expect(card.style.transform).toBe('scale(0.5)')
        await view.rerender({ to: 1, label: 'b' })
        mc.frames(5, 100)
        expect(dim.title).toBe('b')
        await view.rerender({ to: 1, label: 'c' })
        mc.frames(5, 100)
        expect(dim.title).toBe('c')
        expect(dim.style.opacity).toBe('0.5')
        expect(card.style.transform).toBe('scale(1)')
        expect(made).toBe(1)
        await view.unmount()
    })

    it('`transition` follows the component; a motion under way goes on', async () => {
        const mc = createManualClock()
        function Card(props: { to: number; slow: boolean }) {
            const card = useAni({ opacity: 0 }, () => ({
                to: { opacity: props.to },
                transition: line(props.slow ? 1 : 0.1),
                clock: mc.clock,
            }))
            return <div ref={card.ref} style={card.style} />
        }
        const view = await mount(Card, { to: 0, slow: false })
        await view.rerender({ to: 1, slow: true })
        mc.frames(2, 100)
        expect(first(view).style.opacity).toBe('0.2')
        await view.rerender({ to: 1, slow: false })
        mc.frames(2, 100)
        expect(first(view).style.opacity).toBe('0.4')
        await view.rerender({ to: 0, slow: false })
        mc.frames(1, 100)
        expect(first(view).style.opacity).toBe('0')
        await view.unmount()
    })

    it('is a value: `set`, `to` and timelines work from events and effects', async () => {
        const mc = createManualClock()
        let card!: ReturnType<typeof useAni<{ x: number }>>
        const results: string[] = []
        function Card() {
            card = useAni({ x: 0 }, { clock: mc.clock })
            onSettled(() => {
                const run = card.timeline(ani.to({ x: 1 }, line(1))).play()
                void run.finished.then((result) => results.push(result))
            })
            return null
        }
        const view = await mount(Card)
        await act(() => mc.frames(10, 100))
        expect(card.value.x).toBe(1)
        expect(results).toEqual(['ended'])
        card.set({ x: 5 })
        expect(card.value.x).toBe(5)
        const run = card.to({ x: 0 })
        await view.unmount()
        expect(await run.finished).toBe('disposed')
        expect(card.disposed).toBe(true)
        expect(mc.clock.size).toBe(0)
    })

    it('an element that comes later shows the value as it is, and one that goes is let go', async () => {
        const mc = createManualClock()
        function Card(props: { shown: boolean }) {
            const card = useAni(
                { opacity: 0 },
                { to: { opacity: 1 }, transition: line(1), clock: mc.clock }
            )
            return (
                <Show when={props.shown}>
                    <div ref={card.ref} style={card.style} />
                </Show>
            )
        }
        const view = await mount(Card, { shown: false })
        mc.frames(5, 100)
        await view.rerender({ shown: true })
        const el = first(view)
        expect(el.style.opacity).toBe('0.5')
        await view.rerender({ shown: false })
        mc.frames(1, 100)
        expect(el.style.opacity).toBe('0.5')
        await view.rerender({ shown: true })
        expect(first(view)).not.toBe(el)
        expect(first(view).style.opacity).toBe('0.6')
        await view.unmount()
    })

    it('a `ref` that was taken out of the value lets go of its element too', async () => {
        const mc = createManualClock()
        function Card(props: { shown: boolean }) {
            const { ref } = useAni(
                { opacity: 0 },
                { to: { opacity: 1 }, transition: line(1), clock: mc.clock }
            )
            return (
                <Show when={props.shown}>
                    <div ref={ref} />
                </Show>
            )
        }
        const view = await mount(Card, { shown: true })
        const el = first(view)
        mc.frames(1, 100)
        await view.rerender({ shown: false })
        mc.frames(1, 100)
        expect(el.style.opacity).toBe('0.1')
        await view.unmount()
    })
})

describe('useAniList', () => {
    const shown = { opacity: 1 }
    const hidden = { opacity: 0 }
    const upTo = (n: number) => Array.from({ length: n }, (_, i) => i)

    it('has an item for each element, and staggers them', async () => {
        const { clock, frames } = createManualClock()
        let rows!: { count: number }
        function List(props: { n: number }) {
            const list = useAniList(hidden, {
                to: ani.stagger(ani.to(shown, line(1)), 0.5),
                clock,
            })
            rows = list
            return (
                <For each={upTo(props.n)}>
                    {(i) => <i ref={list.ref(i)} style={list.style(i)} />}
                </For>
            )
        }
        const view = await mount(List, { n: 3 })
        expect(rows.count).toBe(3)
        frames(10, 100)
        expect(all(view)).toEqual([1, 0.5, 0])
        frames(20, 100)
        expect(all(view)).toEqual([1, 1, 1])
        // two that come later take turns among themselves
        await view.rerender({ n: 5 })
        expect(rows.count).toBe(5)
        expect(all(view)).toEqual([1, 1, 1, 0, 0])
        frames(5, 100)
        expect(all(view)).toEqual([1, 1, 1, 0.5, 0])
        frames(5, 100)
        expect(all(view)).toEqual([1, 1, 1, 1, 0.5])
        await view.rerender({ n: 2 })
        expect(rows.count).toBe(2)
        frames(5, 100)
        expect(all(view)).toEqual([1, 1])
        expect(clock.size).toBe(0)
        await view.unmount()
    })

    it('rows of a For that move, come and go', async () => {
        const { clock, frames } = createManualClock()
        let rows!: ReturnType<typeof useAniList<{ opacity: number }>>
        function List(props: { items: string[] }) {
            rows = useAniList(hidden, {
                to: ani.stagger(ani.to(shown, line(1)), 0.5),
                clock,
            })
            return (
                <For each={props.items}>
                    {(_, i) => <i ref={rows.ref(i)} style={rows.style(i)} />}
                </For>
            )
        }
        const view = await mount(List, { items: ['a', 'b', 'c'] })
        frames(10, 100)
        expect(all(view)).toEqual([1, 0.5, 0])
        await view.rerender({ items: ['b', 'c'] })
        expect(rows.count).toBe(2)
        expect(all(view)).toEqual([1, 0.5])
        frames(5, 100)
        await view.rerender({ items: ['c', 'b', 'd', 'e'] })
        expect(all(view)).toEqual([1, 1, 0, 0])
        frames(5, 100)
        expect(all(view)).toEqual([1, 1, 0.5, 0])
        rows.set((i) => ({ opacity: i / 10 }))
        expect(all(view)).toEqual([0, 0.1, 0.2, 0.3])
        await view.unmount()
        expect(clock.size).toBe(0)
    })

    it('functions of an item written in the component do not start it again', async () => {
        const { clock, frames } = createManualClock()
        function List(props: { n: number }) {
            const list = useAniList({ x: 0 }, () => {
                void props.n
                return {
                    to: ani.stagger(
                        (i) =>
                            ani.sequence([
                                ani.set({ x: 0 }),
                                ani.to({ x: 10 * (i + 1) }, line(1)),
                            ]),
                        (i) => i * 0.1
                    ),
                    render: ({ x }) => ({ opacity: x }),
                    clock,
                }
            })
            return [0, 1].map((i) => (
                <i ref={list.ref(i)} style={list.style(i)} data-n={props.n} />
            ))
        }
        const view = await mount(List, { n: 0 })
        for (let n = 1; n <= 5; n++) {
            frames(1, 100)
            await view.rerender({ n })
        }
        expect(all(view)).toEqual([5, 8])
        await view.unmount()
    })

    it('`to` as a function of the item, `initial` too', async () => {
        const { clock, frames } = createManualClock()
        function List(props: { picked: number }) {
            const list = useAniList((i) => ({ opacity: i / 10 }), {
                to: (i) => ({ opacity: i === props.picked ? 1 : 0.5 }),
                transition: line(1),
                clock,
            })
            return [0, 1, 2].map((i) => (
                <i ref={list.ref(i)} style={list.style(i)} />
            ))
        }
        const view = await mount(List, { picked: 1 })
        expect(all(view)).toEqual([0, 0.1, 0.2])
        frames(10, 100)
        expect(all(view)).toEqual([0.5, 1, 0.5])
        await view.rerender({ picked: 2 })
        frames(10, 100)
        expect(all(view)).toEqual([0.5, 0.5, 1])
        await view.unmount()
    })

    it('`count` says how many, with or without elements', async () => {
        const { clock } = createManualClock()
        let list!: { count: number }
        function List(props: { count: number }) {
            list = useAniList(hidden, () => ({ count: props.count, clock }))
            return null
        }
        const view = await mount(List, { count: 4 })
        expect(list.count).toBe(4)
        await view.rerender({ count: 2 })
        expect(list.count).toBe(2)
        await view.unmount()
    })

    it('`count` and `to` change together: each item is asked for once', async () => {
        const { clock, frames } = createManualClock()
        const asked: number[] = []
        let list!: { count: number; values: readonly { opacity: number }[] }
        function List(props: { goals: number[] }) {
            list = useAniList(hidden, () => {
                const { goals } = props
                return {
                    count: goals.length,
                    to: (i: number) => {
                        asked.push(i)
                        return { opacity: goals[i]! }
                    },
                    transition: line(1),
                    clock,
                }
            }) as never
            return null
        }
        const view = await mount(List, { goals: [1, 1] })
        expect(Math.max(...asked)).toBe(1)
        await view.rerender({ goals: [1, 1, 0.5] })
        expect(Math.max(...asked)).toBe(2)
        await view.rerender({ goals: [0.5] })
        frames(10, 100)
        expect(list.count).toBe(1)
        await view.unmount()
    })

    it('`parts` of an item', async () => {
        const { clock, frames } = createManualClock()
        function List() {
            const list = useAniList(
                { x: 0 },
                {
                    to: (i) => ({ x: i }),
                    transition: line(1),
                    parts: {
                        a: ({ x }) => ({ opacity: x }),
                        b: ({ x }, i) => ({ opacity: x + i }),
                    },
                    clock,
                }
            )
            return [0, 1].map((i) => (
                <u>
                    <i {...list.part('a', i)} />
                    <i {...list.part('b', i)} />
                </u>
            ))
        }
        const view = await mount(List)
        expect(all(view)).toEqual([0, 0, 0, 1])
        frames(10, 100)
        expect(all(view)).toEqual([0, 0, 1, 2])
        await view.unmount()
    })

    it('a child that changes alone adds its item', async () => {
        const { clock, frames } = createManualClock()
        const [n, more] = createSignal(1)
        function List() {
            const rows = useAniList(hidden, {
                to: shown,
                transition: line(1),
                clock,
            })
            return (
                <For each={upTo(n())}>
                    {(i) => <i ref={rows.ref(i)} style={rows.style(i)} />}
                </For>
            )
        }
        const view = await mount(List)
        frames(10, 100)
        await act(() => more(3))
        frames(5, 100)
        expect(all(view)).toEqual([1, 0.5, 0.5])
        await act(() => more(0))
        await view.unmount()
    })

    it('a goal a row of a store: rows that come react, those that left are not asked', async () => {
        const { clock, frames } = createManualClock()
        const [state, set] = createStore({ items: [] as { on: boolean }[] })
        function List() {
            const rows = useAniList(hidden, {
                to: (i) => ({ opacity: state.items[i]!.on ? 1 : 0 }),
                transition: line(1),
                clock,
            })
            return (
                <For each={state.items}>
                    {(_, i) => <i ref={rows.ref(i)} style={rows.style(i)} />}
                </For>
            )
        }
        const view = await mount(List)
        const after = async (change: (draft: typeof state) => void) => {
            await act(() => set(change as never))
            frames(10, 100)
            return all(view)
        }
        expect(
            await after((s) => {
                s.items.push({ on: false }, { on: false })
            })
        ).toEqual([0, 0])
        await after((s) => {
            s.items.push({ on: false })
        })
        expect(
            await after((s) => {
                s.items[2]!.on = true
            })
        ).toEqual([0, 0, 1])
        expect(
            await after((s) => {
                s.items.shift()
            })
        ).toEqual([0, 1])
        expect(
            await after((s) => {
                s.items.length = 0
            })
        ).toEqual([])
        expect(
            await after((s) => {
                s.items.push({ on: true })
            })
        ).toEqual([1])
        await view.unmount()
    })
})

describe('useAniValue', () => {
    it('says when what it selects changes, and only then', async () => {
        const mc = createManualClock()
        const seen: number[] = []
        function Percent() {
            const card = useAni(
                { opacity: 0 },
                { to: { opacity: 1 }, transition: line(1), clock: mc.clock }
            )
            const half = useAniValue(card, (v) => Math.floor(v.opacity * 2))
            const show = () => {
                seen.push(half())
                return half()
            }
            return <p>{show()}</p>
        }
        const view = await mount(Percent)
        for (let i = 0; i < 10; i++) await act(() => mc.frames(1, 100))
        expect(seen).toEqual([0, 1, 2])
        expect(view.container.textContent).toBe('2')
        await view.unmount()
    })

    it('gives objects and lists, the same as long as they say the same', async () => {
        const mc = createManualClock()
        let shows = 0
        function C(props: { n: number }) {
            const list = useAniList({ x: 1 }, () => ({
                count: 2,
                clock: mc.clock,
                render: ({ x }: { x: number }) => ({
                    width: `${x + props.n}px`,
                }),
            }))
            const values = useAniValue(list)
            const sum = useAniValue(list, (vs) => ({ sum: vs.length }))
            const show = () => {
                shows++
                return JSON.stringify([values(), sum()])
            }
            return <p>{show()}</p>
        }
        const view = await mount(C, { n: 0 })
        const before = shows
        await view.rerender({ n: 1 })
        expect(view.container.textContent).toBe('[[{"x":1},{"x":1}],{"sum":2}]')
        expect(shows).toBe(before)
        await view.unmount()
    })

    it('another value, and state that `select` reads', async () => {
        const mc = createManualClock()
        const a = ani.value({ x: 1 }, { clock: mc.clock })
        const b = ani.value({ x: 5 }, { clock: mc.clock })
        const [of, setOf] = createSignal(a, { equals: false } as never)
        const [times, setTimes] = createSignal(1)
        function C() {
            const x = useAniValue(
                () => of() as typeof a,
                (v) => v.x * times()
            )
            return <p>{x()}</p>
        }
        const view = await mount(C)
        expect(view.container.textContent).toBe('1')
        await act(() => (setOf as (to: () => typeof a) => void)(() => b))
        expect(view.container.textContent).toBe('5')
        await act(() => a.set({ x: 2 }))
        expect(view.container.textContent).toBe('5')
        await act(() => setTimes(2))
        expect(view.container.textContent).toBe('10')
        await act(() => b.set({ x: 6 }))
        expect(view.container.textContent).toBe('12')
        await view.unmount()
    })
})

describe('useAniEngine', () => {
    it('owns what it is given', async () => {
        const dispose = vi.fn()
        const view = await mount(() => {
            useAniEngine(() => ({ dispose }))
            return null
        })
        expect(dispose).not.toHaveBeenCalled()
        await view.unmount()
        expect(dispose).toHaveBeenCalledTimes(1)
    })

    it('makes another when `deps` change', async () => {
        const disposed: number[] = []
        function C(props: { id: number; other: number }) {
            const engine = useAniEngine(
                () => {
                    const { id } = props
                    void props.other
                    return { id, dispose: () => void disposed.push(id) }
                },
                () => props.id
            )
            return <p>{engine().id}</p>
        }
        const view = await mount(C, { id: 1, other: 1 })
        await view.rerender({ id: 1, other: 2 })
        expect(disposed).toEqual([])
        await view.rerender({ id: 2, other: 2 })
        expect(disposed).toEqual([1])
        expect(view.container.textContent).toBe('2')
        await view.unmount()
        expect(disposed).toEqual([1, 2])
    })
})

describe('elements of a list that come and go', () => {
    it('are asked for in the flush they come in', async () => {
        const mc = createManualClock()
        const [count, setCount] = createSignal(2)
        let list!: { readonly status: string; readonly count: number }
        const container = document.createElement('div')
        const dispose = render(() => {
            const rows = useAniList(
                { opacity: 0 },
                { to: ani.stagger({ opacity: 1 }, 0.02), clock: mc.clock }
            )
            list = rows
            return (
                <For each={Array.from({ length: count() }, (_, i) => i)}>
                    {(i) => <p ref={rows.ref(i)} style={rows.style(i)} />}
                </For>
            )
        }, container)
        flush()
        mc.frames(100, 16)
        expect(list.status).toBe('IDLE')
        flush(() => void setCount(4))
        expect([list.status, list.count, mc.clock.size]).toEqual([
            'PLAYING',
            4,
            1,
        ])
        dispose()
        await act()
        expect(mc.clock.size).toBe(0)
    })
})
