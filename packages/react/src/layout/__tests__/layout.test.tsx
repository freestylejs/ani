// @vitest-environment jsdom

import { AniError, ani, createClock } from '@freestylejs/ani-core'
import { BezierTimingFunction, timing } from '@freestylejs/ani-core/adapter'
import type {
    LayoutDriveState,
    LayoutOptions,
    LayoutReport,
} from '@freestylejs/ani-layout'
import type {
    EngineGroup,
    EngineGroupOptions,
    EngineOptions,
} from '@freestylejs/ani-layout/adapter'
import {
    createRef,
    memo,
    type ReactNode,
    type Ref,
    type RefCallback,
    type RefObject,
    StrictMode,
    useState,
} from 'react'
import { createPortal } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLayoutScope, rootScope } from '../../../../binding/src/scopes'
import { createManualClock } from '../../../../core/src/testing/index'
import { act, mount } from '../../__tests__/helpers'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    useLayoutDrive,
    useLayoutGroup,
    useLayoutTrigger,
    usePresence,
} from '..'

/** A recording stand-in for the core group: the adapter calls only its public API. */
interface Fake {
    readonly options: EngineGroupOptions
    readonly members: Map<HTMLElement, EngineOptions>
    readonly calls: string[]
    readonly mounted: HTMLElement[]
    disposed: boolean
}

const recorder = vi.hoisted(() => ({
    fakes: [] as Fake[],
    onCapture: null as (() => void) | null,
    onFlush: null as (() => void) | null,
    /** A take returns a live `'held'` handle instead of an invalidated one. */
    liveTake: false,
}))

vi.mock('@freestylejs/ani-layout/adapter', async (original) => {
    const actual =
        await original<typeof import('@freestylejs/ani-layout/adapter')>()
    const NO_CHANGE: LayoutReport = { status: 'no-change', snapped: [] }
    return {
        ...actual,
        createEngineGroup(options: EngineGroupOptions = {}): EngineGroup {
            const fake: Fake = {
                options,
                members: new Map(),
                calls: [],
                mounted: [],
                disposed: false,
            }
            recorder.fakes.push(fake)
            const group: EngineGroup = {
                add(element, layoutOptions) {
                    fake.calls.push('add')
                    fake.members.set(element, layoutOptions ?? {})
                    return () => {
                        fake.calls.push('remove')
                        fake.members.delete(element)
                    }
                },
                set(element, layoutOptions) {
                    fake.calls.push('set')
                    fake.members.set(element, layoutOptions)
                },
                capture() {
                    fake.calls.push('capture')
                    recorder.onCapture?.()
                },
                captureAdded(element) {
                    fake.mounted.push(element)
                },
                flush() {
                    fake.calls.push('flush')
                    recorder.onFlush?.()
                    return Promise.resolve(NO_CHANGE)
                },
                update(mutate) {
                    group.capture()
                    mutate()
                    return group.flush()
                },
                finish() {
                    fake.calls.push('finish')
                },
                take(element) {
                    fake.calls.push('take')
                    if (!fake.members.has(element)) {
                        const error = new TypeError('[ANI_INVALID_OPTIONS]')
                        Object.defineProperty(error, 'code', {
                            value: 'ANI_INVALID_OPTIONS',
                        })
                        throw error
                    }
                    if (recorder.liveTake) {
                        let state: LayoutDriveState = 'held'
                        return {
                            get state() {
                                return state
                            },
                            velocity: { x: 0, y: 0 },
                            move() {
                                return
                            },
                            release() {
                                state = 'released'
                                return Promise.resolve('ended' as const)
                            },
                            cancel() {
                                state = 'cancelled'
                                return Promise.resolve('ended' as const)
                            },
                        }
                    }
                    return {
                        state: 'invalidated',
                        velocity: { x: 0, y: 0 },
                        move() {
                            return
                        },
                        release() {
                            return Promise.resolve('invalidated' as const)
                        },
                        cancel() {
                            return Promise.resolve('invalidated' as const)
                        },
                    }
                },
                dispose() {
                    fake.calls.push('dispose')
                    fake.disposed = true
                },
                get disposed() {
                    return fake.disposed
                },
                stats: {
                    captures: 0,
                    reads: 0,
                    rects: 0,
                    offsets: 0,
                    styles: 0,
                    layoutOffsets: 0,
                    probes: 0,
                    parents: 0,
                    tracks: 0,
                    holds: 0,
                    lastMovers: 0,
                },
            }
            return group
        },
    }
})

const flushes = (fake: Fake): number =>
    fake.calls.filter((call) => call === 'flush').length

/** The groups that hold participants (StrictMode may create a spare one in render). */
const live = (): Fake[] =>
    recorder.fakes.filter((fake) => !fake.disposed && fake.members.size > 0)

const settle = () => act(async () => undefined)
const noop = (): void => undefined

beforeEach(() => {
    recorder.fakes.length = 0
    recorder.onCapture = null
    recorder.onFlush = null
    recorder.liveTake = false
})

afterEach(async () => {
    await settle()
    document.body.innerHTML = ''
    vi.restoreAllMocks()
})

function Item({ id, ...options }: { id: string } & LayoutOptions) {
    const ref = useLayout<HTMLLIElement>(options)
    return <li ref={ref} data-id={id} />
}

function List({ ids, ...group }: { ids: string[] } & EngineGroupOptions) {
    return (
        <LayoutGroup {...group}>
            <ul>
                {ids.map((id) => (
                    <Item key={id} id={id} />
                ))}
            </ul>
        </LayoutGroup>
    )
}

