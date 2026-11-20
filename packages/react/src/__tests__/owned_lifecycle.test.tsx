// @vitest-environment jsdom

import { StrictMode, Suspense, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useFollow } from '../ani/use_follow'
import { useTimeline } from '../ani/use_timeline'
import { createManualClock } from './clock'
import { act, mount } from './helpers'

/** A disposable that counts what happened to it. */
class Probe {
    static created: Probe[] = []
    disposals = 0
    constructor(readonly label: string) {
        Probe.created.push(this)
    }
    dispose(): void {
        this.disposals++
    }
}

/**
 * Records the instance each effect run sees: the commit decides (useOwned), so
 * the committed identity is what is asserted, never a render candidate. Under
 * StrictMode React 19 renders twice with the first render's state; React 18
 * keeps the second render's, so render-time candidates differ by version.
 */
function Owner({ label, seen }: { label: string; seen: Probe[] }) {
    const probe = useTimeline(() => new Probe(label), [label])
    useEffect(() => {
        seen.push(probe)
    }, [probe, seen])
    return null
}

describe('useOwned lifecycle (S2)', () => {
    beforeEach(() => {
        Probe.created = []
    })
    afterEach(() => {
        document.body.innerHTML = ''
        vi.restoreAllMocks()
    })

    it('StrictMode: set/jump from a mount effect reach one live follower, no ANI_DEV_DISPOSED_USE', async () => {
        const warn = vi
            .spyOn(console, 'warn')
            .mockImplementation(() => undefined)
        const error = vi
            .spyOn(console, 'error')
            .mockImplementation(() => undefined)
        const mc = createManualClock()
        const seen: unknown[] = []
        let live: ReturnType<typeof useFollow<{ x: number }>>['follower']
        function C() {
            const { follower } = useFollow({ x: 0 }, { clock: mc.clock })
            useEffect(() => {
                // the effect replays under StrictMode: both runs use the
                // committed follower (render candidates differ on React 18)
                live = follower
                seen.push(follower)
                follower.jump({ x: 42 })
                void follower.set({ x: 100 })
            }, [follower])
            return null
        }
        const view = await mount(
            <StrictMode>
                <C />
            </StrictMode>
        )
        expect(new Set(seen).size).toBe(1)
        expect(live!.disposed).toBe(false)
        // the mount-time jump survived the replay: the motion toward 100 started from 42
        expect(live!.value.x).toBeGreaterThanOrEqual(42)
        expect(live!.target.x).toBe(100)
        const messages = [...warn.mock.calls, ...error.mock.calls].map((c) =>
            String(c[0])
        )
        expect(
            messages.filter((m) => m.includes('ANI_DEV_DISPOSED_USE'))
        ).toEqual([])
        await view.unmount()
        expect(live!.disposed).toBe(true)
    })

    it('StrictMode keeps one instance and disposes it once, after the unmount', async () => {
        const seen: Probe[] = []
        const view = await mount(
            <StrictMode>
                <Owner label="a" seen={seen} />
            </StrictMode>
        )
        // StrictMode double-invokes the state initializer (and React 18 keeps
        // the second render's candidate): every discarded candidate is never
        // committed and never disposed (factories are discard-safe)
        expect(new Set(seen).size).toBe(1)
        const committed = seen[0]!
        const discarded = Probe.created.filter((p) => p !== committed)
        expect(committed.disposals).toBe(0)
        await view.unmount()
        expect(committed.disposals).toBe(1)
        expect(discarded.map((p) => p.disposals)).toEqual(
            discarded.map(() => 0)
        )
    })

    it('an unmount disposes after one microtask, not synchronously', async () => {
        const container = document.createElement('div')
        document.body.append(container)
        const root = createRoot(container)
        ;(
            globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
        ).IS_REACT_ACT_ENVIRONMENT = true
        act(() => {
            root.render(<Owner label="a" seen={[]} />)
        })
        act(() => {
            root.unmount()
        })
        expect(Probe.created[0]!.disposals).toBe(0)
        await Promise.resolve()
        expect(Probe.created[0]!.disposals).toBe(1)
    })

    it('a dependency change disposes the previous object synchronously', async () => {
        const container = document.createElement('div')
        document.body.append(container)
        const root = createRoot(container)
        ;(
            globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
        ).IS_REACT_ACT_ENVIRONMENT = true
        act(() => {
            root.render(<Owner label="a" seen={[]} />)
        })
        act(() => {
            root.render(<Owner label="b" seen={[]} />)
        })
        // no microtask has run: the replacement disposed it in its own setup
        expect(Probe.created.map((p) => [p.label, p.disposals])).toEqual([
            ['a', 1],
            ['b', 0],
        ])
        act(() => {
            root.unmount()
        })
        await Promise.resolve()
        expect(Probe.created.map((p) => p.disposals)).toEqual([1, 1])
    })

    it('a hide that outlasts a microtask disposes; the reveal re-creates', async () => {
        let hide: Promise<void> | null = null
        function Gate() {
            if (hide) throw hide
            return null
        }
        const tree = () => (
            <Suspense fallback={null}>
                <Owner label="a" seen={[]} />
                <Gate />
            </Suspense>
        )
        const view = await mount(tree())
        expect(Probe.created).toHaveLength(1)

        let reveal!: () => void
        hide = new Promise<void>((resolve) => {
            reveal = resolve
        })
        await view.rerender(tree())
        // hidden: the layout effect was cleaned up, the disposal is queued
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0))
        })
        expect(Probe.created[0]!.disposals).toBe(1)

        hide = null
        reveal()
        await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0))
        })
        // revealed: a new object, the first one disposed exactly once
        expect(Probe.created.length).toBeGreaterThanOrEqual(2)
        expect(Probe.created[0]!.disposals).toBe(1)
        const live = Probe.created.at(-1)!
        expect(live).not.toBe(Probe.created[0])
        expect(live.disposals).toBe(0)
        await view.unmount()
        expect(live.disposals).toBe(1)
    })
})
