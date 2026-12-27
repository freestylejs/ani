// @vitest-environment jsdom

import { readFileSync } from 'node:fs'
import {
    captures,
    Finger,
    stubPointerCapture,
} from '@freestylejs/ani-gesture/testing'
import { LayoutGroup } from '@freestylejs/ani-react/next/layout'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../core/src/testing/index'
import {
    type IosMessageChoice,
    IosMessagesMenu,
    MESSAGES,
} from '../ios_messages_menu'

// The Messages context menu in jsdom, driven by the gesture harness's scripted
// `Finger` (touch, pen and mouse) through the document's gesture tracker: the
// press response, the 500 ms hold, slide-and-lift, the backdrop tap, the cancel
// table, the native policy, reduced motion, the keyboard path and the single
// press rules. jsdom has no layout engine: the menu items get fixed rectangles
// and `elementFromPoint` is stubbed here; geometry (the lift, the backdrop) is
// proven by the real Chromium/WebKit cases `ios_beds:Messages*` and the FP
// corpus row.

/** LongPress's default hold (the bed has no policy of its own) and movement. */
const HOLD_MS = 500
const ALLOWABLE_PX = 10
const KINDS = ['touch', 'pen', 'mouse'] as const
type Kind = (typeof KINDS)[number]

let restoreCapture: (() => void) | undefined
beforeEach(() => {
    restoreCapture = stubPointerCapture()
})
afterEach(() => restoreCapture?.())
type Manual = ReturnType<typeof createManualClock>

let host: HTMLDivElement
let unmeasured = false
let root: Root
/** The event clock (event `timeStamp`). */
let time = 0
let pointAsked = 0
beforeEach(() => {
    ;(
        globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true
    unmeasured = false
    time = 0
    pointAsked = 0
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    // the platform's default radius longhands (jsdom returns none)
    const computed = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation(
        (element, pseudo) => {
            const style = computed(element, pseudo)
            const get = style.getPropertyValue.bind(style)
            style.getPropertyValue = (property: string) =>
                get(property) ||
                (/^border-(top|bottom)-(left|right)-radius$/.test(property)
                    ? '0px'
                    : '')
            return style
        }
    )
    // fixed rectangles for the menu items: nine rows of 44 px from y = 100.
    // A bubble's box follows its press wrapper's scale (as a browser's would)
    const rect = HTMLElement.prototype.getBoundingClientRect
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
        function (this: HTMLElement) {
            const entry = this.dataset.menuItem
            if (entry) {
                const index = ITEM_IDS.indexOf(entry)
                return new DOMRect(0, 100 + index * 44, 200, 44)
            }
            if (this.dataset.messageBubble !== undefined) {
                const s = scaleOf(this.closest('[data-message-press]'))
                return new DOMRect(20, 300, 150 * s, 36 * s)
            }
            if (this.dataset.iosMessages !== undefined && !unmeasured)
                return new DOMRect(0, 0, 360, 780)
            if (this.dataset.iosMessages !== undefined) return new DOMRect()
            return rect.call(this)
        }
    )
    // jsdom has no hit test: the README recipe's `elementFromPoint`, over the
    // same fixed rectangles
    ;(
        document as { elementFromPoint?: (x: number, y: number) => unknown }
    ).elementFromPoint = (x: number, y: number) => {
        pointAsked++
        if (x < 0 || x >= 200 || y < 100) return null
        const id = ITEM_IDS[Math.floor((y - 100) / 44)]
        return id ? host.querySelector(`[data-menu-item="${id}"]`) : null
    }
})
afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    for (const style of document.head.querySelectorAll('style[data-test]'))
        style.remove()
    delete (document as { elementFromPoint?: unknown }).elementFromPoint
    vi.useRealTimers()
    vi.restoreAllMocks()
})

const ITEM_IDS = [
    'reaction:love',
    'reaction:like',
    'reaction:emphasize',
    'reaction:question',
    'reaction:pin',
    'action:reply',
    'action:copy',
    'action:forward',
    'action:delete',
]
const centre = (id: string) => ({
    x: 100,
    y: 100 + ITEM_IDS.indexOf(id) * 44 + 22,
})

function q(selector: string): HTMLElement {
    const element = host.querySelector<HTMLElement>(selector)
    if (!element) throw new Error(`Missing ${selector}`)
    return element
}
const sheet = () => host.querySelector<HTMLElement>('[data-messages-sheet]')
const item = (id: string) => q(`[data-menu-item="${id}"]`)
const bubble = (id = 'm1') => q(`[data-message-bubble="${id}"]`)
const wrapper = (id = 'm1') => q(`[data-message-press="${id}"]`)
const list = () => q('.ani-msg-list')
const status = () => q('[role="status"]').textContent
const highlighted = () =>
    [...host.querySelectorAll('[data-highlighted]')].map(
        (el) => (el as HTMLElement).dataset.menuItem
    )