const order = (container: HTMLElement): string =>
    [...container.querySelectorAll('li')].map((li) => li.dataset.id).join('')

describe('react layout adapter', () => {
    it('uses the typed post-mount lifecycle for attached participants', async () => {
        const view = await mount(<List ids={['a']} />)
        try {
            const [fake] = live()
            expect(fake!.mounted.map((el) => el.dataset.id)).toContain('a')
            fake!.mounted.length = 0
            await view.rerender(<List ids={['a', 'b']} />)
            await settle()
            expect(fake!.mounted.map((el) => el.dataset.id)).toContain('b')
            expect(fake!.mounted.every((el) => el.isConnected)).toBe(true)
        } finally {
            await view.unmount()
        }
    })

    it('captures in render, before React mutates, and flushes once per commit', async () => {
        const view = await mount(<List ids={['a', 'b', 'c']} />)
        try {
            const [fake] = live()
            expect(live()).toHaveLength(1)
            expect(fake!.members.size).toBe(3)
            const seen: string[] = []
            recorder.onCapture = () => seen.push(order(view.container))
            recorder.onFlush = () => seen.push(`flush ${order(view.container)}`)
            const before = flushes(fake!)

            await view.rerender(<List ids={['c', 'a', 'b']} />)
            await settle()

            expect(flushes(fake!) - before).toBe(1)
            // every capture saw the old DOM; the flush the new one
            expect(seen.at(-1)).toBe('flush cab')
            expect(seen.slice(0, -1).length).toBeGreaterThan(0)
            expect(new Set(seen.slice(0, -1))).toEqual(new Set(['abc']))
        } finally {
            await view.unmount()
        }
    })

    it('a registration that creates its scope captures it in the first commit, after every ref is attached (§4.1, §4.4, OPS-10)', async () => {
        const view = await mount(
            <ul>
                <Item id="a" />
                <Item id="b" />
            </ul>
        )
        try {
            await settle()
            const [fake] = live()
            expect(live()).toHaveLength(1)
            expect(fake!.members.size).toBe(2)
            // the refs add both participants, then the first layout effect
            // captures the whole mount, then one flush
            expect(fake!.calls.slice(0, 3)).toEqual(['add', 'add', 'capture'])
            expect(flushes(fake!)).toBe(1)
        } finally {
            await view.unmount()
        }
    })

    it('the first flush is not capture-less when an AnimatePresence commits before the first participant registers (§4.4)', async () => {
        function Row({ id }: { id: string }) {
            const presence = usePresence({
                enter: { opacity: 1 },
                exit: ani.to(
                    { opacity: 0 },
                    ani.curve({ duration: 0.2, ease: 'linear' })
                ),
            })
            return <span ref={presence.ref} data-row={id} />
        }
        // an AnimatePresence inside a participant (its layout effect runs
        // before the participant's ref attaches) and one before it in tree
        // order: both commit the scope before the scope's first `add`
        function Pill() {
            const ref = useLayout<HTMLDivElement>()
            return (
                <div ref={ref}>
                    <AnimatePresence initial={false}>
                        <Row key="a" id="a" />
                    </AnimatePresence>
                </div>
            )
        }
        for (const tree of [
            <LayoutGroup key="inside">
                <Pill />
            </LayoutGroup>,
            <LayoutGroup key="before">
                <AnimatePresence initial={false}>
                    <Row key="b" id="b" />
                </AnimatePresence>
                <Item id="c" />
            </LayoutGroup>,
        ]) {
            recorder.fakes.length = 0
            const view = await mount(tree)
            try {
                await settle()
                const [fake] = live()
                const first = fake!.calls.indexOf('flush')
                expect(first).toBeGreaterThan(-1)
                // the mount's capture (B = A) precedes its first flush
                expect(fake!.calls.slice(0, first)).toContain('capture')
            } finally {
                await view.unmount()
            }
        }
    })

    it('keeps one scope under StrictMode and flushes once per commit', async () => {
        const view = await mount(
            <StrictMode>
                <List ids={['a', 'b']} />
            </StrictMode>
        )
        try {
            await settle()
            expect(live()).toHaveLength(1)
            const [fake] = live()
            expect(fake!.disposed).toBe(false)
            const before = flushes(fake!)
            await view.rerender(
                <StrictMode>
                    <List ids={['b', 'a']} />
                </StrictMode>
            )
            await settle()
            expect(flushes(fake!) - before).toBe(1)
            expect(fake!.disposed).toBe(false)
        } finally {
            await view.unmount()
        }
        await settle()
        expect(
            recorder.fakes.every(
                (fake) => fake.disposed || fake.members.size === 0
            )
        ).toBe(true)
    })

    it('disposes the outermost scope on unmount', async () => {
        const view = await mount(<List ids={['a']} />)
        const [fake] = live()
        await view.unmount()
        await settle()
        expect(fake!.disposed).toBe(true)
    })

    it('nests groups into one scope: namespaced ids, merged motion, a warning for scope options', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(noop)
        function App() {
            return (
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
            )
        }
        const view = await mount(<App />)
        try {
            expect(live()).toHaveLength(1)
            const [options] = [...live()[0]!.members.values()]
            expect(options).toEqual({
                layoutId: 'page/card/hero',
                // the inner group's delay joins the outer transition
                motion: {
                    type: 'timing',
                    duration: 0.5,
                    delay: 0.1,
                    timing: new BezierTimingFunction({
                        p2: { x: 0.25, y: 0 },
                        p3: { x: 0.1, y: 1 },
                    }),
                },
            })
            // the nested threshold is not a scope option
            expect(live()[0]!.options.threshold).toBeUndefined()
            expect(warn).toHaveBeenCalledWith(
                expect.stringContaining('nested LayoutGroup')
            )
        } finally {
            await view.unmount()
        }
    })

    it('the nearest transition is the one, with the delay it does not say', async () => {
        function App() {
            return (
                <LayoutGroup
                    transition={ani.spring({ duration: 0.55, bounce: 0.2 })}
                >
                    <LayoutGroup delay={0.05}>
                        <Item id="s" />
                        <Item
                            id="t"
                            transition={ani.spring({ duration: 0.3 })}
                        />
                        <Item
                            id="u"
                            transition={ani.curve({
                                duration: 0.3,
                                ease: 'linear',
                            })}
                        />
                    </LayoutGroup>
                </LayoutGroup>
            )
        }
        const view = await mount(<App />)
        try {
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
        } finally {
            await view.unmount()
        }
    })

    it('re-creates the scope when a scope option changes by value; onSnap is always the latest', async () => {
        const first = vi.fn()
        const second = vi.fn()
        const view = await mount(
            <List ids={['a', 'b']} threshold={2} onSnap={first} />
        )
        try {
            const [old] = live()
            await view.rerender(
                <List ids={['a', 'b']} threshold={2} onSnap={second} />
            )
            expect(live()).toEqual([old])
            const element = document.querySelector('li') as HTMLElement
            old!.options.onSnap?.(element, 'culled')
            expect(first).not.toHaveBeenCalled()
            expect(second).toHaveBeenCalledWith(element, 'culled')

            await view.rerender(
                <List ids={['a', 'b']} threshold={3} onSnap={second} />
            )
            await settle()
            expect(old!.disposed).toBe(true)
            const [next] = live()
            expect(next).not.toBe(old)
            expect(next!.options.threshold).toBe(3)
            expect(next!.members.size).toBe(2)
        } finally {
            await view.unmount()
        }
    })

    it('J-026: keeps the scope for an equal policy object, re-creates it for a changed one', async () => {
        const view = await mount(
            <List ids={['a', 'b']} reducedMotion={{ maxDuration: 0.1 }} />
        )
        try {
            const [old] = live()
            // a fresh object with the same value
            await view.rerender(
                <List ids={['a', 'b']} reducedMotion={{ maxDuration: 0.1 }} />
            )
            await settle()
            expect(old!.disposed).toBe(false)
            expect(live()).toEqual([old])

            await view.rerender(
                <List ids={['a', 'b']} reducedMotion={{ maxDuration: 0.2 }} />
            )
            await settle()
            expect(old!.disposed).toBe(true)
            const [next] = live()
            expect(next!.options.reducedMotion).toEqual({ maxDuration: 0.2 })
            expect(next!.members.size).toBe(2)
        } finally {
            await view.unmount()
        }
    })

    it('calls set only when a participant option changes by value', async () => {
        function App({ layout }: { layout: 'position' | 'size' }) {
            return (
                <LayoutGroup>
                    <Item
                        id="a"
                        layout={layout}
                        layoutAnchor={{ x: 0.5, y: 0 }}
                        // a new transition every render, equal by value
                        transition={ani.curve({
                            duration: 0.35,
                            ease: [0.3, 0, 0.2, 1],
                        })}
                    />
                </LayoutGroup>
            )
        }
        const view = await mount(<App layout="position" />)
        try {
            const [fake] = live()
            await view.rerender(<App layout="position" />)
            expect(fake!.calls).not.toContain('set')
            await view.rerender(<App layout="size" />)
            expect(fake!.calls.filter((call) => call === 'set')).toHaveLength(1)
            expect([...fake!.members.values()][0]!.layout).toBe('size')
        } finally {
            await view.unmount()
        }
    })

    it('J-016: compares a transition by effect: defaults, inherited fields, curves by value', async () => {
        const one = ani.curve({ duration: 1, ease: 'linear' })
        function App(own: Pick<LayoutOptions, 'transition' | 'delay'>) {
            return (
                <LayoutGroup transition={one}>
                    <Item id="a" {...own} />
                </LayoutGroup>
            )
        }
        const sets = (fake: Fake) =>
            fake.calls.filter((call) => call === 'set').length
        const view = await mount(<App />)
        try {
            const [fake] = live()
            // equal to what the participant already draws: no `set`
            for (const own of [
                { transition: one },
                { delay: 0 },
                {
                    transition: ani.curve({ duration: 1, ease: 'linear' }),
                    delay: 0,
                },
                {},
            ]) {
                await view.rerender(<App {...own} />)
            }
            expect(sets(fake!)).toBe(0)
            // a real change still reaches the scope
            await view.rerender(<App delay={0.1} />)
            expect(sets(fake!)).toBe(1)
        } finally {
            await view.unmount()
        }

        function Curve({ x, written }: { x: number; written: boolean }) {
            return (
                <LayoutGroup>
                    <Item
                        id="b"
                        transition={ani.curve({
                            duration: 0.35,
                            ease: [x, 0, 0.2, 1],
                        })}
                    />
                    <Item
                        id="c"
                        // the default transition, written out
                        {...(written && {
                            transition: ani.curve({
                                duration: 0.35,
                                ease: 'out',
                            }),
                        })}
                    />
                </LayoutGroup>
            )
        }
        const curves = await mount(<Curve x={0.3} written={false} />)
        try {
            const fake = live().at(-1)!
            await curves.rerender(<Curve x={0.3} written={true} />)
            await curves.rerender(<Curve x={0.3} written={false} />)
            expect(sets(fake)).toBe(0)
            await curves.rerender(<Curve x={0.31} written={false} />)
            expect(sets(fake)).toBe(1)
        } finally {
            await curves.unmount()
        }
    })

    it('passes layoutDependency through on every change', async () => {
        function App({ dependency }: { dependency: number }) {
            return (
                <LayoutGroup>
                    <Item id="a" layoutDependency={dependency} />
                </LayoutGroup>
            )
        }
        const view = await mount(<App dependency={1} />)
        try {
            const [fake] = live()
            await view.rerender(<App dependency={1} />)
            expect(fake!.calls).not.toContain('set')
            await view.rerender(<App dependency={2} />)
            expect([...fake!.members.values()][0]).toEqual({
                layoutDependency: 2,
            })
        } finally {
            await view.unmount()
        }
    })

    it('joins an implicit root per document, disposed when its last participant leaves', async () => {
        const main = await mount(
            <ul>
                <Item id="a" />
                <Item id="b" />
            </ul>
        )
        const other = document.implementation.createHTMLDocument('other')
        const container = other.createElement('div')
        other.body.appendChild(container)
        const root = createRoot(container)
        try {
            await act(async () => {
                root.render(<Item id="c" />)
            })
            expect(live()).toHaveLength(2)
            const mainFake = live().find((fake) => fake.members.size === 2)!
            const otherFake = live().find((fake) => fake.members.size === 1)!
            expect([...otherFake.members.keys()][0]!.ownerDocument).toBe(other)

            await act(async () => {
                root.unmount()
            })
            await settle()
            expect(otherFake.disposed).toBe(true)
            expect(mainFake.disposed).toBe(false)
        } finally {
            await main.unmount()
        }
        await settle()
        expect(
            recorder.fakes.every(
                (fake) => fake.disposed || fake.members.size === 0
            )
        ).toBe(true)
    })

    it('J-029: AnimatePresence touches the implicit root of the document of its children', async () => {
        const clock = createManualClock()
        const fade = {
            enter: { opacity: 1 },
            exit: ani.to(
                { opacity: 0 },
                ani.curve({ duration: 0.1, ease: 'linear' })
            ),
        }
        function Row() {
            const presence = usePresence(fade, { clock: clock.clock })
            return <li ref={presence.ref} data-id="row" />
        }
        const Sibling = memo(function Sibling() {
            return <Item id="sibling" />
        })
        let add: ((on: boolean) => void) | null = null
        function Adder() {
            const [on, set] = useState(false)
            add = set
            return on ? <Item id="added" /> : null
        }
        function App({ show }: { show: boolean }) {
            return (
                <ul>
                    <Adder />
                    <AnimatePresence initial={false}>
                        {show && <Row key="row" />}
                    </AnimatePresence>
                    <Sibling />
                </ul>
            )
        }
        // a root in the main document exists too
        const main = await mount(
            <ul>
                <Item id="m" />
            </ul>
        )
        const other = document.implementation.createHTMLDocument('other')
        const container = other.createElement('div')
        other.body.appendChild(container)
        const root = createRoot(container)
        try {
            await act(async () => {
                root.render(<App show={true} />)
            })
            const otherFake = live().find(
                (fake) => [...fake.members.keys()][0]!.ownerDocument === other
            )!
            const mainFake = live().find((fake) => fake !== otherFake)!
            await act(async () => {
                root.render(<App show={false} />)
            })
            otherFake.calls.length = 0
            mainFake.calls.length = 0
            const seen: boolean[] = []
            recorder.onCapture = () =>
                seen.push(other.querySelector('[data-id="row"]') !== null)
            // the exit ends: the settle commit renders AnimatePresence only
            await act(async () => {
                clock.frames(10)
            })
            await settle()
            expect(other.querySelector('[data-id="row"]')).toBeNull()
            // captured before React removed the row, flushed after
            expect(otherFake.calls).toEqual(['capture', 'flush'])
            expect(seen).toEqual([true])
            expect(mainFake.calls).toEqual([])

            // a participant's first render knows no document yet: it touches
            // every implicit root, so the memoized sibling it pushes is captured
            otherFake.calls.length = 0
            seen.length = 0
            recorder.onCapture = () =>
                seen.push(other.querySelector('[data-id="added"]') !== null)
            await act(async () => {
                add!(true)
            })
            await settle()
            expect(otherFake.calls).toEqual(['capture', 'add', 'flush'])
            // every capture (one per root) saw the DOM before the add
            expect(seen.length).toBeGreaterThan(0)
            expect(seen).not.toContain(true)

            // each root is still disposed on its own
            await act(async () => {
                root.unmount()
            })
            await settle()
            expect(otherFake.disposed).toBe(true)
            expect(mainFake.disposed).toBe(false)
        } finally {
            await main.unmount()
        }
    })

    it('keeps implicit roots of different clocks apart', () => {
        const first = createClock()
        const second = createClock()
        expect(rootScope(first, document)).toBe(rootScope(first, document))
        expect(rootScope(first, document)).not.toBe(rootScope(second, document))
        expect(rootScope(undefined, document)).not.toBe(
            rootScope(first, document)
        )
    })

    it('useLayoutGroup().update: capture, flushSync, one flush', async () => {
        let control: ReturnType<typeof useLayoutGroup> | null = null
        let setIds: ((ids: string[]) => void) | null = null
        function App() {
            const [ids, set] = useState(['a', 'b'])
            setIds = set
            control = useLayoutGroup()
            return (
                <ul>
                    {ids.map((id) => (
                        <Item key={id} id={id} />
                    ))}
                </ul>
            )
        }
        // the state lives above the group: no participant renders the change
        const view = await mount(
            <LayoutGroup>
                <App />
            </LayoutGroup>
        )
        try {
            const [fake] = live()
            const seen: string[] = []
            recorder.onCapture = () => seen.push(order(view.container))
            recorder.onFlush = () => seen.push(`flush ${order(view.container)}`)
            const before = flushes(fake!)
            let report: LayoutReport | null = null
            await act(async () => {
                report = await control!.update(() => setIds!(['b', 'a']))
            })
            await settle()
            expect(report).toEqual({ status: 'no-change', snapped: [] })
            expect(flushes(fake!) - before).toBe(1)
            expect(seen[0]).toBe('ab')
            expect(seen.at(-1)).toBe('flush ba')
        } finally {
            await view.unmount()
        }
    })

    it('hands a render after the commit a fresh capture (K14)', async () => {
        const scope = createLayoutScope({})
        scope.add(document.createElement('div'), {})
        const [fake] = recorder.fakes
        fake!.calls.length = 0

        scope.commit()
        await Promise.resolve()
        expect(fake!.calls).toEqual(['capture', 'flush'])

        fake!.calls.length = 0
        scope.commit()
        // the next render starts in the commit's task, before the flush: it
        // must not refresh the commit's capture (React 18 time slicing took
        // it in an earlier task); the flush hands it a fresh one
        scope.touch()
        await Promise.resolve()
        expect(fake!.calls).toEqual(['flush', 'capture'])

        // a time-sliced render: touched in one task, committed in a later
        // one that also starts the next render
        fake!.calls.length = 0
        scope.touch()
        await new Promise((resolve) => setTimeout(resolve, 0))
        scope.commit()
        scope.touch()
        await Promise.resolve()
        expect(fake!.calls).toEqual(['capture', 'flush', 'capture'])

        fake!.calls.length = 0
        scope.touch()
        scope.commit()
        scope.commit()
        await Promise.resolve()
        expect(fake!.calls).toEqual(['capture', 'flush'])
        scope.dispose()
    })

    it('useLayoutTrigger(): a state owner that renders no participant captures in render and flushes after its commit (§7.3, D6)', async () => {
        const MemoItem = memo(Item)
        const setters: Record<string, (ids: string[]) => void> = {}
        function Owner({ name, trigger }: { name: string; trigger: boolean }) {
            const [ids, set] = useState(['a', 'b'])
            setters[name] = set
            return (
                <ul>
                    {trigger && <Trigger />}
                    {ids.map((id) => (
                        <MemoItem key={id} id={id} />
                    ))}
                </ul>
            )
        }
        function Trigger() {
            useLayoutTrigger()
            return null
        }
        for (const trigger of [true, false]) {
            recorder.fakes.length = 0
            const name = String(trigger)
            const view = await mount(
                <LayoutGroup>
                    <Owner name={name} trigger={trigger} />
                </LayoutGroup>
            )
            try {
                await settle()
                const [fake] = live()
                const seen: string[] = []
                recorder.onCapture = () => seen.push(order(view.container))
                recorder.onFlush = () =>
                    seen.push(`flush ${order(view.container)}`)
                const before = flushes(fake!)
                await act(async () => setters[name]!(['b', 'a']))
                await settle()
                if (trigger) {
                    // the trigger's render captured the old order, its
                    // commit's flush read the new one: one flush
                    expect(flushes(fake!) - before).toBe(1)
                    expect(seen[0]).toBe('ab')
                    expect(seen.at(-1)).toBe('flush ba')
                    expect(fake!.members.size).toBe(2)
                } else {
                    // control: the memoized items rendered nothing
                    expect(flushes(fake!) - before).toBe(0)
                    expect(seen).toEqual([])
                }
            } finally {
                recorder.onCapture = null
                recorder.onFlush = null
                await view.unmount()
            }
        }
    })

    it('forwards a ref and moves it when the ref prop changes', async () => {
        function Child({
            target,
        }: {
            target: RefObject<HTMLDivElement | null>
        }) {
            const ref = useLayout<HTMLDivElement>({ ref: target })
            return <div ref={ref} data-test="inside" />
        }
        const first = createRef<HTMLDivElement>()
        const second = createRef<HTMLDivElement>()
        const view = await mount(<Child target={first} />)
        try {
            expect(first.current?.dataset.test).toBe('inside')
            await view.rerender(<Child target={second} />)
            expect(first.current).toBeNull()
            expect(second.current?.dataset.test).toBe('inside')
        } finally {
            await view.unmount()
        }
        expect(second.current).toBeNull()
    })

    it('composes callback-ref cleanup once on replacement and unmount', async () => {
        const firstCleanup = vi.fn()
        const secondCleanup = vi.fn()
        const first: RefCallback<HTMLDivElement> = vi.fn((element) =>
            element ? firstCleanup : undefined
        )
        const second: RefCallback<HTMLDivElement> = vi.fn((element) =>
            element ? secondCleanup : undefined
        )
        function Child({ target }: { target: Ref<HTMLDivElement> }) {
            const ref = useLayout<HTMLDivElement>({ ref: target })
            return <div ref={ref} data-test="inside" />
        }

        const view = await mount(<Child target={first} />)
        expect(first).toHaveBeenCalledTimes(1)

        await view.rerender(<Child target={second} />)
        expect(firstCleanup).toHaveBeenCalledTimes(1)
        expect(first).toHaveBeenCalledTimes(1)
        expect(second).toHaveBeenCalledTimes(1)

        await view.unmount()
        expect(secondCleanup).toHaveBeenCalledTimes(1)
        expect(second).toHaveBeenCalledTimes(1)
    })

    it('falls back to callback ref(null) when the callback returned no cleanup', async () => {
        const legacy: RefCallback<HTMLDivElement> = vi.fn(() => undefined)
        function Child() {
            const ref = useLayout<HTMLDivElement>({ ref: legacy })
            return <div ref={ref} />
        }

        const view = await mount(<Child />)
        expect(legacy).toHaveBeenCalledTimes(1)
        await view.unmount()
        expect(legacy).toHaveBeenCalledTimes(2)
        expect(legacy).toHaveBeenLastCalledWith(null)
    })

    it('P1-001: validates each LayoutGroup motion layer before merging or touching state', async () => {
        const errSpy = vi.spyOn(console, 'error').mockImplementation(noop)
        const codeOf = async (node: React.ReactElement) => {
            try {
                const view = await mount(node)
                await view.unmount()
                return null
            } catch (error) {
                return error instanceof AniError ? error.code : 'not-ani-error'
            }
        }
        try {
            // Invalid outer group motion layers, even when the child switches to timing
            const vertical = ani.curve({ duration: 0.3, ease: [0, 1, 1, 1] })
            const invalidLayers = [
                { transition: vertical },
                { transition: ani.spring(), delay: Number.NaN },
                { delay: Number.POSITIVE_INFINITY },
            ]
            for (const bad of invalidLayers) {
                recorder.fakes.length = 0
                expect(
                    await codeOf(
                        <LayoutGroup {...bad}>
                            <Item
                                id="a"
                                transition={ani.curve({
                                    duration: 0.2,
                                    ease: 'linear',
                                })}
                            />
                        </LayoutGroup>
                    )
                ).toBe('ANI_INVALID_OPTIONS')
                expect(recorder.fakes).toHaveLength(0)
            }

            // Flat WAAPI position participants accept inherited and own springs,
            // including a kind switch back to timing in the same group.
            recorder.fakes.length = 0
            const waapiView = await mount(
                <LayoutGroup
                    engine="waapi"
                    transition={ani.spring({ duration: 0.4 })}
                >
                    <Item id="a" layout="position" />
                    <Item
                        id="b"
                        layout="position"
                        transition={ani.spring({ duration: 0.55, bounce: 0.3 })}
                    />
                    <Item
                        id="c"
                        layout="position"
                        transition={ani.curve({ duration: 0.2, ease: 'out' })}
                    />
                </LayoutGroup>
            )
            try {
                const [fake] = live()
                expect(fake!.members.size).toBe(3)
                expect(
                    [...fake!.members.values()].map((options) => options.motion)
                ).toEqual([
                    { type: 'spring', duration: 0.4, bounce: 0 },
                    { type: 'spring', duration: 0.55, bounce: 0.3 },
                    {
                        type: 'timing',
                        duration: 0.2,
                        timing: timing.easeOut(),
                    },
                ])
            } finally {
                await waapiView.unmount()
            }

            // A timing root can supply a spring through a nested group or
            // the participant itself. Nested groups share the one scope.
            recorder.fakes.length = 0
            const nestedNative = await mount(
                <LayoutGroup
                    engine="waapi"
                    transition={ani.curve({ duration: 0.35, ease: 'out' })}
                >
                    <LayoutGroup transition={ani.spring({ duration: 0.3 })}>
                        <Item
                            id="a"
                            layout="position"
                            transition={ani.spring({
                                duration: 0.55,
                                bounce: 0.2,
                            })}
                        />
                    </LayoutGroup>
                    <Item
                        id="b"
                        layout="position"
                        transition={ani.spring({ duration: 0.5 })}
                    />
                </LayoutGroup>
            )
            try {
                expect(live()).toHaveLength(1)
                const [fake] = live()
                expect(
                    [...fake!.members.values()].map((options) => options.motion)
                ).toEqual([
                    { type: 'spring', duration: 0.55, bounce: 0.2 },
                    { type: 'spring', duration: 0.5, bounce: 0 },
                ])
            } finally {
                await nestedNative.unmount()
            }
            for (const kind of ['group', 'participant'] as const) {
                expect(
                    await codeOf(
                        <LayoutGroup
                            engine="waapi"
                            transition={ani.spring({ duration: 0.4 })}
                        >
                            {kind === 'group' ? (
                                <LayoutGroup transition={vertical}>
                                    <Item id="bad" layout="position" />
                                </LayoutGroup>
                            ) : (
                                <Item
                                    id="bad"
                                    layout="position"
                                    transition={vertical}
                                />
                            )}
                        </LayoutGroup>
                    )
                ).toBe('ANI_INVALID_OPTIONS')
            }

            // Nested LayoutGroup with its own invalid layer masked by a later kind switch
            for (const inner of [
                { transition: vertical },
                { transition: ani.spring(), delay: Number.NaN },
            ]) {
                expect(
                    await codeOf(
                        <LayoutGroup transition={ani.spring({ duration: 0.4 })}>
                            <LayoutGroup {...inner}>
                                <Item
                                    id="a"
                                    transition={ani.curve({
                                        duration: 0.2,
                                        ease: 'linear',
                                    })}
                                />
                            </LayoutGroup>
                        </LayoutGroup>
                    )
                ).toBe('ANI_INVALID_OPTIONS')
            }

            // Valid kind switch still works and drops the spring
            recorder.fakes.length = 0
            const linear = timing.linear()
            const view = await mount(
                <LayoutGroup
                    transition={ani.spring({ duration: 0.55, bounce: 0.2 })}
                >
                    <Item
                        id="a"
                        transition={ani.curve({
                            duration: 0.2,
                            ease: 'linear',
                        })}
                    />
                </LayoutGroup>
            )
            try {
                const [fake] = live()
                expect([...fake!.members.values()][0]!.motion).toEqual({
                    type: 'timing',
                    duration: 0.2,
                    timing: linear,
                })
            } finally {
                await view.unmount()
            }
        } finally {
            errSpy.mockRestore()
        }
    })

    it('moves a participant between scopes when a group appears above it', async () => {
        function App({ grouped }: { grouped: boolean }) {
            const item = <Item key="a" id="a" />
            return grouped ? <LayoutGroup>{item}</LayoutGroup> : item
        }
        const view = await mount(<App grouped={false} />)
        try {
            const [root] = live()
            await view.rerender(<App grouped={true} />)
            await settle()
            expect(root!.members.size).toBe(0)
            expect(live()).toHaveLength(1)
            expect(live()[0]).not.toBe(root)
        } finally {
            await view.unmount()
        }
    })

    it('I-5: passes layoutKey through and compares it with Object.is', async () => {
        function App({ layoutKey }: { layoutKey: unknown }) {
            return (
                <LayoutGroup>
                    <Item id="a" layoutKey={layoutKey} />
                </LayoutGroup>
            )
        }
        const view = await mount(<App layoutKey={Number.NaN} />)
        try {
            const [fake] = live()
            expect([...fake!.members.values()][0]).toEqual({
                layoutKey: Number.NaN,
            })
            await view.rerender(<App layoutKey={Number.NaN} />)
            expect(fake!.calls).not.toContain('set')

            await view.rerender(<App layoutKey={+0} />)
            expect(fake!.calls.filter((call) => call === 'set')).toHaveLength(1)
            expect([...fake!.members.values()][0]).toEqual({
                layoutKey: +0,
            })

            await view.rerender(<App layoutKey={-0} />)
            expect(fake!.calls.filter((call) => call === 'set')).toHaveLength(2)
            expect(
                Object.is([...fake!.members.values()][0]!.layoutKey, -0)
            ).toBe(true)
        } finally {
            await view.unmount()
        }
    })

    it('I-5: a portal into another document inside a LayoutGroup creates or joins that document implicit scope', async () => {
        const other = document.implementation.createHTMLDocument('portal-doc')
        const target = other.createElement('ul')
        other.body.appendChild(target)

        function App({ showPortal }: { showPortal: boolean }) {
            return (
                <div>
                    <LayoutGroup id="g1">
                        <ul>
                            <Item id="main" />
                        </ul>
                        {showPortal && createPortal(<Item id="p1" />, target)}
                    </LayoutGroup>
                    <LayoutGroup id="g2">
                        {showPortal && createPortal(<Item id="p2" />, target)}
                    </LayoutGroup>
                </div>
            )
        }

        const view = await mount(<App showPortal={true} />)
        try {
            expect(live()).toHaveLength(2)
            const groupFake = live().find(
                (fake) =>
                    [...fake.members.keys()][0]!.ownerDocument === document
            )!
            const portalFake = live().find(
                (fake) => [...fake.members.keys()][0]!.ownerDocument === other
            )!
            expect(groupFake).toBeDefined()
            expect(portalFake).toBeDefined()
            expect(groupFake).not.toBe(portalFake)
            expect(groupFake.members.size).toBe(1)
            // Both portals from g1 and g2 join other's single implicit scope
            expect(portalFake.members.size).toBe(2)

            await view.rerender(<App showPortal={false} />)
            await settle()
            expect(portalFake.disposed).toBe(true)
            expect(groupFake.disposed).toBe(false)
            expect(groupFake.members.size).toBe(1)
        } finally {
            await view.unmount()
        }
    })
})

