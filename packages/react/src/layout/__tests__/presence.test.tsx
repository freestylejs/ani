// @vitest-environment jsdom

import { ani, type Clock, defaultClock } from '@freestylejs/ani-core'
import { ExitWatchdog } from '@freestylejs/ani-layout/adapter'
import {
    type CSSProperties,
    StrictMode,
    Suspense,
    startTransition,
    useState,
} from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import { act, mount } from '../../__tests__/helpers'
import {
    AnimatePresence,
    LayoutGroup,
    usePresence,
    usePresenceControl,
} from '..'

afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

const fadeOut = {
    enter: { opacity: 1 },
    exit: ani.to({ opacity: 0 }, ani.curve({ duration: 0.2, ease: 'linear' })),
}

function rect(left: number, top: number, width: number, height: number) {
    return () =>
        ({
            left,
            top,
            x: left,
            y: top,
            right: left + width,
            bottom: top + height,
            width,
            height,
            toJSON: () => ({}),
        }) as DOMRect
}

/** A popLayout child inside `block`, exited after its geometry is stubbed. */
async function popInside(
    blockStyle: CSSProperties,
    stub: (row: HTMLElement, block: HTMLElement) => void,
    rowStyle: CSSProperties = { height: 20 }
): Promise<Record<'left' | 'top' | 'width' | 'height', string>> {
    const clock = createManualClock()
    function Row() {
        const presence = usePresence(fadeOut, { clock: clock.clock })
        return (
            <div
                ref={presence.ref}
                data-id="row"
                style={{ ...rowStyle, ...presence.style }}
            />
        )
    }
    function App({ show }: { show: boolean }) {
        return (
            <div data-block="true" style={blockStyle}>
                <div>
                    <AnimatePresence initial={false} mode="popLayout">
                        {show && <Row key="row" />}
                    </AnimatePresence>
                </div>
            </div>
        )
    }
    const view = await mount(<App show={true} />)
    stub(
        view.container.querySelector('[data-id="row"]') as HTMLElement,
        view.container.querySelector('[data-block]') as HTMLElement
    )
    await view.rerender(<App show={false} />)
    const exiting = view.container.querySelector(
        '[data-id="row"]'
    ) as HTMLElement
    const { left, top, width, height } = exiting.style
    await act(async () => {
        clock.frames(20)
    })
    await view.unmount()
    return { left, top, width, height }
}

