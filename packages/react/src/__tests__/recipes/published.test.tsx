// @vitest-environment jsdom

// The recipes of packages/web/content/docs/recipes, run AS PUBLISHED (P8 phase E, E-01): each test
// takes the exact body of a fence from its page (`loadFence`), executes it against the public
// entries, and drives it with the pointer driver of `@freestylejs/ani-gesture/testing` and a fake
// frame loop under the default clock. There is no second copy of a recipe in this file: a change to
// a published fence is a change to what runs, and a recipe broken on its page fails here.
//
//   drag-and-handoff   a Pan holds a participant through layout while a follower lifts it
//   presence-exit      a hand-written exit is released on the group clock
//   spring-retarget    a play over a running spring carries its velocity
//   detent-sheet       a sheet with detents, committed and released in one task
//   outside-tap        a Tap on the backdrop that ignores presses inside the dialog
//   scroller           a Pan feeds a ScrollModel; native scrolling wins
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as core from '@freestylejs/ani-core'
import * as testing from '@freestylejs/ani-core/testing'
import * as gesture from '@freestylejs/ani-gesture'
import { Finger, stubPointerCapture } from '@freestylejs/ani-gesture/testing'
import * as layout from '@freestylejs/ani-layout'
import * as reactAni from '@freestylejs/ani-react'
import * as reactLayout from '@freestylejs/ani-react/layout'
import * as React from 'react'
import { act } from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    mockComputedStyle,
    place,
    placeRowsByIndex,
} from '../../../../core/src/__tests__/docs/dom_geometry'
import {
    extractDocsFences,
    extractFences,
} from '../../../../core/src/__tests__/docs/extractor'
import {
    type FrameLoop,
    installFrameLoop,
    loadFence,
    type Modules,
    runFence,
} from '../../../../core/src/__tests__/docs/fence_runner'

