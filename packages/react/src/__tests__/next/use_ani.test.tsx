// @vitest-environment jsdom

import { ani } from '@freestylejs/ani-core/next'
import { Activity, StrictMode, useLayoutEffect, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import { useAni, useAniEngine, useAniList, useAniValue } from '../../next'
import { act, mount } from '../helpers'

afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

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
        function Card({ isOpen }: { isOpen: boolean }) {
            renders++
            const card = useAni(closed, {
                to: isOpen ? open : closed,
                transition: line(1),
                clock: mc.clock,
            })
            return <div ref={card.ref} style={card.style} />
        }
        const view = await mount(<Card isOpen={false} />)
        const el = first(view)
        expect(el.style.opacity).toBe('0')
        expect(el.style.transform).toBe('translateY(20px)')
        expect(mc.clock.size).toBe(0)

        await view.rerender(<Card isOpen={true} />)
        mc.frames(5, 100)
        expect(el.style.opacity).toBe('0.5')
        expect(el.style.transform).toBe('translateY(10px)')
        expect(renders).toBe(2)
        // half way: it turns back from there
        await view.rerender(<Card isOpen={false} />)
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
        const view = await mount(<Card />)
        mc.frames(10, 100)
        expect(first(view).style.opacity).toBe('1')
        await view.unmount()
    })

    it('a `to` written in the render and saying the same does not start again', async () => {
        const mc = createManualClock()
        function Card({ n }: { n: number }) {
            const card = useAni(
                { x: 0 },
                {
                    to: ani.sequence([
                        ani.set({ x: 0 }),
                        ani.to({ x: 100 }, line(1)),
                    ]),
                    render: ({ x }) => ({ width: `${x}px` }),
                    clock: mc.clock,
                }
            )
            return <div ref={card.ref} style={card.style} data-n={n} />
        }
        const view = await mount(<Card n={0} />)
        for (let n = 1; n <= 5; n++) {
            mc.frames(1, 100)
            await view.rerender(<Card n={n} />)
        }
        expect(first(view).style.width).toBe('50px')
        await view.unmount()
    })

    it('a goal that did not change leaves alone where an event sent the value', async () => {
        const mc = createManualClock()
        let card!: { to(goal: { opacity: number }): unknown }
        function Card({ to }: { to: typeof open }) {
            const own = useAni(closed, {
                to,
                transition: line(1),
                clock: mc.clock,
            })
            card = own
            return <div ref={own.ref} style={own.style} />
        }
        const view = await mount(<Card to={open} />)
        mc.frames(10, 100)
        await act(() => void card.to({ opacity: 0.5 }))
        mc.frames(10, 100)
        // nothing new is said, by the same object or by another that says the same
        await view.rerender(<Card to={open} />)
        await view.rerender(<Card to={{ ...open }} />)
        mc.frames(10, 100)
        expect(first(view).style.opacity).toBe('0.5')
        await view.rerender(<Card to={closed} />)
        mc.frames(10, 100)
        expect(first(view).style.opacity).toBe('0')
        await view.unmount()
    })

    it('a function of a goal is asked at every render, though it is the same one', async () => {
        const mc = createManualClock()
        let depth = 0.4
        const from = { opacity: 0 }
        const goal = ani.stagger(() => ({ opacity: depth }), 0)
        const Card = (_: { tick: number }) => {
            const card = useAni(from, {
                to: goal as never,
                transition: line(1),
                clock: mc.clock,
            })
            return <div ref={card.ref} style={card.style} />
        }
        const view = await mount(<Card tick={0} />)
        mc.frames(10, 100)
        expect(first(view).style.opacity).toBe('0.4')
        depth = 0.8
        await view.rerender(<Card tick={1} />)
        mc.frames(10, 100)
        expect(first(view).style.opacity).toBe('0.8')
        depth = 0.2
        await view.rerender(<Card tick={2} />)
        mc.frames(10, 100)
        expect(first(view).style.opacity).toBe('0.2')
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
        const seen: string[] = []
        function Card({ shown, look }: { shown: boolean; look: typeof big }) {
            const card = useAni(open, { render: look, clock: mc.clock })
            return (
                shown && (
                    <div
                        ref={(el) => {
                            card.ref(el)
                            if (el) seen.push(el.style.width)
                        }}
                    />
                )
            )
        }
        const view = await mount(<Card shown={false} look={small} />)
        await view.rerender(<Card shown={true} look={big} />)
        expect(seen).toEqual(['100px'])
        await view.unmount()
    })

    it('`render` draws what the component knows now', async () => {
        const mc = createManualClock()
        const draws = vi.fn()
        function Bar({ unit }: { unit: string }) {
            const bar = useAni(
                { x: 3 },
                {
                    clock: mc.clock,
                    render: ({ x }) => {
                        draws()
                        return { width: `${x}${unit}` }
                    },
                }
            )
            return <div ref={bar.ref} style={bar.style} />
        }
        const view = await mount(<Bar unit="px" />)
        expect(first(view).style.width).toBe('3px')
        await view.rerender(<Bar unit="rem" />)
        expect(first(view).style.width).toBe('3rem')
        expect(mc.clock.size).toBe(0)
        await view.unmount()
    })

    it('`parts` draws several elements from one value', async () => {
        const mc = createManualClock()
        function Modal({ to }: { to: number }) {
            const m = useAni(
                { shown: 0 },
                {
                    to: { shown: to },
                    transition: line(1),
                    clock: mc.clock,
                    parts: {
                        dim: ({ shown }) => ({ opacity: shown / 2 }),
                        card: ({ shown }) => ({
                            transform: `scale(${0.5 + shown / 2})`,
                        }),
                    },
                }
            )
            return (
                <>
                    <i {...m.part('dim')} />
                    <b {...m.part('card')} />
                </>
            )
        }
        const view = await mount(<Modal to={0} />)
        const dim = view.container.querySelector('i')!
        const card = view.container.querySelector('b')!
        expect(card.style.transform).toBe('scale(0.5)')
        await view.rerender(<Modal to={1} />)
        mc.frames(10, 100)
        expect(dim.style.opacity).toBe('0.5')
        expect(card.style.transform).toBe('scale(1)')
        await view.unmount()
    })

    it('`transition` follows the component; a motion under way goes on', async () => {
        const mc = createManualClock()
        function Card({ to, slow }: { to: number; slow: boolean }) {
            const card = useAni(
                { opacity: 0 },
                {
                    to: { opacity: to },
                    transition: line(slow ? 1 : 0.1),
                    clock: mc.clock,
                }
            )
            return <div ref={card.ref} style={card.style} />
        }
        const view = await mount(<Card to={0} slow={false} />)
        await view.rerender(<Card to={1} slow={true} />)
        mc.frames(2, 100)
        expect(first(view).style.opacity).toBe('0.2')
        await view.rerender(<Card to={1} slow={false} />)
        mc.frames(2, 100)
        expect(first(view).style.opacity).toBe('0.4')
        await view.rerender(<Card to={0} slow={false} />)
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
            useLayoutEffect(() => {
                const run = card.timeline(ani.to({ x: 1 }, line(1))).play()
                void run.finished.then((result) => results.push(result))
            }, [])
            return null
        }
        const view = await mount(<Card />)
        await act(async () => mc.frames(10, 100))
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

    it('StrictMode: one value, one passage', async () => {
        const mc = createManualClock()
        const warn = vi
            .spyOn(console, 'warn')
            .mockImplementation(() => undefined)
        function Card({ to }: { to: number }) {
            const card = useAni(
                { opacity: 0 },
                {
                    to: ani.sequence([
                        ani.set({ opacity: 0 }),
                        ani.to({ opacity: to }, line(1)),
                    ]),
                    clock: mc.clock,
                }
            )
            return <div ref={card.ref} style={card.style} />
        }
        const view = await mount(
            <StrictMode>
                <Card to={1} />
            </StrictMode>
        )
        mc.frames(5, 100)
        expect(first(view).style.opacity).toBe('0.5')
        expect(mc.clock.size).toBe(1)
        await view.unmount()
        expect(mc.clock.size).toBe(0)
        expect(warn).not.toHaveBeenCalled()
    })

    it.skipIf(Activity === undefined)(
        'hidden for longer than a task: it comes back as new, and goes where `to` says',
        async () => {
            const mc = createManualClock()
            function Card() {
                const card = useAni(
                    { opacity: 0 },
                    {
                        to: { opacity: 1 },
                        transition: line(1),
                        clock: mc.clock,
                    }
                )
                return <div ref={card.ref} style={card.style} />
            }
            const show = (mode: 'visible' | 'hidden') => (
                <Activity mode={mode}>
                    <Card />
                </Activity>
            )
            const view = await mount(show('visible'))
            mc.frames(5, 100)
            await view.rerender(show('hidden'))
            expect(mc.clock.size).toBe(0)
            await view.rerender(show('visible'))
            mc.frames(10, 100)
            expect(first(view).style.opacity).toBe('1')
            expect(mc.clock.size).toBe(0)
            await view.unmount()
        }
    )

    it('an element that comes later shows the value as it is', async () => {
        const mc = createManualClock()
        function Card({ shown }: { shown: boolean }) {
            const card = useAni(
                { opacity: 0 },
                { to: { opacity: 1 }, transition: line(1), clock: mc.clock }
            )
            return shown ? <div ref={card.ref} style={card.style} /> : null
        }
        const view = await mount(<Card shown={false} />)
        mc.frames(5, 100)
        await view.rerender(<Card shown={true} />)
        expect(first(view).style.opacity).toBe('0.5')
        await view.unmount()
    })
})