describe('react presence', () => {
    it('keeps an exiting child mounted until its exit completes', async () => {
        const clock = createManualClock()
        const exits: string[] = []
        const motion = {
            initial: { opacity: 0 },
            enter: { opacity: 1 },
            exit: ani.to(
                { opacity: 0 },
                ani.curve({ duration: 0.2, ease: 'linear' })
            ),
        }
        function Row({ id }: { id: string }) {
            const presence = usePresence(motion, { clock: clock.clock })
            return <li ref={presence.ref} data-id={id} />
        }
        function List({ ids }: { ids: string[] }) {
            return (
                <AnimatePresence
                    initial={false}
                    onExitComplete={(key) => exits.push(key)}
                >
                    {ids.map((id) => (
                        <Row key={id} id={id} />
                    ))}
                </AnimatePresence>
            )
        }

        const view = await mount(<List ids={['a', 'b']} />)
        try {
            expect(view.container.querySelectorAll('li')).toHaveLength(2)
            await view.rerender(<List ids={['a']} />)
            expect(view.container.querySelector('[data-id="b"]')).not.toBeNull()
            await act(async () => {
                clock.frames(20)
            })
            expect(view.container.querySelector('[data-id="b"]')).toBeNull()
            expect(exits).toHaveLength(1)
        } finally {
            await view.unmount()
        }
    })

    it('an exit turned back leaves no style behind, however often', async () => {
        const clock = createManualClock()
        const motion = {
            enter: { opacity: 1, translateY: 0 },
            exit: { opacity: 0, translateY: 10 },
        }
        function Toast() {
            const toast = usePresence(motion, {
                clock: clock.clock,
                transition: ani.curve({ duration: 1, ease: 'linear' }),
            })
            return <p ref={toast.ref} style={toast.style} />
        }
        const page = (shown: boolean) => (
            <AnimatePresence>{shown && <Toast key="toast" />}</AnimatePresence>
        )
        const view = await mount(page(false))
        const turn = (frames: number) =>
            act(async () => {
                clock.frames(frames, 100)
            })
        try {
            await view.rerender(page(true))
            const toast = view.container.querySelector('p')!
            expect(toast.style.opacity).toBe('0')
            await turn(11)
            expect(toast.style.cssText).toBe('')
            for (let times = 0; times < 2; times++) {
                await view.rerender(page(false))
                await turn(4)
                expect(toast.style.opacity).toBe('0.6')
                await view.rerender(page(true))
                // it goes on from where it is
                expect(toast.style.opacity).toBe('0.6')
                await turn(11)
                expect(toast.style.cssText).toBe('')
            }
            await view.rerender(page(false))
            await turn(11)
            expect(view.container.querySelector('p')).toBeNull()
        } finally {
            await view.unmount()
        }
    })

    it('popLayout lifts a child, and not what leaves inside it', async () => {
        const clock = createManualClock()
        function Inside() {
            const inside = usePresence(fadeOut, { clock: clock.clock })
            return (
                <b ref={inside.ref} style={inside.style} data-id="component" />
            )
        }
        function Row({ innerFirst }: { innerFirst: boolean }) {
            const first = usePresence(fadeOut, { clock: clock.clock })
            const second = usePresence(fadeOut, { clock: clock.clock })
            const [row, inside] = innerFirst ? [second, first] : [first, second]
            return (
                <li ref={row.ref} style={row.style} data-id="row">
                    <i
                        ref={inside.ref}
                        style={inside.style}
                        data-id="element"
                    />
                    <Inside />
                </li>
            )
        }
        for (const innerFirst of [false, true]) {
            const page = (shown: boolean) => (
                <AnimatePresence initial={false} mode="popLayout">
                    {shown && <Row key="row" innerFirst={innerFirst} />}
                </AnimatePresence>
            )
            const view = await mount(page(true))
            await view.rerender(page(false))
            const position = (id: string) =>
                view.container.querySelector<HTMLElement>(`[data-id="${id}"]`)!
                    .style.position
            expect(['row', 'element', 'component'].map(position)).toEqual([
                'absolute',
                '',
                '',
            ])
            await act(async () => {
                clock.frames(20)
            })
            expect(view.container.querySelector('li')).toBeNull()
            await view.unmount()
        }
    })

    it('keeps the same node when a key re-enters during exit', async () => {
        const clock = createManualClock()
        const motion = {
            initial: { opacity: 0 },
            enter: { opacity: 1 },
            exit: ani.to(
                { opacity: 0 },
                ani.curve({ duration: 0.2, ease: 'linear' })
            ),
        }
        function Row({ id }: { id: string }) {
            const presence = usePresence(motion, { clock: clock.clock })
            return <li ref={presence.ref} data-id={id} style={presence.style} />
        }
        function List({ ids }: { ids: string[] }) {
            return (
                <AnimatePresence initial={false} mode="popLayout">
                    {ids.map((id) => (
                        <Row key={id} id={id} />
                    ))}
                </AnimatePresence>
            )
        }
        const view = await mount(<List ids={['a', 'b']} />)
        try {
            const before = view.container.querySelector(
                '[data-id="b"]'
            ) as HTMLElement
            await view.rerender(<List ids={['a']} />)
            expect(
                (view.container.querySelector('[data-id="b"]') as HTMLElement)
                    .style.position
            ).toBe('absolute')
            await view.rerender(<List ids={['a', 'b']} />)
            expect(view.container.querySelector('[data-id="b"]')).toBe(before)
            expect(before.style.position).not.toBe('absolute')
            await act(async () => {
                clock.frames(20)
            })
            expect(view.container.querySelector('[data-id="b"]')).toBe(before)
        } finally {
            await view.unmount()
        }
    })

    it('waits for every registrant before releasing a key', async () => {
        const clock = createManualClock()
        const short = {
            enter: { opacity: 1 },
            exit: ani.to(
                { opacity: 0 },
                ani.curve({ duration: 0.1, ease: 'linear' })
            ),
        }
        const long = {
            enter: { opacity: 1 },
            exit: ani.to(
                { opacity: 0 },
                ani.curve({ duration: 0.3, ease: 'linear' })
            ),
        }
        function Pair() {
            const first = usePresence(short, { clock: clock.clock })
            const second = usePresence(long, { clock: clock.clock })
            return (
                <>
                    <div ref={first.ref} data-part="short" />
                    <div ref={second.ref} data-part="long" />
                </>
            )
        }
        function App({ show }: { show: boolean }) {
            return (
                <AnimatePresence initial={false}>
                    {show && <Pair key="pair" />}
                </AnimatePresence>
            )
        }
        const view = await mount(<App show={true} />)
        try {
            await view.rerender(<App show={false} />)
            await act(async () => {
                clock.frames(10)
            })
            expect(
                view.container.querySelector('[data-part="short"]')
            ).not.toBeNull()
            await act(async () => {
                clock.frames(20)
            })
            expect(
                view.container.querySelector('[data-part="long"]')
            ).toBeNull()
        } finally {
            await view.unmount()
        }
    })

    it('releases a custom exit through the control watchdog on the group clock', async () => {
        const clock = createManualClock()
        function Content() {
            const control = usePresenceControl({ maxExit: 0.04 })
            return <div data-custom={true}>{String(control.isPresent)}</div>
        }
        function App({ show }: { show: boolean }) {
            return (
                <LayoutGroup clock={clock.clock}>
                    <AnimatePresence initial={false}>
                        {show && <Content key="custom" />}
                    </AnimatePresence>
                </LayoutGroup>
            )
        }
        const view = await mount(<App show={true} />)
        try {
            await view.rerender(<App show={false} />)
            await act(async () => {
                clock.frames(2, 16)
            })
            expect(view.container.querySelector('[data-custom]')).not.toBeNull()
            await act(async () => {
                clock.frames(2, 16)
            })
            expect(view.container.querySelector('[data-custom]')).toBeNull()
        } finally {
            await view.unmount()
        }
    })

    it('no frames, no expiry: wall time alone never releases a control registrant', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        const clock = createManualClock()
        function Content() {
            usePresenceControl({ maxExit: 0.01 })
            return <div data-custom="true" />
        }
        function App({ show }: { show: boolean }) {
            return (
                <LayoutGroup clock={clock.clock}>
                    <AnimatePresence initial={false}>
                        {show && <Content key="custom" />}
                    </AnimatePresence>
                </LayoutGroup>
            )
        }
        const view = await mount(<App show={true} />)
        try {
            await view.rerender(<App show={false} />)
            await act(async () => {
                vi.advanceTimersByTime(60_000)
            })
            expect(view.container.querySelector('[data-custom]')).not.toBeNull()
        } finally {
            await view.unmount()
        }
    })

    it('keeps a newer control watchdog when an old completion runs', async () => {
        const clock = createManualClock()
        let oldSafe: (() => void) | null = null
        function Content() {
            const control = usePresenceControl({ maxExit: 0.04 })
            if (!oldSafe) oldSafe = control.safeToRemove
            return <div data-custom="true" />
        }
        function App({ show }: { show: boolean }) {
            return (
                <LayoutGroup clock={clock.clock}>
                    <AnimatePresence initial={false}>
                        {show && <Content key="custom" />}
                    </AnimatePresence>
                </LayoutGroup>
            )
        }
        const view = await mount(<App show={true} />)
        try {
            await view.rerender(<App show={false} />)
            await view.rerender(<App show={true} />)
            await view.rerender(<App show={false} />)
            oldSafe!()
            expect(view.container.querySelector('[data-custom]')).not.toBeNull()
            await act(async () => {
                clock.frames(4, 16)
            })
            expect(view.container.querySelector('[data-custom]')).toBeNull()
        } finally {
            await view.unmount()
        }
    })

    it('one clock: usePresence runs its exit and watchdog on the group clock, an explicit clock wins', async () => {
        const group = createManualClock()
        const own = createManualClock()
        function Fading({ explicit }: { explicit: boolean }) {
            const presence = usePresence(
                fadeOut,
                explicit ? { clock: own.clock } : undefined
            )
            return (
                <div
                    ref={presence.ref}
                    data-part={explicit ? 'own' : 'group'}
                />
            )
        }
        function App({ show }: { show: boolean }) {
            return (
                <LayoutGroup clock={group.clock}>
                    <AnimatePresence initial={false}>
                        {show && <Fading key="group" explicit={false} />}
                        {show && <Fading key="own" explicit={true} />}
                    </AnimatePresence>
                </LayoutGroup>
            )
        }
        const view = await mount(<App show={true} />)
        const part = (name: string) =>
            view.container.querySelector(`[data-part="${name}"]`)
        try {
            await view.rerender(<App show={false} />)
            await act(async () => {
                group.frames(30, 16)
            })
            expect(part('group')).toBeNull()
            expect(part('own')).not.toBeNull()
            await act(async () => {
                own.frames(30, 16)
            })
            expect(part('own')).toBeNull()
        } finally {
            await view.unmount()
        }
    })

    it.each([
        ['element', 'with'],
        ['control', 'with'],
        ['element', 'after'],
        ['control', 'after'],
    ] as const)('uses the starting clock for a %s exit when the group clock changes %s the exit commit', async (kind, change) => {
        const exitClock = createManualClock({ timeScale: 0.25 })
        const otherClock = createManualClock()
        function Element() {
            const presence = usePresence(fadeOut, { maxExit: 0.04 })
            return <div ref={presence.ref} data-exit="" />
        }
        function Control() {
            usePresenceControl({ maxExit: 0.04 })
            return <div data-exit="" />
        }
        function App({ show, clock }: { show: boolean; clock: Clock }) {
            return (
                <LayoutGroup clock={clock}>
                    <AnimatePresence initial={false}>
                        {show &&
                            (kind === 'element' ? <Element /> : <Control />)}
                    </AnimatePresence>
                </LayoutGroup>
            )
        }
        const initialClock = change === 'with' ? otherClock : exitClock
        const view = await mount(<App show={true} clock={initialClock.clock} />)
        const exiting = () =>
            view.container.querySelector<HTMLElement>('[data-exit]')
        try {
            await view.rerender(<App show={false} clock={exitClock.clock} />)
            await act(async () => exitClock.frames(5, 16))
            expect(exiting()).not.toBeNull()
            if (kind === 'element') {
                expect(Number(exiting()?.style.opacity)).toBeCloseTo(0.9)
            }

            if (change === 'after') {
                await view.rerender(
                    <App show={false} clock={otherClock.clock} />
                )
                await view.rerender(
                    <App show={false} clock={otherClock.clock} />
                )
            }
            await act(async () => otherClock.frames(20, 16))
            expect(exiting()).not.toBeNull()

            exitClock.clock.pause()
            await act(async () => exitClock.frames(50, 16))
            expect(exiting()).not.toBeNull()
            exitClock.clock.resume()

            await act(async () => exitClock.frames(6, 16))
            expect(exiting()).toBeNull()
        } finally {
            await view.unmount()
        }
    })

    it('reverses from the drawn value on the new group clock', async () => {
        const oldClock = createManualClock()
        const newClock = createManualClock()
        const motion = {
            ...fadeOut,
            initial: { opacity: 0 },
            enter: ani.to(
                { opacity: 1 },
                ani.curve({ duration: 0.2, ease: 'linear' })
            ),
        }
        function Element() {
            const presence = usePresence(motion)
            return (
                <div
                    ref={presence.ref}
                    style={{
                        opacity: 1,
                        ...presence.style,
                    }}
                    data-fade=""
                />
            )
        }
        function App({ show, clock }: { show: boolean; clock: Clock }) {
            return (
                <LayoutGroup clock={clock}>
                    <AnimatePresence initial={false}>
                        {show && <Element key="same" />}
                    </AnimatePresence>
                </LayoutGroup>
            )
        }
        const view = await mount(<App show={true} clock={oldClock.clock} />)
        const node = () =>
            view.container.querySelector<HTMLElement>('[data-fade]')
        try {
            await view.rerender(<App show={false} clock={oldClock.clock} />)
            await act(async () => oldClock.frames(5, 16))
            const element = node()
            const opacity = Number(element?.style.opacity)
            expect(opacity).toBeCloseTo(0.6)
            await view.rerender(<App show={true} clock={newClock.clock} />)
            expect(node()).toBe(element)
            expect(Number(element?.style.opacity)).toBe(opacity)
            await act(async () => oldClock.frames(20, 16))
            expect(Number(element?.style.opacity)).toBe(opacity)
            await act(async () => newClock.frames(5, 16))
            expect(Number(element?.style.opacity)).toBeCloseTo(0.76)
            await act(async () => newClock.frames(20, 16))
            expect(Number(element?.style.opacity)).toBe(1)
        } finally {
            await view.unmount()
        }
    })

    it('follows the group clock timeScale: a slowed exit is not cut by maxExit', async () => {
        // 0.2 s of exit at 0.25 takes 50 frames of 16 ms; an unscaled sum
        // would reach maxExit 0.3 at frame 19 and release it mid-fade
        const group = createManualClock({ timeScale: 0.25 })
        function Fading() {
            const presence = usePresence(fadeOut, { maxExit: 0.3 })
            return <div ref={presence.ref} data-part="slow" />
        }
        function App({ show }: { show: boolean }) {
            return (
                <LayoutGroup clock={group.clock}>
                    <AnimatePresence initial={false}>
                        {show && <Fading key="slow" />}
                    </AnimatePresence>
                </LayoutGroup>
            )
        }
        const view = await mount(<App show={true} />)
        const part = () => view.container.querySelector('[data-part="slow"]')
        try {
            await view.rerender(<App show={false} />)
            await act(async () => {
                group.frames(25, 16)
            })
            expect(part()).not.toBeNull()
            await act(async () => {
                group.frames(40, 16)
            })
            expect(part()).toBeNull()
        } finally {
            await view.unmount()
        }
    })

    it('without a LayoutGroup, usePresence and usePresenceControl arm on defaultClock; unmount disarms', async () => {
        const subscribe = vi.spyOn(defaultClock, 'subscribe')
        const unsubscribe = vi.spyOn(defaultClock, 'unsubscribe')
        function Both() {
            const presence = usePresence(fadeOut, { maxExit: 5 })
            usePresenceControl({ maxExit: 5 })
            return <div ref={presence.ref} data-part="both" />
        }
        function App({ show }: { show: boolean }) {
            return (
                <AnimatePresence initial={false}>
                    {show && <Both key="both" />}
                </AnimatePresence>
            )
        }
        const view = await mount(<App show={true} />)
        await view.rerender(<App show={false} />)
        const watchdogs = subscribe.mock.calls
            .map(([animatable]) => animatable)
            .filter((animatable) => animatable instanceof ExitWatchdog)
        expect(watchdogs).toHaveLength(2)
        await view.unmount()
        for (const watchdog of watchdogs) {
            expect(unsubscribe).toHaveBeenCalledWith(watchdog)
        }
    })

    it('usePresenceControl maxExit negative throws ANI_INVALID_OPTIONS', async () => {
        let error: unknown
        function Content() {
            try {
                usePresenceControl({ maxExit: -1 })
            } catch (caught) {
                error = caught
            }
            return null
        }
        const view = await mount(
            <AnimatePresence initial={false}>
                <Content key="c" />
            </AnimatePresence>
        )
        await view.unmount()
        expect(error).toBeInstanceOf(RangeError)
        expect((error as { code?: string }).code).toBe('ANI_INVALID_OPTIONS')
    })

    it('a stale safeToRemove() is a no-op: a completion from an earlier exit does not release the current one; after unmount it does nothing (README usePresenceControl)', async () => {
        const safes: (() => void)[] = []
        function Content() {
            const control = usePresenceControl({ maxExit: Infinity })
            safes.push(control.safeToRemove)
            return <div data-custom="true" />
        }
        function App({ show }: { show: boolean }) {
            return (
                <AnimatePresence initial={false}>
                    {show && <Content key="custom" />}
                </AnimatePresence>
            )
        }
        const view = await mount(<App show={true} />)
        try {
            await view.rerender(<App show={false} />)
            const firstExit = safes.at(-1)!
            await view.rerender(<App show={true} />)
            await view.rerender(<App show={false} />)
            const secondExit = safes.at(-1)!
            // the completion of the first exit is stale now: the child stays
            await act(async () => {
                firstExit()
            })
            expect(view.container.querySelector('[data-custom]')).not.toBeNull()
            // the current one releases it
            await act(async () => {
                secondExit()
            })
            expect(view.container.querySelector('[data-custom]')).toBeNull()
            // and once it is unmounted, every earlier completion is harmless
            await act(async () => {
                firstExit()
                secondExit()
            })
            expect(view.container.querySelector('[data-custom]')).toBeNull()
        } finally {
            await view.unmount()
        }
    })

    it('returns where it comes in from as SSR/first-enter style and clears it at rest', async () => {
        const motion = {
            enter: { opacity: 1, translateY: 0 },
            exit: { opacity: 0, translateY: 8 },
        }
        const transition = ani.curve({ duration: 0.1, ease: 'linear' })
        let captured: CSSProperties | undefined
        function Row() {
            const presence = usePresence(motion, { transition })
            captured = presence.style
            return <div ref={presence.ref} style={presence.style} />
        }
        const markup = renderToString(
            <AnimatePresence initial={true}>
                <Row key="row" />
            </AnimatePresence>
        )
        expect(markup).toContain('opacity:0')
        const markupStyle = captured

        const view = await mount(
            <AnimatePresence initial={true}>
                <Row key="row" />
            </AnimatePresence>
        )
        try {
            // a prop while the enter runs: React must not clear its values
            expect(captured).toEqual(markupStyle)
            await vi.waitFor(() => expect(captured).toBeUndefined())
        } finally {
            await view.unmount()
        }
    })

    it('routes motion.initial through options.render for the SSR/first-enter style', () => {
        const motion = {
            initial: { opacity: 0, blur: 8 },
            enter: { opacity: 1, blur: 0 },
            exit: ani.to(
                { opacity: 0, blur: 8 },
                ani.curve({ duration: 0.1, ease: 'linear' })
            ),
        }
        const render = ({
            opacity,
            blur,
        }: {
            opacity: number
            blur: number
        }) => ({
            opacity,
            filter: `blur(${blur}px)`,
        })
        let captured: CSSProperties | undefined
        function Row() {
            const presence = usePresence(motion, { render })
            captured = presence.style
            return <div ref={presence.ref} style={presence.style} />
        }
        const markup = renderToString(
            <AnimatePresence initial={true}>
                <Row key="row" />
            </AnimatePresence>
        )
        // the first painted frame must be the same declarations the enter
        // writes, not a literal (invalid) `blur` property
        expect(markup).toContain('filter:blur(8px)')
        expect(captured).not.toHaveProperty('blur')
    })

    it('pops an exiting child out of flow until its exit completes', async () => {
        const clock = createManualClock()
        const motion = {
            enter: { opacity: 1 },
            exit: ani.to(
                { opacity: 0 },
                ani.curve({ duration: 0.2, ease: 'linear' })
            ),
        }
        function Row({ id, left }: { id: string; left: number }) {
            const presence = usePresence(motion, { clock: clock.clock })
            return (
                <div
                    ref={presence.ref}
                    data-id={id}
                    style={{
                        position: 'relative',
                        left,
                        height: 20,
                        ...presence.style,
                    }}
                />
            )
        }
        function List({ ids }: { ids: string[] }) {
            return (
                <AnimatePresence initial={false} mode="popLayout">
                    {ids.map((id, index) => (
                        <Row key={id} id={id} left={index * 40} />
                    ))}
                </AnimatePresence>
            )
        }
        const view = await mount(<List ids={['a', 'b']} />)
        try {
            await view.rerender(<List ids={['b']} />)
            const exiting = view.container.querySelector(
                '[data-id="a"]'
            ) as HTMLElement
            expect(exiting).not.toBeNull()
            expect(exiting.style.position).toBe('absolute')
            expect(exiting.style.pointerEvents).toBe('none')
            await act(async () => {
                clock.frames(20)
            })
            expect(view.container.querySelector('[data-id="a"]')).toBeNull()
        } finally {
            await view.unmount()
        }
    })

    it('measures the popLayout box in the render that exits', async () => {
        const clock = createManualClock()
        const motion = {
            enter: { opacity: 1 },
            exit: ani.to(
                { opacity: 0 },
                ani.curve({ duration: 0.2, ease: 'linear' })
            ),
        }
        function Row({ width }: { width: number }) {
            const presence = usePresence(motion, { clock: clock.clock })
            return (
                <div
                    ref={presence.ref}
                    data-id="row"
                    style={{
                        position: 'relative',
                        width,
                        height: 20,
                        ...presence.style,
                    }}
                />
            )
        }
        function App({ show, width }: { show: boolean; width: number }) {
            return (
                <AnimatePresence initial={false} mode="popLayout">
                    {show && <Row key="row" width={width} />}
                </AnimatePresence>
            )
        }
        const view = await mount(<App show={true} width={20} />)
        try {
            const row = view.container.querySelector(
                '[data-id="row"]'
            ) as HTMLElement
            row.getBoundingClientRect = () =>
                ({
                    left: 80,
                    top: 10,
                    x: 80,
                    y: 10,
                    right: 120,
                    bottom: 30,
                    width: 40,
                    height: 20,
                    toJSON: () => ({}),
                }) as DOMRect
            await view.rerender(<App show={true} width={40} />)
            await view.rerender(<App show={false} width={40} />)
            const exiting = view.container.querySelector(
                '[data-id="row"]'
            ) as HTMLElement
            expect(exiting.style.left).toBe('80px')
            expect(exiting.style.top).toBe('10px')
            expect(exiting.style.width).toBe('40px')
            await act(async () => {
                clock.frames(20)
            })
        } finally {
            await view.unmount()
        }
    })

    it('does not render a never-committed child as a wait ghost', async () => {
        const clock = createManualClock()
        const motion = {
            enter: { opacity: 1 },
            exit: ani.to(
                { opacity: 0 },
                ani.curve({ duration: 0.2, ease: 'linear' })
            ),
        }
        function Row({ id }: { id: string }) {
            const presence = usePresence(motion, { clock: clock.clock })
            return (
                <div ref={presence.ref} data-id={id} style={presence.style} />
            )
        }
        function App({ ids }: { ids: string[] }) {
            return (
                <AnimatePresence initial={false} mode="wait">
                    {ids.map((id) => (
                        <Row key={id} id={id} />
                    ))}
                </AnimatePresence>
            )
        }
        const view = await mount(<App ids={['a']} />)
        try {
            await view.rerender(<App ids={['b']} />)
            await view.rerender(<App ids={['c']} />)
            await act(async () => undefined)
            expect(view.container.querySelector('[data-id="b"]')).toBeNull()
            await act(async () => {
                clock.frames(20)
            })
            expect(view.container.querySelector('[data-id="c"]')).not.toBeNull()
        } finally {
            await view.unmount()
        }
    })

    it('shares custom presence data with the child and supports SSR wrappers', () => {
        const motion = {
            enter: { opacity: 1 },
            exit: ani.to(
                { opacity: 0 },
                ani.curve({ duration: 0.1, ease: 'linear' })
            ),
        }
        function Row() {
            const presence = usePresence(motion)
            return (
                <div ref={presence.ref} data-custom={String(presence.custom)} />
            )
        }
        const markup = renderToString(
            <AnimatePresence custom="urgent">
                <Row key="row" />
            </AnimatePresence>
        )
        expect(markup).toContain('data-custom="urgent"')
    })

    it('renders no wrapper DOM and produces SSR markup without boundaries', () => {
        const markup = renderToString(
            <LayoutGroup>
                <ul>
                    <AnimatePresence>
                        <li key="a">A</li>
                    </AnimatePresence>
                </ul>
            </LayoutGroup>
        )
        expect(markup).toBe('<ul><li>A</li></ul>')
    })
    it('delays a new child in wait mode', async () => {
        const clock = createManualClock()
        const motion = {
            enter: { opacity: 1 },
            exit: ani.to(
                { opacity: 0 },
                ani.curve({ duration: 0.2, ease: 'linear' })
            ),
        }
        function Row({ id }: { id: string }) {
            const presence = usePresence(motion, { clock: clock.clock })
            return (
                <div ref={presence.ref} data-id={id} style={presence.style} />
            )
        }
        function App({ ids }: { ids: string[] }) {
            return (
                <AnimatePresence initial={false} mode="wait">
                    {ids.map((id) => (
                        <Row key={id} id={id} />
                    ))}
                </AnimatePresence>
            )
        }
        const view = await mount(<App ids={['a']} />)
        try {
            await view.rerender(<App ids={['b']} />)
            expect(view.container.querySelector('[data-id="b"]')).toBeNull()
            await act(async () => {
                clock.frames(20)
            })
            expect(view.container.querySelector('[data-id="b"]')).not.toBeNull()
        } finally {
            await view.unmount()
        }
    })

    it('offsets popLayout in the positioned containing block: border and scroll', async () => {
        const style = await popInside(
            {
                position: 'relative',
                width: 200,
                height: 100,
                boxSizing: 'border-box',
                borderLeft: '10px solid',
                borderTop: '2px solid',
            },
            (row, block) => {
                row.getBoundingClientRect = rect(30, 10, 40, 20)
                block.getBoundingClientRect = rect(0, 0, 200, 100)
                Object.defineProperty(block, 'scrollLeft', { value: 5 })
                Object.defineProperty(block, 'scrollTop', { value: 3 })
            }
        )
        // 30 - 10 (border) + 5 (scroll), 10 - 2 + 3
        expect(style.left).toBe('25px')
        expect(style.top).toBe('11px')
        expect(style.width).toBe('40px')
        expect(style.height).toBe('20px')
    })

    it('divides out a transformed containing block that is not positioned', async () => {
        const style = await popInside(
            {
                transform: 'scale(2)',
                width: 200,
                height: 100,
                boxSizing: 'border-box',
            },
            (row, block) => {
                row.getBoundingClientRect = rect(30, 10, 40, 20)
                block.getBoundingClientRect = rect(0, 0, 400, 200)
            },
            // drawn 20 px tall at scale 2
            { height: 10 }
        )
        expect(style.left).toBe('15px')
        expect(style.top).toBe('5px')
        expect(style.width).toBe('20px')
        expect(style.height).toBe('10px')
    })

    it('uses page coordinates without a containing block', async () => {
        const style = await popInside({}, (row) => {
            row.getBoundingClientRect = rect(30, 10, 40, 20)
        })
        expect(style.left).toBe(`${30 + window.scrollX}px`)
        expect(style.top).toBe(`${10 + window.scrollY}px`)
    })

    it('J-027: takes the own transform of the element back out of the popLayout box', async () => {
        // CSS box left 50 / top 80 / 100 × 50 in a positioned block; presence
        // draws it through translateY(14px) scale(0.8) about 0 0
        const style = await popInside(
            {
                position: 'relative',
                width: 400,
                height: 300,
                boxSizing: 'border-box',
            },
            (row, block) => {
                row.getBoundingClientRect = rect(50, 94, 80, 40)
                block.getBoundingClientRect = rect(0, 0, 400, 300)
            },
            {
                width: 100,
                height: 50,
                transform: 'matrix(0.8, 0, 0, 0.8, 0, 14)',
                transformOrigin: '0px 0px',
            }
        )
        expect(style).toEqual({
            left: '50px',
            top: '80px',
            width: '100px',
            height: '50px',
        })
    })

    it('J-027: inverts an own transform about a centred origin inside a scaled block', async () => {
        // block scale 2; CSS box 10 / 20 / 60 × 30, scaleX 0.5 about its centre
        // and translateY 5: drawn (2·(10 + 15), 2·(20 + 5), 2·30, 2·30)
        const style = await popInside(
            {
                transform: 'scale(2)',
                width: 200,
                height: 100,
                boxSizing: 'border-box',
            },
            (row, block) => {
                row.getBoundingClientRect = rect(50, 50, 60, 60)
                block.getBoundingClientRect = rect(0, 0, 400, 200)
            },
            {
                width: 60,
                height: 30,
                transform: 'matrix(0.5, 0, 0, 1, 0, 5)',
                transformOrigin: '30px 15px',
            }
        )
        expect(style).toEqual({
            left: '10px',
            top: '20px',
            width: '60px',
            height: '30px',
        })
    })

    it('J-028: keeps a running enter and exit across a StrictMode moved-fiber replay', async () => {
        const clock = createManualClock()
        const exits: string[] = []
        const motion = {
            initial: { opacity: 0, translateY: 14, scaleX: 0.8 },
            enter: ani.to(
                { opacity: 1, translateY: 0, scaleX: 1 },
                ani.curve({ duration: 1, ease: 'linear' })
            ),
            exit: ani.to(
                { opacity: 0, translateY: 0, scaleX: 1 },
                ani.curve({ duration: 1, ease: 'linear' })
            ),
        }
        function Row({ id }: { id: string }) {
            const presence = usePresence(motion, { clock: clock.clock })
            return <li ref={presence.ref} data-id={id} style={presence.style} />
        }
        function List({ ids }: { ids: string[] }) {
            return (
                <StrictMode>
                    <AnimatePresence
                        initial={false}
                        onExitComplete={(key) => exits.push(key)}
                    >
                        {ids.map((id) => (
                            <Row key={id} id={id} />
                        ))}
                    </AnimatePresence>
                </StrictMode>
            )
        }
        const row = (id: string) =>
            view.container.querySelector(`[data-id="${id}"]`) as HTMLElement
        /** opacity, translateY, scaleX as written */
        const pose = (id: string) => {
            const style = row(id).style
            const y = /translateY\(([-\d.e]+)px\)/.exec(style.transform)
            const sx = /scaleX\(([-\d.e]+)\)/.exec(style.transform)
            return [Number(style.opacity), Number(y?.[1]), Number(sx?.[1])]
        }
        const expectPose = (id: string, want: number[]) =>
            pose(id).forEach((value, i) =>
                expect(value).toBeCloseTo(want[i]!, 9)
            )
        const view = await mount(<List ids={[]} />)
        try {
            // both enter for 1 s from opacity 0, translateY 14, scaleX 0.8
            await view.rerender(<List ids={['a', 'b']} />)
            await act(async () => {
                clock.frame(200)
            })
            expectPose('a', [0.2, 11.2, 0.84])
            expectPose('b', [0.2, 11.2, 0.84])
            // a reorder moves `a`: its ref and effects replay, time stands still
            await view.rerender(<List ids={['b', 'a']} />)
            expectPose('a', [0.2, 11.2, 0.84])
            expectPose('b', [0.2, 11.2, 0.84])
            await act(async () => {
                clock.frame(200)
            })
            expectPose('a', [0.4, 8.4, 0.88])
            expectPose('b', [0.4, 8.4, 0.88])

            // finish the enters, then exit `a` and move it mid-exit
            await act(async () => {
                clock.frames(60)
            })
            await view.rerender(<List ids={['b', 'c']} />)
            await act(async () => {
                clock.frame(200)
            })
            expectPose('a', [0.8, 0, 1])
            // [b, (a), c] → [c, b, (a)]: `a` moves
            await view.rerender(<List ids={['c', 'b']} />)
            expect(row('a')).not.toBeNull()
            expectPose('a', [0.8, 0, 1])
            await act(async () => {
                clock.frame(200)
            })
            expectPose('a', [0.6, 0, 1])
            expect(exits).toEqual([])
            await act(async () => {
                clock.frames(40)
            })
            expect(row('a')).toBeNull()
            expect(exits).toEqual(['a'])
        } finally {
            await view.unmount()
        }
    })

    it('J-028: an inline merged ref (new every render) keeps the running enter', async () => {
        const clock = createManualClock()
        const motion = {
            initial: { opacity: 0 },
            enter: ani.to(
                { opacity: 1 },
                ani.curve({ duration: 1, ease: 'linear' })
            ),
            exit: ani.to(
                { opacity: 0 },
                ani.curve({ duration: 0.2, ease: 'linear' })
            ),
        }
        const seen: Array<HTMLElement | null> = []
        function Row({ tick }: { tick: number }) {
            const presence = usePresence(motion, { clock: clock.clock })
            return (
                <div
                    // React calls the previous callback with null, this one
                    // with the element, in every commit
                    ref={(element: HTMLDivElement | null) => {
                        seen.push(element)
                        presence.ref(element)
                    }}
                    data-id="row"
                    data-tick={tick}
                    style={presence.style}
                />
            )
        }
        function App({ show, tick }: { show: boolean; tick: number }) {
            return (
                <AnimatePresence initial={false}>
                    {show && <Row key="row" tick={tick} />}
                </AnimatePresence>
            )
        }
        const view = await mount(<App show={false} tick={0} />)
        try {
            await view.rerender(<App show={true} tick={0} />)
            await act(async () => {
                clock.frame(200)
            })
            const row = view.container.querySelector(
                '[data-id="row"]'
            ) as HTMLElement
            expect(Number(row.style.opacity)).toBeCloseTo(0.2, 9)
            await view.rerender(<App show={true} tick={1} />)
            expect(seen).toContain(null)
            expect(Number(row.style.opacity)).toBeCloseTo(0.2, 9)
            await act(async () => {
                clock.frame(200)
            })
            expect(Number(row.style.opacity)).toBeCloseTo(0.4, 9)
        } finally {
            await view.unmount()
        }
    })

    describe('while a transition waits for data', () => {
        const never = new Promise<never>(() => {})
        const motion = {
            initial: { opacity: 0 },
            enter: ani.to(
                { opacity: 1 },
                ani.curve({ duration: 0.2, ease: 'linear' })
            ),
            exit: fadeOut.exit,
        }

        /** `A` and `B`, of which `B` leaves; then a transition to `next`, whose `D` never comes. */
        async function leaveThen(next: string[]) {
            const clock = createManualClock()
            const exits: string[] = []
            let set: (ids: string[]) => void = () => {}
            function Row({ id }: { id: string }) {
                const presence = usePresence(motion, { clock: clock.clock })
                if (id === 'D') throw never
                return (
                    <i
                        ref={presence.ref}
                        data-id={id}
                        data-present={presence.isPresent}
                        style={presence.style}
                    />
                )
            }
            function App() {
                const [ids, setIds] = useState(['A', 'B'])
                set = setIds
                return (
                    <Suspense fallback="waits">
                        <AnimatePresence
                            initial={false}
                            onExitComplete={(key) => exits.push(key)}
                        >
                            {ids.map((id) => (
                                <Row key={id} id={id} />
                            ))}
                        </AnimatePresence>
                    </Suspense>
                )
            }
            const view = await mount(<App />)
            const frames = (count: number) =>
                act(async () => {
                    clock.frames(count)
                })
            await act(async () => set(['A']))
            await frames(4)
            await act(async () => startTransition(() => set(next)))
            return {
                view,
                exits,
                frames,
                set: (ids: string[]) => act(async () => set(ids)),
                look: () =>
                    [
                        ...view.container.querySelectorAll<HTMLElement>('i'),
                    ].map(
                        ({ dataset, style }) =>
                            `${dataset.id} ${dataset.present} ${Number(style.opacity || 1).toFixed(1)}`
                    ),
            }
        }

        it.each([
            ['adds another', ['A', 'D']],
            ['takes the rest', ['D']],
            ['brings it back', ['A', 'B', 'D']],
        ])('ends an exit of the page: one that %s', async (_, next) => {
            const { view, exits, frames, look } = await leaveThen(next)
            expect(look()[0]).toBe('A true 1.0')
            expect(look()[1]).toMatch(/^B false 0\.[1-9]$/)
            await frames(30)
            expect(look()).toEqual(['A true 1.0'])
            expect(exits).toEqual(['B'])
            await view.unmount()
        })

        it('leaves no trace of a render that is given up', async () => {
            const { view, exits, frames, set, look } = await leaveThen([
                'B',
                'D',
            ])
            // the page goes on from what it shows
            await set(['A', 'C'])
            expect(look().map((row) => row.slice(0, 7).trim())).toEqual([
                'A true',
                'B false',
                'C true',
            ])
            await frames(30)
            expect(look()).toEqual(['A true 1.0', 'C true 1.0'])
            expect(exits).toEqual(['B'])
            await view.unmount()
        })
    })

    it('keeps children of two lists apart, and one without a key as another leaves', async () => {
        const clock = createManualClock()
        const exits: string[] = []
        const mounts: string[] = []
        function Row({ id }: { id: string }) {
            const presence = usePresence(fadeOut, { clock: clock.clock })
            useState(() => mounts.push(id))
            return (
                <i
                    ref={presence.ref}
                    data-id={id}
                    data-present={presence.isPresent}
                />
            )
        }
        function App({ cards, first }: { cards: number[]; first: boolean }) {
            return (
                <AnimatePresence onExitComplete={(key) => exits.push(key)}>
                    {cards.map((n) => (
                        <Row key={n} id={`card${n}`} />
                    ))}
                    {[1, 2].map((n) => (
                        <Row key={n} id={`toast${n}`} />
                    ))}
                    {first && <Row id="first" />}
                    <Row id="second" />
                </AnimatePresence>
            )
        }
        const view = await mount(<App cards={[1, 2]} first={true} />)
        const look = () =>
            [...view.container.querySelectorAll<HTMLElement>('i')].map(
                ({ dataset }) =>
                    `${dataset.id}${dataset.present === 'true' ? '' : '-'}`
            )
        const all = ['card1', 'card2', 'toast1', 'toast2', 'first', 'second']
        expect(look()).toEqual(all)
        await view.rerender(<App cards={[1]} first={false} />)
        expect(look()).toEqual([
            'card1',
            'card2-',
            'toast1',
            'toast2',
            'first-',
            'second',
        ])
        await act(async () => {
            clock.frames(30)
        })
        expect(look()).toEqual(['card1', 'toast1', 'toast2', 'second'])
        expect(exits[0]).toBe('2')
        expect(exits).toHaveLength(2)
        // none was made again
        expect(new Set(mounts)).toEqual(new Set(all))
        expect(mounts.filter((id) => id === 'second').length).toBe(
            mounts.filter((id) => id === 'card1').length
        )
        await view.unmount()
    })
})