/** The press scale a wrapper currently carries (1 when nothing is written). */
function scaleOf(element: Element | null | undefined): number {
    const style = (element as HTMLElement | null | undefined)?.style
    if (!style) return 1
    const transform = /scale\(\s*([-\d.e]+)/.exec(style.transform)
    if (transform) return Number(transform[1])
    const scaled = style.getPropertyValue('scale')
    return scaled ? Number(scaled) : 1
}
const scale = (id = 'm1') => scaleOf(wrapper(id))

/** One scripted pointer event, inside `act`. */
async function ev<T>(fn: () => T): Promise<T> {
    let out: T | undefined
    await act(async () => {
        out = fn()
    })
    return out as T
}
const down = (f: Finger, at: Element, x = 20, y = 20) =>
    ev(() => f.down(at, x, y, (time += 16)))
const move = (f: Finger, at: Element, x: number, y: number) =>
    ev(() => f.move(at, x, y, (time += 16)))
const up = (f: Finger, at: Element, x = 20, y = 20) =>
    ev(() => f.up(at, x, y, (time += 16)))
/** Real time passes (the hold) while the manual clock's frames run (the press spring). */
async function elapse(ms: number, mc?: Manual) {
    for (let t = 0; t < ms; t += 10) {
        const step = Math.min(10, ms - t)
        await act(async () => {
            vi.advanceTimersByTime(step)
            mc?.frame(step)
        })
    }
}
/** Frames only: presence exits, layout and the press spring on the clock. */
async function frames(mc: Manual, count = 60) {
    for (let i = 0; i < count; i++) {
        await act(async () => {
            mc.frame(16)
        })
    }
}
/** A click as the browser sends it after a pointer press (`detail` 1). */
async function click(element: HTMLElement) {
    const event = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        detail: 1,
    })
    await act(async () => {
        element.dispatchEvent(event)
    })
    return event
}
async function key(element: HTMLElement, name: string, shiftKey = false) {
    await act(async () => {
        element.dispatchEvent(
            new KeyboardEvent('keydown', {
                key: name,
                shiftKey,
                bubbles: true,
                cancelable: true,
            })
        )
    })
}
async function render(node: ReactNode) {
    await act(async () => root.render(node))
}
const mounted = async (
    options: {
        reducedMotion?: boolean
        onChoose?: (c: IosMessageChoice) => void
    } = {}
) => {
    const mc = createManualClock(
        options.reducedMotion ? { reducedMotion: true } : {}
    )
    await render(
        <IosMessagesMenu
            clock={mc.clock}
            {...(options.onChoose && { onChoose: options.onChoose })}
        />
    )
    return mc
}
/** Press a bubble and hold past the threshold: the menu is open, the finger still down. */
async function longPress(f: Finger, mc: Manual, id = 'm1', x = 20, y = 20) {
    await down(f, bubble(id), x, y)
    await elapse(HOLD_MS, mc)
}
const slide = async (f: Finger, id: string) => {
    const at = centre(id)
    await move(f, list(), at.x, at.y)
}

