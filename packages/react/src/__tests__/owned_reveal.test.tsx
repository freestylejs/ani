// @vitest-environment jsdom

// A hide that outlasts a microtask disposes an owned object (useOwned); the
// reveal must give the hook a fresh, working instance and rebind the element
// to it, and the element ref that React re-attaches before the owned slot has
// been replaced must bind nothing (its unbind is a no-op). React 19's
// `<Activity mode="hidden">` is the real mechanism: it cleans up layout
// effects and refs on hide and re-runs them on reveal. When the component does
// not render in between (the same element object, so React bails out), the
// effect finds its slot disposed and re-creates it (owned.ts); when it does
// render, the render creates the replacement itself. React 18 has no Activity;
// its Suspense hide re-renders before the effects, which owned_lifecycle.test
// covers.
import * as a from '@freestylejs/ani-core'
import * as react from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { useAniStates, useFollow } from '../ani'
import { createManualClock } from './clock'
import { act, mount } from './helpers'

const Activity = (
    react as unknown as {
        Activity?: react.ComponentType<{
            mode: 'visible' | 'hidden'
            children?: react.ReactNode
        }>
    }
).Activity

afterEach(() => {
    document.body.innerHTML = ''
})

/** A macrotask: the disposal microtask of the hide has long run. */
const tick = () =>
    act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0))
    })

const node = (to: number) =>
    a.ani({ to: { opacity: to }, duration: 1, timing: a.timing.linear() })

type Follower = ReturnType<typeof useFollow<{ translateX: number }>>['follower']
type Machine = ReturnType<
    typeof useAniStates<{
        idle: ReturnType<typeof node>
        active: ReturnType<typeof node>
    }>
>['machine']

/** Counts calls of `bind` on an object without changing what it does. */
function countBinds(target: {
    bind: (...args: never[]) => unknown
}): () => number {
    let count = 0
    const original = target.bind.bind(target)
    target.bind = ((...args: never[]) => {
        count++
        return original(...args)
    }) as typeof target.bind
    return () => count
}

