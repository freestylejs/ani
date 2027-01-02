// @vitest-environment jsdom

import type {
    LayoutScope,
    PresenceContextValue,
} from '@freestylejs/ani-binding'
import { type Animatable, ani, type Clock } from '@freestylejs/ani-core'
import { ownedWritesOf } from '@freestylejs/ani-core/adapter'
import * as layout from '@freestylejs/ani-layout'
import {
    Fragment,
    type ReactElement,
    type ReactNode,
    StrictMode,
    useContext,
    useEffect,
    useLayoutEffect,
} from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { laidOut, standIn } from '../../../../../binding/src/__tests__/stand_in'
import { createManualClock } from '../../../../../core/src/testing/index'
import { act, mount } from '../../../__tests__/helpers'
import {
    AnimatePresence,
    LayoutGroup,
    usePresence,
    usePresenceControl,
} from '../..'
import { LayoutContext, PresenceContext } from '../../context'
import {
    createLoggedManualClock,
    createPresenceContextSpy,
    fakePresenceContext,
    fakeRect,
    fakeStyle,
} from './support'

afterEach(() => {
    document.body.innerHTML = ''
})

const motion = {
    enter: { opacity: 1 },
    exit: ani.to({ opacity: 0 }, ani.curve({ duration: 0.2, ease: 'linear' })),
}

function strictWrap(ui: ReactElement, strict: boolean): ReactElement {
    return strict ? <StrictMode>{ui}</StrictMode> : ui
}

async function childKeysAtBase(): Promise<Record<string, string>> {
    const keys: Record<string, string> = {}

    function KeyProbe({ label }: { label: string }) {
        const context = useContext(PresenceContext)
        keys[label] = context?.key ?? 'none'
        return <div data-label={label} />
    }

    const view = await mount(
        <AnimatePresence initial={false}>
            {[
                null,
                false,
                <Fragment>
                    {[
                        'text',
                        <KeyProbe label="first" />,
                        [null, <KeyProbe label="second" />],
                    ]}
                </Fragment>,
            ]}
        </AnimatePresence>
    )
    await view.unmount()
    return keys
}

type Mode = 'sync' | 'popLayout' | 'wait'

interface Trace {
    mount: string[]
    add: string[]
    remove: string[]
    reenter: string[]
    removeAgain: string[]
    unmountDuringExit: string[]
}

async function lifecycleTrace(mode: Mode, strict: boolean): Promise<Trace> {
    const clock = createManualClock()
    const log: string[] = []

    function Bridge({ id, children }: { id: string; children: ReactNode }) {
        const current = useContext(PresenceContext)
        if (!current) throw new Error('trace bridge requires presence context')
        log.push(
            `context:${id}:${current.token}:${current.present}:${current.willEnter}:${current.popLayout}`
        )
        const value: PresenceContextValue = {
            ...current,
            register(document) {
                const registration = current.register(document)
                log.push(`register:${id}:${registration}`)
                return registration
            },
            unregister(registration) {
                log.push(`unregister:${id}:${registration}`)
                current.unregister(registration)
            },
            reportExit(registration, token) {
                log.push(`reportExit:${id}:${registration}:${token}`)
                current.reportExit(registration, token)
            },
        }
        return (
            <PresenceContext.Provider value={value}>
                {children}
            </PresenceContext.Provider>
        )
    }

    function Probe({ id }: { id: string }) {
        const presence = usePresence(motion, { clock: clock.clock })
        log.push(
            `render:${id}:${presence.isPresent}:${presence.style?.position ?? 'none'}`
        )
        useLayoutEffect(() => {
            log.push(`layout:${id}:${presence.isPresent}`)
            return () => {
                log.push(`layout-cleanup:${id}`)
            }
        }, [id, presence.isPresent])
        useEffect(() => {
            log.push(`effect:${id}:${presence.isPresent}`)
            return () => {
                log.push(`effect-cleanup:${id}`)
            }
        }, [id, presence.isPresent])
        return <div ref={presence.ref} data-id={id} style={presence.style} />
    }

    function Item({ id }: { id: string }) {
        return (
            <Bridge id={id}>
                <Probe id={id} />
            </Bridge>
        )
    }

    function App({ ids }: { ids: string[] }) {
        log.push(`app:${ids.join(',')}`)
        return (
            <AnimatePresence
                initial={false}
                mode={mode}
                onExitComplete={(key) => log.push(`exitComplete:${key}`)}
            >
                {ids.map((id) => (
                    <Item key={id} id={id} />
                ))}
            </AnimatePresence>
        )
    }

    const take = (): string[] => {
        const result = [...log]
        log.length = 0
        return result
    }

    const view = await mount(strictWrap(<App ids={['a']} />, strict))
    const a = view.container.querySelector('[data-id="a"]') as HTMLElement
    standIn(a, () => fakeRect(10, 20, 40, 20))
    const trace: Trace = {
        mount: take(),
        add: [],
        remove: [],
        reenter: [],
        removeAgain: [],
        unmountDuringExit: [],
    }

    await view.rerender(strictWrap(<App ids={['a', 'b']} />, strict))
    trace.add = take()

    await view.rerender(strictWrap(<App ids={['b']} />, strict))
    trace.remove = take()

    await view.rerender(strictWrap(<App ids={['a', 'b']} />, strict))
    trace.reenter = take()

    await view.rerender(strictWrap(<App ids={['b']} />, strict))
    trace.removeAgain = take()

    await view.unmount()
    trace.unmountDuringExit = take()
    return trace
}

