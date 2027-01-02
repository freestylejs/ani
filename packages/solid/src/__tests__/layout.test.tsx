// @vitest-environment jsdom

// The tests of `@freestylejs/ani-react/layout`, for Solid.
import { ani } from '@freestylejs/ani-core'
import type {
    EngineGroupOptions,
    EngineOptions,
} from '@freestylejs/ani-layout/adapter'
import { createSignal } from 'solid-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../core/src/testing/index'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    usePresence,
    usePresenceControl,
} from '../layout'
import { act, hearsNothing, mount } from './helpers'

const engine = vi.hoisted(() => ({
    added: [] as unknown[],
}))
vi.mock('@freestylejs/ani-layout/adapter', async (original) => {
    const actual =
        await original<typeof import('@freestylejs/ani-layout/adapter')>()
    return {
        ...actual,
        createEngineGroup(options: EngineGroupOptions = {}) {
            const group = actual.createEngineGroup(options)
            const { add } = group
            group.add = (element: HTMLElement, own?: EngineOptions) => {
                engine.added.push(own?.motion)
                return add(element, own)
            }
            return group
        },
    }
})

hearsNothing()

const line = (duration: number) => ani.curve({ duration, ease: 'linear' })
const soft = ani.spring({ duration: 0.4, bounce: 0.1 })
const fade = {
    enter: { opacity: 1, translateY: 0 },
    exit: { opacity: 0, translateY: 10 },
}

afterEach(() => {
    engine.added.length = 0
})

describe('usePresence', () => {
    const setup = () => {
        const mc = createManualClock()
        const ends: string[] = []
        function Toast(props: { text?: string }) {
            const toast = usePresence(fade, {
                transition: line(1),
                clock: mc.clock,
            })
            return (
                <p
                    ref={toast.ref}
                    style={toast.style}
                    data-present={String(toast.isPresent)}
                >
                    {props.text}
                </p>
            )
        }
        const Page = (props: { shown: string | null; initial?: boolean }) => (
            <AnimatePresence
                when={props.shown}
                initial={props.initial}
                onExitComplete={(text) => ends.push(text)}
            >
                {(text) => <Toast text={text()} />}
            </AnimatePresence>
        )
        const turn = (frames: number) => act(() => mc.frames(frames, 100))
        return { mc, Page, turn, ends }
    }

    it('enters from where the exit ends, leaves, and turns back on the way', async () => {
        const { mc, Page, turn, ends } = setup()
        const view = await mount(Page, { shown: null as string | null })
        const toast = () => view.container.querySelector('p')
        await view.rerender({ shown: 'a' })
        const el = toast()!
        expect(el.style.opacity).toBe('0')
        await turn(5)
        expect(el.style.opacity).toBe('0.5')
        expect(el.style.transform).toBe('translateY(5px)')
        await turn(6)
        // at rest it is as the page says
        expect(el.style.opacity).toBe('')
        await view.rerender({ shown: null })
        expect(el.dataset.present).toBe('false')
        expect(el.textContent).toBe('a')
        await turn(4)
        expect(el.style.opacity).toBe('0.6')
        await view.rerender({ shown: 'b' })
        // the same child, alive all along
        expect(toast()).toBe(el)
        expect(el.textContent).toBe('b')
        await turn(5)
        expect(el.style.opacity).toBe('0.8')
        await turn(6)
        // in again, and as the page says again
        expect(el.style.opacity).toBe('')
        expect(el.style.transform).toBe('')
        await view.rerender({ shown: null })
        await turn(11)
        expect(toast()).toBeNull()
        expect(ends).toEqual(['b'])
        expect(mc.clock.size).toBe(0)
        await view.unmount()
    })

    it('a first child is in at once, unless `initial`', async () => {
        const { Page, turn } = setup()
        const still = await mount(Page, { shown: 'a' })
        expect(still.container.querySelector('p')!.style.opacity).toBe('')
        await still.unmount()
        const enters = await mount(Page, { shown: 'a', initial: true })
        expect(enters.container.querySelector('p')!.style.opacity).toBe('0')
        await turn(5)
        expect(enters.container.querySelector('p')!.style.opacity).toBe('0.5')
        await enters.unmount()
    })
})

