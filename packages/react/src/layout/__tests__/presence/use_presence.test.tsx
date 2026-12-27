// @vitest-environment jsdom

import type {
    LayoutContextValue,
    PresenceContextValue,
} from '@freestylejs/ani-binding'
import type { Clock } from '@freestylejs/ani-core'
import * as a from '@freestylejs/ani-core'
import type {
    PresenceExitResult,
    PresenceHandle,
} from '@freestylejs/ani-layout'
import * as layout from '@freestylejs/ani-layout'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PresencePhaseClock } from '../../../../../binding/src/phase_clock'
import { act, mount } from '../../../__tests__/helpers'
import { LayoutContext, PresenceContext } from '../../context'
import {
    type UsePresenceResult,
    usePresence,
} from '../../presence/use_presence'
import { createLoggedManualClock, fakePresenceContext } from './support'

const motion = {
    present: { opacity: 1 },
    exit: a.ani({
        to: { opacity: 0 },
        duration: 0.2,
        timing: a.timing.linear(),
    }),
}

let latest: UsePresenceResult<HTMLElement> | undefined

function layoutValue(clock: Clock): LayoutContextValue {
    return {
        scope: {} as LayoutContextValue['scope'],
        presenceClock: clock,
        namespace: undefined,
        motion: undefined,
    }
}

function Probe(): null {
    latest = usePresence(motion)
    return null
}

function App({
    presence,
    clock,
}: {
    presence: PresenceContextValue
    clock?: Clock | undefined
}) {
    return (
        <LayoutContext.Provider value={clock ? layoutValue(clock) : null}>
            <PresenceContext.Provider value={presence}>
                <Probe />
            </PresenceContext.Provider>
        </LayoutContext.Provider>
    )
}

function fakeHandle(exit?: () => Promise<PresenceExitResult>): PresenceHandle {
    let disposed = false
    return {
        phase: 'present',
        enter: vi.fn(async () => 'ended' as const),
        exit: vi.fn(exit ?? (async () => 'exited' as const)),
        dispose: vi.fn(() => {
            disposed = true
        }),
        get disposed() {
            return disposed
        },
    }
}

function deferred<T>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>((done) => {
        resolve = done
    })
    return { promise, resolve }
}