async function popTokenTrace() {
    const clock = createManualClock()
    let style: ReturnType<typeof usePresence>['style']
    let rectReads = 0
    const styleSpy = vi
        .spyOn(window, 'getComputedStyle')
        .mockImplementation(() =>
            fakeStyle({
                width: '40px',
                height: '20px',
                boxSizing: 'border-box',
            })
        )

    function Probe() {
        const presence = usePresence(motion, { clock: clock.clock })
        style = presence.style
        return <div ref={presence.ref} data-pop-token="" />
    }

    function App({ token, present }: { token: number; present: boolean }) {
        return (
            <PresenceContext.Provider
                value={fakePresenceContext({ token, present, popLayout: true })}
            >
                <Probe />
            </PresenceContext.Provider>
        )
    }

    const view = await mount(<App token={0} present={true} />)
    try {
        const element = view.container.querySelector(
            '[data-pop-token]'
        ) as HTMLElement
        standIn(element, () => {
            rectReads++
            return fakeRect(30, 10, 40, 20)
        })
        laidOut(element, 30, 10)

        await view.rerender(<App token={1} present={false} />)
        const first = { rectReads, style }
        await view.rerender(<App token={2} present={false} />)
        return { first, second: { rectReads, style } }
    } finally {
        styleSpy.mockRestore()
        await view.unmount()
    }
}

async function replacementTrace(): Promise<string[]> {
    const clock = createManualClock()
    const log: string[] = []
    let next = 0
    const context = fakePresenceContext({
        register: () => {
            const id = ++next
            log.push(`register:${id}`)
            return id
        },
        unregister: (id) => log.push(`unregister:${id}`),
    })

    function Probe({ tag }: { tag: 'div' | 'span' }) {
        const presence = usePresence(motion, { clock: clock.clock })
        return tag === 'div' ? (
            <div ref={presence.ref} />
        ) : (
            <span ref={presence.ref} />
        )
    }

    const view = await mount(
        <PresenceContext.Provider value={context}>
            <Probe tag="div" />
        </PresenceContext.Provider>
    )
    try {
        await view.rerender(
            <PresenceContext.Provider value={context}>
                <Probe tag="span" />
            </PresenceContext.Provider>
        )
        await act(async () => undefined)
        return [...log]
    } finally {
        await view.unmount()
    }
}

async function controlRearmTrace(): Promise<string[]> {
    const clock = createManualClock()
    const log: string[] = []
    const ids = new WeakMap<object, number>()
    let nextId = 0
    const idOf = (value: object): number => {
        let id = ids.get(value)
        if (id === undefined) {
            id = ++nextId
            ids.set(value, id)
        }
        return id
    }
    const originalSubscribe = clock.clock.subscribe.bind(clock.clock)
    const originalUnsubscribe = clock.clock.unsubscribe.bind(clock.clock)
    const subscribe = vi
        .spyOn(clock.clock, 'subscribe')
        .mockImplementation((animatable) => {
            log.push(`subscribe:${idOf(animatable)}`)
            originalSubscribe(animatable)
        })
    const unsubscribe = vi
        .spyOn(clock.clock, 'unsubscribe')
        .mockImplementation((animatable) => {
            log.push(`unsubscribe:${idOf(animatable)}`)
            originalUnsubscribe(animatable)
        })

    let registration = 0
    const context = (present: boolean, token: number): PresenceContextValue =>
        fakePresenceContext({
            present,
            token,
            register: () => {
                log.push('register')
                return ++registration
            },
            unregister: () => log.push('unregister'),
            reportExit: () => log.push('reportExit'),
        })

    function Probe({ maxExit }: { maxExit: number }) {
        usePresenceControl({ maxExit })
        return null
    }

    function App({
        present,
        token,
        maxExit,
    }: {
        present: boolean
        token: number
        maxExit: number
    }) {
        return (
            <LayoutGroup clock={clock.clock}>
                <PresenceContext.Provider value={context(present, token)}>
                    <Probe maxExit={maxExit} />
                </PresenceContext.Provider>
            </LayoutGroup>
        )
    }

    const view = await mount(<App present={true} token={0} maxExit={1} />)
    try {
        await view.rerender(<App present={false} token={1} maxExit={1} />)
        await view.rerender(<App present={false} token={1} maxExit={2} />)
        return [...log]
    } finally {
        subscribe.mockRestore()
        unsubscribe.mockRestore()
        await view.unmount()
    }
}

