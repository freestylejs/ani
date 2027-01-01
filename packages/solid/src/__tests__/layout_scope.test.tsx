// @vitest-environment jsdom

// What the layout of Solid asks of the engine, and when: before the page
// changes, after it has, and once. The cases are those of
// `packages/react/src/layout/__tests__/layout.test.tsx`.
import { AniError, ani } from '@freestylejs/ani-core'
import { BezierTimingFunction, timing } from '@freestylejs/ani-core/adapter'
import type { LayoutOptions, LayoutReport } from '@freestylejs/ani-layout'
import type { EngineGroupOptions } from '@freestylejs/ani-layout/adapter'
import { Portal, render } from '@solidjs/web'
import { createSignal, Errored, For, Loading, Show } from 'solid-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../core/src/testing/index'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    useLayoutDrive,
    useLayoutGroup,
    useLayoutTrigger,
    usePresence,
} from '../layout'
import { act, type Element, hearsNothing, mount } from './helpers'
import { type Fake, forget, live, recorder, times } from './recording'

vi.mock('@freestylejs/ani-layout/adapter', async (original) => {
    const { recording } = await import('./recording')
    return recording(
        await original<typeof import('@freestylejs/ani-layout/adapter')>()
    )
})

const heard = hearsNothing()
beforeEach(forget)

function Item(props: { id: string } & LayoutOptions) {
    const options = (): LayoutOptions => {
        const { id: _, ...own } = props
        return own
    }
    return <li ref={useLayout(options)} data-id={props.id} />
}

/** Its elements say nothing of themselves: the group alone is told. */
function Still(props: { id: string }) {
    return <li ref={useLayout()} data-id={props.id} />
}

function List(props: { ids: string[] } & EngineGroupOptions) {
    return (
        <LayoutGroup
            on={props.ids}
            clock={props.clock}
            threshold={props.threshold}
            reducedMotion={props.reducedMotion}
            onSnap={props.onSnap}
            maxNodes={props.maxNodes}
            maxParticipants={props.maxParticipants}
            retain={props.retain}
            engine={props.engine}
        >
            <ul>
                <For each={props.ids}>{(id) => <Still id={id} />}</For>
            </ul>
        </LayoutGroup>
    )
}

const order = (container: ParentNode): string =>
    [...container.querySelectorAll('li')].map((li) => li.dataset.id).join('')

/** What the page shows at every capture and flush. */
function watch(container: ParentNode): string[] {
    const seen: string[] = []
    recorder.onCapture = () => seen.push(order(container))
    recorder.onFlush = () => seen.push(`flush ${order(container)}`)
    return seen
}

const fade = {
    enter: { opacity: 1 },
    exit: ani.to({ opacity: 0 }, ani.curve({ duration: 0.1, ease: 'linear' })),
}

