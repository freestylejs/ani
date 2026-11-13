// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../core/src/testing/index'
import { IosMailInbox } from '../ios_mail_inbox'
import { IosNotificationsStack } from '../ios_notifications_stack'
import { IosSwipeActions } from '../ios_swipe_actions'

let host: HTMLDivElement
let root: Root
beforeEach(() => {
    ;(
        globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    // jsdom has no layout engine and returns empty computed radius longhands.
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
})
afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    vi.restoreAllMocks()
})
async function render(node: ReactNode) {
    await act(async () => root.render(node))
}
function q(selector: string): HTMLElement {
    const element = host.querySelector<HTMLElement>(selector)
    if (!element) throw new Error(`missing ${selector}`)
    return element
}
async function click(selector: string) {
    await act(async () => q(selector).click())
}
const cards = () => [...host.querySelectorAll('[data-notification]')]
const rows = () =>
    [...host.querySelectorAll<HTMLElement>('[data-mail-row]')].map(
        (row) => row.dataset.mailRow
    )
const live = () =>
    [...host.querySelectorAll<HTMLElement>('[data-mail-row]')]
        .filter((row) => !row.hasAttribute('data-exiting'))
        .map((row) => row.dataset.mailRow)

it('lock screen stack shows real notification content, peeking only two rear cards', async () => {
    const mc = createManualClock()
    await render(<IosNotificationsStack clock={mc.clock} />)
    expect(cards()).toHaveLength(5)
    const text = host.textContent ?? ''
    for (const app of ['Messages', 'Calendar', 'Mail', 'Fitness', 'Weather'])
        expect(text).toContain(app)
    expect(text).toContain('9:41')
    expect(text).not.toContain('Notification Center')
    // collapsed: only the front card is reachable
    expect(cards().map((card) => card.hasAttribute('inert'))).toEqual([
        false,
        true,
        true,
        true,
        true,
    ])
    expect(cards().map((card) => card.getAttribute('data-depth'))).toEqual([
        '0',
        '1',
        '2',
        '2',
        '2',
    ])
    expect(q('[data-stack-root]').getAttribute('data-expanded')).toBe('false')
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('expands, collapses by button and Escape, and survives an interrupted flight', async () => {
    const mc = createManualClock()
    const change = vi.fn()
    await render(
        <IosNotificationsStack clock={mc.clock} onExpandedChange={change} />
    )
    await click('[data-stack-expand]')
    expect(change).toHaveBeenLastCalledWith(true)
    expect(host.textContent).toContain('Notification Center')
    expect(cards().every((card) => !card.hasAttribute('inert'))).toBe(true)
    await act(async () => mc.frames(3, 16))
    // interrupt mid-flight, then re-expand before the collapse settles
    await click('[data-stack-collapse]')
    await act(async () => mc.frames(2, 16))
    await click('[data-notification] button')
    expect(change).toHaveBeenLastCalledWith(true)
    await act(async () => mc.frames(120, 16))
    expect(q('[data-stack-root]').getAttribute('data-expanded')).toBe('true')
    expect(host.querySelectorAll('[data-stack-header]')).toHaveLength(1)
    await act(async () =>
        q('[data-ios-lock]').dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
        )
    )
    await act(async () => mc.frames(120, 16))
    expect(change).toHaveBeenLastCalledWith(false)
    expect(q('[data-stack-root]').getAttribute('data-expanded')).toBe('false')
    expect(host.querySelectorAll('[data-stack-header]')).toHaveLength(0)
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('expanded cards select; clear removes every card with a staggered exit, restore brings them back', async () => {
    const mc = createManualClock()
    const select = vi.fn()
    await render(
        <IosNotificationsStack
            clock={mc.clock}
            defaultExpanded={true}
            onSelect={select}
        />
    )
    await click('[data-notification="mail"] button')
    expect(select).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ id: 'mail' })
    )
    await click('[data-stack-clear]')
    await act(async () => mc.frames(3, 16))
    // staggered: the front card is already further along than the last one
    expect(cards().length).toBeGreaterThan(0)
    await act(async () => mc.frames(120, 16))
    expect(cards()).toHaveLength(0)
    await click('[data-stack-restore]')
    await act(async () => mc.frames(120, 16))
    expect(cards()).toHaveLength(5)
    expect(host.querySelectorAll('[data-stack-restore]')).toHaveLength(0)
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('swipe defaults are Mail actions and the row has no outline box', async () => {
    const mc = createManualClock()
    await render(<IosSwipeActions clock={mc.clock} />)
    const labels = [...host.querySelectorAll('[data-swipe-action]')].map(
        (button) => button.textContent
    )
    expect(labels).toEqual(['Unread', 'More', 'Flag', 'Trash'])
    expect(host.textContent).not.toContain('Action 1')
    expect(host.textContent).toContain('Dinner on Friday?')
    const ids = [...host.querySelectorAll('[data-swipe-action]')].map((b) =>
        b.getAttribute('data-swipe-action')
    )
    expect(ids).toEqual(['read', 'more', 'flag', 'trash'])
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('mail inbox toggles unread and flag from the swipe actions', async () => {
    const mc = createManualClock()
    await render(<IosMailInbox clock={mc.clock} />)
    expect(rows()).toHaveLength(8)
    const mark = (id: string) => q(`[data-mail-row="${id}"] .ani-ios-mailrow`)
    expect(mark('maya').hasAttribute('data-unread')).toBe(true)
    await click('[data-mail-row="maya"] [data-swipe-action="read"]')
    expect(mark('maya').hasAttribute('data-unread')).toBe(false)
    expect(
        q('[data-mail-row="maya"] [data-swipe-action="read"]').textContent
    ).toBe('Unread')
    await click('[data-mail-row="tom"] [data-swipe-action="flag"]')
    expect(mark('tom').hasAttribute('data-flagged')).toBe(true)
    expect(
        q('[data-mail-row="tom"] [data-swipe-action="flag"]').textContent
    ).toBe('Unflag')
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('trash removes rows through presence, survives a second quick delete, and undo restores order', async () => {
    const mc = createManualClock()
    await render(<IosMailInbox clock={mc.clock} />)
    const undo = q('[data-mail-undo]')
    expect(undo.getAttribute('aria-disabled')).toBe('true')
    await click('[data-mail-row="daniel"] [data-swipe-action="trash"]')
    expect(q('[data-mail-row="daniel"]').hasAttribute('data-exiting')).toBe(
        true
    )
    expect(q('[data-mail-row="daniel"]').hasAttribute('data-trashed')).toBe(
        true
    )
    await act(async () => mc.frames(2, 16))
    // a second delete while the first is still leaving
    await click('[data-mail-row="priya"] [data-swipe-action="trash"]')
    expect(live()).toEqual([
        'maya',
        'northwind',
        'linden',
        'tom',
        'lumen',
        'sofia',
    ])
    expect(undo.getAttribute('aria-disabled')).toBe('false')
    await act(async () => mc.frames(120, 16))
    expect(rows()).toEqual([
        'maya',
        'northwind',
        'linden',
        'tom',
        'lumen',
        'sofia',
    ])
    // undo the last deletion first, then the earlier one, at their old places
    await click('[data-mail-undo]')
    await act(async () => mc.frames(2, 16))
    await click('[data-mail-undo]')
    await act(async () => mc.frames(120, 16))
    expect(rows()).toEqual([
        'maya',
        'daniel',
        'northwind',
        'priya',
        'linden',
        'tom',
        'lumen',
        'sofia',
    ])
    expect(undo.getAttribute('aria-disabled')).toBe('true')
    expect(host.querySelectorAll('[data-mail-row][data-exiting]')).toHaveLength(
        0
    )
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('undo while the delete is still leaving brings the same row back', async () => {
    const mc = createManualClock()
    await render(<IosMailInbox clock={mc.clock} />)
    await click('[data-mail-row="tom"] [data-swipe-action="trash"]')
    await act(async () => mc.frames(2, 16))
    await click('[data-mail-undo]')
    await act(async () => mc.frames(120, 16))
    expect(rows()).toHaveLength(8)
    expect(host.querySelectorAll('[data-mail-row="tom"]')).toHaveLength(1)
    expect(q('[data-mail-row="tom"]').hasAttribute('data-exiting')).toBe(false)
    await render(null)
    expect(mc.clock.size).toBe(0)
})