async function controlDefaultTrace() {
    const clock = createManualClock()
    const log: string[] = []
    let safeToRemove: () => void = () => undefined
    const context = (present: boolean, token: number): PresenceContextValue =>
        fakePresenceContext({
            present,
            token,
            register: () => {
                log.push('register:1')
                return 1
            },
            unregister: (id) => log.push(`unregister:${id}`),
            reportExit: (id, exitToken) =>
                log.push(`reportExit:${id}:${exitToken}`),
        })

    function Probe() {
        const control = usePresenceControl()
        safeToRemove = control.safeToRemove
        return <div data-control-present={String(control.isPresent)} />
    }

    function App({ present, token }: { present: boolean; token: number }) {
        return (
            <LayoutGroup clock={clock.clock}>
                <PresenceContext.Provider value={context(present, token)}>
                    <Probe />
                </PresenceContext.Provider>
            </LayoutGroup>
        )
    }

    const view = await mount(<App present={true} token={0} />)
    let unmounted = false
    try {
        const mountLog = [...log]
        await act(async () => safeToRemove())
        const safeWhilePresent = [...log]

        await view.rerender(<App present={false} token={1} />)
        const exitSafe = safeToRemove
        await act(async () => clock.frames(624, 16))
        const beforeTenSeconds = [...log]
        await act(async () => clock.frame(16))
        const atTenSeconds = [...log]

        await view.rerender(<App present={true} token={2} />)
        await act(async () => exitSafe())
        const staleAfterReentry = [...log]

        await view.unmount()
        unmounted = true
        return {
            mountLog,
            safeWhilePresent,
            beforeTenSeconds,
            atTenSeconds,
            staleAfterReentry,
            afterUnmount: [...log],
        }
    } finally {
        if (!unmounted) await view.unmount()
    }
}

async function latestCallbackTrace() {
    const clock = createManualClock()
    const calls: string[] = []

    function Probe() {
        const presence = usePresence(motion, { clock: clock.clock })
        return <div ref={presence.ref} />
    }

    function App({ show, label }: { show: boolean; label: 'old' | 'latest' }) {
        return (
            <AnimatePresence
                initial={false}
                onExitComplete={(key) => calls.push(`${label}:${key}`)}
            >
                {show && <Probe key="row" />}
            </AnimatePresence>
        )
    }

    const view = await mount(<App show={true} label="old" />)
    try {
        await view.rerender(<App show={false} label="old" />)
        await view.rerender(<App show={false} label="latest" />)
        await act(async () => clock.frames(20))
        return calls
    } finally {
        await view.unmount()
    }
}

async function waitScopeTrace() {
    const clock = createManualClock()
    const log: string[] = []
    const warnings: string[] = []
    const warn = vi.spyOn(console, 'warn').mockImplementation((message) => {
        warnings.push(String(message))
    })
    const scope = {
        document,
        touch() {
            log.push('scope:touch')
        },
        commit() {
            log.push('scope:commit')
        },
    } as unknown as LayoutScope

    function Probe({ id }: { id: string }) {
        const presence = usePresence(motion, { clock: clock.clock })
        log.push(`render:${id}:${presence.isPresent}`)
        useLayoutEffect(() => {
            log.push(`layout:${id}:${presence.isPresent}`)
        }, [id, presence.isPresent])
        return <div ref={presence.ref} data-id={id} />
    }

    function App({ id }: { id: string }) {
        log.push(`app:${id}`)
        return (
            <LayoutContext.Provider
                value={{
                    scope,
                    presenceClock: clock.clock,
                    namespace: undefined,
                    motion: undefined,
                }}
            >
                <AnimatePresence initial={false} mode="wait">
                    <Probe key={id} id={id} />
                </AnimatePresence>
            </LayoutContext.Provider>
        )
    }

    const view = await mount(<App id="a" />)
    log.length = 0
    try {
        await view.rerender(<App id="b" />)
        await view.rerender(<App id="c" />)
        return {
            log: [...log],
            warnings: warnings.filter((message) =>
                message.includes('ANI_DEV_PRESENCE_NO_REGISTRANT')
            ),
        }
    } finally {
        warn.mockRestore()
        await view.unmount()
    }
}

async function outsideContextTrace() {
    const clock = createLoggedManualClock()
    let captured:
        | Pick<ReturnType<typeof usePresence>, 'isPresent' | 'custom' | 'style'>
        | undefined
    let controlPresent: boolean | undefined

    function Probe() {
        const presence = usePresence(motion, { clock: clock.manual.clock })
        const control = usePresenceControl()
        captured = {
            isPresent: presence.isPresent,
            custom: presence.custom,
            style: presence.style,
        }
        controlPresent = control.isPresent
        return <div ref={presence.ref} />
    }

    const view = await mount(
        <LayoutGroup clock={clock.manual.clock}>
            <Probe />
        </LayoutGroup>
    )
    try {
        return { captured, controlPresent, clock: [...clock.log] }
    } finally {
        await view.unmount()
    }
}

