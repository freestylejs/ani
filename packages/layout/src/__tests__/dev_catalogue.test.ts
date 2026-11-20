// @vitest-environment jsdom

// The development-warning catalogue of ani-layout (findings F-05, F-12;
// ARCHITECTURE §7.5): every `ANI_DEV_*` code the layout engine emits is
// triggered once through the real code path, and its row asserts the code
// string, the registered message text, the subject and the once-per-(code,
// subject) key. The registry is packages/layout/spec/dev_warnings.json.
import { timing } from '@freestylejs/ani-core'
import { devKey, devWarn } from '@freestylejs/ani-core/adapter'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    defineCatalogue,
    loadRegistry,
    type Recipe,
    unionCodes,
} from '../../../core/src/__tests__/dev_catalogue_kit'
import { createManualClock } from '../../../core/src/testing/index'
import { createLayoutDevChecks, type DevIO } from '../dev'
import type { DevStyle, LayoutBox } from '../dev/io'
import { clearLayoutFaults } from '../fault'
import { linkPresence } from '../presence_link'
import { layoutRuntime } from '../runtime'
import { createLayoutGroup } from '../scope'
import { shareElement, viewTransition } from '../view_transition'
import { createRectModel, type RectModel } from './rect_model'

const motion = { duration: 0.2, timing: timing.linear() }
const SPRING_LONG = { type: 'spring' as const, duration: 0.55, bounce: 0.95 }

let model: RectModel

beforeEach(() => {
    model = createRectModel()
    layoutRuntime.setMode('animate')
    clearLayoutFaults()
    document.body.innerHTML = ''
})

