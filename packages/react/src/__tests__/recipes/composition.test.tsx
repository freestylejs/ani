// @vitest-environment jsdom

import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
// The composition recipes of the guides ("Compose layout, an engine and a gesture",
// packages/web/content/docs/guides/recipes.mdx): the ownership matrix of core ARCHITECTURE C-1
// and layout §6.1 (who writes which property of one element), run end to end with public API only.
//
//   R1  drag -> follow -> layout handoff   a Pan holds a participant through layout's drive seam,
//                                          a `follow` writes `transform` of the same element,
//                                          and the release hands the landing back to layout
//   R2  presence exit on a group clock      the exit follows the group clock's time scale and
//                                          pause, never the wall clock
//   R3  timing.spring retarget              the spring a `play` interrupts hands its velocity to the
//                                          next one; the segment `duration` is a cap
//
// Every Ani import below is a published entry (`@freestylejs/ani-*`): the script is what a reader
// copies. The only test support is the DOM geometry stand-in at the top (jsdom has no layout), a
// `mount` of a React root, and the manual clock of `@freestylejs/ani-core/testing`.
import * as a from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { Pan } from '@freestylejs/ani-gesture'
import { Finger, stubPointerCapture } from '@freestylejs/ani-gesture/testing'
import {
    createLayoutGroup,
    type LayoutDriveHandle,
} from '@freestylejs/ani-layout'
import {
    AnimatePresence,
    LayoutGroup,
    usePresenceControl,
} from '@freestylejs/ani-react/layout'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

// ------------------------------------------------------------------ DOM geometry stand-in

interface Box {
    x: number
    y: number
    w: number
    h: number
}

/** The numbers of an inline `translate: 12px 4px` or `transform: translateY(-8px)` value. */
function pairOf(value: string): [number, number] {
    const [x = 0, y = 0] = [...value.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) =>
        Number.parseFloat(m[0])
    )
    return [x, y]
}

