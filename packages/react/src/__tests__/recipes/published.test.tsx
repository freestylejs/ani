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
