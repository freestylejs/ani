// @vitest-environment jsdom

import type {
    LayoutContextValue,
    PresenceContextValue,
} from '@freestylejs/ani-binding'
import { type Clock, defaultClock } from '@freestylejs/ani-core'
import { ExitWatchdog } from '@freestylejs/ani-layout/adapter'
import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '../../../__tests__/helpers'
import { LayoutContext, PresenceContext } from '../../context'
import { usePresenceControl } from '../../presence/use_presence_control'
import {
    createLoggedManualClock,
    createPresenceContextSpy,
    fakePresenceContext,
} from './support'

interface ProbeProps {
    presence: PresenceContextValue
    clock?: Clock | undefined
    maxExit?: number | undefined
}

let latestControl: ReturnType<typeof usePresenceControl> | undefined

function layoutValue(clock: Clock): LayoutContextValue {
    return {
        scope: {} as LayoutContextValue['scope'],
        presenceClock: clock,
        namespace: undefined,
        motion: undefined,
    }
}

function Probe({ maxExit }: Pick<ProbeProps, 'maxExit'>): null {
    latestControl = usePresenceControl(
        maxExit === undefined ? undefined : { maxExit }
    )
    return null
}

function App({ presence, clock, maxExit }: ProbeProps) {
    return (
        <LayoutContext.Provider value={clock ? layoutValue(clock) : null}>
            <PresenceContext.Provider value={presence}>
                <Probe maxExit={maxExit} />
            </PresenceContext.Provider>
        </LayoutContext.Provider>
    )
}

afterEach(() => {
    latestControl = undefined
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

describe('usePresenceControl seam', () => {
    it('registers once across rerenders and unregisters that registration on unmount', async () => {
        const context = createPresenceContextSpy()
        const view = await mount(<App presence={context.value} />)

        expect(context.log).toEqual(['register:1'])
        await view.rerender(<App presence={context.value} />)
        expect(context.log).toEqual(['register:1'])

        await view.unmount()
        expect(context.log).toEqual(['register:1', 'unregister:1'])
    })

    it('stays registered as StrictMode replays its effects', async () => {
        const context = createPresenceContextSpy()
        const view = await mount(
            <StrictMode>
                <App presence={context.value} />
            </StrictMode>
        )
        expect(context.log).toEqual(['register:1'])

        await view.unmount()
        expect(context.log).toEqual(['register:1', 'unregister:1'])
    })

    it('reuses the joined watchdog for the same token, then a new token joins the new group clock', async () => {
        const a = createLoggedManualClock()
        const b = createLoggedManualClock()
        const context = createPresenceContextSpy({ present: false, token: 1 })
        const view = await mount(
            <App presence={context.value} clock={a.manual.clock} maxExit={1} />
        )

        expect(a.log).toEqual(['subscribe:1'])
        expect(b.log).toEqual([])

        await view.rerender(
            <App presence={context.value} clock={b.manual.clock} maxExit={2} />
        )
        expect(a.log).toEqual(['subscribe:1', 'unsubscribe:1', 'subscribe:1'])
        expect(b.log).toEqual([])

        const tokenTwo = fakePresenceContext({
            ...context.value,
            present: false,
            token: 2,
        })
        await view.rerender(
            <App presence={tokenTwo} clock={b.manual.clock} maxExit={2} />
        )
        expect(a.log).toEqual([
            'subscribe:1',
            'unsubscribe:1',
            'subscribe:1',
            'unsubscribe:1',
        ])
        expect(b.log).toEqual(['subscribe:1'])

        await view.unmount()
        expect(b.log).toEqual(['subscribe:1', 'unsubscribe:1'])
    })
    it('a safeToRemove callback reports only the token from its render', async () => {
        const context = createPresenceContextSpy({ present: false, token: 1 })
        const view = await mount(
            <App presence={context.value} maxExit={Infinity} />
        )
        const stale = latestControl!.safeToRemove

        const tokenTwo = fakePresenceContext({
            ...context.value,
            present: false,
            token: 2,
        })
        await view.rerender(<App presence={tokenTwo} maxExit={Infinity} />)
        const current = latestControl!.safeToRemove

        stale()
        expect(context.log).toEqual(['register:1'])

        current()
        expect(context.log).toEqual(['register:1', 'reportExit:1:2'])

        await view.unmount()
        expect(context.log).toEqual([
            'register:1',
            'reportExit:1:2',
            'unregister:1',
        ])
    })

    it('uses the default clock and the default 10 second watchdog limit', async () => {
        const subscribed: ExitWatchdog[] = []
        vi.spyOn(defaultClock, 'subscribe').mockImplementation((animatable) => {
            if (animatable instanceof ExitWatchdog) subscribed.push(animatable)
        })
        const unsubscribe = vi
            .spyOn(defaultClock, 'unsubscribe')
            .mockImplementation(() => undefined)
        const context = createPresenceContextSpy({ present: false, token: 7 })
        const view = await mount(<App presence={context.value} />)

        expect(subscribed).toHaveLength(1)
        const watchdog = subscribed[0]!

        watchdog.update(9)
        expect(context.log).toEqual(['register:1'])

        watchdog.update(1)
        expect(context.log).toEqual(['register:1', 'reportExit:1:7'])
        expect(unsubscribe).toHaveBeenCalledWith(watchdog)

        await view.unmount()
    })
    it('unmount disarms an active watchdog and unregisters the registrant', async () => {
        const clock = createLoggedManualClock()
        const context = createPresenceContextSpy({ present: false, token: 3 })
        const view = await mount(
            <App
                presence={context.value}
                clock={clock.manual.clock}
                maxExit={5}
            />
        )

        expect(clock.log).toEqual(['subscribe:1'])
        expect(context.log).toEqual(['register:1'])

        await view.unmount()

        expect(clock.log).toEqual(['subscribe:1', 'unsubscribe:1'])
        expect(context.log).toEqual(['register:1', 'unregister:1'])
    })

    it('safeToRemove disarms an armed watchdog before it can report again', async () => {
        const clock = createLoggedManualClock()
        const reports: Array<readonly [number, number]> = []
        const context = fakePresenceContext({
            token: 3,
            present: false,
            register: () => 9,
            reportExit: (id, token) => reports.push([id, token]),
        })
        const view = await mount(
            <App presence={context} clock={clock.manual.clock} maxExit={0.02} />
        )

        latestControl!.safeToRemove()
        clock.manual.frames(3, 16)

        expect(reports).toEqual(
            // base 4d917f4
            [[9, 3]]
        )

        await view.unmount()
    })
})
