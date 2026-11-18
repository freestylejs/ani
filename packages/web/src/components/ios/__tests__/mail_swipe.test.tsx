// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../core/src/testing/index'
import { IosMailInbox } from '../ios_mail_inbox'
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
const rows = () =>
    [...host.querySelectorAll<HTMLElement>('[data-mail-row]')].map(
        (row) => row.dataset.mailRow
    )
const live = () =>
    [...host.querySelectorAll<HTMLElement>('[data-mail-row]')]
        .filter((row) => !row.hasAttribute('data-exiting'))
        .map((row) => row.dataset.mailRow)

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