async function phaseClockMemoryTrace() {
    const first = createLoggedManualClock()
    const second = createLoggedManualClock()
    const context = createPresenceContextSpy({
        token: 0,
        present: true,
        willEnter: false,
    })
    const createPresence = vi.spyOn(layout, 'createPresence')

    function Probe() {
        const presence = usePresence(motion)
        return <div ref={presence.ref} />
    }

    function App({ clock, token }: { clock: Clock; token: number }) {
        return (
            <LayoutGroup clock={clock}>
                <PresenceContext.Provider
                    value={{
                        ...context.value,
                        token,
                    }}
                >
                    <Probe />
                </PresenceContext.Provider>
            </LayoutGroup>
        )
    }

    const view = await mount(<App clock={first.manual.clock} token={0} />)
    try {
        const phaseClock = createPresence.mock.calls[0]?.[2]?.clock
        if (!phaseClock) throw new Error('missing captured presence clock')
        const animatable: Animatable = { update: () => undefined }

        phaseClock.subscribe(animatable)
        await view.rerender(<App clock={second.manual.clock} token={1} />)
        phaseClock.subscribe(animatable)
        phaseClock.unsubscribe(animatable)
        phaseClock.subscribe(animatable)
        phaseClock.unsubscribe(animatable)

        return {
            first: [...first.log],
            second: [...second.log],
            context: [...context.log],
        }
    } finally {
        createPresence.mockRestore()
        await view.unmount()
    }
}

async function seamStyleTrace() {
    const clock = createManualClock()
    const styleSpy = vi
        .spyOn(window, 'getComputedStyle')
        .mockImplementation(() =>
            fakeStyle({
                width: '40px',
                height: '20px',
                boxSizing: 'border-box',
            })
        )
    const initialMotion = {
        ...motion,
        initial: { opacity: 0 },
    }
    let syncStyle: ReturnType<typeof usePresence>['style']
    let missingRefStyle: ReturnType<typeof usePresence>['style']
    let popOverInitial: ReturnType<typeof usePresence>['style']

    function SyncProbe() {
        const presence = usePresence(initialMotion, { clock: clock.clock })
        syncStyle = presence.style
        return <div ref={presence.ref} data-sync="" />
    }
    function MissingRefProbe() {
        const presence = usePresence(initialMotion, { clock: clock.clock })
        missingRefStyle = presence.style
        return null
    }
    function PopProbe() {
        const presence = usePresence(initialMotion, { clock: clock.clock })
        popOverInitial = presence.style
        return <div ref={presence.ref} data-pop="" />
    }

    const syncContext = fakePresenceContext({
        token: 1,
        present: false,
        willEnter: true,
        popLayout: false,
    })
    const missingContext = fakePresenceContext({
        token: 1,
        present: false,
        willEnter: true,
        popLayout: true,
    })
    const popContext = fakePresenceContext({
        token: 1,
        present: true,
        willEnter: true,
        popLayout: true,
    })

    const view = await mount(
        <>
            <PresenceContext.Provider value={syncContext}>
                <SyncProbe />
            </PresenceContext.Provider>
            <PresenceContext.Provider value={missingContext}>
                <MissingRefProbe />
            </PresenceContext.Provider>
            <PresenceContext.Provider value={popContext}>
                <PopProbe />
            </PresenceContext.Provider>
        </>
    )
    try {
        const pop = view.container.querySelector('[data-pop]') as HTMLElement
        standIn(pop, () => fakeRect(30, 10, 40, 20))
        laidOut(pop, 30, 10)
        await view.rerender(
            <>
                <PresenceContext.Provider value={syncContext}>
                    <SyncProbe />
                </PresenceContext.Provider>
                <PresenceContext.Provider value={missingContext}>
                    <MissingRefProbe />
                </PresenceContext.Provider>
                <PresenceContext.Provider
                    value={{
                        ...popContext,
                        token: 2,
                        present: false,
                    }}
                >
                    <PopProbe />
                </PresenceContext.Provider>
            </>
        )
        return { syncStyle, missingRefStyle, popOverInitial }
    } finally {
        styleSpy.mockRestore()
        await view.unmount()
    }
}

async function invalidUsePresenceTrace() {
    let error: unknown
    function Probe() {
        try {
            usePresence(motion, { maxExit: -1 })
        } catch (caught) {
            error = caught
        }
        return null
    }
    const view = await mount(<Probe />)
    await view.unmount()
    return {
        name: error instanceof Error ? error.name : typeof error,
        code: (error as { code?: string } | undefined)?.code,
    }
}

async function phaseReportTrace() {
    const clock = createLoggedManualClock()
    const context = createPresenceContextSpy()
    const value = (
        present: boolean,
        token: number,
        willEnter = false
    ): PresenceContextValue => ({
        ...context.value,
        present,
        token,
        willEnter,
    })

    function Probe() {
        const presence = usePresence(motion, {
            transition: ani.curve({ duration: 0.1 }),
            clock: clock.manual.clock,
            maxExit: Infinity,
        })
        return <div ref={presence.ref} />
    }

    function App({
        present,
        token,
        willEnter,
    }: {
        present: boolean
        token: number
        willEnter?: boolean
    }) {
        return (
            <PresenceContext.Provider value={value(present, token, willEnter)}>
                <Probe />
            </PresenceContext.Provider>
        )
    }

    const view = await mount(<App present={true} token={0} />)
    try {
        await view.rerender(<App present={false} token={1} />)
        const exitStarted = [...clock.log]
        await view.rerender(<App present={false} token={1} />)
        const sameExit = [...clock.log]
        await act(async () => clock.manual.frames(20))
        const completed = {
            clock: [...clock.log],
            context: [...context.log],
        }

        await view.rerender(<App present={false} token={2} willEnter={false} />)
        await act(async () => clock.manual.frames(2))
        await view.rerender(<App present={true} token={3} willEnter={true} />)
        await act(async () => clock.manual.frames(20))
        const staleExit = {
            clock: [...clock.log],
            context: [...context.log],
        }

        const beforeSameEnter = clock.log.length
        await view.rerender(<App present={true} token={4} willEnter={true} />)
        const afterEnterPhase = clock.log.length
        await view.rerender(<App present={true} token={4} willEnter={true} />)
        const afterSameEnter = clock.log.length

        return {
            exitStarted,
            sameExit,
            completed,
            staleExit,
            enterCounts: {
                beforeSameEnter,
                afterEnterPhase,
                afterSameEnter,
            },
        }
    } finally {
        await view.unmount()
    }
}

