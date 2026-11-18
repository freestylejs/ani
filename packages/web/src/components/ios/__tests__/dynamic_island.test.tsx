// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../core/src/testing/index'
import {
    pointerEvent,
    stubPointerCapture,
} from '../../../../../gesture/src/__tests__/pointer'
import {
    IosDynamicIsland,
    type IosDynamicIslandActivity,
} from '../ios_dynamic_island'
import { ISLAND_MOTION } from '../island/island_tables'

stubPointerCapture()

let host: HTMLDivElement
let root: Root
let manual: ReturnType<typeof createManualClock>
let changes: IosDynamicIslandActivity[]

beforeEach(() => {
    ;(
        globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    manual = createManualClock()
    changes = []
})
afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    vi.useRealTimers()
})

async function mount(activity?: IosDynamicIslandActivity, strict = false) {
    const island = (
        <IosDynamicIsland
            clock={manual.clock}
            {...(activity ? { defaultActivity: activity } : {})}
            onActivityChange={(next) => changes.push(next)}
        />
    )
    await act(async () =>
        root.render(strict ? <StrictMode>{island}</StrictMode> : island)
    )
}

const q = <T extends Element = HTMLElement>(sel: string) =>
    host.querySelector<T>(sel)!
const activity = () => q('[data-activity]').getAttribute('data-activity')
const layers = () =>
    [...host.querySelectorAll<HTMLElement>('[data-layer]')].map(
        (el) => el.dataset.layer
    )

async function frames(seconds: number) {
    const n = Math.round(seconds * 120)
    for (let i = 0; i < n; i++) await act(async () => manual.frame(1000 / 120))
}

