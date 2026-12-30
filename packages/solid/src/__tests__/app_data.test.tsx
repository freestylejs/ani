// @vitest-environment jsdom

// Functions of a component that read what the application has by then, and what
// becomes of options that are wrong: the cases of
// `packages/react/src/__tests__/app_data.test.tsx` and `owned_lifecycle`.
import { type AniList, ani, type Style } from '@freestylejs/ani-core'
import { createEffect, createSignal, Errored, For, Show } from 'solid-js'
import { describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../core/src/testing/index'
import { usePan } from '../gesture'
import { useAni, useAniEngine, useAniList, useAniValue } from '../index'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    usePresence,
    usePresenceControl,
} from '../layout'
import { act, type Element, hearsNothing, mount } from './helpers'

hearsNothing()

const line = (duration: number) => ani.curve({ duration, ease: 'linear' })
const styles = (view: { container: HTMLElement }, name: string) =>
    [...view.container.querySelectorAll<HTMLElement>('i')].map((el) =>
        el.style.getPropertyValue(name)
    )
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i)

describe('a list whose functions read an array of the application', () => {
    it.each([
        false,
        true,
    ])('shrinks, empties and grows (count: %s)', async (counts) => {
        const mc = createManualClock()
        const Page = (props: { items: number[] }) => {
            const rows = useAniList(
                (i) => ({ opacity: props.items[i]! / 2 }),
                () => ({
                    to: (i: number) => ({ opacity: props.items[i]! }),
                    parts: {
                        bar: ({ opacity }: { opacity: number }, i: number) => ({
                            width: `${opacity * 100 * props.items[i]!}px`,
                        }),
                    },
                    transition: line(1),
                    clock: mc.clock,
                    ...(counts && { count: props.items.length }),
                })
            )
            return (
                <For each={upTo(props.items.length)}>
                    {(i) => (
                        <div>
                            <i ref={rows.ref(i)} style={rows.style(i)} />
                            <b {...rows.part('bar', i)} />
                        </div>
                    )}
                </For>
            )
        }
        const view = await mount(Page, { items: [] as number[] })
        await view.rerender({ items: [1, 0.8] })
        expect(styles(view, 'opacity')).toEqual(['0.5', '0.4'])
        mc.frames(10, 100)
        await view.rerender({ items: [1, 0.8, 0.2] })
        expect(styles(view, 'opacity')).toEqual(['1', '0.8', '0.1'])
        mc.frames(10, 100)
        expect(styles(view, 'opacity')).toEqual(['1', '0.8', '0.2'])
        await view.rerender({ items: [1] })
        await view.rerender({ items: [] })
        await view.rerender({ items: [0.6] })
        expect(styles(view, 'opacity')).toEqual(['0.3'])
        mc.frames(10, 100)
        expect(styles(view, 'opacity')).toEqual(['0.6'])
        expect(view.container.querySelector('b')!.style.width).toBe('36px')
        expect(mc.clock.size).toBe(0)
        await view.unmount()
    })

    /** Rows by place, with a goal for each. */
    const page = (options: () => object) => {
        const mc = createManualClock()
        let list!: { readonly value: readonly unknown[] }
        const Page = (props: { n: number }) => {
            const rows = useAniList({ opacity: 0 }, () => ({
                transition: line(1),
                clock: mc.clock,
                ...options(),
            }))
            list = rows
            return (
                <For each={upTo(props.n)}>
                    {(i) => <i ref={rows.ref(i)} style={rows.style(i)} />}
                </For>
            )
        }
        return { mc, Page, list: () => list }
    }

    it('a goal of `(index, count)` is another one for another count', async () => {
        const { mc, Page } = page(() => ({
            to: (i: number, count: number) => ({ opacity: (i + 1) / count }),
        }))
        const view = await mount(Page, { n: 2 })
        mc.frames(10, 100)
        expect(styles(view, 'opacity')).toEqual(['0.5', '1'])
        await view.rerender({ n: 4 })
        mc.frames(10, 100)
        expect(styles(view, 'opacity')).toEqual(['0.25', '0.5', '0.75', '1'])
        await view.rerender({ n: 2 })
        mc.frames(10, 100)
        expect(styles(view, 'opacity')).toEqual(['0.5', '1'])
        await view.unmount()
    })

    it('sends only the rows it says something else of', async () => {
        const [on, turn] = createSignal(0)
        const { mc, Page } = page(() => {
            const now = on()
            return {
                to: (i: number) =>
                    i === now
                        ? ani.to({ opacity: 0.5 })
                        : ani.loop(ani.to({ opacity: 1 })),
            }
        })
        const view = await mount(Page, { n: 3 })
        mc.frames(4, 100)
        expect(styles(view, 'opacity')).toEqual(['0.2', '0.4', '0.4'])
        await act(() => turn(1))
        mc.frames(2, 100)
        // the last one goes on with its loop
        expect(styles(view, 'opacity')[2]).toBe('0.6')
        await view.unmount()
    })

    it('late rows wait for each other and for no one else', async () => {
        const { mc, Page } = page(() => ({
            to: ani.sequence([
                ani.delay(0.1),
                ani.stagger({ opacity: 1 }, 0.1),
            ]),
            transition: line(0.1),
        }))
        const view = await mount(Page, { n: 20 })
        mc.frames(25, 100)
        await view.rerender({ n: 22 })
        mc.frames(2, 100)
        expect(styles(view, 'opacity').slice(18)).toEqual(['1', '1', '1', '0'])
        mc.frames(1, 100)
        expect(styles(view, 'opacity')[21]).toBe('1')
        await view.unmount()
    })

    it('`count` comes and goes', async () => {
        const [count, setCount] = createSignal<number | undefined>()
        const { mc, Page, list } = page(() => ({
            to: { opacity: 1 },
            count: count(),
        }))
        const view = await mount(Page, { n: 3 })
        await act(() => setCount(5))
        await view.rerender({ n: 2 })
        expect(list().value).toHaveLength(5)
        await act(() => setCount(undefined))
        await view.rerender({ n: 3 })
        expect(list().value).toHaveLength(3)
        await view.rerender({ n: 4 })
        await view.rerender({ n: 3 })
        expect(list().value).toHaveLength(3)
        mc.frames(10, 100)
        expect(styles(view, 'opacity')).toEqual(['1', '1', '1'])
        await view.unmount()
    })
})