async function staleEnterStyleTrace() {
    const clock = createManualClock()
    const enteringMotion = {
        ...motion,
        initial: { opacity: 0 },
        enter: ani.to(
            { opacity: 1 },
            ani.curve({ duration: 0.2, ease: 'linear' })
        ),
    }
    let style: ReturnType<typeof usePresence>['style']

    function Probe() {
        const presence = usePresence(enteringMotion, { clock: clock.clock })
        style = presence.style
        return <div ref={presence.ref} />
    }

    function App({
        present,
        token,
        willEnter,
    }: {
        present: boolean
        token: number
        willEnter: boolean
    }) {
        return (
            <PresenceContext.Provider
                value={fakePresenceContext({ present, token, willEnter })}
            >
                <Probe />
            </PresenceContext.Provider>
        )
    }

    const view = await mount(<App present={true} token={0} willEnter={true} />)
    try {
        const firstEnter = style
        await act(async () => clock.frames(2))
        await view.rerender(<App present={false} token={1} willEnter={false} />)
        const exit = style
        await view.rerender(<App present={true} token={2} willEnter={true} />)
        const reenter = style
        return { firstEnter, exit, reenter }
    } finally {
        await view.unmount()
    }
}

async function ownedWriteTrace() {
    const clock = createManualClock()
    const rows: string[][] = []
    const styleSpy = vi
        .spyOn(window, 'getComputedStyle')
        .mockImplementation(() =>
            fakeStyle({
                width: '40px',
                height: '20px',
                boxSizing: 'border-box',
            })
        )

    function Probe() {
        const presence = usePresence(motion, { clock: clock.clock })
        useLayoutEffect(() => {
            const element = document.querySelector('[data-owned-write]')
            rows.push(
                element
                    ? [...(ownedWritesOf(element)?.keys() ?? [])].sort()
                    : []
            )
        })
        return (
            <div
                ref={presence.ref}
                data-owned-write=""
                style={presence.style}
            />
        )
    }

    function App({ token }: { token: number }) {
        return (
            <PresenceContext.Provider
                value={fakePresenceContext({
                    present: token === 0,
                    token,
                    popLayout: token !== 0,
                })}
            >
                <Probe />
            </PresenceContext.Provider>
        )
    }

    const view = await mount(<App token={0} />)
    try {
        const element = view.container.querySelector(
            '[data-owned-write]'
        ) as HTMLElement
        standIn(element, () => fakeRect(30, 10, 40, 20))

        await view.rerender(<App token={1} />)
        await view.rerender(<App token={1} />)
        await view.rerender(<App token={2} />)
        return rows
    } finally {
        styleSpy.mockRestore()
        await view.unmount()
    }
}

const baseSyncWait: Trace = {
    // base 4d917f4 — sync and wait, React 19
    mount: [
        'app:a',
        'context:a:0:true:false:false',
        'render:a:true:none',
        'register:a:1',
        'layout:a:true',
        'effect:a:true',
    ],
    add: [
        'app:a,b',
        'context:a:0:true:false:false',
        'render:a:true:none',
        'context:b:0:true:true:false',
        'render:b:true:none',
        'register:b:2',
        'layout:b:true',
        'effect:b:true',
    ],
    remove: [
        'app:b',
        'context:a:1:false:false:false',
        'render:a:false:none',
        'context:b:0:true:true:false',
        'render:b:true:none',
        'layout-cleanup:a',
        'layout:a:false',
        'effect-cleanup:a',
        'effect:a:false',
    ],
    reenter: [
        'app:a,b',
        'context:a:1:true:true:false',
        'render:a:true:none',
        'context:b:0:true:true:false',
        'render:b:true:none',
        'layout-cleanup:a',
        'layout:a:true',
        'effect-cleanup:a',
        'effect:a:true',
    ],
    removeAgain: [
        'app:b',
        'context:a:2:false:true:false',
        'render:a:false:none',
        'context:b:0:true:true:false',
        'render:b:true:none',
        'layout-cleanup:a',
        'layout:a:false',
        'effect-cleanup:a',
        'effect:a:false',
    ],
    unmountDuringExit: [
        'layout-cleanup:a',
        'layout-cleanup:b',
        'effect-cleanup:a',
        'effect-cleanup:b',
        'unregister:a:1',
        'exitComplete:a',
        'unregister:b:2',
    ],
}

