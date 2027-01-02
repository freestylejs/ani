// @vitest-environment jsdom

// How long children stay, whose clock tells it, and what is left behind. The
// cases are those of `packages/react/src/layout/__tests__/presence.test.tsx`
// and `presence/`, and what only Solid has: elements that change inside a
// child, state that a leaving child reads, and data it waits for.
import { ani, type Clock, defaultClock } from '@freestylejs/ani-core'
import { ownedWritesOf } from '@freestylejs/ani-core/adapter'
import { ExitWatchdog } from '@freestylejs/ani-layout/adapter'
import { type JSX, Portal } from '@solidjs/web'
import {
    createEffect,
    createSignal,
    createStore,
    For,
    Loading,
    Show,
} from 'solid-js'
import { describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../core/src/testing/index'
import {
    AnimatePresence,
    LayoutGroup,
    type PresenceControl,
    usePresence,
    usePresenceControl,
} from '../layout'
import { act, hearsNothing, mount } from './helpers'

const heard = hearsNothing()

const line = (duration: number) => ani.curve({ duration, ease: 'linear' })
const fadeOut = {
    enter: { opacity: 1 },
    exit: ani.to({ opacity: 0 }, line(0.2)),
}
const slow = {
    initial: { opacity: 0, translateY: 14, scaleX: 0.8 },
    enter: ani.to({ opacity: 1, translateY: 0, scaleX: 1 }, line(1)),
    exit: ani.to({ opacity: 0, translateY: 0, scaleX: 1 }, line(1)),
}

type View = { container: HTMLElement }
const find = (view: View, id: string) =>
    view.container.querySelector<HTMLElement>(`[data-id="${id}"]`)
const names = (view: View): string =>
    [...view.container.querySelectorAll<HTMLElement>('[data-id]')]
        .map((el) => el.dataset.id)
        .join('')

/** A page of rows by name, each a `usePresence` of `motion` on one clock. */
function rows(
    motion: Parameters<typeof usePresence>[0] = fadeOut,
    options: {
        mode?: 'sync' | 'popLayout' | 'wait'
        initial?: boolean
        style?: JSX.CSSProperties
    } = {}
) {
    const mc = createManualClock()
    const exits: string[] = []
    function Row(props: { id: string }) {
        const row = usePresence(motion as never, { clock: mc.clock })
        return (
            <li
                ref={row.ref}
                data-id={props.id}
                style={{ ...options.style, ...row.style }}
            />
        )
    }
    const Page = (props: { ids: readonly string[] }) => (
        <AnimatePresence
            each={props.ids}
            mode={options.mode}
            initial={options.initial}
            onExitComplete={(id) => exits.push(id)}
        >
            {(id) => <Row id={id} />}
        </AnimatePresence>
    )
    const turn = (frames: number, dt?: number) =>
        act(() => mc.frames(frames, dt))
    return { mc, Page, turn, exits }
}

describe('a child that leaves', () => {
    it('stays until its exit has ended, and says so once', async () => {
        const { Page, turn, exits, mc } = rows()
        const view = await mount(Page, { ids: ['a', 'b'] })
        await view.rerender({ ids: ['a'] })
        expect(names(view)).toBe('ab')
        await turn(20)
        expect(names(view)).toBe('a')
        expect(exits).toEqual(['b'])
        await turn(20)
        expect(exits).toEqual(['b'])
        expect(mc.clock.size).toBe(0)
        await view.unmount()
    })

    it('turned back leaves no style behind, however often', async () => {
        const { Page, turn } = rows({
            enter: ani.to({ opacity: 1, translateY: 0 }, line(1)),
            exit: ani.to({ opacity: 0, translateY: 10 }, line(1)),
        })
        const view = await mount(Page, { ids: [] as string[] })
        await view.rerender({ ids: ['a'] })
        const toast = find(view, 'a')!
        expect(toast.style.opacity).toBe('0')
        await turn(11, 100)
        expect(toast.style.cssText).toBe('')
        for (let times = 0; times < 2; times++) {
            await view.rerender({ ids: [] })
            await turn(4, 100)
            expect(toast.style.opacity).toBe('0.6')
            await view.rerender({ ids: ['a'] })
            // it goes on from where it is
            expect(toast.style.opacity).toBe('0.6')
            await turn(11, 100)
            expect(toast.style.cssText).toBe('')
        }
        await view.rerender({ ids: [] })
        await turn(11, 100)
        expect(names(view)).toBe('')
        await view.unmount()
    })

    it('is the same element when it comes back, in the flow again', async () => {
        const { Page, turn } = rows(fadeOut, { mode: 'popLayout' })
        const view = await mount(Page, { ids: ['a', 'b'] })
        const b = find(view, 'b')!
        await view.rerender({ ids: ['a'] })
        expect(b.style.position).toBe('absolute')
        await view.rerender({ ids: ['a', 'b'] })
        expect(find(view, 'b')).toBe(b)
        expect(b.style.position).toBe('')
        await turn(20)
        expect(find(view, 'b')).toBe(b)
        await view.unmount()
    })

    it('waits for all of its elements', async () => {
        const mc = createManualClock()
        const part = (duration: number) => ({
            enter: { opacity: 1 },
            exit: ani.to({ opacity: 0 }, line(duration)),
        })
        function Pair() {
            const first = usePresence(part(0.1), { clock: mc.clock })
            const second = usePresence(part(0.3), { clock: mc.clock })
            return (
                <>
                    <i ref={first.ref} data-id="s" />
                    <i ref={second.ref} data-id="l" />
                </>
            )
        }
        const Page = (props: { is: boolean }) => (
            <AnimatePresence when={props.is}>
                <Pair />
            </AnimatePresence>
        )
        const view = await mount(Page, { is: true })
        await view.rerender({ is: false })
        await act(() => mc.frames(10))
        expect(names(view)).toBe('sl')
        await act(() => mc.frames(20))
        expect(names(view)).toBe('')
        await view.unmount()
    })

    it('that moves among the others goes on as it was', async () => {
        const { Page, turn, exits } = rows(slow)
        /** opacity, translateY, scaleX as written */
        const pose = (id: string) => {
            const { opacity, transform } = find(view, id)!.style
            const of = (name: string) =>
                Number(new RegExp(`${name}\\(([-\\d.e]+)`).exec(transform)?.[1])
            return [Number(opacity), of('translateY'), of('scaleX')]
        }
        const expectPose = (id: string, want: number[]) =>
            pose(id).forEach((value, i) =>
                expect(value).toBeCloseTo(want[i]!, 9)
            )
        const view = await mount(Page, { ids: [] as string[] })
        await view.rerender({ ids: ['a', 'b'] })
        await turn(1, 200)
        expectPose('a', [0.2, 11.2, 0.84])
        await view.rerender({ ids: ['b', 'a'] })
        expect(names(view)).toBe('ba')
        expectPose('a', [0.2, 11.2, 0.84])
        expectPose('b', [0.2, 11.2, 0.84])
        await turn(1, 200)
        expectPose('a', [0.4, 8.4, 0.88])
        await turn(60)
        await view.rerender({ ids: ['b', 'c'] })
        await turn(1, 200)
        expectPose('a', [0.8, 0, 1])
        // [b, (a), c] → [c, b, (a)]
        await view.rerender({ ids: ['c', 'b'] })
        expectPose('a', [0.8, 0, 1])
        await turn(1, 200)
        expectPose('a', [0.6, 0, 1])
        expect(exits).toEqual([])
        await turn(40)
        expect(names(view)).toBe('cb')
        expect(exits).toEqual(['a'])
        await view.unmount()
    })

    it('says so to the newest `onExitComplete`', async () => {
        const mc = createManualClock()
        const told: string[] = []
        const Row = () => {
            const row = usePresence(fadeOut, { clock: mc.clock })
            return <i ref={row.ref} data-id="a" />
        }
        const Page = (props: { is: boolean; name: string }) => (
            <AnimatePresence
                when={props.is}
                onExitComplete={() => told.push(props.name)}
            >
                <Row />
            </AnimatePresence>
        )
        const view = await mount(Page, { is: true, name: 'first' })
        await view.rerender({ is: false, name: 'first' })
        await view.rerender({ is: false, name: 'second' })
        await act(() => mc.frames(20))
        expect(told).toEqual(['second'])
        await view.unmount()
    })

    it('goes with the page, and nothing moves on', async () => {
        const { Page, turn, mc } = rows()
        const view = await mount(Page, { ids: ['a', 'b'] })
        await view.rerender({ ids: [] })
        await turn(3)
        expect(mc.clock.size).toBeGreaterThan(0)
        await view.unmount()
        expect(mc.clock.size).toBe(0)
    })
})

describe('`wait`', () => {
    it('holds a newcomer back, and forgets one that never came', async () => {
        const { Page, turn } = rows(fadeOut, { mode: 'wait' })
        const view = await mount(Page, { ids: ['a'] })
        await view.rerender({ ids: ['b'] })
        expect(names(view)).toBe('a')
        await view.rerender({ ids: ['c'] })
        expect(names(view)).toBe('a')
        await turn(20)
        expect(names(view)).toBe('c')
        await view.unmount()
    })

    it('a newcomer is not made before its turn', async () => {
        const mc = createManualClock()
        const made: string[] = []
        const Row = (props: { id: string }) => {
            made.push(props.id)
            const row = usePresence(fadeOut, { clock: mc.clock })
            return <i ref={row.ref} data-id={props.id} />
        }
        const Page = (props: { tab: string }) => (
            <AnimatePresence when={props.tab} keyed={true} mode="wait">
                {(tab) => <Row id={tab} />}
            </AnimatePresence>
        )
        const view = await mount(Page, { tab: 'a' })
        await view.rerender({ tab: 'b' })
        await view.rerender({ tab: 'a' })
        expect(made).toEqual(['a'])
        await view.rerender({ tab: 'c' })
        await act(() => mc.frames(20))
        expect(made).toEqual(['a', 'c'])
        expect(names(view)).toBe('c')
        await view.unmount()
    })
})

describe('`popLayout`', () => {
    it('lifts a child, and not what leaves inside it', async () => {
        const mc = createManualClock()
        function Inside() {
            const inside = usePresence(fadeOut, { clock: mc.clock })
            return <b ref={inside.ref} style={inside.style} data-id="c" />
        }
        function Row(props: { innerFirst: boolean }) {
            const one = usePresence(fadeOut, { clock: mc.clock })
            const two = usePresence(fadeOut, { clock: mc.clock })
            const [row, inside] = props.innerFirst ? [two, one] : [one, two]
            return (
                <li ref={row.ref} style={row.style} data-id="r">
                    <i ref={inside.ref} style={inside.style} data-id="e" />
                    <Inside />
                </li>
            )
        }
        for (const innerFirst of [false, true]) {
            const Page = (props: { is: boolean }) => (
                <AnimatePresence when={props.is} mode="popLayout">
                    <Row innerFirst={innerFirst} />
                </AnimatePresence>
            )
            const view = await mount(Page, { is: true })
            await view.rerender({ is: false })
            expect(
                ['r', 'e', 'c'].map((id) => find(view, id)!.style.position)
            ).toEqual(['absolute', '', ''])
            await act(() => mc.frames(20))
            expect(names(view)).toBe('')
            await view.unmount()
        }
    })

    const box = (left: number, top: number, width: number, height: number) =>
        vi.fn(() => new DOMRect(left, top, width, height))

    /**
     * Where a row is lifted to that is drawn at `drawn`. The browser's part is
     * given: how it scales what is set in the block, and from where.
     */
    async function lifted(
        block: JSX.CSSProperties,
        row: JSX.CSSProperties,
        drawn: () => DOMRect,
        [scale, left0, top0]: readonly [number, number, number] = [1, 0, 0]
    ) {
        const { Page, turn } = rows(fadeOut, { mode: 'popLayout', style: row })
        const Block = (props: { ids: string[] }) => (
            <div style={block}>
                <ul>
                    <Page ids={props.ids} />
                </ul>
            </div>
        )
        const view = await mount(Block, { ids: ['row'] })
        const element = find(view, 'row')!
        element.getBoundingClientRect = drawn
        const points = vi
            .spyOn(Element.prototype, 'getBoundingClientRect')
            .mockImplementation(function (this: Element) {
                const { left, top } = (this as HTMLElement).style
                return new DOMRect(
                    left0 + scale * (Number.parseFloat(left) || 0),
                    top0 + scale * (Number.parseFloat(top) || 0),
                    0,
                    0
                )
            })
        await view.rerender({ ids: [] })
        points.mockRestore()
        const { position, left, top, width, height, boxSizing } = element.style
        expect(position).toBe('absolute')
        expect(boxSizing).toBe('border-box')
        await turn(20)
        expect(element.isConnected).toBe(false)
        await view.unmount()
        return { left, top, width, height }
    }

    it('counts from the block around it: its border, its scroll', async () => {
        expect(
            await lifted(
                {
                    position: 'relative',
                    width: '200px',
                    height: '100px',
                    'box-sizing': 'border-box',
                    'border-left': '10px solid',
                    'border-top': '2px solid',
                },
                { height: '20px' },
                box(30, 10, 40, 20),
                // the border, less what is scrolled: 5 and 3
                [1, 5, -1]
            )
        ).toEqual({ left: '25px', top: '11px', width: '40px', height: '20px' })
    })

    it('takes a scale around it, and its own transform, out again', async () => {
        expect(
            await lifted(
                {
                    transform: 'scale(2)',
                    width: '200px',
                    height: '100px',
                    'box-sizing': 'border-box',
                },
                {
                    width: '60px',
                    height: '30px',
                    transform: 'matrix(0.5, 0, 0, 1, 0, 5)',
                    'transform-origin': '30px 15px',
                },
                box(50, 50, 60, 60),
                [2, 0, 0]
            )
        ).toEqual({ left: '10px', top: '20px', width: '60px', height: '30px' })
    })

    it('counts from the page where nothing else is around it', async () => {
        expect(
            await lifted({}, { height: '20px' }, box(30, 10, 40, 20))
        ).toMatchObject({ left: '30px', top: '10px' })
    })

    it('is measured as it leaves, not as it was before', async () => {
        const { Page, turn } = rows(fadeOut, { mode: 'popLayout' })
        const view = await mount(Page, { ids: ['a', 'b'] })
        const b = find(view, 'b')!
        b.getBoundingClientRect = box(0, 0, 10, 10)
        await view.rerender({ ids: ['b', 'a'] })
        b.getBoundingClientRect = box(80, 10, 40, 20)
        await view.rerender({ ids: ['a'] })
        expect(b.style.left).toBe('80px')
        expect(b.style.width).toBe('40px')
        // and once an exit
        b.getBoundingClientRect = box(5, 5, 5, 5)
        await view.rerender({ ids: ['c', 'a'] })
        expect(b.style.left).toBe('80px')
        await turn(20)
        expect(names(view)).toBe('ca')
        await view.unmount()
    })
})

describe('the clock of an exit', () => {
    it('is the one of the group, unless one is given', async () => {
        const group = createManualClock()
        const own = createManualClock()
        function Fading(props: { explicit: boolean }) {
            const row = usePresence(
                fadeOut,
                props.explicit ? { clock: own.clock } : {}
            )
            return <i ref={row.ref} data-id={props.explicit ? 'o' : 'g'} />
        }
        const Page = (props: { is: boolean }) => (
            <LayoutGroup clock={group.clock}>
                <AnimatePresence each={props.is ? [false, true] : []}>
                    {(explicit) => <Fading explicit={explicit} />}
                </AnimatePresence>
            </LayoutGroup>
        )
        const view = await mount(Page, { is: true })
        await view.rerender({ is: false })
        await act(() => group.frames(30))
        expect(names(view)).toBe('o')
        await act(() => own.frames(30))
        expect(names(view)).toBe('')
        await view.unmount()
    })

    it.each([
        ['element', 'with'],
        ['control', 'with'],
        ['element', 'after'],
        ['control', 'after'],
    ] as const)('is the one it began by: %s, a clock that changes %s it', async (kind, change) => {
        const exitClock = createManualClock({ timeScale: 0.25 })
        const other = createManualClock()
        function Row() {
            const row = usePresence(fadeOut, { maxExit: 0.04 })
            return <i ref={row.ref} data-id="x" />
        }
        function Control() {
            usePresenceControl({ maxExit: 0.04 })
            return <i data-id="x" />
        }
        const Page = (props: { is: boolean; clock: Clock }) => (
            <LayoutGroup clock={props.clock}>
                <AnimatePresence when={props.is}>
                    {kind === 'element' ? <Row /> : <Control />}
                </AnimatePresence>
            </LayoutGroup>
        )
        const first = change === 'with' ? other : exitClock
        const view = await mount(Page, { is: true, clock: first.clock })
        await view.rerender({ is: false, clock: exitClock.clock })
        await act(() => exitClock.frames(5, 16))
        const element = find(view, 'x')
        expect(element).not.toBeNull()
        if (kind === 'element')
            expect(Number(element!.style.opacity)).toBeCloseTo(0.9)
        if (change === 'after')
            await view.rerender({ is: false, clock: other.clock })
        await act(() => other.frames(20, 16))
        expect(names(view)).toBe('x')
        exitClock.clock.pause()
        await act(() => exitClock.frames(50, 16))
        expect(names(view)).toBe('x')
        exitClock.clock.resume()
        await act(() => exitClock.frames(6, 16))
        expect(names(view)).toBe('')
        await view.unmount()
    })

    it('one turned back goes on by the new clock, from what is drawn', async () => {
        const before = createManualClock()
        const after = createManualClock()
        function Fade() {
            const row = usePresence({
                ...fadeOut,
                initial: { opacity: 0 },
                enter: ani.to({ opacity: 1 }, line(0.2)),
            })
            return <i ref={row.ref} style={row.style} data-id="f" />
        }
        const Page = (props: { is: boolean; clock: Clock }) => (
            <LayoutGroup clock={props.clock}>
                <AnimatePresence when={props.is}>
                    <Fade />
                </AnimatePresence>
            </LayoutGroup>
        )
        const view = await mount(Page, { is: true, clock: before.clock })
        await view.rerender({ is: false, clock: before.clock })
        await act(() => before.frames(5, 16))
        const element = find(view, 'f')!
        const opacity = element.style.opacity
        expect(Number(opacity)).toBeCloseTo(0.6)
        await view.rerender({ is: true, clock: after.clock })
        expect(find(view, 'f')).toBe(element)
        expect(element.style.opacity).toBe(opacity)
        await act(() => before.frames(20, 16))
        expect(element.style.opacity).toBe(opacity)
        await act(() => after.frames(5, 16))
        expect(Number(element.style.opacity)).toBeCloseTo(0.76)
        await act(() => after.frames(20, 16))
        expect(element.style.opacity).toBe('')
        await view.unmount()
    })

    it('slowed down, does not cut the exit short', async () => {
        // 0.2 s at 0.25 are 50 frames of 16 ms; `maxExit` of the page's own
        // time would end it at the 19th
        const group = createManualClock({ timeScale: 0.25 })
        function Fading() {
            const row = usePresence(fadeOut, { maxExit: 0.3 })
            return <i ref={row.ref} data-id="s" />
        }
        const Page = (props: { is: boolean }) => (
            <LayoutGroup clock={group.clock}>
                <AnimatePresence when={props.is}>
                    <Fading />
                </AnimatePresence>
            </LayoutGroup>
        )
        const view = await mount(Page, { is: true })
        await view.rerender({ is: false })
        await act(() => group.frames(25, 16))
        expect(names(view)).toBe('s')
        await act(() => group.frames(40, 16))
        expect(names(view)).toBe('')
        await view.unmount()
    })

    it('is the default one where there is no group, and is let go of', async () => {
        const subscribe = vi.spyOn(defaultClock, 'subscribe')
        const unsubscribe = vi.spyOn(defaultClock, 'unsubscribe')
        function Both() {
            const row = usePresence(fadeOut, { maxExit: 5 })
            usePresenceControl({ maxExit: 5 })
            return <i ref={row.ref} />
        }
        const Page = (props: { is: boolean }) => (
            <AnimatePresence when={props.is}>
                <Both />
            </AnimatePresence>
        )
        const view = await mount(Page, { is: true })
        await view.rerender({ is: false })
        const watchdogs = subscribe.mock.calls
            .map(([animatable]) => animatable)
            .filter((animatable) => animatable instanceof ExitWatchdog)
        expect(watchdogs).toHaveLength(2)
        await view.unmount()
        for (const watchdog of watchdogs)
            expect(unsubscribe).toHaveBeenCalledWith(watchdog)
    })
})

describe('usePresenceControl', () => {
    /** A child with an exit of its own, on the clock of its group. */
    function custom(first: number | undefined) {
        const mc = createManualClock()
        const [maxExit, setMaxExit] = createSignal(first)
        let control!: PresenceControl
        const Own = () => {
            control = usePresenceControl(() => ({ maxExit: maxExit() }))
            return <i data-id="x" data-is={String(control.isPresent)} />
        }
        const Page = (props: { is: boolean }) => (
            <LayoutGroup clock={mc.clock}>
                <AnimatePresence when={props.is}>
                    <Own />
                </AnimatePresence>
            </LayoutGroup>
        )
        return { mc, Page, setMaxExit, control: () => control }
    }

    it('ends by itself after `maxExit` of the group', async () => {
        const { mc, Page } = custom(0.04)
        const view = await mount(Page, { is: true })
        expect(find(view, 'x')!.dataset.is).toBe('true')
        await view.rerender({ is: false })
        expect(find(view, 'x')!.dataset.is).toBe('false')
        await act(() => mc.frames(2, 16))
        expect(names(view)).toBe('x')
        await act(() => mc.frames(2, 16))
        expect(names(view)).toBe('')
        await view.unmount()
    })

    it('after ten seconds where nothing is said', async () => {
        const { mc, Page } = custom(undefined)
        const view = await mount(Page, { is: true })
        await view.rerender({ is: false })
        await act(() => mc.frames(99, 100))
        expect(names(view)).toBe('x')
        await act(() => mc.frames(3, 100))
        expect(names(view)).toBe('')
        await view.unmount()
    })

    it('another `maxExit` on the way counts from where it is said', async () => {
        const { mc, Page, setMaxExit } = custom(10)
        const view = await mount(Page, { is: true })
        await view.rerender({ is: false })
        await act(() => mc.frames(10, 100))
        await act(() => setMaxExit(1.5))
        await act(() => mc.frames(14, 100))
        expect(names(view)).toBe('x')
        await act(() => mc.frames(3, 100))
        expect(names(view)).toBe('')
        await view.unmount()
    })

    it('an old `safeToRemove` ends no newer exit, and later nothing at all', async () => {
        const { Page, control } = custom(Infinity)
        const view = await mount(Page, { is: true })
        await view.rerender({ is: false })
        const first = control().safeToRemove
        await view.rerender({ is: true })
        await view.rerender({ is: false })
        const second = control().safeToRemove
        await act(first)
        expect(names(view)).toBe('x')
        await act(second)
        expect(names(view)).toBe('')
        await act(() => {
            first()
            second()
        })
        expect(names(view)).toBe('')
        await view.unmount()
    })

    it('`safeToRemove` before anything leaves does nothing', async () => {
        const { Page, control } = custom(Infinity)
        const view = await mount(Page, { is: true })
        await act(control().safeToRemove)
        expect(names(view)).toBe('x')
        await view.rerender({ is: false })
        expect(names(view)).toBe('x')
        await view.unmount()
    })
})

describe('what a child is told', () => {
    it('`custom` reaches all of them, the one that leaves too', async () => {
        const mc = createManualClock()
        const runs: string[] = []
        function Slide(props: { id: string }) {
            const slide = usePresence(fadeOut, { clock: mc.clock })
            return (
                <i
                    ref={slide.ref}
                    data-id={props.id}
                    data-way={(() => {
                        runs.push(props.id)
                        return `${slide.custom} ${slide.isPresent}`
                    })()}
                />
            )
        }
        const Page = (props: { ids: string[]; way: unknown }) => (
            <AnimatePresence each={props.ids} custom={props.way}>
                {(id) => <Slide id={id} />}
            </AnimatePresence>
        )
        const way = (id: string) => find(view, id)!.dataset.way
        const view = await mount(Page, {
            ids: ['a', 'b'],
            way: 1 as unknown,
        })
        expect([way('a'), way('b')]).toEqual(['1 true', '1 true'])
        await view.rerender({ ids: ['a'], way: 2 })
        expect([way('a'), way('b')]).toEqual(['2 true', '2 false'])
        // a change that says nothing new to a child leaves it alone
        runs.length = 0
        await view.rerender({ ids: ['a', 'c'], way: 2 })
        expect(runs).toEqual(['c'])
        // a function is data as any other
        const fn = () => 0
        await view.rerender({ ids: ['a', 'c'], way: fn })
        expect(way('a')).toBe(`${String(fn)} true`)
        await view.unmount()
    })

    it('a row keeps its item as it leaves, and reads the state there is', async () => {
        const mc = createManualClock()
        const [theme, setTheme] = createSignal('light')
        function Row(props: { text: string }) {
            const row = usePresence(fadeOut, { clock: mc.clock })
            return (
                <i ref={row.ref} data-id="x">
                    {`${props.text} ${theme()}`}
                </i>
            )
        }
        const [state, setState] = createStore({
            items: [
                { id: 1, text: 'one' },
                { id: 2, text: 'two' },
            ],
        })
        const Page = () => (
            <AnimatePresence each={state.items} keyed={(item) => item.id}>
                {(item) => <Row text={item().text} />}
            </AnimatePresence>
        )
        const view = await mount(Page)
        const texts = () =>
            [...view.container.querySelectorAll('i')].map(
                (el) => el.textContent
            )
        await act(() =>
            setState((draft) => {
                draft.items[0]!.text = 'ONE'
            })
        )
        expect(texts()).toEqual(['ONE light', 'two light'])
        await act(() =>
            setState((draft) => {
                draft.items.pop()
            })
        )
        await act(() => setTheme('dark'))
        expect(texts()).toEqual(['ONE dark', 'two dark'])
        await act(() => mc.frames(20))
        expect(texts()).toEqual(['ONE dark'])
        await view.unmount()
    })

    it('the keys of its style that change are noted as its own', async () => {
        const noted: string[][] = []
        function Row(props: { id: string }) {
            const row = usePresence(fadeOut, {
                clock: createManualClock().clock,
            })
            let element!: HTMLElement
            // runs after the one that notes them
            createEffect(
                () => row.style,
                () => {
                    noted.push([...(ownedWritesOf(element)?.keys() ?? [])])
                }
            )
            return (
                <i
                    ref={[
                        row.ref,
                        (own) => {
                            element = own
                        },
                    ]}
                    style={row.style}
                    data-id={props.id}
                />
            )
        }
        const Page = (props: { is: boolean }) => (
            <AnimatePresence when={props.is} mode="popLayout">
                <Row id="a" />
            </AnimatePresence>
        )
        const view = await mount(Page, { is: true })
        expect(noted).toEqual([[]])
        await view.rerender({ is: false })
        expect(noted[1]).toEqual(
            expect.arrayContaining(['position', 'left', 'top', 'width'])
        )
        await view.rerender({ is: true })
        expect(noted[2]).toEqual(noted[1])
        await view.unmount()
    })
})

describe('what changes inside a child', () => {
    it('an exit whose only element is taken away is over', async () => {
        const mc = createManualClock()
        const [other, setOther] = createSignal(false)
        const ends: unknown[] = []
        function Swap() {
            const own = usePresence(fadeOut, { clock: mc.clock })
            return (
                <Show when={other()} fallback={<i ref={own.ref} data-id="a" />}>
                    <b ref={own.ref} data-id="b" />
                </Show>
            )
        }
        const Page = (props: { is: boolean }) => (
            <AnimatePresence
                when={props.is}
                onExitComplete={(item) => ends.push(item)}
            >
                <Swap />
            </AnimatePresence>
        )
        const view = await mount(Page, { is: true })
        // one that is in may be another at any time, and leaves as that one
        await act(() => setOther(true))
        await act(() => setOther(false))
        await view.rerender({ is: false })
        await act(() => mc.frames(5))
        expect(names(view)).toBe('a')
        expect(Number(find(view, 'a')!.style.opacity)).toBeLessThan(1)
        await act(() => setOther(true))
        expect(names(view)).toBe('')
        expect(ends).toEqual([true])
        expect(mc.clock.size).toBe(0)
        await view.unmount()
    })

    it('one whose element goes before it has left does not stay for it', async () => {
        const mc = createManualClock()
        const [is, set] = createSignal(true)
        function Child() {
            const own = usePresence(fadeOut, { clock: mc.clock })
            const other = usePresence(fadeOut, { clock: mc.clock })
            return (
                <p data-id="p" ref={other.ref}>
                    <Show when={is()}>
                        <i ref={own.ref} data-id="i" />
                    </Show>
                </p>
            )
        }
        const Page = (props: { is: boolean }) => (
            <AnimatePresence when={props.is}>
                <Child />
            </AnimatePresence>
        )
        const view = await mount(Page, { is: true })
        await view.rerender({ is: false })
        await act(() => mc.frames(3))
        await act(() => set(false))
        expect(names(view)).toBe('p')
        await act(() => mc.frames(20))
        expect(names(view)).toBe('')
        await view.unmount()
    })

    it('a presence inside it goes with it', async () => {
        const mc = createManualClock()
        function Inner() {
            const own = usePresence(fadeOut, { clock: mc.clock })
            return <i ref={own.ref} data-id="i" />
        }
        function Outer(props: { inner: boolean }) {
            const own = usePresence(fadeOut, { clock: mc.clock })
            return (
                <p ref={own.ref} data-id="o">
                    <AnimatePresence when={props.inner}>
                        <Inner />
                    </AnimatePresence>
                </p>
            )
        }
        const Page = (props: { is: boolean; inner: boolean }) => (
            <AnimatePresence when={props.is}>
                <Outer inner={props.inner} />
            </AnimatePresence>
        )
        const view = await mount(Page, { is: true, inner: true })
        // the inner one alone
        await view.rerender({ is: true, inner: false })
        expect(names(view)).toBe('oi')
        await act(() => mc.frames(20))
        expect(names(view)).toBe('o')
        await view.rerender({ is: true, inner: true })
        await act(() => mc.frames(100))
        // the outer one with the inner in it, which stays where it is
        const inner = find(view, 'i')!
        await view.rerender({ is: false, inner: true })
        await act(() => mc.frames(5))
        expect(inner.style.opacity).toBe('1')
        expect(find(view, 'o')!.style.opacity).not.toBe('')
        await act(() => mc.frames(20))
        expect(names(view)).toBe('')
        expect(mc.clock.size).toBe(0)
        await view.unmount()
    })

    it('a portal inside it is there until it has left', async () => {
        const mc = createManualClock()
        const host = document.createElement('div')
        document.body.append(host)
        function Dialog() {
            const own = usePresence(fadeOut, { clock: mc.clock })
            return (
                <Portal mount={host}>
                    <p ref={own.ref} style={own.style} />
                </Portal>
            )
        }
        const Page = (props: { is: boolean }) => (
            <AnimatePresence when={props.is}>
                <Dialog />
            </AnimatePresence>
        )
        const view = await mount(Page, { is: false })
        await view.rerender({ is: true })
        const dialog = host.querySelector('p')!
        expect(dialog.style.opacity).toBe('0')
        await act(() => mc.frames(60))
        await view.rerender({ is: false })
        await act(() => mc.frames(5))
        expect(host.querySelector('p')).toBe(dialog)
        await act(() => mc.frames(20))
        expect(host.querySelector('p')).toBeNull()
        await view.unmount()
    })

    it('one that waits for data comes in when it is there', async () => {
        const mc = createManualClock()
        let come!: (text: string) => void
        const data = new Promise<string>((done) => {
            come = done
        })
        function Late() {
            const own = usePresence(
                { enter: { opacity: 1 }, exit: { opacity: 0 } },
                { clock: mc.clock, transition: line(1) }
            )
            const [text] = createSignal(() => data)
            return (
                <i ref={own.ref} style={own.style} data-id="x">
                    {text()}
                </i>
            )
        }
        const Page = (props: { is: boolean }) => (
            <Loading fallback={<b data-id="…" />}>
                <AnimatePresence when={props.is} initial={true}>
                    <Late />
                </AnimatePresence>
            </Loading>
        )
        const view = await mount(Page, { is: true })
        expect(names(view)).toBe('…')
        await act(() => mc.frames(30, 100))
        await act(() => come('here'))
        expect(names(view)).toBe('x')
        const element = find(view, 'x')!
        expect(element.textContent).toBe('here')
        expect(element.style.opacity).toBe('0')
        await act(() => mc.frames(5, 100))
        expect(element.style.opacity).toBe('0.5')
        await view.unmount()
    })
})

it('what `each` and `when` may say of nothing is nothing', async () => {
    const Page = (props: { of: undefined | null | false }) => (
        <>
            <AnimatePresence each={props.of as never}>
                {() => <i data-id="each" />}
            </AnimatePresence>
            <AnimatePresence when={props.of}>
                <i data-id="when" />
            </AnimatePresence>
        </>
    )
    const view = await mount(Page, { of: undefined } as {
        of: undefined | null | false
    })
    for (const of of [null, false, undefined] as const) {
        await view.rerender({ of })
        expect(names(view)).toBe('')
    }
    await view.unmount()
})

it('rows of a `<For>` around it each have their own', async () => {
    const { Page, turn } = rows()
    const Lists = (props: { lists: string[][] }) => (
        <For each={props.lists} keyed={false}>
            {(ids) => (
                <ul>
                    <Page ids={ids()} />
                </ul>
            )}
        </For>
    )
    const view = await mount(Lists, { lists: [['a', 'b'], ['a']] })
    await view.rerender({ lists: [['a'], []] })
    expect(names(view)).toBe('aba')
    await turn(20)
    expect(names(view)).toBe('a')
    await view.unmount()
    expect(heard()).toEqual([])
})