describe('what draws it', () => {
    it('comes, changes and goes', async () => {
        type Draw = (v: { opacity: number }, i: number) => Style
        const mc = createManualClock()
        const [render, setRender] = createSignal<{ draw?: Draw }>({})
        const [more, setMore] = createSignal(false)
        let card!: { set(v: { opacity: number }): void }
        const Card = () => {
            const own = useAni({ opacity: 1 }, () => ({
                clock: mc.clock,
                render: render().draw,
                parts: {
                    a: () => ({ left: '1px' }),
                    ...(more() && { b: () => ({ left: '2px' }) }),
                },
            }))
            card = own
            return (
                <>
                    <i ref={own.ref} style={own.style} />
                    <b {...own.part('a')} />
                    <Show when={more()}>
                        <b {...own.part('b')} />
                    </Show>
                </>
            )
        }
        const view = await mount(Card)
        await act(() => {
            setMore(true)
            setRender({
                draw: ({ opacity }) => ({
                    width: `${opacity}px`,
                    height: '1px',
                }),
            })
        })
        const [a, b] = view.container.querySelectorAll('b')
        expect([a!.style.left, b!.style.left]).toEqual(['1px', '2px'])
        const i = view.container.querySelector('i')!
        // the style a key had is the page's again
        expect([i.style.width, i.style.opacity]).toEqual(['1px', ''])
        await act(() =>
            setRender({ draw: (_, index) => ({ width: `${index + 5}px` }) })
        )
        expect(i.getAttribute('style')).toBe('width: 5px;')
        await act(() => setRender({}))
        await act(() => card.set({ opacity: 0.5 }))
        expect(i.getAttribute('style')).toBe('opacity: 0.5;')
        await view.unmount()
    })

    it('an ease written in line does not start again', async () => {
        const mc = createManualClock()
        const Card = (props: { power: number; n: number }) => {
            const card = useAni({ opacity: 0 }, () => {
                void props.n
                const { power } = props
                return {
                    to: ani.sequence([
                        ani.set({ opacity: 0 }),
                        ani.to(
                            { opacity: 1 },
                            ani.curve({ duration: 1, ease: (t) => t ** power })
                        ),
                    ]),
                    clock: mc.clock,
                }
            })
            return <i ref={card.ref} style={card.style} />
        }
        const view = await mount(Card, { power: 1, n: 0 })
        for (let n = 1; n <= 10; n++) {
            mc.frames(1, 100)
            await view.rerender({ power: 1, n })
        }
        expect(styles(view, 'opacity')).toEqual(['1'])
        await view.rerender({ power: 2, n: 0 })
        mc.frames(5, 100)
        expect(styles(view, 'opacity')).toEqual(['0.25'])
        await view.unmount()
    })

    it('a goal takes a held timeline over', async () => {
        const mc = createManualClock()
        let run!: { readonly status: string }
        const Card = (props: { to?: object }) => {
            const card = useAni({ translateX: 0 }, () => ({
                to: props.to as never,
                clock: mc.clock,
            }))
            run = card.to({ translateX: 100 }).seek(0).pause()
            return <i ref={card.ref} />
        }
        const view = await mount(Card, {} as { to?: object })
        expect(run.status).toBe('PAUSED')
        await view.rerender({ to: { translateX: 0 } })
        expect(run.status).toBe('IDLE')
        await view.unmount()
    })
})