describe('a change', () => {
    it('is captured before the page changes, and flushed once after', async () => {
        const view = await mount(List, { ids: ['a', 'b', 'c'] })
        const [fake] = live()
        expect(live()).toHaveLength(1)
        expect(fake!.members.size).toBe(3)
        const seen = watch(view.container)
        const before = times(fake!, 'flush')
        await view.rerender({ ids: ['c', 'a', 'b'] })
        expect(times(fake!, 'flush') - before).toBe(1)
        expect(seen.at(-1)).toBe('flush cab')
        expect(new Set(seen.slice(0, -1))).toEqual(new Set(['abc']))
        await view.unmount()
    })

    it('elements that come are told of once they are in the page', async () => {
        const view = await mount(List, { ids: ['a'] })
        const [fake] = live()
        expect(fake!.mounted.map((el) => el.dataset.id)).toContain('a')
        fake!.mounted.length = 0
        await view.rerender({ ids: ['a', 'b'] })
        expect(fake!.mounted.map((el) => el.dataset.id)).toContain('b')
        expect(fake!.mounted.every((el) => el.isConnected)).toBe(true)
        await view.unmount()
    })

    it('the first elements of a page are added, captured and flushed once', async () => {
        const view = await mount(() => (
            <ul>
                <Still id="a" />
                <Still id="b" />
            </ul>
        ))
        expect(live()).toHaveLength(1)
        const [fake] = live()
        expect(fake!.members.size).toBe(2)
        expect(times(fake!, 'flush')).toBe(1)
        expect(fake!.calls.indexOf('capture')).toBeLessThan(
            fake!.calls.indexOf('flush')
        )
        await view.unmount()
    })

    it('no first flush is without a capture where a presence is there first', async () => {
        function Row(props: { id: string }) {
            const row = usePresence(fade)
            return <span ref={row.ref} data-row={props.id} />
        }
        const pages = [
            () => (
                <LayoutGroup>
                    <div ref={useLayout()}>
                        <AnimatePresence when={true}>
                            <Row id="a" />
                        </AnimatePresence>
                    </div>
                </LayoutGroup>
            ),
            () => (
                <LayoutGroup>
                    <AnimatePresence when={true}>
                        <Row id="b" />
                    </AnimatePresence>
                    <Still id="c" />
                </LayoutGroup>
            ),
        ]
        for (const Page of pages) {
            forget()
            const view = await mount(Page)
            const [fake] = live()
            const first = fake!.calls.indexOf('flush')
            expect(first).toBeGreaterThan(-1)
            expect(fake!.calls.slice(0, first)).toContain('capture')
            await view.unmount()
        }
    })

    it('of what nothing says moves elements is not looked at', async () => {
        const [ids, setIds] = createSignal(['a', 'b'])
        for (const told of [true, false]) {
            forget()
            setIds(['a', 'b'])
            const Owner = () => {
                if (told) useLayoutTrigger(ids)
                return (
                    <ul>
                        <For each={ids()}>{(id) => <Still id={id} />}</For>
                    </ul>
                )
            }
            const view = await mount(() => (
                <LayoutGroup>
                    <Owner />
                </LayoutGroup>
            ))
            const [fake] = live()
            const seen = watch(view.container)
            const before = times(fake!, 'flush')
            await act(() => setIds(['b', 'a']))
            expect(order(view.container)).toBe('ba')
            expect(times(fake!, 'flush') - before).toBe(told ? 1 : 0)
            expect(seen).toEqual(told ? ['ab', 'flush ba'] : [])
            expect(fake!.members.size).toBe(2)
            recorder.onCapture = recorder.onFlush = null
            await view.unmount()
        }
    })

    it('several things said to move are one change', async () => {
        const [ids, setIds] = createSignal(['a', 'b'])
        const [wide, setWide] = createSignal(false)
        function Owner() {
            useLayoutTrigger(() => [ids(), wide()])
            return (
                <ul data-wide={String(wide())}>
                    <For each={ids()}>
                        {(id) => <Item id={id} layoutDependency={wide()} />}
                    </For>
                </ul>
            )
        }
        const view = await mount(() => (
            <LayoutGroup on={wide()}>
                <Owner />
            </LayoutGroup>
        ))
        const [fake] = live()
        const seen = watch(view.container)
        const before = times(fake!, 'flush')
        await act(() => {
            setIds(['b', 'a', 'c'])
            setWide(true)
        })
        expect(times(fake!, 'flush') - before).toBe(1)
        expect(seen.at(-1)).toBe('flush bac')
        expect(new Set(seen.slice(0, -1))).toEqual(new Set(['ab']))
        await view.unmount()
    })

    it('`update` of the group: a capture, the change, one flush', async () => {
        let control!: ReturnType<typeof useLayoutGroup>
        const [ids, setIds] = createSignal(['a', 'b'])
        function App() {
            control = useLayoutGroup()
            return (
                <ul>
                    <For each={ids()}>{(id) => <Still id={id} />}</For>
                </ul>
            )
        }
        for (const Page of [
            () => (
                <LayoutGroup>
                    <App />
                </LayoutGroup>
            ),
            // the group of the page itself
            App,
        ]) {
            forget()
            setIds(['a', 'b'])
            const view = await mount(Page)
            const [fake] = live()
            const seen = watch(view.container)
            const before = times(fake!, 'flush')
            let report: LayoutReport | undefined
            await act(async () => {
                const told = control.update(() => void setIds(['b', 'a']))
                // the page has changed by the time it returns
                expect(order(view.container)).toBe('ba')
                report = await told
            })
            expect(report).toEqual({ status: 'no-change', snapped: [] })
            expect(times(fake!, 'flush') - before).toBe(1)
            expect(seen[0]).toBe('ab')
            expect(seen.at(-1)).toBe('flush ba')
            recorder.onCapture = recorder.onFlush = null
            await view.unmount()
        }
    })
})