const baseSyncWaitStrict: Trace = {
    // base 4d917f4 — sync and wait under StrictMode, React 19
    mount: [
        'app:a',
        'app:a',
        'context:a:0:true:false:false',
        'context:a:0:true:false:false',
        'render:a:true:none',
        'render:a:true:none',
        'register:a:1',
        'layout:a:true',
        'effect:a:true',
        'layout-cleanup:a',
        'effect-cleanup:a',
        'layout:a:true',
        'effect:a:true',
    ],
    add: [
        'app:a,b',
        'app:a,b',
        'context:a:0:true:false:false',
        'context:a:0:true:false:false',
        'render:a:true:none',
        'render:a:true:none',
        'context:b:0:true:true:false',
        'context:b:0:true:true:false',
        'render:b:true:none',
        'render:b:true:none',
        'register:b:2',
        'layout:b:true',
        'effect:b:true',
        'layout-cleanup:b',
        'effect-cleanup:b',
        'layout:b:true',
        'effect:b:true',
    ],
    remove: [
        'app:b',
        'app:b',
        'context:a:1:false:false:false',
        'context:a:1:false:false:false',
        'render:a:false:none',
        'render:a:false:none',
        'context:b:0:true:true:false',
        'context:b:0:true:true:false',
        'render:b:true:none',
        'render:b:true:none',
        'layout-cleanup:a',
        'layout:a:false',
        'effect-cleanup:a',
        'effect:a:false',
    ],
    reenter: [
        'app:a,b',
        'app:a,b',
        'context:a:1:true:true:false',
        'context:a:1:true:true:false',
        'render:a:true:none',
        'render:a:true:none',
        'context:b:0:true:true:false',
        'context:b:0:true:true:false',
        'render:b:true:none',
        'render:b:true:none',
        'layout-cleanup:a',
        'layout:a:true',
        'effect-cleanup:a',
        'effect:a:true',
    ],
    removeAgain: [
        'app:b',
        'app:b',
        'context:a:2:false:true:false',
        'context:a:2:false:true:false',
        'render:a:false:none',
        'render:a:false:none',
        'context:b:0:true:true:false',
        'context:b:0:true:true:false',
        'render:b:true:none',
        'render:b:true:none',
        'layout-cleanup:a',
        'layout:a:false',
        'effect-cleanup:a',
        'effect:a:false',
    ],
    unmountDuringExit: [
        'layout-cleanup:a',
        'layout-cleanup:b',
        'effect-cleanup:a',
        'effect-cleanup:b',
        'unregister:a:1',
        'exitComplete:a',
        'unregister:b:2',
    ],
}

const basePop: Trace = {
    // base 4d917f4 — popLayout, React 19
    mount: [
        'app:a',
        'context:a:0:true:false:true',
        'render:a:true:none',
        'register:a:1',
        'layout:a:true',
        'effect:a:true',
    ],
    add: [
        'app:a,b',
        'context:a:0:true:false:true',
        'render:a:true:none',
        'context:b:0:true:true:true',
        'render:b:true:none',
        'register:b:2',
        'layout:b:true',
        'effect:b:true',
    ],
    remove: [
        'app:b',
        'context:a:1:false:false:true',
        'render:a:false:absolute',
        'context:b:0:true:true:true',
        'render:b:true:none',
        'layout-cleanup:a',
        'layout:a:false',
        'effect-cleanup:a',
        'effect:a:false',
    ],
    reenter: [
        'app:a,b',
        'context:a:1:true:true:true',
        'render:a:true:none',
        'context:b:0:true:true:true',
        'render:b:true:none',
        'layout-cleanup:a',
        'layout:a:true',
        'effect-cleanup:a',
        'effect:a:true',
    ],
    removeAgain: [
        'app:b',
        'context:a:2:false:true:true',
        'render:a:false:absolute',
        'context:b:0:true:true:true',
        'render:b:true:none',
        'layout-cleanup:a',
        'layout:a:false',
        'effect-cleanup:a',
        'effect:a:false',
    ],
    unmountDuringExit: [
        'layout-cleanup:a',
        'layout-cleanup:b',
        'effect-cleanup:a',
        'effect-cleanup:b',
        'unregister:a:1',
        'exitComplete:a',
        'unregister:b:2',
    ],
}