describe('P4: useLayoutDrive dispatcher (§5.10, §7.3)', () => {
    it('routes take to the live explicit owner and is stable across renders', async () => {
        const captured: { drive: ReturnType<typeof useLayoutDrive> | null } = {
            drive: null,
        }
        function Item(): ReactNode {
            const drive = useLayoutDrive()
            captured.drive = drive
            const ref = useLayout<HTMLLIElement>({})
            return <li ref={ref} data-drive="item" />
        }
        const view = await mount(
            <LayoutGroup>
                <Item />
            </LayoutGroup>
        )
        await settle()
        const item = view.container.querySelector<HTMLLIElement>(
            '[data-drive="item"]'
        )!
        const first = captured.drive
        expect(first).not.toBeNull()
        act(() => {
            const handle = first!.take(item)
            handle.move({ x: 10, y: 10 })
            handle.release()
        })
        const fake = live()[0]!
        expect(fake.calls.filter((call) => call === 'take')).toHaveLength(1)
        // a render keeps the same dispatcher object
        await view.rerender(
            <LayoutGroup>
                <Item />
            </LayoutGroup>
        )
        await settle()
        expect(captured.drive).toBe(first)
        act(() => {
            first!.take(item)
        })
        expect(fake.calls.filter((call) => call === 'take')).toHaveLength(2)
        await view.unmount()
    })

    it('routes to the implicit root and throws for an element no scope owns', async () => {
        const captured: { drive: ReturnType<typeof useLayoutDrive> | null } = {
            drive: null,
        }
        function Item(): ReactNode {
            const drive = useLayoutDrive()
            captured.drive = drive
            const ref = useLayout<HTMLDivElement>({})
            return <div ref={ref} data-drive="implicit" />
        }
        const view = await mount(<Item />)
        await settle()
        const element = view.container.querySelector<HTMLDivElement>(
            '[data-drive="implicit"]'
        )!
        const root = rootScope(undefined, document)
        const fake = recorder.fakes.find(
            (candidate) => !candidate.disposed && candidate.members.has(element)
        )!
        expect(fake).toBeDefined()
        act(() => {
            captured.drive!.take(element)
        })
        expect(fake.calls).toContain('take')
        const outside = document.createElement('div')
        document.body.append(outside)
        expect(() => captured.drive!.take(outside)).toThrow()
        outside.remove()
        void root
        await view.unmount()
    })
})

