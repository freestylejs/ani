// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../core/src/testing/index'
import { LONG_PRESS } from '../interaction_math'
import {
    type IosMessageChoice,
    IosMessagesMenu,
    MESSAGES,
} from '../ios_messages_menu'

// The Messages context menu's state machine in jsdom: the long press, the
// drag-highlight, release-to-choose, the dismissals, the keyboard path and an
// unmount mid-press. jsdom has no layout engine: the menu items get fixed
// rectangles here, and geometry (the lift, the backdrop) is proven by the real
// Chromium/WebKit smoke case `ios_beds:Messages` and the FP corpus row.

let host: HTMLDivElement
let unmeasured = false
let root: Root
const descriptors = new Map<string, PropertyDescriptor | undefined>()
beforeEach(() => {
    ;(
        globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true
    unmeasured = false
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    const captures = new WeakMap<Element, number>()
    for (const key of [
        'setPointerCapture',
        'hasPointerCapture',
        'releasePointerCapture',
    ])
        descriptors.set(
            key,
            Object.getOwnPropertyDescriptor(Element.prototype, key)
        )
    Object.defineProperties(Element.prototype, {
        setPointerCapture: {
            configurable: true,
            value(this: Element, id: number) {
                captures.set(this, id)
            },
        },
        hasPointerCapture: {
            configurable: true,
            value(this: Element, id: number) {
                return captures.get(this) === id
            },
        },
        releasePointerCapture: {
            configurable: true,
            value(this: Element, id: number) {
                if (captures.get(this) === id) captures.delete(this)
            },
        },
    })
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
    // fixed rectangles for the menu items: nine rows of 44 px from y = 100
    const rect = HTMLElement.prototype.getBoundingClientRect
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
        function (this: HTMLElement) {
            const item = this.dataset.menuItem
            if (item) {
                const index = ITEM_IDS.indexOf(item)
                return new DOMRect(0, 100 + index * 44, 200, 44)
            }
            if (this.dataset.messageBubble !== undefined)
                return new DOMRect(20, 300, 150, 36)
            if (this.dataset.iosMessages !== undefined && !unmeasured)
                return new DOMRect(0, 0, 360, 780)
            if (this.dataset.iosMessages !== undefined) return new DOMRect()
            return rect.call(this)
        }
    )
})
afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    for (const [key, descriptor] of descriptors) {
        if (descriptor)
            Object.defineProperty(Element.prototype, key, descriptor)
        else Reflect.deleteProperty(Element.prototype, key)
    }
    descriptors.clear()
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
const status = () => q('[role="status"]').textContent