describe('a group', () => {
    it('ends with its component', async () => {
        const view = await mount(List, { ids: ['a'] })
        const [fake] = live()
        await view.unmount()
        expect(fake!.disposed).toBe(true)
        // nothing is moved by a page that goes
        expect(fake!.calls.slice(-2)).toEqual(['remove', 'dispose'])
    })

    it('inside another joins it: names, a transition, and a word on what is not its own', async () => {
        const view = await mount(() => (
            <LayoutGroup
                id="page"
                transition={ani.curve({
                    duration: 0.5,
                    ease: [0.25, 0, 0.1, 1],
                })}
            >
                <LayoutGroup id="card" delay={0.1} threshold={4}>
                    <Item id="x" layoutId="hero" />
                </LayoutGroup>
            </LayoutGroup>
        ))
        expect(live()).toHaveLength(1)
        expect([...live()[0]!.members.values()]).toEqual([
            {
                layoutId: 'page/card/hero',
                motion: {
                    type: 'timing',
                    duration: 0.5,
                    delay: 0.1,
                    timing: new BezierTimingFunction({
                        p2: { x: 0.25, y: 0 },
                        p3: { x: 0.1, y: 1 },
                    }),
                },
            },
        ])
        expect(live()[0]!.options.threshold).toBeUndefined()
        expect(heard()).toEqual([expect.stringContaining('nested LayoutGroup')])
        await view.unmount()
    })

    it('the nearest transition is the one, with the delay it does not say', async () => {
        const view = await mount(() => (
            <LayoutGroup
                transition={ani.spring({ duration: 0.55, bounce: 0.2 })}
            >
                <LayoutGroup delay={0.05}>
                    <Item id="s" />
                    <Item id="t" transition={ani.spring({ duration: 0.3 })} />
                    <Item
                        id="u"
                        transition={ani.curve({
                            duration: 0.3,
                            ease: 'linear',
                        })}
                    />
                </LayoutGroup>
            </LayoutGroup>
        ))
        const members = [...live()[0]!.members.values()]
        expect(members.map(({ motion }) => motion)).toEqual([
            { type: 'spring', duration: 0.55, bounce: 0.2, delay: 0.05 },
            { type: 'spring', duration: 0.3, bounce: 0, delay: 0.05 },
            {
                type: 'timing',
                duration: 0.3,
                delay: 0.05,
                timing: timing.linear(),
            },
        ])
        await view.unmount()
    })

    it('is another when what it goes by says something else; `onSnap` is the latest', async () => {
        const first = vi.fn()
        const second = vi.fn()
        const ids = ['a', 'b']
        const view = await mount(List, { ids, threshold: 2, onSnap: first })
        const [old] = live()
        await view.rerender({ ids, threshold: 2, onSnap: second })
        expect(live()).toEqual([old])
        const element = view.container.querySelector('li')!
        old!.options.onSnap?.(element, 'culled')
        expect(first).not.toHaveBeenCalled()
        expect(second).toHaveBeenCalledWith(element, 'culled')
        await view.rerender({ ids, threshold: 3, onSnap: second })
        expect(old!.disposed).toBe(true)
        const [next] = live()
        expect(next).not.toBe(old)
        expect(next!.options.threshold).toBe(3)
        expect(next!.members.size).toBe(2)
        await view.unmount()
        expect(live()).toEqual([])
    })

    it('stays where an object says the same', async () => {
        const ids = ['a', 'b']
        const view = await mount(List, {
            ids,
            reducedMotion: { maxDuration: 0.1 },
        })
        const [old] = live()
        await view.rerender({ ids, reducedMotion: { maxDuration: 0.1 } })
        expect(live()).toEqual([old])
        await view.rerender({ ids, reducedMotion: { maxDuration: 0.2 } })
        expect(old!.disposed).toBe(true)
        const [next] = live()
        expect(next!.options.reducedMotion).toEqual({ maxDuration: 0.2 })
        expect(next!.members.size).toBe(2)
        await view.unmount()
    })

    it('is another while what moves its elements waits for data', async () => {
        const [threshold, set] = createSignal(2)
        const [data] = createSignal(() => new Promise<string>(() => undefined))
        const view = await mount(() => (
            <LayoutGroup threshold={threshold()} on={data()}>
                <Still id="a" />
            </LayoutGroup>
        ))
        expect(live()[0]!.options.threshold).toBe(2)
        await act(() => set(3))
        expect(live()[0]!.options.threshold).toBe(3)
        await view.unmount()
    })

    it('gives the engine what is said, and nothing that is not', async () => {
        const said = {
            maxNodes: 80,
            maxParticipants: 500,
            retain: 2,
            engine: 'waapi',
        } as const
        const view = await mount(List, { ids: ['a'], ...said })
        expect(live()[0]!.options).toMatchObject(said)
        await view.unmount()
        forget()
        const plain = await mount(List, { ids: ['a'] })
        for (const key of Object.keys(said))
            expect(live()[0]!.options).not.toHaveProperty(key)
        await plain.unmount()
    })

    it('`finish` reaches the engine, and is harmless where there is none', async () => {
        let control!: ReturnType<typeof useLayoutGroup>
        function App(props: { is: boolean }) {
            control = useLayoutGroup()
            return (
                <Show when={props.is}>
                    <Still id="a" />
                </Show>
            )
        }
        for (const is of [true, false]) {
            forget()
            const view = await mount(() => (
                <LayoutGroup>
                    <App is={is} />
                </LayoutGroup>
            ))
            await act(() => control.finish())
            if (is) expect(times(live()[0]!, 'finish')).toBe(1)
            await view.unmount()
        }
        // with no group at all
        const view = await mount(App, { is: false })
        expect(() => control.finish()).not.toThrow()
        await view.unmount()
    })

    it('refuses a transition no layout can follow, at any depth', async () => {
        const vertical = ani.curve({ duration: 0.3, ease: [0, 1, 1, 1] })
        const linear = ani.curve({ duration: 0.2, ease: 'linear' })
        const codeOf = async (Page: () => Element) => {
            let code: unknown = null
            const view = await mount(() => (
                <Errored
                    fallback={(error) => {
                        const thrown = error()
                        code = thrown instanceof AniError ? thrown.code : thrown
                        return null
                    }}
                >
                    <Page />
                </Errored>
            ))
            await view.unmount()
            return code
        }
        for (const bad of [
            { transition: vertical },
            { transition: ani.spring(), delay: Number.NaN },
            { delay: Number.POSITIVE_INFINITY },
        ]) {
            forget()
            expect(
                await codeOf(() => (
                    <LayoutGroup {...bad}>
                        <Item id="a" transition={linear} />
                    </LayoutGroup>
                )),
                'the group itself'
            ).toBe('ANI_INVALID_OPTIONS')
            expect(live()).toEqual([])
            expect(
                await codeOf(() => (
                    <LayoutGroup transition={ani.spring({ duration: 0.4 })}>
                        <LayoutGroup {...bad}>
                            <Item id="a" transition={linear} />
                        </LayoutGroup>
                    </LayoutGroup>
                )),
                'one inside it'
            ).toBe('ANI_INVALID_OPTIONS')
            expect(
                await codeOf(() => (
                    <LayoutGroup engine="waapi">
                        <Item id="bad" layout="position" {...bad} />
                    </LayoutGroup>
                )),
                'an element'
            ).toBe('ANI_INVALID_OPTIONS')
            expect(live()).toEqual([])
        }
    })

    it('of the browser takes springs and curves from every depth', async () => {
        const view = await mount(() => (
            <LayoutGroup
                engine="waapi"
                transition={ani.curve({ duration: 0.35, ease: 'out' })}
            >
                <LayoutGroup transition={ani.spring({ duration: 0.3 })}>
                    <Item id="a" layout="position" />
                </LayoutGroup>
                <Item
                    id="b"
                    layout="position"
                    transition={ani.spring({ duration: 0.5, bounce: 0.3 })}
                />
                <Item id="c" layout="position" />
            </LayoutGroup>
        ))
        expect(live()).toHaveLength(1)
        const { members } = live()[0]!
        expect(
            [...view.container.querySelectorAll('li')].map(
                (li) => members.get(li)!.motion
            )
        ).toEqual([
            { type: 'spring', duration: 0.3, bounce: 0 },
            { type: 'spring', duration: 0.5, bounce: 0.3 },
            { type: 'timing', duration: 0.35, timing: timing.easeOut() },
        ])
        await view.unmount()
    })
})