describe('documented adapter surface (README "LayoutGroup", "useLayout", "useLayoutGroup()", ARCHITECTURE §7.3)', () => {
    it('LayoutGroup forwards maxNodes, maxParticipants, retain and engine to the scope, and only when set', async () => {
        const view = await mount(
            <List
                ids={['a']}
                maxNodes={80}
                maxParticipants={500}
                retain={2}
                engine="waapi"
            />
        )
        try {
            const [fake] = live()
            expect(fake?.options).toMatchObject({
                maxNodes: 80,
                maxParticipants: 500,
                retain: 2,
                engine: 'waapi',
            })
        } finally {
            await view.unmount()
        }
        recorder.fakes.length = 0
        const plain = await mount(<List ids={['a']} />)
        try {
            const [fake] = live()
            for (const key of [
                'maxNodes',
                'maxParticipants',
                'retain',
                'engine',
            ] as const) {
                expect(fake?.options).not.toHaveProperty(key)
            }
        } finally {
            await plain.unmount()
        }
    })

    it('useLayout forwards layoutCrossfade to the participant, and only when set', async () => {
        function Pair() {
            const off = useLayout<HTMLLIElement>({ layoutCrossfade: false })
            const on = useLayout<HTMLLIElement>({ layoutCrossfade: true })
            const unset = useLayout<HTMLLIElement>({})
            return (
                <ul>
                    <li ref={off} data-id="off" />
                    <li ref={on} data-id="on" />
                    <li ref={unset} data-id="unset" />
                </ul>
            )
        }
        const view = await mount(
            <LayoutGroup>
                <Pair />
            </LayoutGroup>
        )
        try {
            const [fake] = live()
            const by = (id: string) =>
                fake!.members.get(
                    view.container.querySelector<HTMLElement>(
                        `[data-id="${id}"]`
                    )!
                )
            expect(by('off')).toMatchObject({ layoutCrossfade: false })
            expect(by('on')).toMatchObject({ layoutCrossfade: true })
            expect(by('unset')).not.toHaveProperty('layoutCrossfade')
        } finally {
            await view.unmount()
        }
    })

    it('useLayout forwards promote to the participant, only when set, and a change calls set', async () => {
        function Pair({ promote }: { promote: boolean }) {
            const on = useLayout<HTMLLIElement>({ promote })
            const unset = useLayout<HTMLLIElement>({})
            return (
                <ul>
                    <li ref={on} data-id="on" />
                    <li ref={unset} data-id="unset" />
                </ul>
            )
        }
        const view = await mount(
            <LayoutGroup>
                <Pair promote={true} />
            </LayoutGroup>
        )
        try {
            const [fake] = live()
            const by = (id: string) =>
                fake!.members.get(
                    view.container.querySelector<HTMLElement>(
                        `[data-id="${id}"]`
                    )!
                )
            expect(by('on')).toMatchObject({ promote: true })
            expect(by('unset')).not.toHaveProperty('promote')
            fake!.calls.length = 0
            await view.rerender(
                <LayoutGroup>
                    <Pair promote={false} />
                </LayoutGroup>
            )
            expect(fake!.calls.filter((c) => c === 'set')).toHaveLength(1)
            expect(by('on')).toMatchObject({ promote: false })
        } finally {
            await view.unmount()
        }
    })

    it('useLayoutGroup().finish() finishes the scope\'s group (README: "update(fn) and finish()")', async () => {
        let control: ReturnType<typeof useLayoutGroup> | null = null
        function App() {
            control = useLayoutGroup()
            return <Item id="a" />
        }
        const view = await mount(
            <LayoutGroup>
                <App />
            </LayoutGroup>
        )
        try {
            const [fake] = live()
            expect(fake?.calls).not.toContain('finish')
            await act(async () => {
                control!.finish()
            })
            expect(
                fake?.calls.filter((call) => call === 'finish')
            ).toHaveLength(1)
        } finally {
            await view.unmount()
        }
        // with no participant there is no group: finish() is a harmless no-op
        let idle: ReturnType<typeof useLayoutGroup> | null = null
        function Idle() {
            idle = useLayoutGroup()
            return null
        }
        const none = await mount(
            <LayoutGroup>
                <Idle />
            </LayoutGroup>
        )
        try {
            expect(() => idle!.finish()).not.toThrow()
        } finally {
            await none.unmount()
        }
    })

    it('useLayoutDrive().take throws ANI_INVALID_OPTIONS when no scope with a group owns the element (README useLayoutDrive)', async () => {
        let drive: ReturnType<typeof useLayoutDrive> | null = null
        function Lonely() {
            drive = useLayoutDrive()
            return <div data-id="lonely" />
        }
        const view = await mount(
            <LayoutGroup>
                <Lonely />
            </LayoutGroup>
        )
        try {
            const element =
                view.container.querySelector<HTMLElement>('[data-id="lonely"]')!
            let code: unknown
            try {
                drive!.take(element)
            } catch (error) {
                code = (error as { code?: unknown }).code
            }
            expect(code).toBe('ANI_INVALID_OPTIONS')
        } finally {
            await view.unmount()
        }
    })
})
