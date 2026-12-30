// @vitest-environment jsdom

// P2 2.B, logic W3: the eight orderings of the adapter's capture/flush
// lifecycle that can still break, each a named case with its expected capture
// and flush counts, on the real engine (jsdom, manual clock). The invariants
// (I4 no capture-less flush, I5 styles restored, I7 silence, captures == flushes)
// are asserted by `violations`; the exact counts pin today's contract.

import {
    type ReactElement,
    type ReactNode,
    StrictMode,
    Suspense,
    startTransition,
} from 'react'
import { createPortal, flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
    createLayoutScope,
    peekRootScope,
    rootScope,
} from '../../../../binding/src/scopes'
import { createManualClock } from '../../../../core/src/testing/index'
import { act, mount } from '../../__tests__/helpers'
import { AnimatePresence, LayoutGroup } from '..'
import {
    type Env,
    listen,
    NestedPresence,
    Participant,
    PresenceParticipant,
    PresenceRow,
    settle,
    tallies,
} from './ordering_harness'
import type { Tally } from './ordering_tally'

vi.mock('@freestylejs/ani-layout/adapter', async (original) => {
    const { wrapLayout } = await import('./ordering_tally')
    return wrapLayout(
        await original<typeof import('@freestylejs/ani-layout/adapter')>()
    )
})

afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
})

interface Run {
    readonly env: Env
    readonly noise: ReturnType<typeof listen>
}

/** One case: a fresh clock, portal host and silence probe; returns what each group saw. */
async function observe(
    body: (run: Run) => Promise<void>
): Promise<{ tallies: Tally[]; noise: string[] }> {
    tallies.length = 0
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const noise = listen([warn, error])
    const host = document.createElement('div')
    document.body.append(host)
    const mc = createManualClock()
    const env: Env = { mc, clock: mc.clock, host, gate: null }
    try {
        await body({ env, noise })
    } finally {
        noise.stop()
        host.remove()
    }
    const seen = tallies.map((t) => ({ ...t, calls: [...t.calls] }))
    warn.mockRestore()
    error.mockRestore()
    if (process.env.ORDERING_TRACE) {
        process.stdout.write(
            `TRACE ${expect.getState().currentTestName}: ${JSON.stringify(seen.map((t) => ({ c: t.captures, f: t.flushes, l: t.captureLess, d: t.afterDispose, calls: t.calls.join(' ') })))}\n`
        )
    }
    return {
        tallies: seen,
        noise: [...noise.console, ...noise.diagnostics],
    }
}

const counts = (t: Tally) => ({
    captures: t.captures,
    flushes: t.flushes,
    captureLess: t.captureLess,
    afterDispose: t.afterDispose,
    adds: t.adds,
})

/** The contract of every live group: balanced, never capture-less, silent. */
function expectClean(seen: { tallies: Tally[]; noise: string[] }): void {
    for (const t of seen.tallies) {
        expect(t.captureLess, t.calls.join(' ')).toBe(0)
        expect(t.afterDispose, t.calls.join(' ')).toBe(0)
    }
    expect(seen.noise).toEqual([])
}

const wrap = (strict: boolean, node: ReactNode): ReactElement =>
    strict ? <StrictMode>{node}</StrictMode> : <>{node}</>