describe.each(KINDS)('%s', (kind: Kind) => {
    const finger = (id = 1) => new Finger({ kind: kind, id: id })

    it('opens at the library default hold: 500 ms, not 499 ms', async () => {
        const mc = await mounted()
        const f = finger()
        const press = await down(f, bubble(), 20, 20)
        // a touch is never prevented (touch-action decides); a mouse or pen
        // press on a tracking LongPress is, so no text selection starts (G-5.5)
        expect(press.defaultPrevented).toBe(kind !== 'touch')
        await elapse(HOLD_MS - 1, mc)
        expect(sheet()).toBeNull()
        await elapse(1, mc)
        expect(sheet()?.dataset.messagesSheet).toBe('m1')
        expect(status()).toBe('Message options')
        // the lifted copy of the same bubble, the reactions and the actions
        q('[data-message-lifted="m1"]')
        expect(host.querySelectorAll('[data-menu-item]')).toHaveLength(9)
        expect(q('[role="dialog"]').getAttribute('aria-modal')).toBe('true')
    })

    it('the press shrinks the bubble monotonically toward 0.95 and the lifted copy starts from rest size', async () => {
        const mc = await mounted()
        const f = finger()
        const pressed = wrapper()
        await down(f, bubble(), 20, 20)
        expect(wrapper().hasAttribute('data-pressing')).toBe(true)
        const samples: number[] = [scale()]
        for (let i = 0; i < 24; i++) {
            await elapse(10, mc)
            samples.push(scale())
        }
        for (let i = 1; i < samples.length; i++)
            expect(samples[i]!).toBeLessThanOrEqual(samples[i - 1]! + 1e-9)
        // about 250 ms in: well below 1, not below the target (critically damped)
        expect(samples.at(-1)!).toBeLessThan(0.99)
        expect(samples.at(-1)!).toBeGreaterThanOrEqual(0.95 - 1e-6)
        await elapse(HOLD_MS - 240, mc)
        expect(sheet()).not.toBeNull()
        // reset at begin: the menu measured the rest size (150 + the 12 px lift)
        expect(scaleOf(pressed)).toBe(1)
        expect(q('[data-message-lifted]').style.width).toBe('162px')
        expect(pressed.hasAttribute('data-pressing')).toBe(false)
    })

    it.each([
        [
            'a lift before the hold',
            async (f: Finger) => {
                await up(f, list(), 20, 20)
            },
        ],
        [
            'the slop',
            async (f: Finger) => {
                await move(f, list(), 20 + ALLOWABLE_PX + 4, 20)
            },
        ],
        [
            'a pointercancel',
            async (f: Finger) => {
                await ev(() => f.cancel(list(), (time += 16)))
            },
        ],
        [
            'a window blur',
            async () => {
                await ev(() => window.dispatchEvent(new Event('blur')))
            },
        ],
    ])('%s releases the press and opens nothing', async (_name, end) => {
        const mc = await mounted()
        const f = finger()
        await down(f, bubble(), 20, 20)
        await elapse(200, mc)
        expect(scale()).toBeLessThan(0.99)
        await end(f)
        expect(wrapper().hasAttribute('data-pressing')).toBe(false)
        await elapse(HOLD_MS * 2, mc)
        await frames(mc, 40)
        expect(scale()).toBeCloseTo(1, 3)
        expect(sheet()).toBeNull()
    })

    it('a tap shows the press and the release, and opens nothing', async () => {
        const mc = await mounted()
        const f = finger()
        await down(f, bubble(), 20, 20)
        await elapse(120, mc)
        expect(wrapper().hasAttribute('data-pressing')).toBe(true)
        expect(scale()).toBeLessThan(1)
        await up(f, list(), 20, 20)
        expect(wrapper().hasAttribute('data-pressing')).toBe(false)
        await elapse(HOLD_MS * 2, mc)
        await frames(mc, 40)
        expect(scale()).toBeCloseTo(1, 3)
        expect(sheet()).toBeNull()
        expect(host.querySelectorAll('[data-menu-item]')).toHaveLength(0)
    })

    it('moving past the slop before the threshold is a drag, not a long press; a wobble inside it still opens', async () => {
        const mc = await mounted()
        const f = finger()
        await down(f, bubble(), 20, 20)
        await move(f, bubble(), 20 + ALLOWABLE_PX + 4, 20)
        await elapse(HOLD_MS * 2, mc)
        expect(sheet()).toBeNull()
        await up(f, list(), 40, 20)
        expect(sheet()).toBeNull()
        await down(f, bubble(), 20, 20)
        await move(f, bubble(), 24, 22)
        await elapse(HOLD_MS, mc)
        expect(sheet()).not.toBeNull()
    })

    it('a stage with nothing measurable opens nothing, and does not throw', async () => {
        unmeasured = true
        const mc = await mounted()
        await longPress(finger(), mc)
        expect(sheet()).toBeNull()
        const origin = bubble('m3')
        origin.focus()
        await key(origin, 'ContextMenu')
        expect(sheet()).toBeNull()
    })

    it('a press that is not on a bubble opens nothing and presses nothing', async () => {
        const mc = await mounted()
        const f = finger()
        await down(f, list(), 5, 5)
        expect(host.querySelector('[data-pressing]')).toBeNull()
        await elapse(HOLD_MS * 2, mc)
        expect(sheet()).toBeNull()
    })

    it('sliding highlights one item at a time, across reactions and actions; no hit test during the hold', async () => {
        const mc = await mounted()
        const f = finger()
        await down(f, bubble('m2'), 20, 20)
        await move(f, list(), 23, 21)
        await elapse(HOLD_MS - 20, mc)
        expect(pointAsked).toBe(0)
        await elapse(20, mc)
        expect(highlighted()).toEqual([])
        await slide(f, 'reaction:love')
        expect(highlighted()).toEqual(['reaction:love'])
        await slide(f, 'action:copy')
        expect(highlighted()).toEqual(['action:copy'])
        // off every item: nothing is highlighted
        await move(f, list(), 900, 900)
        expect(highlighted()).toEqual([])
        await slide(f, 'reaction:pin')
        expect(highlighted()).toEqual(['reaction:pin'])
        expect(captures.get(list())).toBe(1)
    })

    it('lifting on an item chooses it, an action or a reaction', async () => {
        const choices: IosMessageChoice[] = []
        const mc = await mounted({ onChoose: (c) => choices.push(c) })
        const f = finger()
        await longPress(f, mc, 'm2')
        await slide(f, 'action:copy')
        const copy = centre('action:copy')
        await up(f, list(), copy.x, copy.y)
        expect(choices).toEqual([
            { kind: 'action', id: 'copy', messageId: 'm2' },
        ])
        expect(status()).toBe('Copy chosen')
        expect(captures.get(list())).toBeUndefined()
        // the click that follows the drag is the library's to cancel (G-5.6)
        expect((await click(list())).defaultPrevented).toBe(true)
        expect(choices).toHaveLength(1)
        await frames(mc)
        expect(sheet()).toBeNull()

        const g = finger(2)
        await longPress(g, mc, 'm1')
        await slide(g, 'reaction:question')
        const at = centre('reaction:question')
        await up(g, list(), at.x, at.y)
        expect(choices.at(-1)).toEqual({
            kind: 'reaction',
            id: 'question',
            messageId: 'm1',
        })
    })

    it('lifting outside every item keeps the menu open, with no highlight and no choice', async () => {
        const choose = vi.fn()
        const mc = await mounted({ onChoose: choose })
        const f = finger()
        await longPress(f, mc)
        await slide(f, 'action:copy')
        await move(f, list(), 900, 900)
        await up(f, list(), 900, 900)
        expect(choose).not.toHaveBeenCalled()
        await frames(mc)
        expect(sheet()).not.toBeNull()
        expect(highlighted()).toEqual([])
        expect(status()).toBe('Message options')
    })

    it('lifting in place keeps the menu open, and a tap on an item then chooses it', async () => {
        const choices: IosMessageChoice[] = []
        const mc = await mounted({ onChoose: (c) => choices.push(c) })
        const f = finger()
        await longPress(f, mc, 'm4')
        await up(f, list(), 20, 20)
        expect(sheet()).not.toBeNull()
        expect(choices).toEqual([])
        await act(async () => item('action:reply').click())
        expect(choices).toEqual([
            { kind: 'action', id: 'reply', messageId: 'm4' },
        ])
    })

    it('a backdrop tap dismisses on the lift; a press that only goes down, or a drag from it, does not', async () => {
        const mc = await mounted()
        const f = finger()
        await longPress(f, mc)
        await up(f, list(), 20, 20)
        const backdrop = q('.ani-msg-backdrop')
        const g = finger(2)
        await down(g, backdrop, 5, 5)
        await elapse(60, mc)
        expect(sheet()?.hasAttribute('data-exiting')).toBe(false)
        expect(status()).toBe('Message options')
        await up(g, backdrop, 5, 5)
        expect(status()).toBe('Menu closed')
        await frames(mc)
        expect(sheet()).toBeNull()

        // a drag from the backdrop is a pan, not a tap
        await longPress(f, mc, 'm2')
        await up(f, list(), 20, 20)
        const again = q('.ani-msg-backdrop')
        await down(g, again, 5, 5)
        await move(g, again, 5 + 60, 5)
        await up(g, again, 65, 5)
        await frames(mc)
        expect(sheet()).not.toBeNull()
        expect(status()).toBe('Message options')
    })

    it('Escape dismisses', async () => {
        const mc = await mounted()
        const f = finger()
        await longPress(f, mc)
        await up(f, list(), 20, 20)
        await key(q('[role="dialog"]'), 'Escape')
        expect(status()).toBe('Menu closed')
        await frames(mc)
        expect(sheet()).toBeNull()
    })

    it('a browser or lost-capture cancel keeps the menu open and clears the press and the highlight; blur dismisses', async () => {
        const mc = await mounted()
        const f = finger()
        await longPress(f, mc)
        await slide(f, 'action:copy')
        expect(highlighted()).toEqual(['action:copy'])
        await ev(() => f.cancel(list(), (time += 16)))
        await frames(mc, 30)
        expect(sheet()).not.toBeNull()
        expect(highlighted()).toEqual([])
        expect(host.querySelector('[data-pressing]')).toBeNull()
        expect(status()).toBe('Message options')

        // dismiss it, then the capture is lost from under a second hold
        await key(q('[role="dialog"]'), 'Escape')
        await frames(mc)
        expect(sheet()).toBeNull()
        const g = finger(2)
        await longPress(g, mc, 'm3')
        await slide(g, 'reaction:like')
        await ev(() => g.lostCapture(list()))
        await frames(mc, 30)
        expect(sheet()).not.toBeNull()
        expect(highlighted()).toEqual([])

        await key(q('[role="dialog"]'), 'Escape')
        await frames(mc)
        // the window loses focus: dismissed
        const h = finger(3)
        await longPress(h, mc, 'm5')
        expect(sheet()).not.toBeNull()
        await ev(() => window.dispatchEvent(new Event('blur')))
        expect(status()).toBe('Cancelled')
        await frames(mc)
        expect(sheet()).toBeNull()
    })

    it('a second press while a menu is open is not a new long press', async () => {
        const mc = await mounted()
        const f = finger()
        await longPress(f, mc, 'm1')
        await up(f, list(), 20, 20)
        await down(finger(2), q('[data-message-lifted]'), 20, 20)
        // (the backdrop covers the list on a device; a press on a list bubble
        // is dispatched directly: it is not received either)
        await down(finger(3), bubble('m2'), 20, 20)
        expect(host.querySelector('[data-pressing]')).toBeNull()
        await elapse(HOLD_MS * 2, mc)
        expect(host.querySelectorAll('[data-messages-sheet]')).toHaveLength(1)
        expect(sheet()?.dataset.messagesSheet).toBe('m1')
        expect(host.querySelector('[data-pressing]')).toBeNull()
    })

    it('a second finger during the hold changes nothing: the first finger opens the menu, the second one presses nothing', async () => {
        const mc = await mounted()
        const first = finger(1)
        // a real second touch is not primary
        const second = new Finger({ kind: kind, id: 2, primary: false })
        await down(first, bubble('m1'), 20, 20)
        await elapse(100, mc)
        await down(second, bubble('m2'), 20, 20)
        expect(wrapper('m1').hasAttribute('data-pressing')).toBe(true)
        expect(wrapper('m2').hasAttribute('data-pressing')).toBe(false)
        await elapse(HOLD_MS - 100 - 1, mc)
        expect(sheet()).toBeNull()
        await elapse(1, mc)
        expect(host.querySelectorAll('[data-messages-sheet]')).toHaveLength(1)
        expect(sheet()?.dataset.messagesSheet).toBe('m1')
        // the second finger's moves and lift move nothing
        await move(second, list(), 150, 150)
        expect(highlighted()).toEqual([])
        await up(second, list(), 150, 150)
        expect(sheet()).not.toBeNull()
        await up(first, list(), 20, 20)
        expect(sheet()?.dataset.messagesSheet).toBe('m1')
        expect(host.querySelector('[data-pressing]')).toBeNull()
        expect(scale('m2')).toBe(1)
    })

    it("a second finger's tap on the backdrop while the first slides does not dismiss, and the first finger's lift still chooses", async () => {
        const choices: IosMessageChoice[] = []
        const mc = await mounted({ onChoose: (c) => choices.push(c) })
        const first = finger(1)
        const second = new Finger({ kind: kind, id: 2, primary: false })
        await longPress(first, mc)
        await slide(first, 'reaction:love')
        expect(highlighted()).toEqual(['reaction:love'])
        const backdrop = q('.ani-msg-backdrop')
        await down(second, backdrop, 5, 5)
        await up(second, backdrop, 5, 5)
        await frames(mc, 10)
        expect(sheet()?.hasAttribute('data-exiting')).toBe(false)
        expect(status()).toBe('Message options')
        expect(highlighted()).toEqual(['reaction:love'])
        expect(host.querySelectorAll('[data-messages-sheet]')).toHaveLength(1)
        await slide(first, 'action:copy')
        const copy = centre('action:copy')
        await up(first, list(), copy.x, copy.y)
        expect(choices).toEqual([
            { kind: 'action', id: 'copy', messageId: 'm1' },
        ])
        expect(host.querySelector('[data-pressing]')).toBeNull()
        await frames(mc)
        expect(sheet()).toBeNull()
    })

    it("a second finger's tap on the backdrop after the first lifted in place still dismisses", async () => {
        const mc = await mounted()
        const first = finger(1)
        await longPress(first, mc)
        await up(first, list(), 20, 20)
        const second = new Finger({ kind: kind, id: 2, primary: false })
        const backdrop = q('.ani-msg-backdrop')
        await down(second, backdrop, 5, 5)
        await up(second, backdrop, 5, 5)
        expect(status()).toBe('Menu closed')
    })

    it('unmounting mid-press leaves no pending open, no warning and no pending press', async () => {
        const mc = await mounted()
        const error = vi
            .spyOn(console, 'error')
            .mockImplementation(() => undefined)
        const warn = vi
            .spyOn(console, 'warn')
            .mockImplementation(() => undefined)
        const f = finger()
        await down(f, bubble(), 20, 20)
        await elapse(100, mc)
        expect(vi.getTimerCount()).toBe(1)
        await act(async () => root.unmount())
        expect(vi.getTimerCount()).toBe(0)
        await elapse(HOLD_MS * 2)
        root = createRoot(host)
        await render(<IosMessagesMenu clock={mc.clock} />)
        expect(scale()).toBe(1)
        expect(sheet()).toBeNull()
        expect(error).not.toHaveBeenCalled()
        expect(warn).not.toHaveBeenCalled()
    })

    it('unmounting with the menu open is clean', async () => {
        const mc = await mounted()
        const error = vi
            .spyOn(console, 'error')
            .mockImplementation(() => undefined)
        await longPress(finger(), mc)
        expect(sheet()).not.toBeNull()
        await act(async () => root.unmount())
        await frames(mc, 10)
        root = createRoot(host)
        expect(error).not.toHaveBeenCalled()
    })
})