describe('an element', () => {
    const one = async (Page: (props: LayoutOptions) => Element) => {
        const view = await mount(Page, {} as LayoutOptions)
        const [fake] = live()
        return {
            ...view,
            fake: fake as Fake,
            said: () => [...fake!.members.values()][0]!,
        }
    }

    it('is told again only of what says something else', async () => {
        const Page = (props: LayoutOptions) => (
            <LayoutGroup
                transition={ani.curve({ duration: 1, ease: 'linear' })}
            >
                <Item {...props} id="a" />
            </LayoutGroup>
        )
        const view = await one(Page)
        for (const same of [
            { transition: ani.curve({ duration: 1, ease: 'linear' }) },
            { delay: 0 },
            {},
        ])
            await view.rerender(same)
        expect(times(view.fake, 'set')).toBe(0)
        await view.rerender({ delay: 0.1 })
        expect(times(view.fake, 'set')).toBe(1)
        await view.rerender({ delay: 0.1, layout: 'size' })
        expect(times(view.fake, 'set')).toBe(2)
        expect(view.said().layout).toBe('size')
        await view.unmount()
    })

    it('a curve that is written out as the default is the default', async () => {
        const Page = (props: LayoutOptions) => (
            <LayoutGroup>
                <Item {...props} id="c" />
            </LayoutGroup>
        )
        const view = await one(Page)
        await view.rerender({
            transition: ani.curve({ duration: 0.35, ease: 'out' }),
        })
        expect(times(view.fake, 'set')).toBe(0)
        await view.rerender({
            transition: ani.curve({ duration: 0.35, ease: [0.31, 0, 0.2, 1] }),
        })
        expect(times(view.fake, 'set')).toBe(1)
        await view.unmount()
    })

    it('`layoutDependency` and `layoutKey` are compared as they are', async () => {
        const Page = (props: LayoutOptions) => (
            <LayoutGroup>
                <Item {...props} id="a" />
            </LayoutGroup>
        )
        const view = await one(Page)
        for (const name of ['layoutDependency', 'layoutKey'] as const) {
            await view.rerender({ [name]: Number.NaN })
            const before = times(view.fake, 'set')
            await view.rerender({ [name]: Number.NaN })
            expect(times(view.fake, 'set')).toBe(before)
            await view.rerender({ [name]: +0 })
            await view.rerender({ [name]: -0 })
            expect(times(view.fake, 'set')).toBe(before + 2)
            expect(Object.is(view.said()[name], -0)).toBe(true)
        }
        await view.unmount()
    })

    it('`layoutCrossfade` and `promote` are said only where they are said', async () => {
        const Page = (props: LayoutOptions) => (
            <LayoutGroup>
                <Item {...props} id="a" />
            </LayoutGroup>
        )
        const view = await one(Page)
        expect(view.said()).toEqual({})
        await view.rerender({ layoutCrossfade: false, promote: true })
        expect(view.said()).toEqual({ layoutCrossfade: false, promote: true })
        await view.rerender({ promote: false })
        expect(view.said()).toEqual({ promote: false })
        await view.unmount()
    })

    it('several refs have it, and are let go of with it', async () => {
        const first: (HTMLElement | null)[] = []
        let object: HTMLElement | undefined
        const Page = () => (
            <LayoutGroup>
                <li
                    ref={[
                        (element) => {
                            first.push(element)
                        },
                        useLayout(),
                        (element) => {
                            object = element
                        },
                    ]}
                />
            </LayoutGroup>
        )
        const view = await mount(Page)
        const li = view.container.querySelector('li')!
        expect(first).toEqual([li])
        expect(object).toBe(li)
        expect([...live()[0]!.members.keys()]).toEqual([li])
        await view.unmount()
        expect(live()).toEqual([])
    })

    it('goes from the group of the page to one that comes around it', async () => {
        const Page = (props: { grouped: boolean }) => (
            <Show when={props.grouped} fallback={<Still id="a" />}>
                <LayoutGroup>
                    <Still id="a" />
                </LayoutGroup>
            </Show>
        )
        const view = await mount(Page, { grouped: false })
        const [root] = live()
        await view.rerender({ grouped: true })
        expect(root!.members.size).toBe(0)
        expect(live()).toHaveLength(1)
        expect(live()[0]).not.toBe(root)
        await view.unmount()
    })

    it('that waits for data is added when it is there, with a capture of its own', async () => {
        let come!: (value: string) => void
        const data = new Promise<string>((done) => {
            come = done
        })
        function Late() {
            const [name] = createSignal(() => data)
            return <Item id={name()} />
        }
        const view = await mount(() => (
            <LayoutGroup>
                <ul>
                    <Still id="x" />
                    <Loading fallback={<li data-id="…" />}>
                        <Late />
                    </Loading>
                </ul>
            </LayoutGroup>
        ))
        expect(order(view.container)).toBe('x…')
        const [fake] = live()
        fake!.calls.length = 0
        const seen = watch(view.container)
        await act(() => come('z'))
        expect(order(view.container)).toBe('xz')
        expect(fake!.members.size).toBe(2)
        expect(times(fake!, 'flush')).toBe(1)
        expect(seen[0]).toBe('x…')
        await view.unmount()
    })
})