describe('adapter ordering: the eight named risks (logic W3)', () => {
    it.each([
        false,
        true,
    ])('1. a Portal participant after the presence in tree order (strict %s)', async (strict) => {
        // layout effects run in tree order: the presence commits the scope
        // before the portal's participant registers (the shape of L8)
        const seen = await observe(async ({ env }) => {
            const view = await mount(
                wrap(
                    strict,
                    <LayoutGroup clock={env.clock}>
                        <AnimatePresence initial={false}>
                            <PresenceRow key="p" id="P" env={env} />
                        </AnimatePresence>
                        {createPortal(<Participant id="Q" />, env.host)}
                    </LayoutGroup>
                )
            )
            await settle()
            await view.unmount()
            await settle()
        })
        expectClean(seen)
        expect(seen.tallies.map(counts)).toEqual([
            {
                captures: 1,
                flushes: 1,
                captureLess: 0,
                afterDispose: 0,
                adds: 1,
            },
        ])
        const [t] = seen.tallies
        expect(t!.calls.indexOf('capture')).toBeLessThan(
            t!.calls.indexOf('flush')
        )
    })

    it.each([
        false,
        true,
    ])('2. a Suspense reveal registers a participant in a later task (strict %s)', async (strict) => {
        let release: () => void = () => undefined
        const seen = await observe(async ({ env }) => {
            env.gate = new Promise<void>((resolve) => {
                release = resolve
            })
            function Late(): ReactNode {
                if (env.gate) throw env.gate
                return <Participant id="Z" />
            }
            const tree = (
                <LayoutGroup clock={env.clock}>
                    <Participant id="X" />
                    <AnimatePresence initial={false}>
                        <PresenceRow key="p" id="P" env={env} />
                    </AnimatePresence>
                    <Suspense fallback={<i />}>
                        <Late />
                    </Suspense>
                </LayoutGroup>
            )
            const view = await mount(wrap(strict, tree))
            await settle()
            env.gate = null
            release()
            await settle()
            expect(document.querySelector('[data-unit="Z"]')).not.toBeNull()
            await view.unmount()
            await settle()
        })
        expectClean(seen)
        // the mount's capture and flush, then the reveal's own pair
        expect(seen.tallies.map(counts)).toEqual([
            {
                captures: 2,
                flushes: 2,
                captureLess: 0,
                afterDispose: 0,
                adds: 2,
            },
        ])
        const calls = seen.tallies[0]!.calls
        expect(calls.lastIndexOf('capture')).toBeLessThan(
            calls.lastIndexOf('flush')
        )
    })

    describe('3. several LayoutGroups', () => {
        it('a presence under a nested group joins the outer scope: one group, one pair', async () => {
            const seen = await observe(async ({ env }) => {
                const view = await mount(
                    <LayoutGroup clock={env.clock} id="g1">
                        <Participant id="X" />
                        <LayoutGroup id="g2">
                            <AnimatePresence initial={false}>
                                <PresenceRow key="p" id="P" env={env} />
                            </AnimatePresence>
                            <Participant id="Y" />
                        </LayoutGroup>
                    </LayoutGroup>
                )
                await settle()
                await view.unmount()
                await settle()
            })
            expectClean(seen)
            expect(seen.tallies.map(counts)).toEqual([
                {
                    captures: 1,
                    flushes: 1,
                    captureLess: 0,
                    afterDispose: 0,
                    adds: 2,
                },
            ])
        })

        it('the same layoutId in sibling groups lives in two scopes and never pairs', async () => {
            const seen = await observe(async ({ env }) => {
                const view = await mount(
                    <>
                        <LayoutGroup clock={env.clock} id="a">
                            <Participant id="A" layoutId="card" />
                        </LayoutGroup>
                        <LayoutGroup clock={env.clock} id="b">
                            <Participant id="B" layoutId="card" />
                        </LayoutGroup>
                    </>
                )
                await settle()
                await view.unmount()
                await settle()
            })
            // no duplicate-id warning (that needs one scope), no diagnostics
            expectClean(seen)
            expect(seen.tallies.map(counts)).toEqual([
                {
                    captures: 1,
                    flushes: 1,
                    captureLess: 0,
                    afterDispose: 0,
                    adds: 1,
                },
                {
                    captures: 1,
                    flushes: 1,
                    captureLess: 0,
                    afterDispose: 0,
                    adds: 1,
                },
            ])
        })

        it('an element belongs to one live scope: add to a second scope throws', async () => {
            const element = document.createElement('div')
            document.body.append(element)
            const first = createLayoutScope({
                clock: createManualClock().clock,
            })
            const second = createLayoutScope({
                clock: createManualClock().clock,
            })
            first.add(element, {})
            expect(() => second.add(element, {})).toThrow()
            first.dispose()
            second.dispose()
        })
    })

    it.each([
        false,
        true,
    ])('4. recreate() right after a mount whose initial capture is pending (strict %s)', async (strict) => {
        // two commits in one task: the second changes a scope option, so the
        // scope is re-created while the first commit's initial capture and
        // flush are still queued microtasks
        const seen = await observe(async ({ env }) => {
            const container = document.createElement('div')
            document.body.append(container)
            const root = createRoot(container)
            const tree = (threshold: number) =>
                wrap(
                    strict,
                    <LayoutGroup clock={env.clock} threshold={threshold}>
                        <Participant id="X" />
                        <Participant id="Y" />
                    </LayoutGroup>
                )
            act(() => {
                root.render(tree(1))
            })
            act(() => {
                root.render(tree(2))
            })
            await settle()
            await act(async () => {
                root.unmount()
            })
            await settle()
            container.remove()
        })
        expectClean(seen)
        // the replacement group owns the mount's capture before its first flush
        const last = seen.tallies.at(-1)!
        // the replacement registers each participant once, replayed refs included
        expect(last.adds, last.calls.join(' ')).toBe(2)
        expect(last.captures, last.calls.join(' ')).toBe(last.flushes)
        expect(last.flushes, last.calls.join(' ')).toBeGreaterThan(0)
        expect(last.calls.indexOf('capture')).toBeLessThan(
            last.calls.indexOf('flush')
        )
    })

    it.each([
        false,
        true,
    ])('4b. a scope re-created in a later commit owes its re-added participants a capture (J26 shape, strict %s)', async (strict) => {
        // J26 on the browser tier: a mounted, settled group whose scope option
        // changes in a later commit. The core group is re-created and every
        // participant re-added, and the commit queues its flush with no capture
        // owed by the mount any more: before D10 that flush was capture-less
        // (a development warning no React app can obey, `capture-less-flush`).
        const seen = await observe(async ({ env }) => {
            const tree = (maxDuration: number) =>
                wrap(
                    strict,
                    <LayoutGroup
                        clock={env.clock}
                        reducedMotion={{ maxDuration }}
                    >
                        <Participant id="X" />
                        <Participant id="Y" />
                    </LayoutGroup>
                )
            const view = await mount(tree(0.1))
            await settle()
            await view.rerender(tree(0.2))
            await settle()
            await view.unmount()
            await settle()
        })
        expectClean(seen)
        // the replaced group: its own mount pair, plus the capture the changing
        // commit's render took before the scope was re-created (open, never
        // flushed: that group is disposed)
        expect(counts(seen.tallies[0]!)).toMatchObject({ flushes: 1, adds: 2 })
        // the re-created group: re-added participants, one capture, one flush
        expect(counts(seen.tallies[1]!)).toEqual({
            captures: 1,
            flushes: 1,
            captureLess: 0,
            afterDispose: 0,
            adds: 2,
        })
        const last = seen.tallies[1]!
        expect(last.calls.indexOf('capture')).toBeLessThan(
            last.calls.indexOf('flush')
        )
    })

    describe('5. nested presence: the outer unmount drains the members while a run is queued', () => {
        it('React: a commit and the unmount of the whole tree in one task', async () => {
            const seen = await observe(async ({ env }) => {
                const container = document.createElement('div')
                document.body.append(container)
                const root = createRoot(container)
                const tree = (n: number) => (
                    <LayoutGroup clock={env.clock}>
                        <Participant id="X" data-n={n} />
                        <AnimatePresence initial={false}>
                            <PresenceRow key="outer" id="outer" env={env} />
                        </AnimatePresence>
                        <AnimatePresence initial={false}>
                            <NestedPresence key="nested" env={env} />
                        </AnimatePresence>
                    </LayoutGroup>
                )
                await act(async () => {
                    root.render(tree(0))
                })
                // both commits run before any microtask: the second queues a
                // flush, the unmount drains the members before it can run
                act(() => {
                    flushSync(() => root.render(tree(1)))
                    flushSync(() => root.unmount())
                })
                await settle()
                container.remove()
            })
            expectClean(seen)
        })

        it('scope: the implicit root empties (onEmpty) while its commit run is queued', async () => {
            const seen = await observe(async ({ env }) => {
                const element = document.createElement('div')
                document.body.append(element)
                const scope = rootScope(env.clock, document)
                const remove = scope.add(element, {})
                scope.commit()
                await settle()
                // one task: the last participant leaves, then a commit queues its run
                remove()
                scope.touch()
                scope.commit()
                await settle()
                element.remove()
                expect(peekRootScope(env.clock, document)).toBeUndefined()
            })
            expectClean(seen)
            expect(seen.tallies.map((t) => [t.captures, t.flushes])).toEqual([
                [2, 2],
            ])
        })
    })

    it('6. a group created by a later participant after a presence-only mount', async () => {
        const seen = await observe(async ({ env }) => {
            const tree = (withParticipant: boolean) => (
                <LayoutGroup clock={env.clock}>
                    <AnimatePresence initial={false}>
                        <PresenceRow key="p" id="P" env={env} />
                    </AnimatePresence>
                    {withParticipant && <Participant id="X" />}
                </LayoutGroup>
            )
            const view = await mount(tree(false))
            await settle()
            // a presence knows no participant: it creates no empty group
            expect(tallies).toHaveLength(0)
            await view.rerender(tree(true))
            await settle()
            await view.unmount()
            await settle()
        })
        expectClean(seen)
        expect(seen.tallies.map(counts)).toEqual([
            {
                captures: 1,
                flushes: 1,
                captureLess: 0,
                afterDispose: 0,
                adds: 1,
            },
        ])
        const [t] = seen.tallies
        expect(t!.calls.indexOf('capture')).toBeLessThan(
            t!.calls.indexOf('flush')
        )
    })

    it('7. an abandoned concurrent render keeps its capture and spends none extra', async () => {
        let release: () => void = () => undefined
        let suspendAt = -1
        const seen = await observe(async ({ env }) => {
            const gate = new Promise<void>((resolve) => {
                release = resolve
            })
            function Child({ n }: { n: number }): ReactNode {
                if (n === suspendAt) throw gate
                return null
            }
            const tree = (n: number) => (
                <LayoutGroup clock={env.clock}>
                    <Suspense fallback={<i />}>
                        <Participant id="X" data-n={n} />
                        <Child n={n} />
                    </Suspense>
                </LayoutGroup>
            )
            const container = document.createElement('div')
            document.body.append(container)
            const root = createRoot(container)
            await act(async () => {
                root.render(tree(0))
            })
            await settle()
            expect(tallies[0]).toMatchObject({ captures: 1, flushes: 1 })
            suspendAt = 1
            // a transition render touches the scope, then suspends: abandoned
            await act(async () => {
                startTransition(() => {
                    root.render(tree(1))
                })
            })
            await settle()
            // the render's capture stays open; nothing flushed for an uncommitted render
            expect(tallies[0]).toMatchObject({
                captures: 2,
                flushes: 1,
                open: true,
            })
            suspendAt = -1
            release()
            await settle()
            await act(async () => {
                root.unmount()
            })
            await settle()
            container.remove()
        })
        expectClean(seen)
        // the open capture was the committed render's before-box: one more pair, no orphan
        expect(seen.tallies.map((t) => [t.captures, t.flushes])).toEqual([
            [2, 2],
        ])
    })

    describe('8. an entering child in a later commit under wait / popLayout', () => {
        it.each(['wait', 'popLayout'] as const)('mode %s', async (mode) => {
            const seen = await observe(async ({ env }) => {
                const tree = (key: string) => (
                    <LayoutGroup clock={env.clock}>
                        <Participant id="X" />
                        <AnimatePresence initial={false} mode={mode}>
                            <PresenceParticipant key={key} id={key} env={env} />
                        </AnimatePresence>
                    </LayoutGroup>
                )
                const view = await mount(tree('a'))
                await settle()
                await view.rerender(tree('b'))
                // the exit completes on the manual clock; for `wait`, `b` enters
                // only in the commit after it
                for (let frame = 0; frame < 30; frame++) {
                    await act(async () => {
                        env.mc.frame(16)
                    })
                }
                await settle()
                expect(
                    document.querySelector('[data-unit="b"]'),
                    mode
                ).not.toBeNull()
                await view.unmount()
                await settle()
            })
            expectClean(seen)
            for (const t of seen.tallies) {
                expect(t.captures, t.calls.join(' ')).toBe(t.flushes)
            }
        })
    })
})