;(
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../../..')
const PAGES = 'packages/web/content/docs/recipes'

const PUBLIC: Modules = {
    '@freestylejs/ani-core': core,
    '@freestylejs/ani-core/testing': testing,
    '@freestylejs/ani-gesture': gesture,
    '@freestylejs/ani-layout': layout,
    '@freestylejs/ani-react/layout': reactLayout,
    react: React,
    'react/jsx-runtime': jsxRuntime,
}

let loop: FrameLoop
let restoreCapture: () => void

beforeEach(() => {
    testing.resetDefaultClock()
    loop = installFrameLoop(window)
    mockComputedStyle()
    restoreCapture = stubPointerCapture()
    window.matchMedia = ((query: string) =>
        ({
            matches: false,
            media: query,
            addEventListener: () => undefined,
            removeEventListener: () => undefined,
        }) as unknown as MediaQueryList) as typeof window.matchMedia
})

afterEach(() => {
    restoreCapture()
    loop.restore()
    testing.resetDefaultClock()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

const finger = () =>
    new Finger({ kind: 'touch', clock: { now: () => loop.now } })

async function settle(frames: number): Promise<void> {
    for (let i = 0; i < frames; i++) await act(async () => loop.frame(16))
}

/** The development warnings printed so far, by code. */
const warned = (spy: { mock: { calls: unknown[][] } }): string[] =>
    spy.mock.calls.map((call) => String(call[0]))

// ------------------------------------------------------------------ drag, follow, layout handoff

describe('drag-and-handoff.mdx: the published drag recipe', () => {
    const page = `${PAGES}/drag-and-handoff.mdx`

    function start() {
        document.body.innerHTML =
            '<div id="board"><div id="card"></div><div id="b"></div><div id="c"></div></div>'
        const board = document.querySelector<HTMLElement>(
            '#board'
        ) as HTMLElement
        for (const element of [...board.children] as HTMLElement[])
            place(element, () => ({
                x: 20 + 100 * [...board.children].indexOf(element),
                y: 20,
                w: 80,
                h: 80,
            }))
        const warn = vi
            .spyOn(console, 'warn')
            .mockImplementation(() => undefined)
        const scope = runFence(
            loadFence(ROOT, page, 'drag-follow-handoff.ts'),
            PUBLIC,
            'exports.scope = { group, lift, pan, card, board, hold: () => hold }'
        ).scope as {
            group: layout.LayoutGroup
            lift: core.Follower<{ lift: number }>
            pan: gesture.Pan
            card: HTMLElement
            board: HTMLElement
            hold: () => layout.LayoutDriveHandle | null
        }
        return { ...scope, warn }
    }

    it('moves with the finger, lifts, and lands at the new slot with the follower at rest', async () => {
        const s = start()
        const f = finger()
        const transforms = new Set<string>()
        const translates = new Set<string>()
        const frame = async () => {
            await settle(1)
            transforms.add(s.card.style.transform)
            translates.add(s.card.style.translate)
        }
        f.down(s.card, 60, 60)
        await frame()
        expect(s.hold(), 'held from the press').not.toBeNull()
        for (let step = 1; step <= 6; step++) {
            f.move(s.card, 60 + step * 10, 60)
            await frame()
        }
        const held = s.card.getBoundingClientRect()
        expect(held.x).toBeCloseTo(20 + 60, 0) // the finger's travel, layout's property
        expect(held.y).toBeLessThan(20) // lifted by the follower, the engine's property
        expect(held.y).toBeGreaterThan(20 - 8 - 1e-6)
        expect(
            [...transforms].every((v) => v === '' || /^translateY\(/.test(v))
        ).toBe(true)
        expect([...translates].every((v) => !v.includes('translateY'))).toBe(
            true
        )

        f.up(s.card, 120, 60)
        await settle(80)
        expect(s.hold()).toBeNull()
        expect([...s.board.children].at(-1)).toBe(s.card) // the drop committed the change
        const rest = s.card.getBoundingClientRect()
        expect(rest.x).toBeCloseTo(220, 3)
        expect(rest.y).toBeCloseTo(20, 3)
        expect(s.card.style.translate).toBe('')
        expect(s.lift.status).toBe('IDLE')
        expect(s.group.stats.holds).toBe(0)
        expect(warned(s.warn).filter((w) => w.includes('OWNED_WRITE'))).toEqual(
            []
        )
    })

    it('a cancelled touch hands the card back where it was', async () => {
        const s = start()
        const f = finger()
        f.down(s.card, 60, 60)
        await settle(1)
        for (let step = 1; step <= 5; step++) {
            f.move(s.card, 60 + step * 10, 60)
            await settle(1)
        }
        expect(s.card.getBoundingClientRect().x).toBeGreaterThan(60)
        f.cancel(s.card)
        await settle(80)
        expect(s.hold()).toBeNull()
        expect([...s.board.children][0]).toBe(s.card) // no change was committed
        expect(s.card.getBoundingClientRect().x).toBeCloseTo(20, 3)
        expect(s.card.style.translate).toBe('')
        expect(s.lift.status).toBe('IDLE')
        expect(s.lift.target.lift).toBe(0)
    })

    it('a press that fails to recognize (a tap) leaves no hold and no raised pose', async () => {
        const s = start()
        const f = finger()
        f.down(s.card, 60, 60)
        await settle(1)
        expect(s.hold(), 'taken at the press').not.toBeNull()
        f.up(s.card, 60, 60) // lifted without travel: Pan fails
        await settle(80)
        expect(s.hold(), 'no hold survives the failed press').toBeNull()
        expect(s.lift.target.lift).toBe(0)
        expect(s.lift.status).toBe('IDLE')
        expect(s.group.stats.holds).toBe(0)
        expect(s.card.getBoundingClientRect().x).toBeCloseTo(20, 3)
        // and the next press works
        f.down(s.card, 60, 60)
        await settle(1)
        expect(s.hold()).not.toBeNull()
        f.cancel(s.card)
        await settle(60)
    })
})

// ------------------------------------------------------------------ presence exit on a group clock

describe('presence-exit.mdx: the published presence recipe', () => {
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

    it('is released by the clock of the group: its time, its time scale, its pause; never the wall clock', async () => {
        const { Screen } = runFence(
            loadFence(ROOT, `${PAGES}/presence-exit.mdx`, 'presence-exit.tsx'),
            PUBLIC
        ) as { Screen: (props: { open: boolean }) => React.ReactElement }
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        try {
            const view = await mount(<Screen open={true} />)
            const present = () =>
                view.container.querySelector('[data-dialog]') !== null
            await view.rerender(<Screen open={false} />)
            expect(present(), 'the exit has begun').toBe(true)

            await act(async () => {
                vi.advanceTimersByTime(60_000)
            })
            expect(present(), 'wall time releases nothing').toBe(true)

            core.defaultClock.pause()
            await settle(60)
            expect(present(), 'a paused group clock holds the exit').toBe(true)
            core.defaultClock.resume()

            await settle(25) // 0.4 s of group time, inside the 0.5 s watchdog
            expect(present()).toBe(true)

            core.defaultClock.timeScale = 2 // 0.2 s more of frames is 0.4 s of group time
            await settle(13)
            expect(present(), 'released on the group clock at maxExit').toBe(
                false
            )
            await view.unmount()
        } finally {
            vi.useRealTimers()
        }
    })
})

// ------------------------------------------------------------------ spring retarget

describe('spring-retarget.mdx: the published retarget recipe', () => {
    it('establishes a flying spring, then carries its velocity into the retarget', () => {
        const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
        runFence(
            loadFence(
                ROOT,
                `${PAGES}/spring-retarget.mdx`,
                'spring-retarget.ts'
            ),
            PUBLIC
        )
        const { incoming, carried } = log.mock.calls.at(-1)?.[0] as {
            incoming: number
            carried: number
        }
        expect(
            incoming,
            'a nonzero incoming velocity (the spring is flying)'
        ).toBeGreaterThan(100)
        // the first frame of the new spring carries the old velocity, up to one frame of acceleration
        expect(Math.abs(carried - incoming)).toBeLessThan(0.35 * incoming)
        expect(carried).toBeGreaterThan(0.65 * incoming)
    })

    it('a timeline seeded to rest does not carry it (the control the page names)', () => {
        const manual = testing.createManualClock()
        const spring = core.timing.spring({ duration: 0.8, bounce: 0.2 })
        const timeline = core.rafTimeline(
            core.ani({ to: { x: 100 }, duration: 4, timing: spring }),
            { clock: manual.clock }
        )
        void timeline.play({ from: { x: 0 } })
        manual.frames(12, 16)
        const incoming = timeline.velocity?.x ?? 0
        void timeline.play({
            from: timeline.value ?? { x: 0 },
            keyframes: [{ x: -50 }],
            velocity: { x: 0 },
        })
        manual.frame(16)
        expect(
            Math.abs((timeline.velocity?.x ?? 0) - incoming)
        ).toBeGreaterThan(0.35 * incoming)
        timeline.dispose()
    })
})

// ------------------------------------------------------------------ channels and engines

describe('channels-and-engines.mdx: the published engine recipes', () => {
    const page = 'packages/web/content/docs/core-api/channels-and-engines.mdx'

    function dot() {
        document.body.innerHTML = '<div id="dot"></div>'
        const { engine } = runFence(
            loadFence(ROOT, page, 'dot-engine.ts'),
            PUBLIC,
            'exports.engine = engine'
        ) as { engine: core.FrameEngine }
        return {
            engine: engine as core.FrameEngine & {
                moveTo(target: number): void
            },
            element: document.querySelector<HTMLElement>('#dot') as HTMLElement,
        }
    }
    const x = (element: HTMLElement): number =>
        Number.parseFloat(
            /translateX\((-?[\d.]+)px/.exec(element.style.transform)?.[1] ??
                'NaN'
        )

    it('draws its channel on the frames, keeps its velocity on a retarget, and sleeps when it settles', () => {
        const { engine, element } = dot()
        expect(core.defaultClock.size, 'subscribed while it moves').toBe(1)
        loop.frames(10, 16)
        const before = x(element)
        expect(before).toBeGreaterThan(20)
        loop.frame(16)
        const speed = (x(element) - before) / 0.016
        engine.moveTo(-100) // a command while it flies: the velocity carries into the new spring
        loop.frame(16)
        expect((x(element) - before) / 0.032).toBeGreaterThan(0.5 * speed - 200) // continuous, no restart from rest
        loop.frames(200, 16)
        expect(x(element)).toBeCloseTo(-100, 1)
        expect(core.defaultClock.size, 'asleep when nothing moves').toBe(0)
        engine.dispose()
    })

    it('under reduced motion the command lands at once', () => {
        // the system preference, as the default clock reads it
        vi.spyOn(core.defaultClock, 'reducedMotion', 'get').mockReturnValue(
            true
        )
        const { engine, element } = dot()
        loop.frame(16)
        expect(x(element)).toBeCloseTo(200, 3)
        engine.dispose()
    })

    it('a component owns its engine: StrictMode keeps it, unmount disposes it', async () => {
        const { Fade } = runFence(loadFence(ROOT, page, 'owned-engine.tsx'), {
            ...PUBLIC,
            '@freestylejs/ani-react': reactAni,
        }) as { Fade: (props: { visible: boolean }) => React.ReactElement }
        const container = document.createElement('div')
        document.body.append(container)
        const root = createRoot(container)
        await act(async () => {
            root.render(
                <React.StrictMode>
                    <Fade visible={false} />
                </React.StrictMode>
            )
        })
        await act(async () => {
            root.render(
                <React.StrictMode>
                    <Fade visible={true} />
                </React.StrictMode>
            )
        })
        await settle(30)
        expect(
            Number.parseFloat(
                (container.firstElementChild as HTMLElement).style.opacity
            )
        ).toBeCloseTo(1, 2)
        await act(async () => root.unmount())
        expect(core.defaultClock.size).toBe(0)
    })
})

// ------------------------------------------------------------------ input lifecycle

describe('input-lifecycle.mdx: the published lifecycle fence', () => {
    function start() {
        document.body.innerHTML = '<div id="surface"></div>'
        const { log } = runFence(
            loadFence(
                ROOT,
                `${PAGES.replace('recipes', 'gesture')}/input-lifecycle.mdx`,
                'lifecycle.ts'
            ),
            PUBLIC,
            'exports.log = log'
        ) as { log: string[] }
        return {
            log,
            surface: document.querySelector<HTMLElement>(
                '#surface'
            ) as HTMLElement,
        }
    }

    it('a drag is press, begin, changes with travel since begin, and one end whose geometry repeats the last change', async () => {
        const { log, surface } = start()
        const f = finger()
        f.down(surface, 10, 10)
        for (let step = 1; step <= 6; step++) {
            loop.frame(16)
            f.move(surface, 10 + step * 10, 10)
        }
        loop.frame(16)
        f.up(surface, 70, 10)
        expect(log[0]).toBe('press')
        expect(log[1]).toBe('begin')
        expect(log.filter((l) => l.startsWith('end'))).toHaveLength(1)
        expect(log.at(-1)).toMatch(/^end \d+/)
        const changes = log
            .filter((l) => l.startsWith('change'))
            .map((l) => Number(l.split(' ')[1]))
        expect(
            changes[0],
            'travel is zero at the first change after begin or the slop-free part'
        ).toBeGreaterThanOrEqual(0)
        expect(changes.at(-1)).toBeGreaterThan(changes[0] as number)
        expect(
            log.some((l) => l.startsWith('cancel') || l.startsWith('fail'))
        ).toBe(false)
    })

    it('a press lifted without travel is a fail with the reason `lifted`, and nothing else after the press', () => {
        const { log, surface } = start()
        const f = finger()
        f.down(surface, 10, 10)
        f.up(surface, 10, 10)
        expect(log).toEqual(['press', 'fail lifted'])
    })

    it('a cancelled touch after the drag began is a cancel with a reason, never an end', () => {
        const { log, surface } = start()
        const f = finger()
        f.down(surface, 10, 10)
        for (let step = 1; step <= 4; step++) {
            loop.frame(16)
            f.move(surface, 10 + step * 10, 10)
        }
        f.cancel(surface)
        expect(log.filter((l) => l.startsWith('cancel'))).toHaveLength(1)
        expect(log.some((l) => l.startsWith('end'))).toBe(false)
    })
})

// ------------------------------------------------------------------ swipe row

describe('swipe-row.mdx: the published swipe recipe', () => {
    function start() {
        document.body.innerHTML = '<div id="row"></div>'
        const row = document.querySelector<HTMLElement>('#row') as HTMLElement
        const { engine } = runFence(
            loadFence(ROOT, `${PAGES}/swipe-row.mdx`, 'swipe-row.ts'),
            PUBLIC,
            'exports.engine = engine'
        ) as { engine: { position: number; dispose(): void } }
        return { row, engine }
    }
    const at = (row: HTMLElement): number =>
        Number.parseFloat(
            /translateX\((-?[\d.]+)px/.exec(row.style.transform)?.[1] ?? '0'
        )

    it('a drag past the middle opens the row from the finger velocity, and a fling back closes it', async () => {
        const { row, engine } = start()
        const f = finger()
        f.down(row, 200, 10)
        loop.frame(16)
        for (let step = 1; step <= 8; step++) {
            f.move(row, 200 - step * 10, 10)
            loop.frame(16)
        }
        expect(at(row), 'the row follows the finger by travel').toBeLessThan(
            -40
        )
        f.up(row, 120, 10)
        loop.frames(120, 16)
        expect(at(row)).toBeCloseTo(-80, 1)
        expect(core.defaultClock.size, 'asleep at rest').toBe(0)

        // caught open, flung back to the right: it closes
        f.down(row, 100, 10)
        loop.frame(16)
        for (let step = 1; step <= 8; step++) {
            f.move(row, 100 + step * 14, 10)
            loop.frame(16)
        }
        f.up(row, 212, 10)
        loop.frames(120, 16)
        expect(at(row)).toBeCloseTo(0, 1)
        expect(engine.position).toBeCloseTo(0, 1)
        engine.dispose()
    })

    it('a short drag, a tap and a cancelled touch rest where they began', () => {
        const { row, engine } = start()
        const f = finger()
        f.down(row, 200, 10)
        loop.frame(16)
        for (let step = 1; step <= 3; step++) {
            f.move(row, 200 - step * 5, 10)
            loop.frames(6, 16)
        }
        f.up(row, 185, 10)
        loop.frames(120, 16)
        expect(at(row), 'a short slow drag springs back').toBeCloseTo(0, 1)
        f.down(row, 200, 10)
        loop.frame(16)
        f.up(row, 200, 10) // a tap: Pan fails
        loop.frames(60, 16)
        expect(at(row)).toBeCloseTo(0, 1)
        f.down(row, 200, 10)
        loop.frame(16)
        for (let step = 1; step <= 5; step++) {
            f.move(row, 200 - step * 10, 10)
            loop.frame(16)
        }
        f.cancel(row)
        loop.frames(120, 16)
        expect(
            at(row),
            'a cancelled touch releases at zero velocity to the nearer rest'
        ).toBeCloseTo(0, 1)
        engine.dispose()
    })

    it('under reduced motion the release lands at once', () => {
        vi.spyOn(core.defaultClock, 'reducedMotion', 'get').mockReturnValue(
            true
        )
        const { row, engine } = start()
        const f = finger()
        f.down(row, 200, 10)
        loop.frame(16)
        for (let step = 1; step <= 8; step++) {
            f.move(row, 200 - step * 10, 10)
            loop.frame(16)
        }
        f.up(row, 120, 10)
        loop.frame(16)
        expect(at(row)).toBeCloseTo(-80, 3)
        engine.dispose()
    })
})

// ------------------------------------------------------------------ detent sheet

describe('detent-sheet.mdx: the published sheet recipe', () => {
    function start() {
        document.body.innerHTML =
            '<div id="sheet"></div><button id="grabber"></button>'
        const sheet = document.querySelector<HTMLElement>(
            '#sheet'
        ) as HTMLElement
        // the layout of a detent: the `expanded` class puts the sheet 240 px higher
        place(sheet, () => ({
            x: 20,
            y: sheet.classList.contains('expanded') ? 100 : 340,
            w: 300,
            h: 400,
        }))
        const grabber = document.querySelector<HTMLElement>(
            '#grabber'
        ) as HTMLElement
        runFence(
            loadFence(ROOT, `${PAGES}/detent-sheet.mdx`, 'detent-sheet.ts'),
            PUBLIC
        )
        return { sheet, grabber }
    }

    it('a flick up expands the sheet and lands it at the expanded layout with the finger velocity', async () => {
        const { sheet } = start()
        const f = finger()
        f.down(sheet, 100, 500)
        await settle(1)
        for (let step = 1; step <= 6; step++) {
            f.move(sheet, 100, 500 - step * 20)
            await settle(1)
        }
        expect(sheet.getBoundingClientRect().y).toBeCloseTo(340 - 120, 0)
        f.up(sheet, 100, 380)
        await settle(80)
        expect(sheet.classList.contains('expanded')).toBe(true)
        expect(sheet.getBoundingClientRect().y).toBeCloseTo(100, 3)
        expect(sheet.style.translate).toBe('')
    })

    it('a short slow drag springs back to the detent it left', async () => {
        const { sheet } = start()
        const f = finger()
        f.down(sheet, 100, 500)
        await settle(1)
        for (let step = 1; step <= 3; step++) {
            f.move(sheet, 100, 500 - step * 5)
            await settle(8) // slow
        }
        f.up(sheet, 100, 485)
        await settle(80)
        expect(sheet.classList.contains('expanded')).toBe(false)
        expect(sheet.getBoundingClientRect().y).toBeCloseTo(340, 3)
    })

    it('a cancelled touch and a tap leave the sheet where it was, with no hold', async () => {
        const { sheet } = start()
        const f = finger()
        f.down(sheet, 100, 500)
        await settle(1)
        f.move(sheet, 100, 440)
        await settle(2)
        f.cancel(sheet)
        await settle(80)
        expect(sheet.getBoundingClientRect().y).toBeCloseTo(340, 3)
        f.down(sheet, 100, 500)
        await settle(1)
        f.up(sheet, 100, 500)
        await settle(80)
        expect(sheet.getBoundingClientRect().y).toBeCloseTo(340, 3)
        expect(sheet.style.translate).toBe('')
    })

    it('the grabber button moves the sheet between the detents (the non-drag alternative)', async () => {
        const { sheet, grabber } = start()
        grabber.click()
        await settle(80)
        expect(sheet.getBoundingClientRect().y).toBeCloseTo(100, 3)
        grabber.click()
        await settle(80)
        expect(sheet.getBoundingClientRect().y).toBeCloseTo(340, 3)
    })
})

// ------------------------------------------------------------------ outside tap

describe('outside-tap.mdx: the published dismissal recipe', () => {
    function start() {
        document.body.innerHTML =
            '<div id="backdrop"><div id="dialog"><button id="ok"></button></div></div>'
        runFence(
            loadFence(ROOT, `${PAGES}/outside-tap.mdx`, 'outside-tap.ts'),
            PUBLIC
        )
        return {
            backdrop: document.querySelector<HTMLElement>(
                '#backdrop'
            ) as HTMLElement,
            dialog: document.querySelector<HTMLElement>(
                '#dialog'
            ) as HTMLElement,
        }
    }

    it('a tap on the backdrop dismisses; a tap inside the dialog does not', async () => {
        const { backdrop, dialog } = start()
        const f = finger()
        f.down(dialog, 50, 50)
        f.up(dialog, 50, 50)
        await settle(2)
        expect(backdrop.hasAttribute('hidden')).toBe(false)
        f.down(backdrop, 5, 5)
        loop.frame(40)
        f.up(backdrop, 5, 5)
        await settle(2)
        expect(backdrop.hasAttribute('hidden')).toBe(true)
    })

    it('a drag that starts on the backdrop and a long press dismiss nothing', async () => {
        const { backdrop } = start()
        const f = finger()
        f.down(backdrop, 5, 5)
        for (let step = 1; step <= 5; step++) {
            loop.frame(16)
            f.move(backdrop, 5 + step * 12, 5)
        }
        f.up(backdrop, 65, 5)
        await settle(2)
        expect(backdrop.hasAttribute('hidden'), 'a drag is not a tap').toBe(
            false
        )
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        f.down(backdrop, 5, 5)
        loop.frame(800) // past the 0.5 s tap duration
        vi.advanceTimersByTime(800)
        vi.useRealTimers()
        f.up(backdrop, 5, 5)
        await settle(2)
        expect(
            backdrop.hasAttribute('hidden'),
            'a long press is not a tap'
        ).toBe(false)
    })

    it('Escape dismisses (the keyboard path)', () => {
        const { backdrop } = start()
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        expect(backdrop.hasAttribute('hidden')).toBe(true)
    })

    it('a backdrop press does not reach what lies beneath (pointerdown and touchend are cancelled)', () => {
        const { backdrop, dialog } = start()
        const down = new Event('pointerdown', {
            bubbles: true,
            cancelable: true,
        })
        backdrop.dispatchEvent(down)
        expect(down.defaultPrevented).toBe(true)
        const inside = new Event('pointerdown', {
            bubbles: true,
            cancelable: true,
        })
        dialog.dispatchEvent(inside)
        expect(inside.defaultPrevented).toBe(false)
    })
})

// ------------------------------------------------------------------ scroller

describe('scroller.mdx: the published scroller recipe', () => {
    function start() {
        document.body.innerHTML =
            '<div id="list"><div id="content"></div></div>'
        const list = document.querySelector<HTMLElement>('#list') as HTMLElement
        let top = 0
        Object.defineProperty(list, 'scrollTop', {
            configurable: true,
            get: () => top,
            set: (value: number) => {
                top = value
            },
        })
        Object.defineProperty(list, 'scrollHeight', {
            configurable: true,
            value: 1000,
        })
        Object.defineProperty(list, 'clientHeight', {
            configurable: true,
            value: 300,
        })
        runFence(
            loadFence(ROOT, `${PAGES}/scroller.mdx`, 'scroller.ts'),
            PUBLIC
        )
        return { list, content: list.firstElementChild as HTMLElement }
    }

    async function drag(
        list: HTMLElement,
        fromY: number,
        steps: number,
        stepPx: number
    ) {
        const f = finger()
        f.down(list, 100, fromY)
        await settle(1)
        for (let step = 1; step <= steps; step++) {
            f.move(list, 100, fromY - step * stepPx)
            await settle(1)
        }
        return f
    }

    it('the finger scrolls the list, the lift coasts, and the list settles inside its bounds', async () => {
        const { list } = start()
        const f = await drag(list, 250, 6, 10)
        const during = list.scrollTop
        expect(during).toBeGreaterThan(40)
        f.up(list, 100, 190)
        await settle(2)
        const first = list.scrollTop
        await settle(200)
        expect(
            list.scrollTop,
            'the lift coasts beyond the finger'
        ).toBeGreaterThan(first)
        expect(list.scrollTop).toBeLessThanOrEqual(700)
        const rest = list.scrollTop
        await settle(20)
        expect(list.scrollTop, 'at rest').toBe(rest)
    })

    it('a wheel stops the coast and a native scroll is followed (native scrolling wins)', async () => {
        const { list } = start()
        const f = await drag(list, 250, 6, 10)
        f.up(list, 100, 190)
        await settle(3)
        list.dispatchEvent(new Event('wheel'))
        const stopped = list.scrollTop
        await settle(20)
        expect(list.scrollTop, 'the wheel stopped the motion').toBe(stopped)
        // the page scrolled the list itself (a scrollbar, a key): the model follows
        list.scrollTop = 500
        list.dispatchEvent(new Event('scroll'))
        const g = await drag(list, 250, 3, 10)
        expect(
            list.scrollTop,
            'the next drag continues from 500'
        ).toBeGreaterThan(510)
        g.cancel(list)
    })

    it('pulled past the top, the overscroll is a transform of the content, not of the list', async () => {
        const { list, content } = start()
        const f = finger()
        f.down(list, 100, 100)
        await settle(1)
        for (let step = 1; step <= 5; step++) {
            f.move(list, 100, 100 + step * 20)
            await settle(1)
        }
        expect(list.scrollTop).toBe(0)
        expect(content.style.transform).toMatch(/^translateY\(/)
        expect(list.style.transform).toBe('')
        f.cancel(list)
    })
})

// ------------------------------------------------------------------ scroller: pre-scrolled and cancelled

describe('scroller.mdx: a list that is already scrolled, and a touch that is cancelled', () => {
    function start(scrollTop = 0) {
        document.body.innerHTML =
            '<div id="list"><div id="content"></div></div>'
        const list = document.querySelector<HTMLElement>('#list') as HTMLElement
        let top = scrollTop
        Object.defineProperty(list, 'scrollTop', {
            configurable: true,
            get: () => top,
            set: (value: number) => {
                top = value
            },
        })
        Object.defineProperty(list, 'scrollHeight', {
            configurable: true,
            value: 1000,
            writable: true,
        })
        Object.defineProperty(list, 'clientHeight', {
            configurable: true,
            value: 300,
        })
        runFence(
            loadFence(ROOT, `${PAGES}/scroller.mdx`, 'scroller.ts'),
            PUBLIC
        )
        return { list, content: list.firstElementChild as HTMLElement }
    }

    it('a list entering at 300 px continues from 300 px: a 50 px drag up reaches about 350, not 50', async () => {
        const { list } = start(300)
        const f = finger()
        f.down(list, 100, 250)
        await settle(1)
        for (let step = 1; step <= 6; step++) {
            f.move(list, 100, 250 - step * 10)
            await settle(1)
        }
        expect(list.scrollTop).toBeGreaterThan(330)
        expect(list.scrollTop).toBeLessThan(380)
        f.cancel(list)
        await settle(60)
    })

    it('a cancelled overscroll bounces back: no transform stays on the content after the frames', async () => {
        const { list, content } = start(0)
        const f = finger()
        f.down(list, 100, 100)
        await settle(1)
        for (let step = 1; step <= 6; step++) {
            f.move(list, 100, 100 + step * 20) // pulled past the top
            await settle(1)
        }
        expect(content.style.transform).toMatch(/^translateY\(/)
        f.cancel(list)
        await settle(120)
        expect(content.style.transform).toBe('')
        expect(list.scrollTop).toBe(0)
        expect(core.defaultClock.size, 'the loop stops at rest').toBe(0)
    })

    it('PageDown stops scripted momentum without taking over the native key', async () => {
        const { list } = start(120)
        const f = finger()
        f.down(list, 100, 250)
        await settle(1)
        for (let i = 1; i <= 6; i++) {
            f.move(list, 100, 250 - i * 20)
            await settle(1)
        }
        f.up(list, 100, 130)
        await settle(3)
        const stopped = list.scrollTop
        const key = new KeyboardEvent('keydown', {
            key: 'PageDown',
            cancelable: true,
        })
        list.dispatchEvent(key)
        expect(key.defaultPrevented).toBe(false)
        await settle(30)
        expect(list.scrollTop).toBe(stopped)
    })

    it('an external scroll during an overscroll drops the transform without rewriting scrollTop', async () => {
        const { list, content } = start()
        const f = finger()
        f.down(list, 100, 100)
        await settle(1)
        f.move(list, 100, 120)
        await settle(1)
        f.move(list, 100, 180)
        await settle(1)
        f.cancel(list)
        await settle(1)
        expect(content.style.transform).not.toBe('')
        const write = vi.spyOn(list, 'scrollTop', 'set')
        list.scrollTop = 40
        write.mockClear()
        list.dispatchEvent(new Event('scroll'))
        expect(content.style.transform).toBe('')
        await settle(10)
        expect(write).not.toHaveBeenCalled()
        expect(list.scrollTop).toBe(40)
    })

    it('a press remeasures grown content before applying drag travel', async () => {
        const { list, content } = start(650)
        Object.defineProperty(list, 'scrollHeight', { value: 1400 })
        const f = finger()
        f.down(list, 100, 250)
        await settle(1)
        f.move(list, 100, 230)
        await settle(1)
        f.move(list, 100, 150)
        await settle(1)
        expect(list.scrollTop).toBeCloseTo(730, 3)
        expect(content.style.transform).toBe('')
        f.cancel(list)
        await settle(2)
    })

    it('a press that never became a drag leaves the list where it was', async () => {
        const { list, content } = start(120)
        const f = finger()
        f.down(list, 100, 100)
        await settle(1)
        f.up(list, 100, 100)
        await settle(60)
        expect(list.scrollTop).toBe(120)
        expect(content.style.transform).toBe('')
    })
})

// ------------------------------------------------------------------ sheet over a list (R3 as one composition)

describe('sheet-and-list.mdx: the published sheet-over-list recipe', () => {
    const page = `${PAGES}/sheet-and-list.mdx`
    function start(options: { scrollTop?: number } = {}) {
        document.body.innerHTML =
            '<div id="sheet"><div id="list"><div id="content"></div></div></div>'
        const sheet = document.querySelector<HTMLElement>(
            '#sheet'
        ) as HTMLElement
        const list = document.querySelector<HTMLElement>('#list') as HTMLElement
        Object.defineProperty(sheet, 'clientHeight', { value: 420 })
        let top = options.scrollTop ?? 0
        Object.defineProperty(list, 'scrollTop', {
            configurable: true,
            get: () => top,
            set: (value: number) => {
                top = value
            },
        })
        Object.defineProperty(list, 'scrollHeight', {
            configurable: true,
            value: 1000,
        })
        Object.defineProperty(list, 'clientHeight', {
            configurable: true,
            value: 300,
        })
        runFence(loadFence(ROOT, page, 'sheet-and-list.ts'), PUBLIC)
        const raised = (): number =>
            -Number.parseFloat(
                /translateY\((-?[\d.]+)px/.exec(sheet.style.transform)?.[1] ??
                    '0'
            )
        return {
            sheet,
            list,
            content: list.firstElementChild as HTMLElement,
            raised,
        }
    }
    async function drag(
        target: HTMLElement,
        steps: number,
        step: number,
        frames = 1,
        from = 600
    ) {
        const f = finger()
        f.down(target, 100, from)
        await settle(1)
        const seen: { raised?: number; top: number }[] = []
        for (let i = 1; i <= steps; i++) {
            f.move(target, 100, from - i * step)
            await settle(frames)
            seen.push({
                top:
                    (target.querySelector('#list') as HTMLElement | null)
                        ?.scrollTop ?? (target as HTMLElement).scrollTop,
            })
        }
        return { f, seen }
    }

    it('one input sequence: the sheet takes the drag up to its top, the list takes the rest', async () => {
        const { sheet, list, raised } = start()
        const f = finger()
        f.down(list, 100, 600)
        await settle(1)
        const trace: [number, number][] = []
        for (let i = 1; i <= 14; i++) {
            f.move(list, 100, 600 - i * 30)
            await settle(1)
            trace.push([raised(), list.scrollTop])
        }
        // while the sheet is below its top the list does not move; once the sheet is at its top the list does
        for (const [up, top] of trace)
            if (up < 239.9) expect(top, 'the list waits for the sheet').toBe(0)
        const [finalUp, finalTop] = trace.at(-1) as [number, number]
        expect(finalUp).toBeCloseTo(240, 1)
        expect(finalTop, 'the remainder scrolled the list').toBeGreaterThan(40)
        expect(sheet.style.transform).toContain('translateY(-240')
        f.cancel(list)
        await settle(80)
    })

    it('the release goes to the list when it took the last part: it coasts, the sheet rests at its detent', async () => {
        const { list, raised } = start()
        const f = finger()
        f.down(list, 100, 600)
        await settle(1)
        for (let i = 1; i <= 14; i++) {
            f.move(list, 100, 600 - i * 30)
            await settle(1)
        }
        const before = list.scrollTop
        f.up(list, 100, 180)
        await settle(3)
        const first = list.scrollTop
        await settle(200)
        expect(
            list.scrollTop,
            'the list coasts with the finger velocity'
        ).toBeGreaterThan(first)
        expect(list.scrollTop).toBeGreaterThan(before)
        expect(raised()).toBeCloseTo(240, 1)
    })

    it('the release goes to the sheet when it took the last part: a slow lift springs it to the nearer detent, a flick to the far one', async () => {
        for (const [frames, expected] of [
            [9, 0],
            [1, 240],
        ] as const) {
            const { sheet, list, raised } = start()
            const f = finger()
            f.down(list, 100, 600)
            await settle(1)
            for (let i = 1; i <= 4; i++) {
                f.move(list, 100, 600 - i * 22)
                await settle(frames)
            }
            expect(
                raised(),
                'the sheet is between its detents'
            ).toBeGreaterThan(20)
            expect(raised()).toBeLessThan(120)
            expect(list.scrollTop, 'the list has not moved').toBe(0)
            f.up(list, 100, 512)
            await settle(120)
            expect(raised(), frames === 9 ? 'slow' : 'flick').toBeCloseTo(
                expected,
                0
            )
            expect(sheet.style.transform).toBe(`translateY(${-expected}px)`)
            document.body.innerHTML = ''
        }
    })

    it('a list entering at 300 px keeps its offset, and pulling down scrolls the list to 0 before it lowers the sheet', async () => {
        const { list, raised } = start({ scrollTop: 300 })
        // the sheet is expanded first
        const a = finger()
        a.down(list, 100, 600)
        await settle(1)
        for (let i = 1; i <= 12; i++) {
            a.move(list, 100, 600 - i * 30)
            await settle(1)
        }
        a.cancel(list)
        await settle(80)
        expect(raised()).toBeCloseTo(240, 1)
        const entering = list.scrollTop
        expect(
            entering,
            'cancel left the list where the drag took it'
        ).toBeGreaterThanOrEqual(300)
        list.scrollTop = 300
        const f = finger()
        f.down(list, 100, 300)
        await settle(1)
        for (let i = 1; i <= 6; i++) {
            f.move(list, 100, 300 - i * 10)
            await settle(1)
        }
        expect(
            list.scrollTop,
            'not 50: the model started from 300'
        ).toBeGreaterThan(330)
        f.cancel(list)
        await settle(60)
        // finger down: the list first, the sheet only after the list is at 0
        list.scrollTop = 40
        const g = finger()
        g.down(list, 100, 100)
        await settle(1)
        const seen: [number, number][] = []
        for (let i = 1; i <= 10; i++) {
            g.move(list, 100, 100 + i * 20)
            await settle(1)
            seen.push([list.scrollTop, raised()])
        }
        for (const [top, up] of seen)
            if (top > 0.5)
                expect(up, 'the sheet waits for the list').toBeCloseTo(240, 0)
        expect(
            (seen.at(-1) as [number, number])[1],
            'the rest lowered the sheet'
        ).toBeLessThan(240)
        g.cancel(list)
        await settle(80)
    })

    it('a cancelled touch clears the overscroll and settles the sheet at a detent', async () => {
        const { list, content, raised } = start({ scrollTop: 700 })
        const a = finger()
        a.down(list, 100, 600)
        await settle(1)
        for (let i = 1; i <= 12; i++) {
            a.move(list, 100, 600 - i * 30)
            await settle(1)
        }
        a.cancel(list)
        await settle(80)
        list.scrollTop = 700
        const f = finger()
        f.down(list, 100, 600)
        await settle(1)
        for (let i = 1; i <= 6; i++) {
            f.move(list, 100, 600 - i * 25) // pulled past the bottom
            await settle(1)
        }
        expect(content.style.transform).toMatch(/^translateY\(/)
        f.cancel(list)
        await settle(150)
        expect(content.style.transform).toBe('')
        expect(list.scrollTop).toBe(700)
        expect([0, 240].some((d) => Math.abs(raised() - d) < 0.5)).toBe(true)
        expect(core.defaultClock.size, 'nothing keeps running').toBe(0)
    })

    it('the sheet takes the remaining down drag through its rubber band and releases to its lower detent', async () => {
        const { list, raised } = start()
        const f = finger()
        f.down(list, 100, 150)
        await settle(1)
        f.move(list, 100, 170)
        await settle(1)
        f.move(list, 100, 230)
        await settle(1)
        expect(list.scrollTop).toBe(0)
        expect(raised()).toBeLessThan(0)
        expect(raised()).toBeGreaterThan(-60)
        f.up(list, 100, 230)
        await settle(120)
        expect(raised()).toBeCloseTo(0, 6)
    })

    it('a tap catching a moving sheet resumes the destination detent', async () => {
        const { list, raised } = start()
        const f = finger()
        f.down(list, 100, 600)
        await settle(1)
        for (let i = 1; i <= 4; i++) {
            f.move(list, 100, 600 - i * 22)
            await settle(1)
        }
        f.up(list, 100, 512)
        await settle(1)
        expect(raised()).toBeGreaterThan(66)
        expect(raised()).toBeLessThan(120)
        f.down(list, 100, 512)
        await settle(1)
        f.up(list, 100, 512)
        await settle(120)
        expect(raised()).toBe(240)
    })

    it('a half-raised sheet whose touch is cancelled, and a tap, settle at a detent with no list motion', async () => {
        const { list, raised } = start()
        const f = finger()
        f.down(list, 100, 600)
        await settle(1)
        for (let i = 1; i <= 4; i++) {
            f.move(list, 100, 600 - i * 22)
            await settle(1)
        }
        f.cancel(list)
        await settle(120)
        expect([0, 240].some((d) => Math.abs(raised() - d) < 0.5)).toBe(true)
        expect(list.scrollTop).toBe(0)
        f.down(list, 100, 600)
        await settle(1)
        f.up(list, 100, 600)
        await settle(60)
        expect([0, 240].some((d) => Math.abs(raised() - d) < 0.5)).toBe(true)
    })
})

// ------------------------------------------------------------------ a swipe list inside layout (R5)

describe('swipe-list.mdx: the published swipe list', () => {
    function start() {
        document.body.innerHTML =
            '<div id="rows"><div class="row" id="a"></div><div class="row" id="b"></div><div class="row" id="c"></div></div>'
        placeRowsByIndex()
        const warn = vi
            .spyOn(console, 'warn')
            .mockImplementation(() => undefined)
        runFence(
            loadFence(ROOT, `${PAGES}/swipe-list.mdx`, 'swipe-list.ts'),
            PUBLIC
        )
        const row = (id: string) =>
            document.querySelector<HTMLElement>(`#${id}`) as HTMLElement
        return { row, warn }
    }
    const shift = (row: HTMLElement): number =>
        Number.parseFloat(
            /translateX\((-?[\d.]+)px/.exec(row.style.transform)?.[1] ?? '0'
        )

    async function swipe(
        row: HTMLElement,
        steps: number,
        step: number,
        frames = 1
    ) {
        const f = finger()
        f.down(row, 200, 10)
        await settle(1)
        for (let i = 1; i <= steps; i++) {
            f.move(row, 200 - i * step, 10)
            await settle(frames)
        }
        f.up(row, 200 - steps * step, 10)
    }

    it('a row swiped away leaves the list: the rows below reflow by layout while an open row keeps its own pose', async () => {
        const { row, warn } = start()
        await swipe(row('c'), 8, 12, 8)
        await settle(80)
        expect(shift(row('c')), 'row c is open').toBeCloseTo(-80, 1)
        expect(row('c').getBoundingClientRect().y).toBeCloseTo(220, 3)

        await swipe(row('a'), 14, 30) // far and fast: swiped away
        expect(document.querySelector('#a'), 'removed').toBeNull()
        const during: { y: number; transform: string; translate: string }[] = []
        for (let i = 0; i < 6; i++) {
            await settle(1)
            const c = row('c')
            during.push({
                y: c.getBoundingClientRect().y,
                transform: c.style.transform,
                translate: c.style.translate,
            })
        }
        // layout moves row c up (translate) while its engine's transform does not change
        expect(during.some((d) => d.y < 219 && d.y > 121)).toBe(true)
        expect(during.some((d) => d.translate !== '')).toBe(true)
        for (const d of during) expect(d.transform).toBe('translateX(-80px)')
        await settle(60)
        const c = row('c')
        expect(c.getBoundingClientRect().y).toBeCloseTo(120, 3)
        expect(c.style.translate).toBe('')
        expect(shift(c)).toBeCloseTo(-80, 1)
        expect(row('b').getBoundingClientRect().y).toBeCloseTo(20, 3)
        expect(
            warn.mock.calls
                .map((x) => String(x[0]))
                .filter((w) => w.includes('OWNED_WRITE'))
        ).toEqual([])

        // the rows that stay are still swipeable
        await swipe(row('b'), 8, 12, 8)
        await settle(80)
        expect(shift(row('b'))).toBeCloseTo(-80, 1)
    })

    it('a tap and a cancelled touch leave a row closed', async () => {
        const { row } = start()
        const f = finger()
        f.down(row('b'), 200, 10)
        await settle(1)
        f.up(row('b'), 200, 10)
        await settle(60)
        expect(shift(row('b'))).toBeCloseTo(0, 1)
        f.down(row('b'), 200, 10)
        await settle(1)
        for (let i = 1; i <= 3; i++) {
            f.move(row('b'), 200 - i * 4, 10)
            await settle(1)
        }
        f.cancel(row('b'))
        await settle(80)
        expect(shift(row('b'))).toBeCloseTo(0, 1)
    })
})

// ------------------------------------------------------------------ the recipes use public API only

describe('the published recipes use public API only', () => {
    const specifiers = (code: string): string[] =>
        [...code.matchAll(/^\s*import\b[^'"]*?from\s+['"]([^'"]+)['"]/gm)].map(
            (m) => m[1] as string
        )

    it('every recipe fence of every public document imports a published entry or react', () => {
        const allowed = new Set([
            ...Object.keys(PUBLIC),
            '@freestylejs/ani-react',
            'react',
        ])
        const found: string[] = []
        const recipes = extractDocsFences(ROOT).filter(
            (fence) => fence.execution === 'recipe'
        )
        for (const fence of recipes)
            for (const specifier of specifiers(fence.rawCode))
                if (!allowed.has(specifier))
                    found.push(`${fence.filePath}: ${specifier}`)
        expect(recipes.map((r) => r.title).sort()).toEqual(
            [
                'dot-engine.ts',
                'drag-follow-handoff.ts',
                'detent-sheet.ts',
                'lifecycle.ts',
                'outside-tap.ts',
                'owned-engine.tsx',
                'presence-exit.tsx',
                'scroller.ts',
                'sheet-and-list.ts',
                'swipe-list.ts',
                'swipe-row.ts',
                'spring-retarget.ts',
            ].sort()
        )
        expect(found).toEqual([])
    })

    it('a deep import in a fence is refused by the runner (negative control)', () => {
        const [fence] = extractFences(
            ROOT,
            `${PAGES}/x.mdx`,
            "```ts recipe\nimport { x } from '@freestylejs/ani-core/src/index'\nconsole.log(x)\n```\n"
        )
        expect(() => runFence(fence as never, PUBLIC)).toThrow(
            /not a public entry/
        )
    })
})