it('`useAniValue`: a list that grows at rest, and a `Set`', async () => {
    const mc = createManualClock()
    const [n, more] = createSignal(1)
    let list!: { at(i: number): { set(v: object): void } }
    const Count = (props: { list: AniList<{ opacity: number }> }) => {
        const all = useAniValue(
            () => props.list,
            (rows) => rows.length
        )
        const on = useAniValue(
            () => props.list,
            (rows) =>
                new Set(
                    rows.flatMap(({ opacity }, i) => (opacity > 0 ? i : []))
                )
        )
        return <p>{`${all()}: ${[...on()].join()}`}</p>
    }
    const Rows = () => {
        const rows = useAniList({ opacity: 0 }, { clock: mc.clock })
        list = rows as never
        return (
            <>
                <Count list={rows} />
                <For each={upTo(n())}>{(i) => <i ref={rows.ref(i)} />}</For>
            </>
        )
    }
    const view = await mount(Rows)
    const text = () => view.container.querySelector('p')!.textContent
    await act(() => more(3))
    expect(text()).toBe('3: ')
    await act(() => list.at(1).set({ opacity: 1 }))
    expect(text()).toBe('3: 1')
    await view.unmount()
})

describe('an engine of the application', () => {
    const engine = () => ({ dispose: vi.fn() })

    it('is there in effects, and ends with the component, once', async () => {
        const made: ReturnType<typeof engine>[] = []
        const seen: unknown[] = []
        const Owner = () => {
            const own = useAniEngine(() => {
                const one = engine()
                made.push(one)
                return one
            })
            createEffect(
                () => undefined,
                () => void seen.push(own)
            )
            return null
        }
        const view = await mount(Owner)
        expect(made).toHaveLength(1)
        expect(seen).toEqual(made)
        expect(made[0]!.dispose).not.toHaveBeenCalled()
        await view.unmount()
        expect(made[0]!.dispose).toHaveBeenCalledTimes(1)
    })

    it('goes with the part of the page that has it', async () => {
        const [is, set] = createSignal(true)
        const one = engine()
        const Owner = () => {
            useAniEngine(() => one)
            return null
        }
        const view = await mount(() => (
            <Show when={is()}>
                <Owner />
            </Show>
        ))
        await act(() => set(false))
        expect(one.dispose).toHaveBeenCalledTimes(1)
        await view.unmount()
        expect(one.dispose).toHaveBeenCalledTimes(1)
    })
})