describe('the native policy (the LongPress default, nothing of the bed own)', () => {
    const inline = (el: HTMLElement) => el.style.getPropertyValue('user-select')
    const probe = (type: 'contextmenu' | 'selectstart', at: Element) => {
        const event = new Event(type, { bubbles: true, cancelable: true })
        at.dispatchEvent(event)
        return event.defaultPrevented
    }
    const styleList = () => {
        const style = document.createElement('style')
        style.dataset.test = ''
        style.textContent = '.ani-msg-list { user-select: auto }'
        document.head.appendChild(style)
    }

    it.each([
        'touch',
        'pen',
    ] as const)('a %s press: the list is leased from attach, selectstart is cancelled for the press only', async (kind) => {
        styleList()
        const mc = await mounted()
        const f = new Finger({ kind: kind })
        const target = list()
        // the lease: written at attach where the computed value is the default
        expect(inline(target)).toBe('none')
        expect(probe('selectstart', bubble())).toBe(false)
        await down(f, bubble(), 20, 20)
        expect(probe('selectstart', bubble())).toBe(true)
        await elapse(HOLD_MS, mc)
        expect(inline(target)).toBe('none')
        expect(probe('selectstart', bubble())).toBe(true)
        await up(f, target, 20, 20)
        expect(probe('selectstart', bubble())).toBe(false)
        expect(inline(target)).toBe('none')
    })

    it('a mouse press cancels no selectstart and leaves the lease as it is', async () => {
        styleList()
        const mc = await mounted()
        const f = new Finger({ kind: 'mouse' })
        await down(f, bubble(), 20, 20)
        await elapse(HOLD_MS, mc)
        expect(inline(list())).toBe('none')
        expect(probe('selectstart', bubble())).toBe(false)
        await up(f, list(), 20, 20)
    })

    it('the lease is restored at unmount, and a mouse right-click still opens the menu', async () => {
        styleList()
        const mc = await mounted()
        const target = list()
        await down(new Finger({ kind: 'touch' }), bubble(), 20, 20)
        expect(inline(target)).toBe('none')
        await act(async () => root.unmount())
        expect(inline(target)).toBe('')
        expect(probe('selectstart', target)).toBe(false)
        root = createRoot(host)
        await render(<IosMessagesMenu clock={mc.clock} />)
        const menu = new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
        })
        await act(async () => {
            bubble('m3').dispatchEvent(menu)
        })
        expect(menu.defaultPrevented).toBe(true)
        expect(sheet()?.dataset.messagesSheet).toBe('m3')
    })

    it('a touch hold opens the menu once: its contextmenu was already cancelled by the library', async () => {
        const mc = await mounted()
        const f = new Finger({ kind: 'touch' })
        await down(f, bubble('m2'), 20, 20)
        await elapse(HOLD_MS, mc)
        // the browser's own long-press contextmenu, late: cancelled, no second request
        expect(probe('contextmenu', bubble('m2'))).toBe(true)
        expect(host.querySelectorAll('[data-messages-sheet]')).toHaveLength(1)
        expect(sheet()?.dataset.messagesSheet).toBe('m2')
    })

    it('the bed styles no user-select or touch-callout outside its sheet', async () => {
        await mounted()
        const bed = host.querySelector('style')?.textContent ?? ''
        const rules = bed
            .split('}')
            .filter((rule) => /user-select|touch-callout/.test(rule))
        expect(rules.length).toBeGreaterThan(0)
        for (const rule of rules) expect(rule).toMatch(/\.ani-msg-sheet\{/)
        // the sheet is outside the list's lease; the list is the library's
        expect(bed).toMatch(/\.ani-msg-list\{[^}]*touch-action:none/)
        expect(bed).toMatch(/\.ani-msg-backdrop\{[^}]*touch-action:none/)
        expect(bed).toMatch(/\.ani-msg-sheet\{[^}]*touch-action:none/)
    })
})