describe('AnimatePresence', () => {
    const list = (mode?: 'sync' | 'popLayout' | 'wait') => {
        const mc = createManualClock()
        function Row(props: { name: string; at: number }) {
            const row = usePresence(
                { enter: { opacity: 1 }, exit: { opacity: 0 } },
                { transition: line(1), clock: mc.clock }
            )
            return (
                <li ref={row.ref} style={row.style} data-at={props.at}>
                    {props.name}
                </li>
            )
        }
        const Page = (props: { items: string[] }) => (
            <ul>
                <AnimatePresence each={props.items} mode={mode}>
                    {(name, i) => <Row name={name} at={i()} />}
                </AnimatePresence>
            </ul>
        )
        const turn = (frames: number) => act(() => mc.frames(frames, 100))
        return { Page, turn }
    }
    const names = (view: { container: HTMLElement }) =>
        [...view.container.querySelectorAll('li')].map((li) => li.textContent)

    it('rows that leave stay where they were until they have left', async () => {
        const { Page, turn } = list()
        const view = await mount(Page, { items: ['a', 'b', 'c'] })
        const [a, b, c] = view.container.querySelectorAll('li')
        await view.rerender({ items: ['c', 'a', 'd'] })
        expect(names(view)).toEqual(['c', 'a', 'b', 'd'])
        const now = view.container.querySelectorAll('li')
        expect([now[0], now[1], now[2]]).toEqual([c, a, b])
        expect(c!.dataset.at).toBe('0')
        expect(now[3]!.style.opacity).toBe('0')
        await turn(5)
        expect(b!.style.opacity).toBe('0.5')
        // it comes back before it has left, and is the same row
        await view.rerender({ items: ['b', 'c', 'a', 'd'] })
        await turn(11)
        expect(names(view)).toEqual(['b', 'c', 'a', 'd'])
        expect(view.container.querySelector('li')).toBe(b)
        await view.rerender({ items: [] })
        await turn(11)
        expect(names(view)).toEqual([])
        await view.unmount()
    })

    it('`wait`: a newcomer comes once the one before has left', async () => {
        const { Page, turn } = list('wait')
        const view = await mount(Page, { items: ['a'] })
        await view.rerender({ items: ['b'] })
        expect(names(view)).toEqual(['a'])
        await turn(5)
        expect(names(view)).toEqual(['a'])
        await turn(6)
        expect(names(view)).toEqual(['b'])
        await view.unmount()
    })

    it('`popLayout` lifts a row that leaves out of the flow, where it was', async () => {
        const { Page, turn } = list('popLayout')
        const rect = vi
            .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
            .mockImplementation(function (this: HTMLElement) {
                return this.localName === 'li'
                    ? new DOMRect(10, 20, 30, 40)
                    : new DOMRect()
            })
        const view = await mount(Page, { items: ['a', 'b'] })
        const [a] = view.container.querySelectorAll('li')
        await view.rerender({ items: ['b'] })
        expect(a!.style.position).toBe('absolute')
        expect(a!.style.left).toBe('10px')
        expect(a!.style.top).toBe('20px')
        expect(a!.style.width).toBe('30px')
        await turn(11)
        expect(names(view)).toEqual(['b'])
        rect.mockRestore()
        await view.unmount()
    })

    it('an entrance cut short by `popLayout` keeps what it draws and no longer moves', async () => {
        const mc = createManualClock()
        function Row() {
            const row = usePresence(
                {
                    initial: { opacity: 1, translateY: 20 },
                    enter: { opacity: 1, translateY: 0 },
                    // where the entrance is when it is cut short
                    exit: { opacity: 0, translateY: 10 },
                },
                { transition: line(1), clock: mc.clock }
            )
            return <li ref={row.ref} style={row.style} />
        }
        const Page = (props: { items: string[] }) => (
            <AnimatePresence each={props.items} mode="popLayout" initial={true}>
                {() => <Row />}
            </AnimatePresence>
        )
        const turn = (frames: number) => act(() => mc.frames(frames, 100))
        const view = await mount(Page, { items: ['a'] })
        const [a] = view.container.querySelectorAll('li')
        await turn(5)
        expect(a!.style.transform).toBe('translateY(10px)')
        await view.rerender({ items: [] })
        expect(a!.style.position).toBe('absolute')
        expect(a!.style.transform).toBe('translateY(10px)')
        await turn(5)
        expect(a!.style.opacity).toBe('0.5')
        expect(a!.style.transform).toBe('translateY(10px)')
        await view.unmount()
    })

    it('rows by a key: another item by the same key is the same row', async () => {
        const made: number[] = []
        const Page = (props: { items: { id: number; text: string }[] }) => (
            <AnimatePresence each={props.items} keyed={(item) => item.id}>
                {(item, i) => {
                    made.push(1)
                    return (
                        <li>
                            {i()}
                            {item().text}
                        </li>
                    )
                }}
            </AnimatePresence>
        )
        const view = await mount(Page, {
            items: [
                { id: 1, text: 'a' },
                { id: 2, text: 'b' },
            ],
        })
        await view.rerender({
            items: [
                { id: 2, text: 'B' },
                { id: 1, text: 'A' },
            ],
        })
        expect(names(view)).toEqual(['0B', '1A'])
        expect(made.length).toBe(2)
        await view.unmount()
    })

    it('`when` with `keyed`: another value is another child', async () => {
        const mc = createManualClock()
        function Page(props: { tab: string }) {
            return (
                <AnimatePresence when={props.tab} keyed={true} mode="wait">
                    {(tab) => {
                        const page = usePresence(
                            { enter: { opacity: 1 }, exit: { opacity: 0 } },
                            { transition: line(1), clock: mc.clock }
                        )
                        return (
                            <li ref={page.ref} style={page.style}>
                                {tab}
                            </li>
                        )
                    }}
                </AnimatePresence>
            )
        }
        const view = await mount(Page, { tab: 'one' })
        await view.rerender({ tab: 'two' })
        expect(names(view)).toEqual(['one'])
        await act(() => mc.frames(11, 100))
        expect(names(view)).toEqual(['two'])
        await view.unmount()
    })

    it('a child as it is, and an exit of its own', async () => {
        const [open, setOpen] = createSignal(true)
        let done!: () => void
        function Own() {
            const control = usePresenceControl({ maxExit: Infinity })
            const leaveNow = () => {
                done = control.safeToRemove
            }
            return (
                <li data-present={String(control.isPresent)}>
                    <input ref={(el) => el.addEventListener('x', leaveNow)} />
                </li>
            )
        }
        const Page = () => (
            <AnimatePresence when={open()}>
                <Own />
            </AnimatePresence>
        )
        const view = await mount(Page)
        const li = view.container.querySelector('li')!
        const read = () =>
            li.querySelector('input')!.dispatchEvent(new Event('x'))
        await act(() => setOpen(false))
        expect(li.dataset.present).toBe('false')
        read()
        const early = done
        // it turns back: what that exit had to say no longer counts
        await act(() => setOpen(true))
        await act(() => setOpen(false))
        await act(early)
        expect(view.container.querySelector('li')).toBe(li)
        read()
        await act(done)
        expect(view.container.querySelector('li')).toBeNull()
        await view.unmount()
    })
})

describe('LayoutGroup', () => {
    it('`transition` and `delay` reach the engine, a group first', async () => {
        function Card() {
            return <i ref={useLayout({ delay: 0.1 })} />
        }
        function Own() {
            return <i ref={useLayout({ transition: line(0.2) })} />
        }
        const view = await mount(() => (
            <LayoutGroup transition={soft}>
                <Card />
                <Own />
            </LayoutGroup>
        ))
        const spring = { type: 'spring', duration: 0.4, bounce: 0.1 }
        expect(engine.added[0]).toEqual({ ...spring, delay: 0.1 })
        expect(engine.added[1]).toMatchObject({ type: 'timing', duration: 0.2 })
        await view.unmount()
    })
})
