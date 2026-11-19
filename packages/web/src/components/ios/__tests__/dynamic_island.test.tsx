// @vitest-environment jsdom
import {
    pointerEvent,
    stubPointerCapture,
} from '@freestylejs/ani-gesture/testing'
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../core/src/testing/index'
import {
    IosDynamicIsland,
    type IosDynamicIslandActivity,
} from '../ios_dynamic_island'
import { ISLAND_MOTION } from '../island/island_tables'

let restoreCapture: (() => void) | undefined
beforeEach(() => {
    restoreCapture = stubPointerCapture()
})
afterEach(() => restoreCapture?.())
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

    describe('a cancelled press never acts (J-003)', () => {
        const touch = (target: Element, type: string, id: number) =>
            act(async () =>
                target.dispatchEvent(
                    pointerEvent(type, 200, 30, manual.clock.now(), {
                        kind: 'touch',
                        id,
                    })
                )
            )
        it.each([
            ['before the decision', 0.05],
            ['after the decision, before the expansion', 0.13],
        ])('cancelled %s: no expansion, and the swell comes back', async (_, at) => {
            await mount('music')
            const hit = q('[data-island-hit]')
            const rest = q('[data-island-pill]').getAttribute('d')
            await touch(hit, 'pointerdown', 11)
            await frames(at)
            expect(q('[data-island-pill]').getAttribute('d')).not.toBe(rest)
            await touch(hit, 'pointercancel', 11)
            // Past the expansion's time and the overdamped return's tail.
            await frames(1.5)
            expect(activity()).toBe('music')
            expect(changes).toEqual([])
            expect(q('[data-island-pill]').getAttribute('d')).toBe(rest)
        })

        /** The pill's drawn width, from its outline's x coordinates. */
        const pillWidth = () => {
            const n = (q('[data-island-pill]').getAttribute('d') ?? '')
                .match(/-?\d+(?:\.\d+)?/g)!
                .map(Number)
            const xs = n.filter((_, i) => i % 2 === 0)
            return Math.max(...xs) - Math.min(...xs)
        }

        it('a press that slides off before the decision fails (slop): its swell turns back at once, not at the tap’s return', async () => {
            const run = async (slide: boolean) => {
                await mount('music')
                const hit = q('[data-island-hit]')
                await touch(hit, 'pointerdown', 14)
                await frames(0.05)
                if (slide)
                    await act(async () =>
                        hit.dispatchEvent(
                            pointerEvent(
                                'pointermove',
                                230,
                                30,
                                manual.clock.now(),
                                {
                                    kind: 'touch',
                                    id: 14,
                                }
                            )
                        )
                    )
                else await touch(hit, 'pointerup', 14)
                await frames(0.15)
                const at = pillWidth()
                await frames(1.5)
                const rest = pillWidth()
                expect(activity()).toBe('music')
                await act(async () => root.render(null))
                return { at, rest }
            }
            const tap = await run(false)
            const slid = await run(true)
            // A tap is still swollen at 0.2 s (it turns back at 0.22 s); the
            // failed press is on its way back already.
            expect(tap.at - tap.rest).toBeGreaterThan(1)
            expect(slid.at).toBeLessThan(tap.at - 0.5)
            expect(changes).toEqual([])
        })

        it('a new press owns the swell: the last press’s scheduled return does not cut it short', async () => {
            // Nothing to expand on the timer: a press swells and turns back on timers.
            await mount('timer')
            const hit = q('[data-island-hit]')
            await touch(hit, 'pointerdown', 31)
            await frames(0.05)
            await touch(hit, 'pointerup', 31)
            await frames(0.1)
            await touch(hit, 'pointerdown', 32)
            // Past the first press's returns (0.22 s and 0.236 s after it).
            await frames(0.13)
            const before = pillWidth()
            await frames(0.02)
            expect(pillWidth()).toBeGreaterThanOrEqual(before - 1e-6)
            await touch(hit, 'pointerup', 32)
        })

        it('a press after a cancelled one is not expanded by the old press’s timer', async () => {
            await mount('music')
            const hit = q('[data-island-hit]')
            await touch(hit, 'pointerdown', 12)
            await frames(0.13)
            await touch(hit, 'pointercancel', 12)
            await frames(0.02)
            await touch(hit, 'pointerdown', 13)
            await frames(0.02)
            await touch(hit, 'pointerup', 13)
            // Past the first press's 0.216 s: nothing expands.
            await frames(0.4)
            expect(activity()).toBe('music')
            expect(changes).toEqual([])
        })
    })

    it('the capsule swells itself, not the pill (J-007); lift and cancel bring it back', async () => {
        await mount('split')
        const pill = () => q('[data-island-pill]').getAttribute('d')
        const bubble = () => q('[data-island-bubble]').getAttribute('d')
        const restPill = pill()
        const restBubble = bubble()
        const capsule = q('[data-island-bubble-hit]')
        const touch = (type: string, id: number) =>
            act(async () =>
                capsule.dispatchEvent(
                    pointerEvent(type, 300, 30, manual.clock.now(), {
                        kind: 'touch',
                        id,
                    })
                )
            )
        await touch('pointerdown', 21)
        await frames(0.05)
        expect(bubble()).not.toBe(restBubble)
        expect(pill()).toBe(restPill)
        await touch('pointerup', 21)
        await frames(1)
        expect(bubble()).toBe(restBubble)
        await touch('pointerdown', 22)
        await frames(0.05)
        await touch('pointercancel', 22)
        await frames(1)
        expect(bubble()).toBe(restBubble)
        expect(activity()).toBe('split')
        // And a press on the pill swells the pill, not the capsule.
        const hit = q('[data-island-hit]')
        await act(async () =>
            hit.dispatchEvent(
                pointerEvent('pointerdown', 150, 30, manual.clock.now(), {
                    kind: 'touch',
                    id: 23,
                })
            )
        )
        await frames(0.05)
        expect(pill()).not.toBe(restPill)
        expect(bubble()).toBe(restBubble)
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

    describe('outside the expanded island (J-006: a Tap recognizes it)', () => {
        const press = async (
            steps: ReadonlyArray<readonly [type: string, x: number, y: number]>,
            options: {
                kind: string
                id: number
                button?: number
                primary?: boolean
            }
        ) => {
            for (const [type, x, y] of steps)
                await act(async () =>
                    q('[data-island-scrim]').dispatchEvent(
                        pointerEvent(type, x, y, manual.clock.now(), options)
                    )
                )
        }

        it('a tap collapses it, on the lift', async () => {
            await mount('music-expanded')
            await press([['pointerdown', 10, 500]], { kind: 'touch', id: 5 })
            expect(activity()).toBe('music-expanded')
            await press([['pointerup', 10, 500]], { kind: 'touch', id: 5 })
            expect(activity()).toBe('music')
        })

        it.each([
            [
                'a secondary mouse button',
                [
                    ['pointerdown', 10, 500],
                    ['pointerup', 10, 500],
                ],
                { kind: 'mouse', id: 1, button: 2 },
            ],
            [
                'a drag',
                [
                    ['pointerdown', 10, 500],
                    ['pointermove', 10, 560],
                    ['pointerup', 10, 560],
                ],
                { kind: 'touch', id: 6 },
            ],
            [
                'a cancelled press',
                [
                    ['pointerdown', 10, 500],
                    ['pointercancel', 10, 500],
                ],
                { kind: 'touch', id: 7 },
            ],
        ] as const)('%s does not', async (_, steps, options) => {
            await mount('music-expanded')
            await press(steps, options)
            expect(activity()).toBe('music-expanded')
            expect(changes).toEqual([])
        })

        // A second touch while one is down is never the primary one (a new
        // primary touch would mean the first was lost).
        it('overlapping pointers: the Tap is the first one\u2019s; the second\u2019s lift does nothing, and it collapses once', async () => {
            await mount('music-expanded')
            await press([['pointerdown', 10, 500]], { kind: 'touch', id: 11 })
            await press([['pointerdown', 200, 600]], {
                kind: 'touch',
                id: 12,
                primary: false,
            })
            await press([['pointerup', 200, 600]], {
                kind: 'touch',
                id: 12,
                primary: false,
            })
            expect(activity()).toBe('music-expanded')
            expect(changes).toEqual([])
            await press([['pointerup', 10, 500]], { kind: 'touch', id: 11 })
            expect(activity()).toBe('music')
            expect(changes).toEqual(['music'])
        })

        it('overlapping pointers: a second press held past the first one\u2019s lift adds no second change', async () => {
            await mount('music-expanded')
            await press([['pointerdown', 10, 500]], { kind: 'touch', id: 13 })
            await press([['pointerdown', 200, 600]], {
                kind: 'touch',
                id: 14,
                primary: false,
            })
            await press([['pointerup', 10, 500]], { kind: 'touch', id: 13 })
            expect(activity()).toBe('music')
            // the scrim is gone with the expansion: the second finger lifts
            // over the page
            expect(host.querySelector('[data-island-scrim]')).toBeNull()
            await act(async () =>
                document.body.dispatchEvent(
                    pointerEvent('pointerup', 200, 600, manual.clock.now(), {
                        kind: 'touch',
                        id: 14,
                        primary: false,
                    })
                )
            )
            await frames(1)
            expect(changes).toEqual(['music'])
        })
    })

    describe('the equalizer keeps one phase across layers (J-008)', () => {
        const seeds = () =>
            [...host.querySelectorAll<HTMLElement>('.ani-island-eq')].map(
                (el) => {
                    const layer = el.closest<HTMLElement>('[data-layer]')!
                    const v = el.style.getPropertyValue('--eq-phase')
                    expect(v.endsWith('s')).toBe(true)
                    return [layer.dataset.layer, -Number.parseFloat(v)] as const
                }
            )
        const seedOf = (key: string) => {
            const found = seeds().find(([k]) => k === key)
            if (!found) throw new Error(`no equalizer in ${key}`)
            return found[1]
        }

        it('a layer mounted later is seeded with the time played since: no wrap at any period', async () => {
            await mount('music')
            expect(seedOf('music.compact.0')).toBeCloseTo(0, 9)
            // Across ten seconds and every bar's period.
            await act(async () => manual.advance(9900))
            await act(async () =>
                q<HTMLButtonElement>('[data-island-hit]').click()
            )
            // The expanded layer starts 9.9 s in, while the compact one it
            // replaces still runs from 0: the same phase, by construction.
            expect(seedOf('music.expanded.0')).toBeCloseTo(9.9, 6)
            expect(seedOf('music.compact.0')).toBeCloseTo(0, 9)
            await frames(1.5)
            expect(layers()).toEqual(['music.expanded.0'])
            await act(async () =>
                q('[data-island-scrim]').dispatchEvent(
                    pointerEvent('pointerdown', 10, 500, manual.clock.now(), {
                        kind: 'touch',
                        id: 9,
                    })
                )
            )
            await act(async () =>
                q('[data-island-scrim]').dispatchEvent(
                    pointerEvent('pointerup', 10, 500, manual.clock.now(), {
                        kind: 'touch',
                        id: 9,
                    })
                )
            )
            // The compact layer that comes back is a new one, 11.4 s in.
            expect(seedOf('music.compact.0')).toBeCloseTo(11.4, 6)
            expect(seedOf('music.expanded.0')).toBeCloseTo(9.9, 6)
        })

        it('a pause holds the phase for every layer; a track change does not reset it', async () => {
            await mount('music-expanded')
            await act(async () => manual.advance(2000))
            await act(async () => q('[data-island-control="play"]').click())
            const held = 2
            await act(async () => manual.advance(3000))
            await act(async () => q('[data-island-control="next"]').click())
            expect(seedOf('music.expanded.1')).toBeCloseTo(held, 6)
            await act(async () => q('[data-island-control="play"]').click())
            await act(async () => manual.advance(500))
            await act(async () => q('[data-island-control="next"]').click())
            expect(seedOf('music.expanded.2')).toBeCloseTo(held + 0.5, 6)
        })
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

    it('content never empties between two content layers (collapse, alert collapse, swaps, split)', async () => {
        /** The most visible slot of every mounted layer, at 120 Hz until rest. */
        const coverage = async (seconds: number) => {
            let least = 1
            for (let i = 0; i < Math.round(seconds * 120); i++) {
                await act(async () => manual.frame(1000 / 120))
                let most = 0
                for (const slot of host.querySelectorAll<HTMLElement>(
                    '[data-layer] [data-slot]'
                ))
                    most = Math.max(most, Number(slot.style.opacity || 0))
                least = Math.min(least, most)
            }
            return least
        }
        const pressEscape = () =>
            act(async () =>
                document.dispatchEvent(
                    new KeyboardEvent('keydown', {
                        key: 'Escape',
                        bubbles: true,
                    })
                )
            )
        const row = (id: string) =>
            act(async () => q(`[data-island-control="${id}"]`).click())
        await mount('music-expanded')
        const results: Record<string, number> = {}
        await pressEscape()
        results['expanded → compact (collapse)'] = await coverage(1.2)
        await act(async () => q<HTMLButtonElement>('[data-island-hit]').click())
        await frames(1.2)
        await pressEscape()
        results['collapse again'] = await coverage(1.2)
        await row('timer')
        results['music → timer (swap)'] = await coverage(1.2)
        await row('split')
        results['timer → split'] = await coverage(1.2)
        await row('music')
        results['split → music (unsplit)'] = await coverage(1.2)
        await row('call')
        results['music → incoming call (expand)'] = await coverage(1.2)
        await act(async () => q('[data-island-control="accept"]').click())
        results['call → active call (alert collapse)'] = await coverage(1.2)
        for (const [change, least] of Object.entries(results))
            expect(least, change).toBeGreaterThan(0.25)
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