describe('reduced motion: no scale at all, a tint instead', () => {
    it.each(
        KINDS
    )('%s: the scale stays exactly 1 and the tint toggles', async (kind) => {
        const mc = await mounted({ reducedMotion: true })
        const f = new Finger({ kind: kind })
        await down(f, bubble(), 20, 20)
        expect(wrapper().hasAttribute('data-pressing')).toBe(true)
        for (let i = 0; i < 20; i++) {
            await elapse(10, mc)
            expect(scale()).toBe(1)
        }
        await up(f, list(), 20, 20)
        expect(wrapper().hasAttribute('data-pressing')).toBe(false)
        await frames(mc, 20)
        expect(scale()).toBe(1)
        expect(sheet()).toBeNull()
    })

    it('a held press under reduced motion still opens the menu with the bubble at rest size', async () => {
        const mc = await mounted({ reducedMotion: true })
        const pressed = wrapper()
        await longPress(new Finger({ kind: 'touch' }), mc)
        expect(sheet()).not.toBeNull()
        expect(scaleOf(pressed)).toBe(1)
        expect(q('[data-message-lifted]').style.width).toBe('162px')
    })
})

describe('the conversation (N4)', () => {
    it('rows take their own height; consecutive bubbles of one sender group, and the last of each run has the tail', async () => {
        await mounted()
        const rows = [
            ...host.querySelectorAll<HTMLElement>('[data-message-row]'),
        ]
        expect(rows.map((r) => r.dataset.messageRow)).toEqual(
            MESSAGES.map((m) => m.id)
        )
        for (const [index, row] of rows.entries()) {
            const message = MESSAGES[index]!
            expect(row.style.height, message.id).toBe('')
            expect(row.hasAttribute('data-continues'), message.id).toBe(
                MESSAGES[index - 1]?.from === message.from
            )
            expect(
                bubble(message.id).querySelector('.ani-msg-tail') !== null,
                message.id
            ).toBe(MESSAGES[index + 1]?.from !== message.from)
        }
    })

    it('a lifted bubble\u2019s row keeps the height it had, and gives it back when the menu closes', async () => {
        const mc = await mounted()
        // m4 ends a run of Maya's: it has the tail
        const row = q('[data-message-row="m4"]')
        Object.defineProperty(row, 'offsetHeight', {
            configurable: true,
            get: () => 64,
        })
        const f = new Finger({ kind: 'touch', id: 1 })
        await longPress(f, mc, 'm4')
        expect(sheet()).not.toBeNull()
        expect(row.style.height).toBe('64px')
        // the lifted copy carries the tail its bubble had
        expect(
            q('[data-message-lifted="m4"]').querySelector('.ani-msg-tail')
        ).not.toBeNull()
        await up(f, list())
        await key(sheet()!, 'Escape')
        await frames(mc)
        expect(row.style.height).toBe('')
    })

    it('the backdrop is the material and fades itself: nothing under it carries its own blur', async () => {
        const mc = await mounted()
        const f = new Finger({ kind: 'touch', id: 1 })
        await longPress(f, mc)
        const backdrop = q('.ani-msg-backdrop')
        expect(backdrop.children).toHaveLength(0)
        expect(backdrop.style.opacity).not.toBe('')
    })

    it('the bar pops on a spring: it overshoots its size a little, then rests at 1 (mutation: pop-tween)', async () => {
        const mc = await mounted()
        const f = new Finger({ kind: 'touch', id: 1 })
        await longPress(f, mc)
        const bar = q('.ani-msg-bar')
        const samples: number[] = []
        for (let i = 0; i < 40; i++) {
            await frames(mc, 1)
            // the presence writes scaleX/scaleY while it runs, nothing at rest
            const x = /scaleX\(\s*([-\d.e]+)/.exec(bar.style.transform)
            samples.push(x ? Number(x[1]) : 1)
        }
        // bounce 0.18 from 0.86: a peak of about 1.0016, which no ease-out reaches
        expect(Math.max(...samples)).toBeGreaterThan(1.0005)
        expect(samples.at(-1)).toBeCloseTo(1, 4)
    })

    it('focus is drawn after keys only: the stage records the last input', async () => {
        await mounted()
        const stage = q('[data-ios-messages]')
        await act(async () =>
            bubble('m2').dispatchEvent(
                new PointerEvent('pointerdown', { bubbles: true })
            )
        )
        expect(stage.dataset.input).toBe('pointer')
        await key(bubble('m2'), 'Tab')
        expect(stage.dataset.input).toBe('keyboard')
        const css = host.querySelector('style')!.textContent!
        expect(css).toContain(
            '.ani-ios-messages[data-input="keyboard"] .ani-msg-bubble:focus-visible'
        )
        expect(css).not.toMatch(/(^|\n)\.ani-msg-bubble:focus-visible/)
    })
})

describe('purpose text', () => {
    const read = (path: string) =>
        readFileSync(new URL(path, import.meta.url), 'utf8')

    it('the conversation carries a caption saying what to do, above the first bubble', async () => {
        await mounted()
        const caption = q('[data-messages-caption]')
        expect(caption.textContent).toBe(
            'Touch and hold a message, then slide to a reaction or action and lift.'
        )
        expect(
            caption.compareDocumentPosition(bubble('m1')) &
                Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy()
    })

    it('the lab hint and the README row say touch and hold, slide and lift, and the 500 ms hold', () => {
        const lab = read('../lab.tsx')
        const hint = /hint: 'Touch and hold a message[^']*'/.exec(lab)?.[0]
        expect(hint).toBeDefined()
        expect(hint).toMatch(/Slide to an item and lift to choose it/)
        expect(hint).toMatch(/keeps the menu open/)
        expect(hint).not.toMatch(/450/)
        const readme = read('../README.md')
        const row = readme
            .split('\n')
            .find((l) => l.startsWith('| `IosMessagesMenu`'))
        expect(row).toBeDefined()
        expect(row).toMatch(/500 ms/)
        expect(row).not.toMatch(/450/)
        expect(row).toMatch(/Touch and hold a message, then slide/)
        expect(row).toMatch(/KEEPS the menu open/)
        expect(row).toMatch(/CDP: Chromium only/)
    })
})

describe('keyboard and assistive paths', () => {
    it('the context-menu key opens with focus on the first item; arrows walk, Escape returns focus to the bubble', async () => {
        const mc = await mounted()
        const origin = bubble('m3')
        origin.focus()
        await key(origin, 'ContextMenu')
        expect(sheet()?.dataset.messagesSheet).toBe('m3')
        expect(document.activeElement).toBe(item('reaction:love'))
        expect(item('reaction:love').hasAttribute('data-highlighted')).toBe(
            true
        )
        await key(document.activeElement as HTMLElement, 'ArrowDown')
        expect(document.activeElement).toBe(item('reaction:like'))
        await key(document.activeElement as HTMLElement, 'End')
        expect(document.activeElement).toBe(item('action:delete'))
        await key(document.activeElement as HTMLElement, 'ArrowDown')
        expect(document.activeElement).toBe(item('reaction:love'))
        await key(document.activeElement as HTMLElement, 'ArrowUp')
        expect(document.activeElement).toBe(item('action:delete'))
        await key(document.activeElement as HTMLElement, 'Home')
        expect(document.activeElement).toBe(item('reaction:love'))
        // Tab walks the items instead of leaving the dialog
        await key(document.activeElement as HTMLElement, 'Tab')
        expect(document.activeElement).toBe(item('reaction:like'))
        await key(document.activeElement as HTMLElement, 'Tab', true)
        expect(document.activeElement).toBe(item('reaction:love'))
        await key(document.activeElement as HTMLElement, 'Escape')
        await frames(mc)
        expect(sheet()).toBeNull()
        expect(document.activeElement).toBe(bubble('m3'))
    })

    it.each([
        ['Shift+F10', 'F10', true],
        ['Enter', 'Enter', false],
        ['Space', ' ', false],
    ] as const)('%s opens it with focus on the first item; activating an item chooses it and focus returns to the bubble', async (_name, name, shift) => {
        const choices: IosMessageChoice[] = []
        const mc = await mounted({ onChoose: (c) => choices.push(c) })
        const origin = bubble('m5')
        origin.focus()
        // F10 without Shift is the browser's own
        if (name === 'F10') {
            await key(origin, 'F10', false)
            expect(sheet()).toBeNull()
        }
        await key(origin, name, shift)
        expect(sheet()?.dataset.messagesSheet).toBe('m5')
        expect(document.activeElement).toBe(item('reaction:love'))
        await key(document.activeElement as HTMLElement, 'ArrowDown')
        // a button's own Enter/Space activation is a click
        await act(async () => (document.activeElement as HTMLElement).click())
        expect(choices).toEqual([
            { kind: 'reaction', id: 'like', messageId: 'm5' },
        ])
        await frames(mc)
        expect(sheet()).toBeNull()
        expect(document.activeElement).toBe(bubble('m5'))
    })

    it('Enter that is not on a bubble is not an open request', async () => {
        await mounted()
        await key(list(), 'Enter')
        expect(sheet()).toBeNull()
    })

    it('a mouse right-click opens the menu (the pointer variant: focus on the dialog)', async () => {
        await mounted()
        const menu = new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
        })
        await act(async () => {
            bubble('m4').dispatchEvent(menu)
        })
        expect(menu.defaultPrevented).toBe(true)
        expect(sheet()?.dataset.messagesSheet).toBe('m4')
        expect(document.activeElement).toBe(q('[role="dialog"]'))
        // a right-click off every bubble is still masked
        const off = new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
        })
        await act(async () => {
            list().dispatchEvent(off)
        })
        expect(off.defaultPrevented).toBe(true)
    })
})