afterEach(() => {
    latest = undefined
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

describe('usePresence seam', () => {
    it('registers the attached element document, keeps the same element, and releases before replacing it', async () => {
        const documents: Array<Document | undefined> = []
        const unregistered: number[] = []
        let nextId = 0
        const context = fakePresenceContext({
            register: (doc) => {
                documents.push(doc)
                return ++nextId
            },
            unregister: (id) => unregistered.push(id),
        })
        const firstHandle = fakeHandle()
        const secondHandle = fakeHandle()
        const create = vi
            .spyOn(layout, 'createPresence')
            .mockReturnValueOnce(firstHandle)
            .mockReturnValueOnce(secondHandle)
        const view = await mount(<App presence={context} />)
        const first = document.createElement('div')
        const second = document.createElement('div')

        await act(async () => latest!.ref(first))
        expect(create).toHaveBeenCalledTimes(1)
        expect(documents).toEqual([first.ownerDocument])

        await act(async () => latest!.ref(first))
        expect(create).toHaveBeenCalledTimes(1)
        expect(documents).toEqual([first.ownerDocument])

        await act(async () => latest!.ref(second))
        expect(firstHandle.dispose).toHaveBeenCalledTimes(1)
        expect(unregistered).toEqual([1])
        expect(create).toHaveBeenCalledTimes(2)
        expect(documents).toEqual([first.ownerDocument, second.ownerDocument])

        await act(async () => {
            latest!.ref(null)
            await Promise.resolve()
        })
        expect(secondHandle.dispose).toHaveBeenCalledTimes(1)
        expect(unregistered).toEqual([1, 2])

        await view.unmount()
    })

    it('deduplicates a phase key and reports only exited or timeout results', async () => {
        const first = deferred<PresenceExitResult>()
        const second = deferred<PresenceExitResult>()
        const third = deferred<PresenceExitResult>()
        const handle = fakeHandle(
            vi
                .fn()
                .mockReturnValueOnce(first.promise)
                .mockReturnValueOnce(second.promise)
                .mockReturnValueOnce(third.promise)
        )
        vi.spyOn(layout, 'createPresence').mockReturnValue(handle)
        const reports: Array<readonly [number, number]> = []
        const base = fakePresenceContext({
            register: () => 7,
            reportExit: (id, token) => reports.push([id, token]),
        })
        const value = (token: number): PresenceContextValue => ({
            ...base,
            present: false,
            willEnter: false,
            token,
        })
        const view = await mount(<App presence={{ ...base, present: true }} />)
        await act(async () => latest!.ref(document.createElement('div')))

        await view.rerender(<App presence={value(1)} />)
        expect(handle.exit).toHaveBeenCalledTimes(1)
        await view.rerender(<App presence={value(1)} />)
        expect(handle.exit).toHaveBeenCalledTimes(1)
        first.resolve('interrupted')
        await act(async () => first.promise)
        expect(reports).toEqual([])

        await view.rerender(<App presence={value(2)} />)
        second.resolve('exited')
        await act(async () => second.promise)
        expect(reports).toEqual([[7, 2]])

        await view.rerender(<App presence={value(3)} />)
        third.resolve('timeout')
        await act(async () => third.promise)
        expect(reports).toEqual([
            [7, 2],
            [7, 3],
        ])

        await view.unmount()
    })
    it('ignores a stale exit completion after the handle is replaced', async () => {
        const stale = deferred<PresenceExitResult>()
        const current = deferred<PresenceExitResult>()
        const firstHandle = fakeHandle(() => stale.promise)
        const secondHandle = fakeHandle(() => current.promise)
        vi.spyOn(layout, 'createPresence')
            .mockReturnValueOnce(firstHandle)
            .mockReturnValueOnce(secondHandle)
        const reports: Array<readonly [number, number]> = []
        let nextId = 0
        const base = fakePresenceContext({
            register: () => ++nextId,
            reportExit: (id, token) => reports.push([id, token]),
        })
        const view = await mount(<App presence={base} />)
        await act(async () => latest!.ref(document.createElement('div')))

        await view.rerender(
            <App presence={{ ...base, present: false, token: 1 }} />
        )
        expect(firstHandle.exit).toHaveBeenCalledTimes(1)

        await act(async () => latest!.ref(document.createElement('div')))
        expect(firstHandle.dispose).toHaveBeenCalledTimes(1)

        stale.resolve('exited')
        await act(async () => stale.promise)
        expect(reports).toEqual([])

        current.resolve('interrupted')
        await view.unmount()
    })

    it('starts the current phase on a newly attached handle without a context change', async () => {
        const stale = deferred<PresenceExitResult>()
        const replacement = deferred<PresenceExitResult>()
        const firstHandle = fakeHandle(() => stale.promise)
        const secondHandle = fakeHandle(() => replacement.promise)
        vi.spyOn(layout, 'createPresence')
            .mockReturnValueOnce(firstHandle)
            .mockReturnValueOnce(secondHandle)
        const reports: Array<readonly [number, number]> = []
        let nextId = 0
        const context = fakePresenceContext({
            present: false,
            token: 9,
            register: () => ++nextId,
            reportExit: (id, token) => reports.push([id, token]),
        })
        let replace!: () => void
        function BoundProbe() {
            const [replacement, setReplacement] = useState(false)
            replace = () => setReplacement(true)
            const presence = usePresence(motion)
            return replacement ? (
                <span ref={presence.ref} />
            ) : (
                <div ref={presence.ref} />
            )
        }
        function BoundApp() {
            return (
                <PresenceContext.Provider value={context}>
                    <BoundProbe />
                </PresenceContext.Provider>
            )
        }
        const view = await mount(<BoundApp />)
        expect(firstHandle.exit).toHaveBeenCalledTimes(1)

        await act(async () => replace())
        expect(firstHandle.dispose).toHaveBeenCalledTimes(1)
        expect(secondHandle.exit).toHaveBeenCalledTimes(1)

        stale.resolve('exited')
        await act(async () => stale.promise)
        expect(reports).toEqual([])

        replacement.resolve('exited')
        await act(async () => replacement.promise)
        expect(reports).toEqual([[2, 9]])
        await view.unmount()
    })

    it('updates the group phase clock only when a new phase key is accepted', async () => {
        const first = createLoggedManualClock()
        const second = createLoggedManualClock()
        const context = fakePresenceContext({
            present: true,
            willEnter: false,
            token: 0,
        })
        let phaseClock: PresencePhaseClock | undefined
        vi.spyOn(layout, 'createPresence').mockImplementation(
            (_element, _motion, options) => {
                phaseClock = options?.clock as PresencePhaseClock
                return fakeHandle()
            }
        )
        const view = await mount(
            <App presence={context} clock={first.manual.clock} />
        )
        await act(async () => latest!.ref(document.createElement('div')))

        expect(phaseClock).toBeInstanceOf(PresencePhaseClock)
        expect(phaseClock!.current).toBe(first.manual.clock)

        await view.rerender(
            <App presence={context} clock={second.manual.clock} />
        )
        expect(phaseClock!.current).toBe(first.manual.clock)

        await view.rerender(
            <App
                presence={{ ...context, token: 1 }}
                clock={second.manual.clock}
            />
        )
        expect(phaseClock!.current).toBe(second.manual.clock)

        await view.unmount()
    })

    it('accepts a willEnter-only phase change once', async () => {
        const handle = fakeHandle()
        vi.spyOn(layout, 'createPresence').mockReturnValue(handle)
        const value = (willEnter: boolean): PresenceContextValue =>
            fakePresenceContext({
                token: 4,
                present: true,
                willEnter,
            })

        function PhaseProbe() {
            const presence = usePresence(motion)
            return <div ref={presence.ref} />
        }

        function PhaseApp({ willEnter }: { willEnter: boolean }) {
            return (
                <PresenceContext.Provider value={value(willEnter)}>
                    <PhaseProbe />
                </PresenceContext.Provider>
            )
        }

        const view = await mount(<PhaseApp willEnter={false} />)
        expect(handle.enter).toHaveBeenCalledTimes(
            // base 4d917f4
            0
        )

        await view.rerender(<PhaseApp willEnter={true} />)
        expect(handle.enter).toHaveBeenCalledTimes(
            // base 4d917f4
            1
        )

        await view.rerender(<PhaseApp willEnter={true} />)
        expect(handle.enter).toHaveBeenCalledTimes(
            // base 4d917f4
            1
        )

        await view.unmount()
    })

    it('keeps initial style when a stale enter completion resolves after a newer phase', async () => {
        const first = deferred<a.RunResult>()
        const second = deferred<a.RunResult>()
        const handle = fakeHandle()
        handle.enter = vi
            .fn()
            .mockReturnValueOnce(first.promise)
            .mockReturnValueOnce(second.promise)
        vi.spyOn(layout, 'createPresence').mockReturnValue(handle)
        const enteringMotion = {
            initial: { opacity: 0 },
            present: { opacity: 1 },
            exit: motion.exit,
        }
        let style: ReturnType<typeof usePresence>['style']

        function EnterProbe() {
            const presence = usePresence(enteringMotion)
            style = presence.style
            return <div ref={presence.ref} />
        }

        function EnterApp({ token }: { token: number }) {
            return (
                <PresenceContext.Provider
                    value={fakePresenceContext({
                        token,
                        present: true,
                        willEnter: true,
                    })}
                >
                    <EnterProbe />
                </PresenceContext.Provider>
            )
        }

        const view = await mount(<EnterApp token={0} />)
        expect(style).toEqual(
            // base 4d917f4
            { opacity: 0 }
        )

        await view.rerender(<EnterApp token={1} />)
        expect(handle.enter).toHaveBeenCalledTimes(
            // base 4d917f4
            2
        )

        await act(async () => {
            first.resolve('ended')
            await first.promise
        })
        expect(style).toEqual(
            // base 4d917f4
            { opacity: 0 }
        )

        second.resolve('ended')
        await act(async () => second.promise)
        await view.unmount()
    })
})