const basePopStrict: Trace = {
    // base 4d917f4 — popLayout under StrictMode, React 19
    mount: [
        'app:a',
        'app:a',
        'context:a:0:true:false:true',
        'context:a:0:true:false:true',
        'render:a:true:none',
        'render:a:true:none',
        'register:a:1',
        'layout:a:true',
        'effect:a:true',
        'layout-cleanup:a',
        'effect-cleanup:a',
        'layout:a:true',
        'effect:a:true',
    ],
    add: [
        'app:a,b',
        'app:a,b',
        'context:a:0:true:false:true',
        'context:a:0:true:false:true',
        'render:a:true:none',
        'render:a:true:none',
        'context:b:0:true:true:true',
        'context:b:0:true:true:true',
        'render:b:true:none',
        'render:b:true:none',
        'register:b:2',
        'layout:b:true',
        'effect:b:true',
        'layout-cleanup:b',
        'effect-cleanup:b',
        'layout:b:true',
        'effect:b:true',
    ],
    remove: [
        'app:b',
        'app:b',
        'context:a:1:false:false:true',
        'context:a:1:false:false:true',
        'render:a:false:absolute',
        'render:a:false:absolute',
        'context:b:0:true:true:true',
        'context:b:0:true:true:true',
        'render:b:true:none',
        'render:b:true:none',
        'layout-cleanup:a',
        'layout:a:false',
        'effect-cleanup:a',
        'effect:a:false',
    ],
    reenter: [
        'app:a,b',
        'app:a,b',
        'context:a:1:true:true:true',
        'context:a:1:true:true:true',
        'render:a:true:none',
        'render:a:true:none',
        'context:b:0:true:true:true',
        'context:b:0:true:true:true',
        'render:b:true:none',
        'render:b:true:none',
        'layout-cleanup:a',
        'layout:a:true',
        'effect-cleanup:a',
        'effect:a:true',
    ],
    removeAgain: [
        'app:b',
        'app:b',
        'context:a:2:false:true:true',
        'context:a:2:false:true:true',
        'render:a:false:absolute',
        'render:a:false:absolute',
        'context:b:0:true:true:true',
        'context:b:0:true:true:true',
        'render:b:true:none',
        'render:b:true:none',
        'layout-cleanup:a',
        'layout:a:false',
        'effect-cleanup:a',
        'effect:a:false',
    ],
    unmountDuringExit: [
        'layout-cleanup:a',
        'layout-cleanup:b',
        'effect-cleanup:a',
        'effect-cleanup:b',
        'unregister:a:1',
        'exitComplete:a',
        'unregister:b:2',
    ],
}

const baseLifecycle: Record<string, Trace> = {
    'sync:false': baseSyncWait,
    'sync:true': baseSyncWaitStrict,
    'popLayout:false': basePop,
    'popLayout:true': basePopStrict,
    'wait:false': baseSyncWait,
    'wait:true': baseSyncWaitStrict,
}