describe('instances and data', () => {
    it('instances do not share open state or press state, and bad data is refused', async () => {
        const mc = createManualClock()
        await render(
            <>
                <div data-instance="a">
                    <IosMessagesMenu clock={mc.clock} />
                </div>
                <div data-instance="b">
                    <IosMessagesMenu clock={mc.clock} />
                </div>
            </>
        )
        const first = host.querySelector<HTMLElement>(
            '[data-instance="a"] [data-message-bubble="m1"]'
        )!
        await down(new Finger({ kind: 'touch' }), first, 20, 20)
        expect(
            host.querySelector('[data-instance="a"] [data-pressing]')
        ).not.toBeNull()
        expect(
            host.querySelector('[data-instance="b"] [data-pressing]')
        ).toBeNull()
        await elapse(HOLD_MS, mc)
        expect(host.querySelectorAll('[data-messages-sheet]')).toHaveLength(1)
        expect(
            host.querySelector('[data-instance="b"] [data-messages-sheet]')
        ).toBeNull()
        await act(async () => root.unmount())
        root = createRoot(host)
        const error = vi
            .spyOn(console, 'error')
            .mockImplementation(() => undefined)
        const [one] = MESSAGES
        await expect(
            act(async () =>
                root.render(<IosMessagesMenu messages={[one!, one!]} />)
            )
        ).rejects.toThrow(TypeError)
        error.mockRestore()
    })
})

// G-01: the sheet's presence runs on the bed's clock explicitly, so a bed
// nested in another group dismisses on its own clock (layout §9.6).
it('nested in a paused group, the menu opens and dismisses on the bed’s clock', async () => {
    const outer = createManualClock()
    const mc = createManualClock()
    outer.clock.pause()
    await render(
        <LayoutGroup clock={outer.clock}>
            <IosMessagesMenu clock={mc.clock} />
        </LayoutGroup>
    )
    const f = new Finger({ kind: 'touch', id: 1 })
    await longPress(f, mc)
    await up(f, list(), 20, 20)
    expect(sheet()?.dataset.messagesSheet).toBe('m1')
    await key(q('[role="dialog"]'), 'Escape')
    expect(status()).toBe('Menu closed')
    await frames(mc)
    expect(sheet()).toBeNull()
})
