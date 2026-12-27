import { type AniValue, ani } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { useAniEngine } from '@freestylejs/ani-react'
import {
    createElement,
    StrictMode,
    Suspense,
    startTransition,
    useLayoutEffect,
} from 'react'
import { flushSync } from 'react-dom'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { createContainer, expectEqual, waitFor } from './assert.ts'
import { hydrated } from './hydration.ts'
import { Box, type BoxProbe } from './react_box.ts'

// What every framework does alike is in `motion_bindings.ts`.

export const pageOptions = { Hydrate: { ssr: true } }

/** A discarded render must not publish an owner into the committed tree. */
export async function OwnerAbortedRender(): Promise<string> {
    const container = createContainer()
    const root = createRoot(container)
    const mc = createManualClock()
    const second = ani.curve({ duration: 1, ease: 'linear' })
    type Owned = AniValue<{ x: number }>
    let committed: Owned | null = null
    let suspended = 0
    const never = new Promise<void>(() => undefined)
    const created: Array<{
        dep: number
        value: Owned
        commits: number
        disposals: number
    }> = []
    function Owner({ dep, stall }: { dep: number; stall: boolean }) {
        const owned = useAniEngine(() => {
            const value = ani.value({ x: 0 }, { clock: mc.clock })
            const entry = { dep, value, commits: 0, disposals: 0 }
            const dispose = value.dispose.bind(value)
            value.dispose = () => {
                entry.disposals++
                dispose()
            }
            created.push(entry)
            return value
        }, [dep])
        useLayoutEffect(() => {
            committed = owned
            created.find((entry) => entry.value === owned)!.commits++
        }, [owned])
        if (stall) {
            suspended++
            throw never
        }
        return createElement('div', null, String(dep))
    }
    const render = (dep: number, stall: boolean, strict = false) => {
        const tree = createElement(
            Suspense,
            { fallback: 'waiting' },
            createElement(Owner, { dep, stall })
        )
        root.render(strict ? createElement(StrictMode, null, tree) : tree)
    }
    const current = (): Owned => {
        if (!committed) throw new Error('No committed owner')
        return committed
    }
    try {
        flushSync(() => render(0, false))
        const original = current()
        original.to({ x: 100 }, second)
        mc.frames(11, 16)
        const before = original.value.x
        startTransition(() => render(1, true))
        await waitFor(() => suspended > 0, 2000, 'speculative factory ran')
        flushSync(() => render(0, false))
        if (current() !== original)
            throw new Error(
                'Abandoned render replaced the committed active owner'
            )
        expectEqual(
            current().status,
            'PLAYING',
            'aborted update kept execution'
        )
        expectEqual(current().value.x, before)
        mc.frames(5, 16)
        if (!(current().value.x > before))
            throw new Error('The committed value did not go on')
        expectEqual(
            created.find((entry) => entry.value === original)!.disposals,
            0
        )
        flushSync(() => render(2, false))
        if (current() === original)
            throw new Error('Committed dependency change did not replace owner')
        expectEqual(
            created.find((entry) => entry.value === original)!.disposals,
            1
        )
        // Exercise StrictMode re-activation and ordinary committed replacement.
        flushSync(() => render(3, false, true))
        await waitFor(
            () => {
                const entry = created.find(
                    (candidate) => candidate.value === current()
                )
                return entry?.dep === 3 && entry.disposals === 0
            },
            2000,
            'StrictMode owner reconnected'
        )
        current().to({ x: 100 }, second)
        mc.frames(4, 16)
        expectEqual(
            current().status,
            'PLAYING',
            'StrictMode live instance executes'
        )
        flushSync(() => root.unmount())
        // an unmount disposes after one microtask (a StrictMode replay of the
        // same slot cancels it); no frame runs in between
        await Promise.resolve()
        expectEqual(mc.clock.size, 0)
        for (const entry of created) {
            if (entry.commits > 0 && entry.disposals !== 1)
                throw new Error(
                    `Committed owner disposed ${entry.disposals} times`
                )
            // Discarded pure constructors never acquire a clock subscription.
            if (entry.commits === 0 && entry.value.status !== 'IDLE')
                throw new Error('Speculative owner acquired execution')
        }
        return 'Aborted dependency render preserves active owner/progress; committed replacement and StrictMode dispose once; discarded constructors stay inert'
    } finally {
        flushSync(() => root.unmount())
        container.remove()
        mc.clock.dispose()
    }
}

/** A server-rendered card keeps its element and its style, and moves from there. */
export const Hydrate = (): Promise<void> =>
    hydrated((container) => {
        const probe: BoxProbe = {}
        const root = hydrateRoot(container, createElement(Box, { probe }))
        return { probe, unmount: () => flushSync(() => root.unmount()) }
    })