describe('options that are wrong reach the `<Errored>` around them', () => {
    const vertical = ani.curve({ duration: 0.3, ease: [0, 1, 1, 1] })
    const spring = ani.spring()
    const NONE = Number.NaN
    /** Shows the code of what its children throw. */
    const Guarded = (props: { children: Element }) => (
        <Errored
            fallback={(error) => <b>{(error() as { code: string }).code}</b>}
        >
            {props.children}
        </Errored>
    )
    /** A component by what is wrong of it: at once, and once it is there. */
    const cases: Record<string, (props: { bad: boolean }) => Element> = {
        'useAni, to': (props) => {
            const own = useAni({ opacity: 1 }, () => ({
                to: { opacity: props.bad ? NONE : 1 },
            }))
            return <i ref={own.ref} />
        },
        'useAni, what its options throw': (props) => {
            const own = useAni({ opacity: 1 }, () => {
                if (props.bad) throw Object.assign(Error(), { code: 'OWN' })
                return {}
            })
            return <i ref={own.ref} />
        },
        'useAniList, to': (props) => {
            const own = useAniList({ opacity: 1 }, () => ({
                to: { opacity: props.bad ? NONE : 1 },
            }))
            return <i ref={own.ref(0)} />
        },
        useLayout: (props) => (
            <i
                ref={useLayout(() => ({
                    transition: props.bad ? vertical : spring,
                }))}
            />
        ),
        'LayoutGroup, transition': (props) => (
            <LayoutGroup transition={props.bad ? vertical : spring}>
                <i />
            </LayoutGroup>
        ),
        usePresenceControl: (props) => {
            const Own = () => {
                usePresenceControl(() => ({ maxExit: props.bad ? -1 : 1 }))
                return <i />
            }
            return (
                <AnimatePresence when={true}>
                    <Own />
                </AnimatePresence>
            )
        },
        'usePresenceControl, alone': (props) => {
            usePresenceControl(() => ({ maxExit: props.bad ? -1 : 1 }))
            return <i />
        },
        usePan: (props) => {
            const pan = usePan(() => ({ slop: props.bad ? -1 : 1 }))
            return <i ref={pan.attach} />
        },
    }

    it.each(Object.keys(cases))('%s', async (name) => {
        const Case = cases[name]!
        for (const first of [true, false]) {
            const Page = (props: { bad: boolean }) => (
                <Guarded>
                    <Case bad={props.bad} />
                </Guarded>
            )
            const view = await mount(Page, { bad: first })
            if (!first) {
                expect(view.container.querySelector('i')).not.toBeNull()
                await view.rerender({ bad: true })
            }
            expect(view.container.querySelector('i')).toBeNull()
            expect(view.container.querySelector('b')!.textContent).toMatch(
                /^(ANI_|OWN)/
            )
            await view.unmount()
        }
    })

    it('usePresence, as it is read once', async () => {
        const Own = () => {
            const own = usePresence(
                { enter: { opacity: 1 }, exit: { opacity: 0 } },
                { maxExit: -1 }
            )
            return <i ref={own.ref} />
        }
        const view = await mount(() => (
            <Guarded>
                <AnimatePresence when={true}>
                    <Own />
                </AnimatePresence>
            </Guarded>
        ))
        expect(view.container.querySelector('b')!.textContent).toBe(
            'ANI_INVALID_OPTIONS'
        )
        await view.unmount()
    })
})