/** `transform: translateX(..) translateY(..)`: the translation an engine's transform adds. */
function transformShift(value: string): [number, number] {
    let x = 0
    let y = 0
    for (const m of value.matchAll(/translate(X|Y)?\(\s*(-?[\d.]+)px/g)) {
        if (m[1] === 'X') x += Number.parseFloat(m[2] as string)
        else if (m[1] === 'Y') y += Number.parseFloat(m[2] as string)
    }
    return [x, y]
}

/**
 * jsdom has no layout: an element is "placed" at a box, and its rect is that box drawn through its
 * inline `translate` (layout's property) and the translation of its inline `transform` (the
 * engine's), which compose: CSS applies `translate` and then `transform`.
 */
function place(element: HTMLElement, box: Box): void {
    element.getBoundingClientRect = () => {
        const [tx, ty] = pairOf(element.style.translate)
        const [ex, ey] = transformShift(element.style.transform)
        const x = box.x + tx + ex
        const y = box.y + ty + ey
        return {
            x,
            y,
            left: x,
            top: y,
            right: x + box.w,
            bottom: y + box.h,
            width: box.w,
            height: box.h,
            toJSON: () => ({}),
        } as DOMRect
    }
    for (const [key, value] of [
        ['offsetWidth', box.w],
        ['offsetHeight', box.h],
    ] as const)
        Object.defineProperty(element, key, { configurable: true, value })
}

beforeEach(() => {
    const real = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((elt: Element) => {
        const raw = real(elt)
        const html = elt as HTMLElement
        const width = html.offsetWidth || 100
        const height = html.offsetHeight || 40
        return new Proxy(raw, {
            get(target, prop, receiver) {
                if (prop === 'translate') return html.style.translate || 'none'
                if (prop === 'scale') return html.style.scale || 'none'
                if (prop === 'rotate') return html.style.rotate || 'none'
                // a browser reports a computed transform as a matrix
                if (prop === 'transform') {
                    const [x, y] = transformShift(html.style.transform)
                    return x === 0 && y === 0 && !html.style.transform
                        ? 'none'
                        : `matrix(1, 0, 0, 1, ${x}, ${y})`
                }
                if (prop === 'transformOrigin')
                    return (
                        html.style.transformOrigin ||
                        `${width / 2}px ${height / 2}px`
                    )
                if (prop === 'transitionDuration') return '0s'
                if (prop === 'transitionDelay') return '0s'
                if (prop === 'transitionProperty') return 'none'
                const value = Reflect.get(target, prop, receiver)
                return typeof value === 'function' ? value.bind(target) : value
            },
        })
    })
})

afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

/** The development warnings printed so far, by code. */
function warnings(spy: { mock: { calls: unknown[][] } }): string[] {
    return spy.mock.calls.map((call) => String(call[0]))
}

// ------------------------------------------------------------------ R1: drag -> follow -> layout handoff

describe('R1 drag, follow, layout handoff: one element, three writers, each its own property', () => {
    it('a Pan holds the card through layout while a follower lifts it, and the release lands where layout says', async () => {
        const warn = vi
            .spyOn(console, 'warn')
            .mockImplementation(() => undefined)
        const restore = stubPointerCapture()
        const manual = createManualClock()

        const board = document.createElement('div')
        document.body.append(board)
        const card = document.createElement('div')
        board.append(card)
        place(card, { x: 100, y: 100, w: 80, h: 80 })

        // layout owns `translate` (and `scale`, `border-radius`, ...) of the card
        const group = createLayoutGroup({
            clock: manual.clock,
            motion: { duration: 0.3 },
        })
        const unregister = group.add(card, { layout: 'position' })

        // an engine owns `transform`: a follower lifts the card 8 px while it is held
        const lift = a.follow(
            { lift: 0 },
            { clock: manual.clock, spring: { duration: 0.2, bounce: 0 } }
        )
        const unbind = lift.bind(card, {
            resolver: {
                lift: (v) => ({
                    key: 'transform',
                    value: `translateY(${-v}px)`,
                }),
            },
        })

        // the gesture: taken at the press, the card follows the finger from the first pixel
        let hold: LayoutDriveHandle | null = null
        let landing: Promise<string> | null = null
        const pan = new Pan({
            onPress: () => {
                hold = group.take(card)
                void lift.set({ lift: 8 })
            },
            onChange: (event) => {
                hold?.move(event.translation)
            },
            onEnd: (event) => {
                // commit the change first, release second, in the same task
                void group.update(() => {
                    place(card, { x: 300, y: 100, w: 80, h: 80 })
                })
                landing = hold?.release(event.velocity) ?? null
                void lift.set({ lift: 0 })
            },
            onCancel: () => {
                void hold?.cancel()
                void lift.set({ lift: 0 })
            },
        })
        pan.attach(card)

        // what each property is allowed to hold, sampled on every frame
        const transforms = new Set<string>()
        const translates = new Set<string>()
        const frame = async (ms = 16) => {
            await act(async () => {
                manual.frame(ms)
            })
            transforms.add(card.style.transform)
            translates.add(card.style.translate)
        }

        try {
            const finger = new Finger({
                kind: 'touch',
                clock: { now: () => manual.now },
            })
            finger.down(card, 140, 140, manual.now)
            await frame()
            expect(
                group.stats.holds,
                'layout holds the card from the press'
            ).toBe(1)
            for (let step = 1; step <= 6; step++) {
                finger.move(card, 140 + step * 10, 140, manual.now + step * 16)
                await frame()
            }
            // the drawn box is the finger's (layout) lifted by the follower (the engine)
            const held = card.getBoundingClientRect()
            expect(held.x).toBeCloseTo(100 + 60, 0)
            expect(held.y).toBeLessThan(100)
            expect(held.y).toBeGreaterThan(100 - 8 - 1e-6)
            // ownership: `transform` is the follower's alone, `translate` layout's alone
            expect(
                [...transforms].every(
                    (v) => v === '' || /^translateY\(/.test(v)
                )
            ).toBe(true)
            expect(
                [...translates].every((v) => !v.includes('translateY'))
            ).toBe(true)

            finger.up(card, 200, 140, manual.now + 7 * 16)
            for (let i = 0; i < 40 && !landing; i++) await frame()
            expect(landing, 'the release started a landing').not.toBeNull()
            for (let i = 0; i < 60; i++) await frame()
            await expect(landing).resolves.toBe('ended')

            // the landing is at the new layout, the lift is back at rest, and layout restored its property
            const rest = card.getBoundingClientRect()
            expect(rest.x).toBeCloseTo(300, 4)
            expect(rest.y).toBeCloseTo(100, 4)
            expect(card.style.translate).toBe('')
            expect(lift.status).toBe('IDLE')
            expect(group.stats.holds).toBe(0)
            expect(
                warnings(warn).filter((w) =>
                    w.includes('ANI_DEV_LAYOUT_OWNED_WRITE')
                ),
                'no writer touched a property that is not its own'
            ).toEqual([])
        } finally {
            pan.attach(null)
            unbind()
            lift.dispose()
            unregister()
            group.dispose()
            restore()
        }
        expect(manual.clock.size, 'no subscription outlives its owner').toBe(0)
    })
})

// ------------------------------------------------------------------ R2: presence exit on a group clock

describe('R2 presence exit on a group clock', () => {
    async function mount(ui: React.ReactElement) {
        const container = document.createElement('div')
        document.body.appendChild(container)
        const root = createRoot(container)
        await act(async () => {
            root.render(ui)
        })
        return {
            container,
            rerender: (next: React.ReactElement) =>
                act(async () => {
                    root.render(next)
                }),
            unmount: () =>
                act(async () => {
                    root.unmount()
                    container.remove()
                }),
        }
    }

    function Dialog() {
        // a hand-written exit: the component animates itself and may never report; the watchdog
        // releases it after `maxExit` seconds of the group clock, so a hung exit cannot pin the DOM
        usePresenceControl({ maxExit: 0.5 })
        return <div data-dialog={true} />
    }

    function Screen({
        open,
        clock,
    }: {
        open: boolean
        clock: ReturnType<typeof createManualClock>['clock']
    }) {
        return (
            <LayoutGroup clock={clock}>
                <AnimatePresence initial={false}>
                    {open ? <Dialog key="dialog" /> : null}
                </AnimatePresence>
            </LayoutGroup>
        )
    }

    const present = (view: { container: HTMLElement }) =>
        view.container.querySelector('[data-dialog]') !== null

    it('is released by the clock of the group: its time, its time scale, its pause; never the wall clock', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        try {
            const manual = createManualClock()
            const view = await mount(
                <Screen open={true} clock={manual.clock} />
            )
            await view.rerender(<Screen open={false} clock={manual.clock} />)
            expect(present(view), 'the exit has begun').toBe(true)

            // wall time passes, the group clock does not: nothing is released
            await act(async () => {
                vi.advanceTimersByTime(60_000)
            })
            expect(present(view)).toBe(true)

            // a paused group clock holds the exit however many frames are asked
            manual.clock.pause()
            await act(async () => {
                manual.frames(60, 16)
            })
            expect(present(view)).toBe(true)
            manual.clock.resume()

            // 0.4 s of group time: still inside the 0.5 s watchdog
            await act(async () => {
                manual.frames(25, 16)
            })
            expect(present(view)).toBe(true)

            // the group's time scale doubles the watchdog's pace: 0.2 s more is 0.4 s of group time
            manual.clock.timeScale = 2
            await act(async () => {
                manual.frames(13, 16)
            })
            expect(
                present(view),
                'released on the group clock at maxExit'
            ).toBe(false)
            await view.unmount()
        } finally {
            vi.useRealTimers()
        }
    })
})

// ------------------------------------------------------------------ R3: timing.spring retarget with velocity

describe('R3 timing.spring retarget with velocity', () => {
    const spring = a.timing.spring({ duration: 0.8, bounce: 0.2 })
    const toward = (x: number) =>
        a.ani({ to: { x }, duration: 4, timing: spring })

    function sample(
        timeline: a.RafTimeline<{ x: number }>,
        manual: ReturnType<typeof createManualClock>
    ) {
        const xs: number[] = []
        timeline.onUpdate(({ state }) => xs.push(state.x))
        return { xs, step: () => manual.frame(16) }
    }

    it('a play over a running spring keeps its velocity; a spring begun at rest does not', () => {
        const manual = createManualClock()
        const moving = a.rafTimeline(toward(100), { clock: manual.clock })
        const probe = sample(moving, manual)
        void moving.play({ from: { x: 0 } })
        for (let i = 0; i < 12; i++) probe.step()
        const before =
            (probe.xs[probe.xs.length - 1]! - probe.xs[probe.xs.length - 2]!) /
            0.016
        expect(before, 'the spring is moving fast toward 100').toBeGreaterThan(
            100
        )

        // the target changes while it flies: play again over the running timeline
        const here = moving.value?.x ?? 0
        void moving.play({ from: { x: here }, keyframes: [{ x: -50 }] })
        const afterRun = probe.xs.length
        probe.step()
        const after = (probe.xs[afterRun]! - here) / 0.016
        // continuity: the first frame of the new spring carries the old velocity (up to the
        // acceleration of one frame), it does not restart from rest
        expect(Math.abs(after - before)).toBeLessThan(0.35 * Math.abs(before))

        // the control: the same retarget seeded to rest begins slowly
        const rest = a.rafTimeline(toward(100), { clock: manual.clock })
        const restProbe = sample(rest, manual)
        void rest.play({
            from: { x: here },
            keyframes: [{ x: -50 }],
            velocity: { x: 0 },
        })
        restProbe.step()
        const fromRest = Math.abs((restProbe.xs[0]! - here) / 0.016)
        expect(fromRest).toBeLessThan(0.35 * Math.abs(before))

        moving.dispose()
        rest.dispose()
        expect(manual.clock.size).toBe(0)
    })

    it('ends when the spring settles, before the segment duration, and lands exactly on the target', () => {
        const manual = createManualClock()
        const timeline = a.rafTimeline(toward(100), { clock: manual.clock })
        void timeline.play({ from: { x: 0 } })
        let frames = 0
        while (timeline.status !== 'ENDED' && frames < 400) {
            manual.frame(16)
            frames++
        }
        // the 4 s segment is a cap, not a stretch: the spring settled on its own time, after its
        // perceptual 0.8 s and well before the cap
        expect(frames * 0.016).toBeGreaterThan(0.8)
        expect(frames * 0.016).toBeLessThan(3)
        expect(timeline.value?.x).toBe(100)
        timeline.dispose()
    })

    it('a segment duration below the settle time is a hard cap: the timeline lands on the target with a jump', () => {
        const manual = createManualClock()
        const capped = a.ani({ to: { x: 100 }, duration: 0.2, timing: spring })
        const timeline = a.rafTimeline(capped, { clock: manual.clock })
        const probe = sample(timeline, manual)
        void timeline.play({ from: { x: 0 } })
        for (let i = 0; i < 20 && timeline.status !== 'ENDED'; i++) probe.step()
        expect(timeline.status).toBe('ENDED')
        expect(timeline.value?.x).toBe(100)
        // the last step is the jump of whatever the spring had left at the cap
        const last = probe.xs.length - 1
        const jump = Math.abs(probe.xs[last]! - probe.xs[last - 1]!)
        const typical = Math.abs(probe.xs[last - 1]! - probe.xs[last - 2]!)
        expect(jump).toBeGreaterThan(typical)
        timeline.dispose()
    })
})

// ------------------------------------------------------------------ public API only

/** Every specifier a consumer can import: each package's name with each key of its `exports`. */
function publicSpecifiers(): Set<string> {
    const packages = join(
        dirname(fileURLToPath(import.meta.url)),
        '../../../..'
    )
    const found = new Set<string>()
    for (const dir of readdirSync(packages)) {
        try {
            const manifest = JSON.parse(
                readFileSync(join(packages, dir, 'package.json'), 'utf8')
            ) as {
                name: string
                private?: boolean
                exports?: Record<string, unknown>
            }
            if (manifest.private) continue
            for (const key of Object.keys(manifest.exports ?? {}))
                found.add(`${manifest.name}${key.slice(1)}`)
        } catch {
            // not a package directory
        }
    }
    return found
}

/** The import specifiers of `source` that are neither public Ani entries nor the test's own tools. */
function nonPublicImports(
    source: string,
    allowed = publicSpecifiers()
): string[] {
    const tools = new Set([
        'react',
        'react-dom/client',
        'vitest',
        'node:fs',
        'node:path',
        'node:url',
    ])
    return [
        ...source.matchAll(
            /^\s*(?:import|export)\b[^'"]*?from\s+['"]([^'"]+)['"]/gm
        ),
    ]
        .map((m) => m[1] as string)
        .filter((specifier) => !tools.has(specifier) && !allowed.has(specifier))
}

describe('the recipes use public API only', () => {
    it('every import of this file is a published entry or a test tool', () => {
        const source = readFileSync(fileURLToPath(import.meta.url), 'utf8')
        expect(nonPublicImports(source)).toEqual([])
        expect(publicSpecifiers().has('@freestylejs/ani-core/testing')).toBe(
            true
        )
        expect(publicSpecifiers().has('@freestylejs/ani-react/layout')).toBe(
            true
        )
    })

    it('a relative import, a src path and an unexported subpath are found (negative control)', () => {
        const probe = [
            "import { x } from '../../layout'",
            "import { y } from '@freestylejs/ani-core/src/index'",
            "import { z } from '@freestylejs/ani-core/index'",
            "import { ok } from '@freestylejs/ani-core/adapter'",
        ].join('\n')
        expect(nonPublicImports(probe)).toEqual([
            '../../layout',
            '@freestylejs/ani-core/src/index',
            '@freestylejs/ani-core/index',
        ])
    })
})