describe('IosDynamicIsland', () => {
    it('mounts at rest with no animation and draws its outline', async () => {
        await mount('timer')
        expect(activity()).toBe('timer')
        expect(layers()).toEqual(['timer.compact'])
        expect(q('[data-island-pill]').getAttribute('d')).toMatch(/^M /)
        const slot = q('[data-layer="timer.compact"] [data-slot="leading"]')
        expect(Number(slot.style.opacity)).toBe(1)
    })

    it('a row switches the activity; the leaving layer stays until the engine lets it go', async () => {
        await mount()
        await act(async () => q('[data-island-control="timer"]').click())
        expect(changes).toEqual(['timer'])
        await frames(1.5)
        await act(async () => q('[data-island-control="music"]').click())
        expect(layers()).toEqual(['timer.compact', 'music.compact.0'])
        expect(q('[data-layer="timer.compact"]').hasAttribute('inert')).toBe(
            true
        )
        await frames(1.5)
        expect(layers()).toEqual(['music.compact.0'])
    })

    it('rapid switching never unmounts a layer that came back', async () => {
        await mount('timer')
        await act(async () => q('[data-island-control="music"]').click())
        await frames(0.05)
        await act(async () => q('[data-island-control="timer"]').click())
        await frames(1.5)
        expect(layers()).toEqual(['timer.compact'])
        expect(
            Number(
                q('[data-layer="timer.compact"] [data-slot="trailing"]').style
                    .opacity
            )
        ).toBeCloseTo(1, 3)
    })

    it('a tap on Now Playing expands it; Escape collapses it and focus returns to the island', async () => {
        await mount('music')
        await act(async () => q<HTMLButtonElement>('[data-island-hit]').click())
        expect(activity()).toBe('music-expanded')
        expect(
            document.activeElement
                ?.closest('[data-layer]')
                ?.getAttribute('data-layer')
        ).toBe('music.expanded.0')
        expect(q<HTMLButtonElement>('[data-island-hit]').hidden).toBe(true)
        await frames(1)
        await act(async () =>
            document.activeElement!.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
            )
        )
        expect(activity()).toBe('music')
        expect(document.activeElement).toBe(q('[data-island-hit]'))
    })

    it('a press held to the decision expands at longPress after touch-down, even after the lift', async () => {
        await mount('music')
        const hit = q('[data-island-hit]')
        await act(async () =>
            hit.dispatchEvent(
                pointerEvent('pointerdown', 200, 30, manual.clock.now(), {
                    kind: 'touch',
                    id: 3,
                })
            )
        )
        await frames(ISLAND_MOTION.press.decide + 0.02)
        await act(async () =>
            hit.dispatchEvent(
                pointerEvent('pointerup', 200, 30, manual.clock.now(), {
                    kind: 'touch',
                    id: 3,
                })
            )
        )
        expect(activity()).toBe('music')
        await frames(ISLAND_MOTION.longPress - ISLAND_MOTION.press.decide)
        expect(activity()).toBe('music-expanded')
    })

    it('a quick press on the idle island expands nothing', async () => {
        await mount()
        const hit = q('[data-island-hit]')
        expect(hit.getAttribute('aria-hidden')).toBe('true')
        await act(async () =>
            hit.dispatchEvent(
                pointerEvent('pointerdown', 200, 30, manual.clock.now(), {
                    kind: 'touch',
                    id: 4,
                })
            )
        )
        await frames(0.4)
        await act(async () =>
            hit.dispatchEvent(
                pointerEvent('pointerup', 200, 30, manual.clock.now(), {
                    kind: 'touch',
                    id: 4,
                })
            )
        )
        await frames(1)
        expect(activity()).toBe('idle')
        expect(changes).toEqual([])
    })

    it('an incoming call: Accept collapses to the call, Decline dismisses it', async () => {
        await mount('call')
        expect(layers()).toEqual(['call.expanded'])
        const accept = q('[data-island-control="accept"]')
        await act(async () => accept.click())
        expect(activity()).toBe('call-active')
        await frames(1.5)
        await act(async () => q('[data-island-control="call"]').click())
        // the row for the call is already pressed: nothing changes
        expect(activity()).toBe('call-active')
    })

    it('Decline dismisses an incoming call to idle', async () => {
        await mount('call')
        await act(async () => q('[data-island-control="decline"]').click())
        expect(activity()).toBe('idle')
    })

    it('the status bar is hidden under the open island and comes back as it closes', async () => {
        await mount('music-expanded')
        const status = q('.ani-ios-statusbar')
        expect(Number(status.style.opacity)).toBe(0)
        await act(async () =>
            document.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
            )
        )
        await frames(0.05)
        const midway = Number(status.style.opacity)
        await frames(1.2)
        expect(midway).toBeLessThan(1)
        expect(Number(status.style.opacity)).toBe(1)
    })

    it('the split shows the timer in the pill and Now Playing in the capsule; the capsule expands music', async () => {
        await mount('split')
        expect(layers()).toEqual(['timer.attached', 'music.bubble.0'])
        expect(q<HTMLButtonElement>('[data-island-bubble-hit]').hidden).toBe(
            false
        )
        await act(async () =>
            q<HTMLButtonElement>('[data-island-bubble-hit]').click()
        )
        expect(activity()).toBe('music-expanded')
    })

    it('an outside press collapses the expanded island', async () => {
        await mount('music-expanded')
        await act(async () =>
            q('[data-island-scrim]').dispatchEvent(
                pointerEvent('pointerdown', 10, 500, manual.clock.now(), {
                    kind: 'touch',
                    id: 5,
                })
            )
        )
        expect(activity()).toBe('music')
    })

    it('controls change the track in place (a crossfade to the new track layer) and toggle play', async () => {
        await mount('music-expanded')
        await act(async () => q('[data-island-control="next"]').click())
        expect(layers()).toEqual(['music.expanded.0', 'music.expanded.1'])
        await act(async () => q('[data-island-control="play"]').click())
        expect(q('[data-activity]').getAttribute('data-playing')).toBe('false')
        await frames(1.5)
        expect(layers()).toEqual(['music.expanded.1'])
    })

    it('announces the activity politely and works under StrictMode', async () => {
        await mount('timer', true)
        expect(q('[aria-live="polite"]').textContent).toBe('Timer')
        await act(async () => q('[data-island-control="music"]').click())
        await frames(1.5)
        expect(layers()).toEqual(['music.compact.0'])
        expect(q('[aria-live="polite"]').textContent).toBe('Now Playing')
    })

    it('the timer counts down and only the changed digit turns over', async () => {
        await mount('timer')
        expect(
            q('[data-island-number]').getAttribute('data-island-number')
        ).toBe('5:00')
        manual.advance(1000)
        await act(async () => vi.advanceTimersByTime(1000))
        expect(
            q('[data-island-number]').getAttribute('data-island-number')
        ).toBe('4:59')
        expect(
            host.querySelectorAll('.ani-island-char.is-turning')
        ).toHaveLength(3)
        await frames(0.6)
        expect(
            host.querySelectorAll('.ani-island-char.is-turning')
        ).toHaveLength(0)
        manual.advance(1000)
        await act(async () => vi.advanceTimersByTime(1000))
        expect(
            host.querySelectorAll('.ani-island-char.is-turning')
        ).toHaveLength(1)
    })

    it('unmounting leaves the clock idle', async () => {
        await mount('music')
        await act(async () => q('[data-island-control="timer"]').click())
        await frames(0.1)
        await act(async () => root.unmount())
        await act(async () => {
            await Promise.resolve()
        })
        root = createRoot(host)
        await frames(0.2)
        expect(manual.clock.size).toBe(0)
    })
})
