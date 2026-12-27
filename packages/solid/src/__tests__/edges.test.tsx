// @vitest-environment jsdom

// Changes that come at an awkward time: twice in a task, while data is awaited, as something leaves.
import { ani } from '@freestylejs/ani-core/next'
import { type JSX, render } from '@solidjs/web'
import {
    action,
    createMemo,
    createSignal,
    createStore,
    For,
    flush,
    Loading,
    Show,
} from 'solid-js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../core/src/testing/index'
import { useTap } from '../gesture'
import { useAni, useAniList } from '../index'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    usePresence,
    usePresenceControl,
} from '../layout'
import { act, hearsNothing } from './helpers'
import { layOut } from './homology/scene'

hearsNothing()

let undo: () => void
beforeAll(() => {
    undo = layOut()
})
afterAll(() => undo())

const line = (duration: number) => ani.curve({ duration, ease: 'linear' })
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
function show(Page: () => JSX.Element) {
    const container = document.createElement('div')
    document.body.append(container)
    const dispose = render(() => <Page />, container)
    flush()
    return { container, dispose }
}

describe('AnimatePresence', () => {
    it('its one child may be an element that changes', async () => {
        const [n, setN] = createSignal(1)
        const Step = () => (
            <Show when={n() === 1} fallback={<b>two</b>}>
                <b>one</b>
            </Show>
        )
        const { container, dispose } = show(() => (
            <AnimatePresence when={true}>
                <Step />
            </AnimatePresence>
        ))
        expect(container.textContent).toBe('one')
        await act(() => setN(2))
        expect(container.textContent).toBe('two')
        dispose()
    })

    it('keyed, its child is given the value itself', () => {
        const { container, dispose } = show(() => (
            <AnimatePresence when="x" keyed={true}>
                {(name) => <b>{name.toUpperCase()}</b>}
            </AnimatePresence>
        ))
        expect(container.textContent).toBe('X')
        dispose()
    })

    it('a row that a held change took away and gave back never left', async () => {
        const mc = createManualClock()
        const [items, setItems] = createSignal(['a', 'b'])
        const Row = (props: { name: string }) => {
            const row = usePresence(
                { enter: { opacity: 1 }, exit: { opacity: 0 } },
                { transition: line(1), clock: mc.clock as never }
            )
            return (
                <li ref={row.ref} style={row.style}>
                    {props.name}
                </li>
            )
        }
        const { container, dispose } = show(() => (
            <AnimatePresence each={items()}>
                {(name) => <Row name={name} />}
            </AnimatePresence>
        ))
        const held = action(function* () {
            setItems(['a'])
            yield wait(5)
            setItems(['a', 'b'])
            yield wait(5)
        })
        await held()
        await act()
        expect(mc.clock.size).toBe(0)
        expect(
            [...container.querySelectorAll('li')].map((li) => [
                li.textContent,
                li.style.opacity,
            ])
        ).toEqual([
            ['a', ''],
            ['b', ''],
        ])
        dispose()
    })

    it('an item that is not equal to itself is an item', () => {
        const { container, dispose } = show(() => (
            <AnimatePresence each={[Number.NaN, 1]}>
                {(n) => <b>{String(n)}</b>}
            </AnimatePresence>
        ))
        expect(container.textContent).toContain('1')
        dispose()
    })

    it('`safeToRemove` read as the element is made ends the exit that comes', async () => {
        const [is, set] = createSignal(true)
        const Card = () => {
            const { safeToRemove } = usePresenceControl()
            return <button type="button" onClick={safeToRemove} />
        }
        const { container, dispose } = show(() => (
            <AnimatePresence when={is()}>
                <Card />
            </AnimatePresence>
        ))
        await act(() => set(false))
        const button = container.querySelector('button')!
        await act(() => button.click())
        expect(container.querySelector('button')).toBeNull()
        dispose()
    })
})