afterEach(() => {
    layoutRuntime.setMode('animate')
    clearLayoutFaults()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

const box = (x: number, y = 0, w = 40, h = 40) => ({ x, y, w, h })

function el(
    x: number,
    y = 0,
    parent: HTMLElement = document.body,
    w = 40,
    h = 40
): HTMLElement {
    const e = document.createElement('div')
    parent.append(e)
    model.place(e, box(x, y, w, h))
    return e
}

const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
const microtasks = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve()
}

/** A scope with `count` registered participants, captured and flushed once. */
async function scene(
    count: number,
    options: Parameters<typeof createLayoutGroup>[0] = {},
    layoutOptions: (
        i: number
    ) => Parameters<ReturnType<typeof createLayoutGroup>['add']>[1] = () => ({})
) {
    const mc = createManualClock()
    const group = createLayoutGroup({ clock: mc.clock, motion, ...options })
    const elements = Array.from({ length: count }, (_, i) => el(i * 60))
    elements.forEach((e, i) => {
        group.add(e, layoutOptions(i))
    })
    group.capture()
    await group.flush()
    return { mc, group, elements }
}

/** The jsdom-testable development checks, wired as the scope wires them. */
function devChecks() {
    const boxes = new Map<HTMLElement, LayoutBox>()
    const styles = new Map<Element, Partial<DevStyle>>()
    const NONE: DevStyle = {
        transform: 'none',
        scale: 'none',
        rotate: 'none',
        position: 'static',
    }
    const io: DevIO = {
        Observer: MutationObserver,
        position: (e) => {
            const b = boxes.get(e) ?? { x: 0, y: 0, w: 0, h: 0 }
            return [b.x, b.y]
        },
        size: (e) => {
            const b = boxes.get(e) ?? { x: 0, y: 0, w: 0, h: 0 }
            return [b.w, b.h]
        },
        style: (e) => ({ ...NONE, ...styles.get(e) }),
    }
    let participants: HTMLElement[] = []
    let captureOpen = false
    const checks = createLayoutDevChecks(
        {
            participants: () => participants.map((element) => ({ element })),
            isParticipant: (e) => participants.includes(e as HTMLElement),
            heldElements: () => [],
            captureOpen: () => captureOpen,
            // the scope's own channel: `devWarn` keyed by (code, subject)
            warn: (code, subject, message) =>
                devWarn(code, message, devKey(subject, code)),
        },
        io
    )
    return {
        boxes,
        styles,
        checks,
        set(list: HTMLElement[]) {
            participants = list
        },
        flush() {
            const list = participants.map((element) => ({ element }))
            captureOpen = true
            checks.captureRead(list)
            captureOpen = false
            checks.flushStart()
            checks.flushRead(list)
        },
    }
}

/** A presence link whose phase the test flips (presence.ts's contract). */
function presenceLink(exiting: boolean, opacity = false) {
    let now = exiting
    return {
        link: {
            get exiting() {
                return now
            },
            opacity,
            hold: vi.fn(),
        } as unknown as Parameters<typeof linkPresence>[1],
        set(value: boolean) {
            now = value
        },
    }
}

/** A crossfade pair: an exiting card handed off to a new detail (a11y.test). */
async function crossfade(opacity = false, focus = false) {
    const mc = createManualClock()
    const group = createLayoutGroup({ clock: mc.clock, motion })
    const card = el(20, 20, document.body, 80, 80)
    let button: HTMLButtonElement | null = null
    if (focus) {
        button = document.createElement('button')
        card.append(button)
        button.focus()
    }
    const swipe = presenceLink(false, opacity)
    linkPresence(card, swipe.link)
    group.add(card, { layoutId: 'shared', radius: false })
    group.capture()
    await group.flush()
    swipe.set(true)
    group.capture()
    const detail = el(360, 40, document.body, 300, 200)
    group.add(detail, { layoutId: 'shared', radius: false })
    const run = group.flush()
    return { mc, group, card, detail, run, button }
}

const recipes: Record<string, Recipe> = {
    // §4.1: a capture began inside a clock frame; subject: the scope
    async ANI_DEV_LAYOUT_IN_FRAME_CAPTURE() {
        const { mc, group } = await scene(2)
        await nextTask()
        const fire = () => {
            mc.clock.read(() => group.capture())
            mc.frame()
        }
        fire()
        return { fire }
    },
    // §4.4: a flush with no capture reports 'stale'; subject: the scope
    async ANI_DEV_LAYOUT_STALE() {
        const { group, elements } = await scene(1)
        const a = elements[0] as HTMLElement
        model.place(a, box(120))
        await group.flush()
        return {
            fire: async () => {
                model.place(a, box(200))
                await group.flush()
            },
        }
    },
    // §4.2: an unowned ancestor scale snaps its participant; subject: the element
    async ANI_DEV_LAYOUT_UNSUPPORTED() {
        const mc = createManualClock()
        const group = createLayoutGroup({ clock: mc.clock, motion })
        const wrapper = el(0, 0, document.body, 400, 400)
        const inside = el(0, 0, wrapper)
        group.add(inside)
        group.capture()
        await group.flush()
        await nextTask()
        group.capture()
        wrapper.style.scale = '1.5'
        model.place(inside, box(20))
        const run = group.flush()
        mc.frames(30, 16)
        await run
        return { subject: inside }
    },
    // §5.3: a spring that settles later than 10 s snaps; subject: the element
    async ANI_DEV_LAYOUT_SPRING_TIMEOUT() {
        const mc = createManualClock()
        const group = createLayoutGroup({
            clock: mc.clock,
            motion: SPRING_LONG,
        })
        const a = el(0)
        group.add(a)
        group.capture()
        await group.flush()
        group.capture()
        model.place(a, box(120))
        await group.flush()
        return { subject: a }
    },
    // §9.1: more visible movers than maxNodes; subject: the scope
    async ANI_DEV_LAYOUT_MOVER_CAP() {
        const { group, elements } = await scene(2, { maxNodes: 1 })
        group.capture()
        elements.forEach((e, i) => {
            model.place(e, box(40 + i * 120))
        })
        await group.flush()
        return {
            fire: async () => {
                group.capture()
                elements.forEach((e, i) => {
                    model.place(e, box(80 + i * 120))
                })
                await group.flush()
            },
        }
    },
    // §7.5/§9.1: 80 % of maxNodes planned; subject: the scope
    async ANI_DEV_LAYOUT_MOVER_HEADROOM() {
        const { mc, group, elements } = await scene(9, { maxNodes: 10 })
        const move = async (dx: number) => {
            group.capture()
            elements.forEach((e, i) => {
                model.place(e, box(i * 60 + dx))
            })
            const run = group.flush()
            mc.frames(30, 16)
            await run
        }
        await move(20)
        return { fire: () => move(40) }
    },
    // §9.1: more connected participants than maxParticipants; subject: the scope
    async ANI_DEV_LAYOUT_PARTICIPANT_CAP() {
        const mc = createManualClock()
        const group = createLayoutGroup({
            clock: mc.clock,
            motion,
            maxParticipants: 1,
        })
        const a = el(0)
        const b = el(60)
        group.add(a)
        group.add(b)
        model.place(a, box(40))
        model.place(b, box(120))
        await group.flush()
        return {
            fire: async () => {
                model.place(a, box(80))
                await group.flush()
            },
        }
    },
    // §5.8: two live participants share a layoutId; subject: the scope and id
    async ANI_DEV_LAYOUT_DUPLICATE_ID() {
        const mc = createManualClock()
        const group = createLayoutGroup({ clock: mc.clock, motion })
        const a = el(0)
        const b = el(100)
        group.add(a, { layoutId: 'x', radius: false })
        group.add(b, { layoutId: 'x', radius: false })
        group.capture()
        await group.flush()
        const again = async () => {
            group.capture()
            model.place(a, box(30))
            model.place(b, box(130))
            const run = group.flush()
            mc.frames(30, 16)
            await run
        }
        await again()
        return { fire: again }
    },
    // §5.8: presence animates opacity on a crossfade node; subject: the element
    async ANI_DEV_LAYOUT_PRESENCE_OPACITY() {
        const { mc, run, card } = await crossfade(true)
        mc.frames(3, 16)
        void run
        return { subject: card }
    },
    // §8: focus inside the departing follower skips the pair; subject: the follower
    async ANI_DEV_LAYOUT_FOCUS_IN_FOLLOWER() {
        const { run, card } = await crossfade(false, true)
        await run
        return { subject: card }
    },
    // §5.10: take refused an exiting crossfade follower; subject: the follower
    async ANI_DEV_DRIVE_FOLLOWER_TAKE() {
        const { mc, group, card } = await crossfade(false, false)
        mc.frames(2, 16)
        const take = () => {
            try {
                group.take(card)
            } catch {
                // the call throws ANI_INVALID_OPTIONS; the warning is the row
            }
        }
        take()
        return { subject: card, fire: take }
    },
    // §5.10: move on a terminal handle; subject: the handle
    async ANI_DEV_DRIVE_TERMINAL_MOVE() {
        const { group, elements } = await scene(1)
        layoutRuntime.setMode('snap')
        const handle = group.take(elements[0] as HTMLElement)
        layoutRuntime.setMode('animate')
        const move = () => handle.move({ x: 1, y: 1 })
        move()
        return { subject: handle, fire: move }
    },
    // §5.10: release under an open capture; subject: the hold
    async ANI_DEV_DRIVE_RELEASE_ORDER() {
        const { mc, group, elements } = await scene(1)
        const a = elements[0] as HTMLElement
        const handle = group.take(a)
        handle.move({ x: 40, y: 20 })
        mc.frame(16)
        group.capture()
        void handle.release({ x: 300, y: 0 })
        return { fire: () => void handle.cancel() }
    },
    // §5.10: a held element can no longer be drawn exactly; subject: the element
    async ANI_DEV_DRIVE_HOLD_UNSUPPORTED() {
        const { mc, group, elements } = await scene(1)
        const a = elements[0] as HTMLElement
        const handle = group.take(a)
        handle.move({ x: 40, y: 20 })
        mc.frame(16)
        a.style.rotate = '20deg'
        model.place(a, box(0, 0, 80, 80))
        mc.frame(16)
        mc.frame(16)
        void handle
        return { subject: a }
    },
    // §9.4: a reduced-motion release finds no path that fits; subject: the element
    async ANI_DEV_LAYOUT_REDUCED_NO_FIT() {
        const mc = createManualClock({ reducedMotion: true })
        const group = createLayoutGroup({
            clock: mc.clock,
            motion: { type: 'spring', duration: 0.55, bounce: 0 },
            reducedMotion: { maxDuration: 0.001 },
        })
        const a = el(0)
        group.add(a)
        group.capture()
        await group.flush()
        const handle = group.take(a)
        handle.move({ x: 40, y: 20 })
        mc.frame(16)
        void handle.release({ x: 300, y: 0 })
        mc.frame(16)
        return { subject: a }
    },
    // §4.4/§7.5 development checks, wired as the scope wires them
    async ANI_DEV_LAYOUT_UNCAPTURED() {
        const h = devChecks()
        const host = document.createElement('div')
        const item = document.createElement('div')
        host.append(item)
        document.body.append(host)
        h.boxes.set(item, { x: 0, y: 0, w: 100, h: 40 })
        h.checks.added(item)
        h.set([item])
        h.flush()
        const change = async (height: number) => {
            item.className = `tall-${height}`
            h.boxes.set(item, { x: 0, y: 0, w: 100, h: height })
            await microtasks()
        }
        await change(90)
        return { subject: item, fire: () => change(140) }
    },
    // §7.6 the owned-write check: a foreign `translate` at layout's priority on a running track
    async ANI_DEV_LAYOUT_OWNED_WRITE() {
        const { mc, group, elements } = await scene(1, {}, () => ({
            radius: false,
        }))
        const a = elements[0]!
        group.capture()
        model.place(a, box(200))
        void group.flush()
        mc.frames(2)
        await microtasks()
        const write = async (x: number) => {
            a.style.setProperty('translate', `${x}px 0px`, 'important')
            await microtasks()
        }
        await write(5)
        return { subject: a, fire: () => write(9) }
    },
    async ANI_DEV_LAYOUT_ANCESTOR_TRANSFORM() {
        const h = devChecks()
        const host = document.createElement('div')
        const scaled = document.createElement('section')
        const item = document.createElement('div')
        scaled.append(item)
        host.append(scaled)
        document.body.append(host)
        h.styles.set(scaled, { transform: 'matrix(0.5, 0, 0, 0.5, 0, 0)' })
        h.set([item])
        h.checks.added(item)
        h.flush()
        return { subject: item, fire: () => h.flush() }
    },
    async ANI_DEV_LAYOUT_FIXED_DESCENDANT() {
        const h = devChecks()
        const host = document.createElement('div')
        const item = document.createElement('div')
        const fixed = document.createElement('span')
        item.append(fixed)
        host.append(item)
        document.body.append(host)
        h.styles.set(fixed, { position: 'fixed' })
        h.set([item])
        h.checks.added(item)
        h.flush()
        return { subject: item, fire: () => h.flush() }
    },
    // §7.5 View Transitions
    async ANI_DEV_VIEW_TRANSITION_NAME_LIMIT() {
        installViewTransition()
        const elements = Array.from({ length: 33 }, (_, index) => {
            const element = document.createElement('div')
            document.body.append(element)
            shareElement(element, `item-${index}`)
            return element
        })
        const share = elements.map((_, index) => `item-${index}`)
        await viewTransition(() => undefined, { share })
        return {
            once: 'page',
            fire: async () => {
                await viewTransition(() => undefined, { share })
            },
        }
    },
    async ANI_DEV_VIEW_TRANSITION_SLOW_UPDATE() {
        installViewTransition()
        const update = vi.fn()
        const slow = async () => {
            vi.spyOn(performance, 'now')
                .mockReturnValueOnce(0)
                .mockReturnValueOnce(101)
            await viewTransition(update)
        }
        await slow()
        return { subject: update, fire: slow }
    },
}

function installViewTransition(): void {
    const transition = {
        ready: Promise.resolve(),
        finished: Promise.resolve(),
        types: { add: vi.fn() },
        skipTransition: vi.fn(),
    }
    Object.defineProperty(document, 'startViewTransition', {
        configurable: true,
        value: vi.fn((callback: () => Promise<void>) => {
            transition.ready = Promise.resolve(callback())
            return transition
        }),
    })
    Object.defineProperty(document.documentElement, 'matches', {
        configurable: true,
        value: () => false,
    })
}

describe('development warning catalogue: ani-layout', () => {
    defineCatalogue('layout', recipes)
})

describe('development warning catalogue: the registry', () => {
    it('has one row per AniDevWarningCode, and no other', () => {
        const rows = loadRegistry().map((row) => row.code)
        expect([...rows].sort()).toEqual([...unionCodes()].sort())
        expect(new Set(rows).size).toBe(rows.length)
        expect(unionCodes()).toHaveLength(31)
    })

    it('registers literal, development-only text for every row', () => {
        for (const row of loadRegistry()) {
            expect(row.fragments.length, row.code).toBeGreaterThan(0)
            for (const fragment of row.fragments) {
                expect(fragment.length, row.code).toBeGreaterThanOrEqual(24)
                expect(fragment, row.code).not.toMatch(/\$\{/)
            }
        }
    })
})