describe('useAniList', () => {
    const shown = { opacity: 1 }
    const hidden = { opacity: 0 }
    const mc = () => createManualClock()

    it('has an item for each element, and staggers them', async () => {
        const { clock, frames } = mc()
        let rows!: { count: number }
        function List({ n }: { n: number }) {
            const list = useAniList(hidden, {
                to: ani.stagger(ani.to(shown, line(1)), 0.5),
                clock,
            })
            rows = list
            return Array.from({ length: n }, (_, i) => (
                <i key={i} ref={list.ref(i)} style={list.style(i)} />
            ))
        }
        const view = await mount(<List n={3} />)
        expect(rows.count).toBe(3)
        frames(10, 100)
        expect(all(view)).toEqual([1, 0.5, 0])
        frames(20, 100)
        expect(all(view)).toEqual([1, 1, 1])
        // two that come later take turns among themselves
        await view.rerender(<List n={5} />)
        expect(rows.count).toBe(5)
        expect(all(view)).toEqual([1, 1, 1, 0, 0])
        frames(5, 100)
        expect(all(view)).toEqual([1, 1, 1, 0.5, 0])
        frames(5, 100)
        expect(all(view)).toEqual([1, 1, 1, 1, 0.5])
        await view.rerender(<List n={2} />)
        expect(rows.count).toBe(2)
        frames(5, 100)
        expect(all(view)).toEqual([1, 1])
        expect(clock.size).toBe(0)
        await view.unmount()
    })

    it('functions of an item written in the render do not start it again', async () => {
        const { clock, frames } = mc()
        function List({ n }: { n: number }) {
            const list = useAniList(
                { x: 0 },
                {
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
            )
            return [0, 1].map((i) => (
                <i key={i} ref={list.ref(i)} style={list.style(i)} data-n={n} />
            ))
        }
        const view = await mount(<List n={0} />)
        for (let n = 1; n <= 5; n++) {
            frames(1, 100)
            await view.rerender(<List n={n} />)
        }
        expect(all(view)).toEqual([5, 8])
        await view.unmount()
    })

    it('`to` as a function of the item, `initial` too', async () => {
        const { clock, frames } = mc()
        function List({ picked }: { picked: number }) {
            const list = useAniList((i) => ({ opacity: i / 10 }), {
                to: (i) => ({ opacity: i === picked ? 1 : 0.5 }),
                transition: line(1),
                clock,
            })
            return [0, 1, 2].map((i) => (
                <i key={i} ref={list.ref(i)} style={list.style(i)} />
            ))
        }
        const view = await mount(<List picked={1} />)
        expect(all(view)).toEqual([0, 0.1, 0.2])
        frames(10, 100)
        expect(all(view)).toEqual([0.5, 1, 0.5])
        await view.rerender(<List picked={2} />)
        frames(10, 100)
        expect(all(view)).toEqual([0.5, 0.5, 1])
        await view.unmount()
    })

    it('`count` says how many, with or without elements', async () => {
        const { clock } = mc()
        let list!: { count: number }
        function List({ count }: { count: number }) {
            list = useAniList(hidden, { count, clock })
            return null
        }
        const view = await mount(<List count={4} />)
        expect(list.count).toBe(4)
        await view.rerender(<List count={2} />)
        expect(list.count).toBe(2)
        await view.unmount()
    })

    it('`parts` of an item', async () => {
        const { clock, frames } = mc()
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
                <u key={i}>
                    <i {...list.part('a', i)} />
                    <i {...list.part('b', i)} />
                </u>
            ))
        }
        const view = await mount(<List />)
        expect(all(view)).toEqual([0, 0, 0, 1])
        frames(10, 100)
        expect(all(view)).toEqual([0, 0, 1, 2])
        await view.unmount()
    })

    it('a child that commits alone adds its item', async () => {
        const { clock, frames } = mc()
        let more!: (n: number) => void
        type Rows = ReturnType<typeof useAniList<{ opacity: number }>>
        function Rows({ rows }: { rows: Rows }) {
            const [n, setN] = useState(1)
            more = setN
            return Array.from({ length: n }, (_, i) => (
                <i key={i} ref={rows.ref(i)} style={rows.style(i)} />
            ))
        }
        function List() {
            const rows = useAniList(hidden, {
                to: shown,
                transition: line(1),
                clock,
            })
            return <Rows rows={rows} />
        }
        const view = await mount(<List />)
        frames(10, 100)
        await act(async () => more(3))
        frames(5, 100)
        expect(all(view)).toEqual([1, 0.5, 0.5])
        await act(async () => more(0))
        await view.unmount()
    })
})