describe('presence lifecycle characterization', () => {
    it('flattens fragments, nested arrays, and gives each a key by its place', async () => {
        const { first, second, ...none } = await childKeysAtBase()
        expect(none).toEqual({})
        expect([first, second]).not.toContain('none')
        expect(first).not.toBe(second)
    })

    it.each([
        ['sync', false],
        ['sync', true],
        ['popLayout', false],
        ['popLayout', true],
        ['wait', false],
        ['wait', true],
    ] as const)('lifecycle trace %s strict=%s', async (mode, strict) => {
        expect(await lifecycleTrace(mode, strict)).toEqual(
            baseLifecycle[`${mode}:${strict}`]
        )
    })

    it('remeasures popLayout when only the exit token changes', async () => {
        // base 4d917f4
        const expected = {
            first: {
                // what it is placed in is measured after the commit
                rectReads: 1,
                style: {
                    position: 'absolute',
                    inset: '10.0000px auto auto 30.0000px',
                    top: '10.0000px',
                    right: 'auto',
                    bottom: 'auto',
                    left: '30.0000px',
                    width: 40,
                    height: 20,
                    minWidth: '0.0000px',
                    minHeight: '0.0000px',
                    maxWidth: 'none',
                    maxHeight: 'none',
                    margin: '0.0000px',
                    marginTop: '0.0000px',
                    marginRight: '0.0000px',
                    marginBottom: '0.0000px',
                    marginLeft: '0.0000px',
                    boxSizing: 'border-box',
                    pointerEvents: 'none',
                },
            },
            second: {
                rectReads: 2,
                style: {
                    position: 'absolute',
                    inset: '10.0000px auto auto 30.0000px',
                    top: '10.0000px',
                    right: 'auto',
                    bottom: 'auto',
                    left: '30.0000px',
                    width: 40,
                    height: 20,
                    minWidth: '0.0000px',
                    minHeight: '0.0000px',
                    maxWidth: 'none',
                    maxHeight: 'none',
                    margin: '0.0000px',
                    marginTop: '0.0000px',
                    marginRight: '0.0000px',
                    marginBottom: '0.0000px',
                    marginLeft: '0.0000px',
                    boxSizing: 'border-box',
                    pointerEvents: 'none',
                },
            },
        }
        expect(await popTokenTrace()).toEqual(expected)
    })

    it('releases and registers when the same hook attaches a different element', async () => {
        // base 4d917f4
        expect(await replacementTrace()).toEqual([
            'register:1',
            'unregister:1',
            'register:2',
        ])
    })

    it('reuses the control watchdog when maxExit re-arms the same token', async () => {
        // base 4d917f4
        expect(await controlRearmTrace()).toEqual([
            'register',
            'subscribe:1',
            'unsubscribe:1',
            'subscribe:1',
        ])
    })

    it('characterizes control default limit and safeToRemove timing', async () => {
        // base 4d917f4
        expect(await controlDefaultTrace()).toEqual({
            mountLog: ['register:1'],
            safeWhilePresent: ['register:1', 'reportExit:1:0'],
            beforeTenSeconds: ['register:1', 'reportExit:1:0'],
            atTenSeconds: ['register:1', 'reportExit:1:0', 'reportExit:1:1'],
            staleAfterReentry: [
                'register:1',
                'reportExit:1:0',
                'reportExit:1:1',
            ],
            afterUnmount: [
                'register:1',
                'reportExit:1:0',
                'reportExit:1:1',
                'unregister:1',
            ],
        })
    })

    it('uses the latest onExitComplete callback for an exit already in flight', async () => {
        // base 4d917f4
        expect(await latestCallbackTrace()).toEqual(['latest:row'])
    })

    it('filters wait-mode newcomers before child render and touches/commits the scope in order', async () => {
        // base 4d917f4, one line changed by the per-key context values (G2):
        // the last AnimatePresence render (its own state update after `app:c`)
        // changes nothing for the exiting `a`, so `a` keeps its context value
        // and React skips it. The base rebuilt every value on every render and
        // so rendered `a` a third time with identical props and context.
        expect(await waitScopeTrace()).toEqual({
            log: [
                'app:b',
                'scope:touch',
                'scope:touch',
                'scope:touch',
                'render:a:false',
                'layout:a:false',
                'scope:commit',
                'app:c',
                'scope:touch',
                'scope:touch',
                'scope:touch',
                'render:a:false',
                'scope:commit',
                'scope:touch',
                'scope:commit',
            ],
            warnings: [],
        })
    })

    it('keeps usePresence inert outside a PresenceContext', async () => {
        // base 4d917f4
        expect(await outsideContextTrace()).toEqual({
            captured: { isPresent: true },
            controlPresent: true,
            clock: [],
        })
    })

    it('takes a phase-clock subscription along to the new group clock', async () => {
        // what is subscribed goes along when the phase changes clocks
        expect(await phaseClockMemoryTrace()).toEqual({
            first: ['subscribe:1', 'unsubscribe:1'],
            second: [
                'subscribe:1',
                'subscribe:1',
                'unsubscribe:1',
                'subscribe:1',
                'unsubscribe:1',
            ],
            context: ['register:1'],
        })
    })

    it('gates pop style on mode/ref and lays it over the style of an entrance cut short', async () => {
        // base 4d917f4, whose pop dropped the entrance's opacity
        expect(await seamStyleTrace()).toEqual({
            syncStyle: { opacity: 0 },
            missingRefStyle: { opacity: 0 },
            popOverInitial: {
                opacity: 0,
                position: 'absolute',
                inset: '10.0000px auto auto 30.0000px',
                top: '10.0000px',
                right: 'auto',
                bottom: 'auto',
                left: '30.0000px',
                width: 40,
                height: 20,
                minWidth: '0.0000px',
                minHeight: '0.0000px',
                maxWidth: 'none',
                maxHeight: 'none',
                margin: '0.0000px',
                marginTop: '0.0000px',
                marginRight: '0.0000px',
                marginBottom: '0.0000px',
                marginLeft: '0.0000px',
                boxSizing: 'border-box',
                pointerEvents: 'none',
            },
        })
    })

    it('validates usePresence maxExit at the hook seam', async () => {
        // base 4d917f4
        expect(await invalidUsePresenceTrace()).toEqual({
            name: 'RangeError',
            code: 'ANI_INVALID_OPTIONS',
        })
    })

    it('deduplicates phase keys, ignores stale exit completion, and reports the current token once', async () => {
        // base 4d917f4
        expect(await phaseReportTrace()).toEqual({
            exitStarted: ['subscribe:1'],
            sameExit: ['subscribe:1'],
            completed: {
                clock: ['subscribe:1', 'unsubscribe:1'],
                context: ['register:1', 'reportExit:1:1'],
            },
            staleExit: {
                clock: [
                    'subscribe:1',
                    'unsubscribe:1',
                    'subscribe:1',
                    'unsubscribe:1',
                ],
                context: ['register:1', 'reportExit:1:1'],
            },
            enterCounts: {
                beforeSameEnter: 4,
                afterEnterPhase: 5,
                afterSameEnter: 5,
            },
        })
    })

    it('does not let an interrupted enter completion clear the next enter initial style', async () => {
        // base 4d917f4
        expect(await staleEnterStyleTrace()).toEqual({
            firstEnter: { opacity: 0 },
            exit: undefined,
            reenter: { opacity: 0 },
        })
    })

    it('notes changed presence style keys after commit and skips an unchanged style identity', async () => {
        // base 4d917f4
        expect(await ownedWriteTrace()).toEqual([
            [],
            [
                'bottom',
                'boxSizing',
                'height',
                'inset',
                'left',
                'margin',
                'marginBottom',
                'marginLeft',
                'marginRight',
                'marginTop',
                'maxHeight',
                'maxWidth',
                'minHeight',
                'minWidth',
                'opacity',
                'pointerEvents',
                'position',
                'right',
                'top',
                'width',
            ],
            [],
            [
                'bottom',
                'boxSizing',
                'height',
                'inset',
                'left',
                'margin',
                'marginBottom',
                'marginLeft',
                'marginRight',
                'marginTop',
                'maxHeight',
                'maxWidth',
                'minHeight',
                'minWidth',
                'pointerEvents',
                'position',
                'right',
                'top',
                'width',
            ],
        ])
    })
})