function pointerEvent(type: string, x: number, y: number, id = 1) {
    const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
    })
    Object.defineProperties(event, {
        clientX: { value: x },
        clientY: { value: y },
        pointerId: { value: id },
        pointerType: { value: 'mouse' },
    })
    return event
}
async function pointer(
    element: HTMLElement,
    type: string,
    x: number,
    y: number,
    id = 1
) {
    await act(async () => {
        element.dispatchEvent(pointerEvent(type, x, y, id))
    })
}
async function hold(ms: number) {
    await act(async () => {
        vi.advanceTimersByTime(ms)
    })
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
/** Presence exits and the focus return run on the clock's frames. */
async function frames(mc: ReturnType<typeof createManualClock>, count = 60) {
    for (let i = 0; i < count; i++) {
        await act(async () => {
            mc.frame(16)
        })
    }
}
async function render(node: ReactNode) {
    await act(async () => root.render(node))
}
/** Press a bubble, hold past the threshold: the menu is open. */
async function longPress(id = 'm1', x = 20, y = 20) {
    await pointer(bubble(id), 'pointerdown', x, y)
    await hold(LONG_PRESS.delayMs)
}

it('a hold of the threshold opens the menu, one short of it does not', async () => {
    const mc = createManualClock()
    await render(<IosMessagesMenu clock={mc.clock} />)
    await pointer(bubble(), 'pointerdown', 20, 20)
    await hold(LONG_PRESS.delayMs - 1)
    expect(sheet()).toBeNull()
    await hold(1)
    expect(sheet()?.dataset.messagesSheet).toBe('m1')
    expect(status()).toBe('Message options')
    // the lifted copy of the same bubble, the reactions and the actions
    q('[data-message-lifted="m1"]')
    expect(host.querySelectorAll('[data-menu-item]')).toHaveLength(9)
    expect(q('[role="dialog"]').getAttribute('aria-modal')).toBe('true')
})

it('moving past the slop before the threshold is a drag, not a long press', async () => {
    const mc = createManualClock()
    await render(<IosMessagesMenu clock={mc.clock} />)
    await pointer(bubble(), 'pointerdown', 20, 20)
    await pointer(bubble(), 'pointermove', 20 + LONG_PRESS.slopPx + 4, 20)
    await hold(LONG_PRESS.delayMs * 2)
    expect(sheet()).toBeNull()
    await pointer(bubble(), 'pointerup', 40, 20)
    expect(sheet()).toBeNull()
    // a wobble inside the slop still opens it
    await pointer(bubble(), 'pointerdown', 20, 20)
    await pointer(bubble(), 'pointermove', 24, 22)
    await hold(LONG_PRESS.delayMs)
    expect(sheet()).not.toBeNull()
})

it('a stage with nothing measurable opens nothing, and does not throw', async () => {
    const mc = createManualClock()
    unmeasured = true
    await render(<IosMessagesMenu clock={mc.clock} />)
    await longPress()
    expect(sheet()).toBeNull()
    const origin = bubble('m3')
    origin.focus()
    await key(origin, 'ContextMenu')
    expect(sheet()).toBeNull()
})

it('a press that is not on a bubble, or a lifted finger before the threshold, opens nothing', async () => {
    const mc = createManualClock()
    await render(<IosMessagesMenu clock={mc.clock} />)
    await pointer(q('.ani-msg-list'), 'pointerdown', 5, 5)
    await hold(LONG_PRESS.delayMs * 2)
    expect(sheet()).toBeNull()
    await pointer(bubble(), 'pointerdown', 20, 20)
    await hold(LONG_PRESS.delayMs / 2)
    await pointer(bubble(), 'pointerup', 20, 20)
    await hold(LONG_PRESS.delayMs * 2)
    expect(sheet()).toBeNull()
})

it('dragging across the menu highlights one item at a time; release on an item chooses it', async () => {
    const mc = createManualClock()
    const choices: IosMessageChoice[] = []
    await render(
        <IosMessagesMenu clock={mc.clock} onChoose={(c) => choices.push(c)} />
    )
    await longPress('m2')
    const list = q('.ani-msg-list')
    const highlighted = () =>
        [...host.querySelectorAll('[data-highlighted]')].map(
            (el) => (el as HTMLElement).dataset.menuItem
        )
    expect(highlighted()).toEqual([])
    const love = centre('reaction:love')
    await pointer(list, 'pointermove', love.x, love.y)
    expect(highlighted()).toEqual(['reaction:love'])
    const copy = centre('action:copy')
    await pointer(list, 'pointermove', copy.x, copy.y)
    expect(highlighted()).toEqual(['action:copy'])
    // off every item: nothing is highlighted
    await pointer(list, 'pointermove', 900, 900)
    expect(highlighted()).toEqual([])
    await pointer(list, 'pointermove', copy.x, copy.y)
    await pointer(list, 'pointerup', copy.x, copy.y)
    expect(choices).toEqual([{ kind: 'action', id: 'copy', messageId: 'm2' }])
    expect(status()).toBe('Copy chosen')
    await frames(mc)
    expect(sheet()).toBeNull()
})

it('a reaction is chosen the same way', async () => {
    const mc = createManualClock()
    const choices: IosMessageChoice[] = []
    await render(
        <IosMessagesMenu clock={mc.clock} onChoose={(c) => choices.push(c)} />
    )
    await longPress('m1')
    const love = centre('reaction:question')
    await pointer(q('.ani-msg-list'), 'pointermove', love.x, love.y)
    await pointer(q('.ani-msg-list'), 'pointerup', love.x, love.y)
    expect(choices).toEqual([
        { kind: 'reaction', id: 'question', messageId: 'm1' },
    ])
})

it('releasing outside every item after a drag dismisses without choosing', async () => {
    const mc = createManualClock()
    const choose = vi.fn()
    await render(<IosMessagesMenu clock={mc.clock} onChoose={choose} />)
    await longPress()
    const list = q('.ani-msg-list')
    const copy = centre('action:copy')
    await pointer(list, 'pointermove', copy.x, copy.y)
    await pointer(list, 'pointermove', 900, 900)
    await pointer(list, 'pointerup', 900, 900)
    expect(choose).not.toHaveBeenCalled()
    expect(status()).toBe('Menu closed')
    await frames(mc)
    expect(sheet()).toBeNull()
})

it('releasing in place keeps the menu open for a tap, and a tap on an item chooses it', async () => {
    const mc = createManualClock()
    const choices: IosMessageChoice[] = []
    await render(
        <IosMessagesMenu clock={mc.clock} onChoose={(c) => choices.push(c)} />
    )
    await longPress('m4')
    await pointer(q('.ani-msg-list'), 'pointerup', 20, 20)
    expect(sheet()).not.toBeNull()
    expect(choices).toEqual([])
    await act(async () => item('action:reply').click())
    expect(choices).toEqual([{ kind: 'action', id: 'reply', messageId: 'm4' }])
})

it('a pointer cancel dismisses a pointer-opened menu and a pending press', async () => {
    const mc = createManualClock()
    await render(<IosMessagesMenu clock={mc.clock} />)
    await pointer(bubble(), 'pointerdown', 20, 20)
    await pointer(q('.ani-msg-list'), 'pointercancel', 20, 20)
    await hold(LONG_PRESS.delayMs * 2)
    expect(sheet()).toBeNull()
    await longPress('m3')
    expect(sheet()).not.toBeNull()
    await pointer(q('.ani-msg-list'), 'pointercancel', 20, 20)
    expect(status()).toBe('Cancelled')
    await frames(mc)
    expect(sheet()).toBeNull()
})

it('Escape dismisses and the backdrop dismisses', async () => {
    const mc = createManualClock()
    await render(<IosMessagesMenu clock={mc.clock} />)
    await longPress()
    await pointer(q('.ani-msg-list'), 'pointerup', 20, 20)
    await key(q('[role="dialog"]'), 'Escape')
    expect(status()).toBe('Menu closed')
    await frames(mc)
    expect(sheet()).toBeNull()
    await longPress('m2')
    await pointer(q('.ani-msg-list'), 'pointerup', 20, 20)
    await pointer(q('.ani-msg-backdrop'), 'pointerdown', 5, 5)
    await frames(mc)
    expect(sheet()).toBeNull()
})

it('keyboard: the context-menu key opens with focus on the first item; arrows walk, Escape returns focus to the bubble', async () => {
    const mc = createManualClock()
    await render(<IosMessagesMenu clock={mc.clock} />)
    const origin = bubble('m3')
    origin.focus()
    await key(origin, 'ContextMenu')
    expect(sheet()?.dataset.messagesSheet).toBe('m3')
    expect(document.activeElement).toBe(item('reaction:love'))
    expect(item('reaction:love').hasAttribute('data-highlighted')).toBe(true)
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

it('keyboard: Shift+F10 opens, activating an item chooses it and focus returns to the bubble', async () => {
    const mc = createManualClock()
    const choices: IosMessageChoice[] = []
    await render(
        <IosMessagesMenu clock={mc.clock} onChoose={(c) => choices.push(c)} />
    )
    const origin = bubble('m5')
    origin.focus()
    await key(origin, 'F10', false)
    expect(sheet()).toBeNull()
    await key(origin, 'F10', true)
    expect(sheet()?.dataset.messagesSheet).toBe('m5')
    await key(document.activeElement as HTMLElement, 'ArrowDown')
    // a button's own Enter/Space activation is a click
    await act(async () => (document.activeElement as HTMLElement).click())
    expect(choices).toEqual([{ kind: 'reaction', id: 'like', messageId: 'm5' }])
    await frames(mc)
    expect(sheet()).toBeNull()
    expect(document.activeElement).toBe(bubble('m5'))
})

it('a second press while a menu is open is not a new long press', async () => {
    const mc = createManualClock()
    await render(<IosMessagesMenu clock={mc.clock} />)
    await longPress('m1')
    await pointer(q('.ani-msg-list'), 'pointerup', 20, 20)
    await pointer(q('[data-message-lifted]'), 'pointerdown', 20, 20)
    await hold(LONG_PRESS.delayMs * 2)
    expect(host.querySelectorAll('[data-messages-sheet]')).toHaveLength(1)
})

it('unmounting mid-press leaves no pending open and no warning', async () => {
    const mc = createManualClock()
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await render(<IosMessagesMenu clock={mc.clock} />)
    await pointer(bubble(), 'pointerdown', 20, 20)
    expect(vi.getTimerCount()).toBe(1)
    await act(async () => root.unmount())
    expect(vi.getTimerCount()).toBe(0)
    await hold(LONG_PRESS.delayMs * 2)
    root = createRoot(host)
    expect(error).not.toHaveBeenCalled()
    expect(warn).not.toHaveBeenCalled()
})

it('unmounting with the menu open is clean', async () => {
    const mc = createManualClock()
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await render(<IosMessagesMenu clock={mc.clock} />)
    await longPress()
    expect(sheet()).not.toBeNull()
    await act(async () => root.unmount())
    await frames(mc, 10)
    root = createRoot(host)
    expect(error).not.toHaveBeenCalled()
})

it('instances do not share open state, and bad data is refused', async () => {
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
    await pointer(first, 'pointerdown', 20, 20)
    await hold(LONG_PRESS.delayMs)
    expect(host.querySelectorAll('[data-messages-sheet]')).toHaveLength(1)
    expect(
        host.querySelector('[data-instance="b"] [data-messages-sheet]')
    ).toBeNull()
    await act(async () => root.unmount())
    root = createRoot(host)
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const [one] = MESSAGES
    await expect(
        act(async () =>
            root.render(<IosMessagesMenu messages={[one!, one!]} />)
        )
    ).rejects.toThrow(TypeError)
    error.mockRestore()
})