describe('other documents', () => {
    const page = (name: string) => {
        const other = document.implementation.createHTMLDocument(name)
        const target = other.createElement('ul')
        other.body.append(target)
        return { other, target }
    }
    const inside = (doc: Document) =>
        live().find(
            (fake) => [...fake.members.keys()][0]!.ownerDocument === doc
        )

    it('each has a group of its own, that ends with its last element', async () => {
        const main = await mount(() => (
            <ul>
                <Still id="a" />
                <Still id="b" />
            </ul>
        ))
        const { other, target } = page('other')
        const dispose = render(() => <Still id="c" />, target)
        await act()
        expect(live()).toHaveLength(2)
        const theirs = inside(other)!
        const ours = inside(document)!
        await act(dispose)
        expect(theirs.disposed).toBe(true)
        expect(ours.disposed).toBe(false)
        await main.unmount()
        expect(ours.disposed).toBe(true)
    })

    it('a portal inside a group goes to the group of its document', async () => {
        const { other, target } = page('portal')
        const Page = (props: { is: boolean }) => (
            <div>
                <LayoutGroup id="g1">
                    <ul>
                        <Still id="main" />
                    </ul>
                    <Show when={props.is}>
                        <Portal mount={target}>
                            <Still id="p1" />
                        </Portal>
                    </Show>
                </LayoutGroup>
                <LayoutGroup id="g2">
                    <Show when={props.is}>
                        <Portal mount={target}>
                            <Still id="p2" />
                        </Portal>
                    </Show>
                </LayoutGroup>
            </div>
        )
        const view = await mount(Page, { is: true })
        expect(live()).toHaveLength(2)
        const ours = inside(document)!
        const theirs = inside(other)!
        expect(ours.members.size).toBe(1)
        expect(theirs.members.size).toBe(2)
        await view.rerender({ is: false })
        expect(theirs.disposed).toBe(true)
        expect(ours.disposed).toBe(false)
        await view.unmount()
    })

    it('an exit that ends there is seen there, and nowhere else', async () => {
        const mc = createManualClock()
        const { other, target } = page('presence')
        const Row = () => {
            const row = usePresence(fade, { clock: mc.clock })
            return <li ref={row.ref} data-id="row" />
        }
        const main = await mount(() => <Still id="m" />)
        const [show, setShow] = createSignal(true)
        const dispose = render(
            () => (
                <>
                    <AnimatePresence when={show()}>
                        <Row />
                    </AnimatePresence>
                    <Still id="sibling" />
                </>
            ),
            target
        )
        await act()
        const theirs = inside(other)!
        const ours = inside(document)!
        await act(() => setShow(false))
        theirs.calls.length = 0
        ours.calls.length = 0
        const seen = watch(target)
        await act(() => mc.frames(10))
        expect(order(target)).toBe('sibling')
        expect(theirs.calls).toEqual(['capture', 'flush'])
        expect(seen).toEqual(['rowsibling', 'flush sibling'])
        expect(ours.calls).toEqual([])
        await act(dispose)
        await main.unmount()
    })
})

describe('useLayoutDrive', () => {
    let drive!: ReturnType<typeof useLayoutDrive>
    function Held() {
        drive = useLayoutDrive()
        return <Still id="held" />
    }

    it('takes an element of its group, or of the page', async () => {
        for (const Page of [
            () => (
                <LayoutGroup>
                    <Held />
                </LayoutGroup>
            ),
            Held,
        ]) {
            forget()
            const view = await mount(Page)
            const element = view.container.querySelector('li')!
            const hold = drive.take(element)
            expect(hold.state).toBe('held')
            hold.move({ x: 10, y: 10 })
            expect(await hold.release()).toBe('ended')
            expect(times(live()[0]!, 'take')).toBe(1)
            await view.unmount()
        }
    })

    it('refuses one that takes part nowhere', async () => {
        const view = await mount(() => (
            <LayoutGroup>
                <Held />
                <div data-lonely="" />
            </LayoutGroup>
        ))
        const lonely =
            view.container.querySelector<HTMLElement>('[data-lonely]')!
        let code: unknown
        try {
            drive.take(lonely)
        } catch (error) {
            code = (error as { code?: unknown }).code
        }
        expect(code).toBe('ANI_INVALID_OPTIONS')
        await view.unmount()
    })
})