describe('changes that wait for data', () => {
    it('write no style an element had as they began', async () => {
        const mc = createManualClock()
        const [is, set] = createSignal(false)
        const { container, dispose } = show(() => {
            const card = useAni(
                { opacity: 0 },
                { to: { opacity: 1 }, transition: line(1), clock: mc.clock }
            )
            return (
                <div
                    ref={card.ref}
                    style={{ ...card.style, color: is() ? 'red' : 'blue' }}
                />
            )
        })
        const el = container.firstElementChild as HTMLElement
        mc.frames(3, 100)
        const done = action(function* () {
            set(true)
            yield wait(5)
        })()
        flush()
        mc.frames(20, 100)
        await done
        await act()
        expect([el.style.opacity, el.style.color]).toEqual(['1', 'red'])
        dispose()
    })

    it('move what they move, from where it is as they land', async () => {
        const mc = createManualClock()
        const [items, setItems] = createSignal(['a', 'b', 'c'])
        const Row = (props: { name: string }) => (
            <li ref={useLayout()}>{props.name}</li>
        )
        const { container, dispose } = show(() => (
            <LayoutGroup
                on={items()}
                transition={line(1)}
                clock={mc.clock as never}
            >
                <ul>
                    <For each={items()}>{(name) => <Row name={name} />}</For>
                </ul>
            </LayoutGroup>
        ))
        await act()
        const done = action(function* () {
            setItems(['c', 'a', 'b'])
            yield wait(5)
        })()
        await done
        await act()
        expect(
            [...container.querySelectorAll('li')].map(
                (li) => li.style.translate
            )
        ).toEqual(['0px 40px', '0px -20px', '0px -20px'])
        dispose()
    })

    it('options may wait for data, and are said once it is there', async () => {
        const mc = createManualClock()
        const { container, dispose } = show(() => (
            <Loading fallback="...">
                {(() => {
                    const goal = createMemo(async () => {
                        await wait(5)
                        return 1
                    })
                    const card = useAni(
                        { opacity: 0 },
                        {
                            transition: line(1),
                            clock: mc.clock,
                            get to() {
                                return { opacity: goal() }
                            },
                        }
                    )
                    return <div ref={card.ref} style={card.style} />
                })()}
            </Loading>
        ))
        await wait(20)
        await act()
        mc.frames(20, 100)
        expect(container.querySelector('div')!.style.opacity).toBe('1')
        dispose()
    })

    it('a recognizer has the options of when its element comes', async () => {
        const heard: number[] = []
        const [n, setN] = createSignal(1)
        const { container, dispose } = show(() => (
            <Loading fallback="...">
                {(() => {
                    const slow = createMemo(async () => {
                        await wait(5)
                        return 'x'
                    })
                    const tap = useTap(() => {
                        const at = n()
                        return { onRecognize: () => void heard.push(at) }
                    })
                    return (
                        <button type="button" ref={tap.attach}>
                            {slow()}
                        </button>
                    )
                })()}
            </Loading>
        ))
        await act(() => setN(2))
        await wait(20)
        await act()
        const button = container.querySelector('button')!
        for (const type of ['pointerdown', 'pointerup'])
            button.dispatchEvent(
                Object.assign(
                    new MouseEvent(type, { bubbles: true, buttons: 1 }),
                    { pointerId: 1, pointerType: 'mouse', isPrimary: true }
                )
            )
        await act()
        expect(heard).toEqual([2])
        dispose()
    })
})

describe('useAni', () => {
    it('a goal whose getter says something else moves', async () => {
        const mc = createManualClock()
        const [goal, setGoal] = createStore({ opacity: 0.2 })
        const { container, dispose } = show(() => {
            const card = useAni({ opacity: 0 }, () => ({
                to: {
                    get opacity() {
                        return goal.opacity
                    },
                },
                transition: line(0.1),
                clock: mc.clock,
            }))
            return <div ref={card.ref} />
        })
        const el = container.firstElementChild as HTMLElement
        mc.frames(20, 16)
        expect(el.style.opacity).toBe('0.2')
        await act(() =>
            setGoal((draft) => {
                draft.opacity = 0.8
            })
        )
        mc.frames(20, 16)
        expect(el.style.opacity).toBe('0.8')
        dispose()
    })

    it('numbers of its first style are pixels where React has them so', () => {
        const { container, dispose } = show(() => {
            const card = useAni(
                { x: 10 },
                { render: ({ x }) => ({ width: x, zIndex: 3, flexGrow: 1 }) }
            )
            return <div style={card.style} />
        })
        const { style } = container.firstElementChild as HTMLElement
        expect([style.width, style.zIndex, style.flexGrow]).toEqual([
            '10px',
            '3',
            '1',
        ])
        dispose()
    })

    it('parts that are given later look each like itself', async () => {
        const [is, set] = createSignal(false)
        const { container, dispose } = show(() => {
            const card = useAni({ n: 5 }, () =>
                is()
                    ? {
                          parts: {
                              dot: ({ n }: { n: number }) => ({
                                  width: `${n}px`,
                              }),
                              bar: ({ n }: { n: number }) => ({
                                  height: `${n}px`,
                              }),
                          },
                      }
                    : {}
            ) as ReturnType<typeof useAni> & {
                part(name: string): { ref(el: HTMLElement): void }
            }
            return (
                <>
                    <i ref={card.part('dot').ref} />
                    <b ref={card.part('bar').ref} />
                </>
            )
        })
        await act(() => set(true))
        const dot = container.querySelector('i')!.style
        const bar = container.querySelector('b')!.style
        expect([dot.width, dot.height, bar.width, bar.height]).toEqual([
            '5px',
            '',
            '',
            '5px',
        ])
        dispose()
    })
})

it('two shared elements that change place in one change both move', async () => {
    const mc = createManualClock()
    const [at, setAt] = createSignal(0)
    const Shared = (props: { id: string }) => (
        <li ref={useLayout({ layoutId: props.id })}>{props.id}</li>
    )
    const Place = (props: { n: number }) => (
        <Show when={at() === props.n}>
            <Shared id="a" />
            <Shared id="b" />
        </Show>
    )
    const { container, dispose } = show(() => (
        <LayoutGroup transition={line(1)} clock={mc.clock as never}>
            <ul>
                <Place n={0} />
                <li>one</li>
                <Place n={1} />
            </ul>
        </LayoutGroup>
    ))
    await act()
    await act(() => setAt(1))
    expect(
        [...container.querySelectorAll('li')].map((li) => li.style.translate)
    ).toEqual(['', '0px -20px', '0px -20px'])
    dispose()
    vi.restoreAllMocks()
})

it('a ref read once shows and lets go of its element in one task', async () => {
    const mc = createManualClock()
    const [is, set] = createSignal(false)
    let list!: { readonly count: number }
    const { dispose } = show(() => {
        const rows = useAniList(
            { opacity: 0 },
            { to: { opacity: 1 }, clock: mc.clock }
        )
        list = rows
        const ref = rows.ref(0)
        return (
            <Show when={is()}>
                <i ref={ref} />
            </Show>
        )
    })
    flush(() => void set(true))
    flush(() => void set(false))
    await act()
    expect(list.count).toBe(0)
    dispose()
})