describe('useAniValue', () => {
    it('renders when what it selects changes, and only then', async () => {
        const mc = createManualClock()
        const seen: number[] = []
        function Percent() {
            const card = useAni(
                { opacity: 0 },
                { to: { opacity: 1 }, transition: line(1), clock: mc.clock }
            )
            const half = useAniValue(card, (v) => Math.floor(v.opacity * 2))
            seen.push(half)
            return <p>{half}</p>
        }
        const view = await mount(<Percent />)
        for (let i = 0; i < 10; i++) await act(async () => mc.frames(1, 100))
        expect(seen).toEqual([0, 1, 2])
        expect(view.container.textContent).toBe('2')
        await view.unmount()
    })

    it('gives objects and lists, the same as long as they say the same', async () => {
        const mc = createManualClock()
        let renders = 0
        function C({ n }: { n: number }) {
            renders++
            const list = useAniList(
                { x: 1 },
                {
                    count: 2,
                    clock: mc.clock,
                    render: ({ x }) => ({ width: `${x + n}px` }),
                }
            )
            const values = useAniValue(list)
            const sum = useAniValue(list, (vs) => ({ sum: vs.length }))
            return <p>{JSON.stringify([values, sum])}</p>
        }
        const view = await mount(<C n={0} />)
        await view.rerender(<C n={1} />)
        expect(view.container.textContent).toBe('[[{"x":1},{"x":1}],{"sum":2}]')
        expect(renders).toBe(2)
        await view.unmount()
    })
})

it('useAniEngine owns what it is given', async () => {
    const disposed: number[] = []
    function C({ id }: { id: number }) {
        useAniEngine(() => ({ dispose: () => void disposed.push(id) }), [id])
        return null
    }
    const view = await mount(<C id={1} />)
    await view.rerender(<C id={1} />)
    expect(disposed).toEqual([])
    await view.rerender(<C id={2} />)
    expect(disposed).toEqual([1])
    await view.unmount()
    expect(disposed).toEqual([1, 2])
})
