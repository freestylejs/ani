import type { AniValue } from '@freestylejs/ani-core'
import { expectEqual, frames, waitFor } from './assert.ts'

interface Mounted {
    readonly probe: {
        card?: AniValue<{ translateX: number; opacity: number }>
        mounted?: boolean
    }
    unmount(): void
}

/** The server's markup in `#root`, taken over by a framework's `hydrate`. */
export async function hydrated(
    hydrate: (container: HTMLElement) => Mounted
): Promise<void> {
    const container = document.getElementById('root')
    const element = container?.firstElementChild
    if (!container || !(element instanceof HTMLElement))
        throw new Error('the page has no server-rendered markup')
    const before = element.getAttribute('style')
    expectEqual(element.style.transform, 'translateX(0px)', 'server transform')
    expectEqual(element.style.opacity, '0.5', 'server opacity')

    const { probe, unmount } = hydrate(container)
    try {
        await waitFor(() => probe.mounted === true, 2000, 'hydration')
        await frames(3)
        expectEqual(container.firstElementChild === element, true, 'DOM reused')
        expectEqual(element.getAttribute('style'), before, 'inline style')
        const card = probe.card!
        expectEqual(
            await card.to({ translateX: 100, opacity: 1 }).finished,
            'ended'
        )
        expectEqual(
            getComputedStyle(element).transform,
            'matrix(1, 0, 0, 1, 100, 0)'
        )
        expectEqual(element.style.opacity, '1', 'opacity at the goal')
    } finally {
        unmount()
    }
}