describe.skipIf(Activity === undefined)(
    'a reveal after a hide that outlasted the microtask (React 19 Activity)',
    () => {
        function follow(mc: ReturnType<typeof createManualClock>) {
            const followers: Follower[] = []
            function Box() {
                const { ref, style, follower } = useFollow(
                    { translateX: 0 },
                    { clock: mc.clock }
                )
                followers.push(follower)
                return <div ref={ref} style={style} data-box={true} />
            }
            return { followers, Box }
        }

        function states(mc: ReturnType<typeof createManualClock>) {
            const machines: Machine[] = []
            function Box() {
                const s = useAniStates({
                    initial: 'idle',
                    initialValue: { opacity: 0 },
                    states: { idle: node(0), active: node(1) },
                    clock: mc.clock,
                })
                machines.push(s.machine)
                return (
                    <div ref={s.ref} style={s.style} data-box={true}>
                        {String(s.state)}
                    </div>
                )
            }
            return { machines, Box }
        }

        const A = Activity as NonNullable<typeof Activity>

        it('useFollow: the effect re-creates the disposed slot; the fresh follower is bound and works, the ref bound nothing meanwhile', async () => {
            const mc = createManualClock()
            const { followers, Box } = follow(mc)
            // one element object: React bails out of re-rendering <Box /> when
            // only the mode changes, so the reveal re-runs its effect with no render
            const child = <Box />
            const tree = (mode: 'visible' | 'hidden') => (
                <A mode={mode}>{child}</A>
            )
            const view = await mount(tree('visible'))
            try {
                const first = followers.at(-1) as Follower
                expect(first.disposed).toBe(false)
                await view.rerender(tree('hidden'))
                await tick()
                // the hide outlasted the microtask: the instance is gone
                expect(first.disposed).toBe(true)
                const binds = countBinds(first)
                await view.rerender(tree('visible'))
                await tick()
                const live = followers.at(-1) as Follower
                expect(live).not.toBe(first)
                expect(live.disposed).toBe(false)
                expect(first.disposed).toBe(true)
                // the ref re-attached while the old slot was disposed bound nothing
                expect(binds()).toBe(0)
                // the fresh follower drives the element
                const box = view.container.querySelector<HTMLElement>(
                    '[data-box]'
                ) as HTMLElement
                live.jump({ translateX: 40 })
                await act(async () => {
                    mc.frame(16)
                })
                expect(box.style.transform).toContain('translateX(40px)')
                await view.unmount()
                expect(live.disposed).toBe(true)
                expect(first.disposed).toBe(true)
            } finally {
                document.body.innerHTML = ''
            }
        })

        it('useAniStates: the effect re-creates the disposed slot; the fresh machine is bound and transitions', async () => {
            const mc = createManualClock()
            const { machines, Box } = states(mc)
            const child = <Box />
            const tree = (mode: 'visible' | 'hidden') => (
                <A mode={mode}>{child}</A>
            )
            const view = await mount(tree('visible'))
            try {
                const first = machines.at(-1) as Machine
                expect(first.disposed).toBe(false)
                await view.rerender(tree('hidden'))
                await tick()
                expect(first.disposed).toBe(true)
                const binds = countBinds(first)
                await view.rerender(tree('visible'))
                await tick()
                const live = machines.at(-1) as Machine
                expect(live).not.toBe(first)
                expect(live.disposed).toBe(false)
                expect(binds()).toBe(0)
                const box = view.container.querySelector<HTMLElement>(
                    '[data-box]'
                ) as HTMLElement
                await act(async () => {
                    void live.transitionTo('active')
                })
                await act(async () => {
                    mc.frame(500)
                })
                expect(Number(box.style.opacity)).toBeGreaterThan(0.3)
                await view.unmount()
                expect(live.disposed).toBe(true)
            } finally {
                document.body.innerHTML = ''
            }
        })

        // CP3 fold F-COV1 (found by these rows): when the component renders
        // between the hide and the reveal (a parent re-render gives it a new
        // element), the render creates the replacement slot, and on the reveal
        // React attaches the new element ref in the layout phase, before
        // useOwned's layout effect publishes `committed`. The ref callback
        // tests its own render's slot, so it binds the fresh instance.
        it('useFollow, with a render between hide and reveal: the fresh follower drives the element', async () => {
            const mc = createManualClock()
            const { followers, Box } = follow(mc)
            const tree = (mode: 'visible' | 'hidden') => (
                <A mode={mode}>
                    <Box />
                </A>
            )
            const view = await mount(tree('visible'))
            try {
                await view.rerender(tree('hidden'))
                await tick()
                await view.rerender(tree('visible'))
                await tick()
                const box = view.container.querySelector<HTMLElement>(
                    '[data-box]'
                ) as HTMLElement
                const live = followers.at(-1) as Follower
                live.jump({ translateX: 40 })
                await act(async () => {
                    mc.frame(16)
                })
                expect(box.style.transform).toContain('translateX(40px)')
            } finally {
                await view.unmount()
            }
        })

        it('useAniStates, with a render between hide and reveal: the fresh machine drives the element', async () => {
            const mc = createManualClock()
            const { machines, Box } = states(mc)
            const tree = (mode: 'visible' | 'hidden') => (
                <A mode={mode}>
                    <Box />
                </A>
            )
            const view = await mount(tree('visible'))
            try {
                await view.rerender(tree('hidden'))
                await tick()
                await view.rerender(tree('visible'))
                await tick()
                const box = view.container.querySelector<HTMLElement>(
                    '[data-box]'
                ) as HTMLElement
                await act(async () => {
                    void (machines.at(-1) as Machine).transitionTo('active')
                })
                await act(async () => {
                    mc.frame(500)
                })
                expect(Number(box.style.opacity)).toBeGreaterThan(0.3)
            } finally {
                await view.unmount()
            }
        })
    }
)
