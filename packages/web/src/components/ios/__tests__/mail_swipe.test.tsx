// @vitest-environment jsdom
import { act, type ReactNode, StrictMode } from 'react'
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
    // The rows leave through presence on the manual clock; its exit watchdog
    // (exit duration + 1 s of wall time, the documented safety net) must not
    // race a loaded run, so wall timers are held (the sequence harness's
    // `maxExitMs: 1e9`, for a bed that does not expose it).
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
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
    vi.useRealTimers()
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
    // Undo is in the toolbar only while something can be undone
    expect(host.querySelector('[data-mail-undo]')).toBeNull()
    await click('[data-mail-row="daniel"] [data-swipe-action="trash"]')
    expect(q('[data-mail-row="daniel"]').hasAttribute('data-exiting')).toBe(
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
    expect(host.querySelector('[data-mail-undo]')).not.toBeNull()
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
    expect(host.querySelector('[data-mail-undo]')).toBeNull()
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

const key = (element: HTMLElement, name: string) =>
    act(async () => {
        element.dispatchEvent(
            new KeyboardEvent('keydown', { key: name, bubbles: true })
        )
    })
const offset = (row: string) =>
    Number(
        /translate3d\(([-\d.e]+)px/.exec(
            q(`[data-mail-row="${row}"] [data-swipe-surface]`).style.transform
        )?.[1] ?? Number.NaN
    )

it('under StrictMode the row still moves: its engine outlives the replayed effects (mutation: disposed-on-replay)', async () => {
    const mc = createManualClock()
    await render(
        <StrictMode>
            <IosSwipeActions clock={mc.clock} />
        </StrictMode>
    )
    await key(q('[data-swipe-surface]'), 'ArrowLeft')
    await act(async () => mc.frames(60, 16))
    expect(q('[data-swipe-root]').dataset.open).toBe('right')
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('one row of the inbox is open at a time, and the list scrolling closes it', async () => {
    const mc = createManualClock()
    await render(<IosMailInbox clock={mc.clock} />)
    await key(q('[data-mail-row="maya"] [data-swipe-surface]'), 'ArrowLeft')
    await act(async () => mc.frames(60, 16))
    expect(offset('maya')).toBeLessThan(-100)
    await key(q('[data-mail-row="daniel"] [data-swipe-surface]'), 'ArrowRight')
    await act(async () => mc.frames(60, 16))
    expect(offset('maya')).toBeCloseTo(0, 1)
    expect(offset('daniel')).toBeGreaterThan(50)
    await act(async () => {
        q('.ani-ios-mail-scroll').dispatchEvent(new Event('scroll'))
    })
    await act(async () => mc.frames(60, 16))
    expect(offset('daniel')).toBeCloseTo(0, 1)
})

it('a trashed row leaves with its content off the row; undone, it comes back at rest (mutation: undone-row-stays-off)', async () => {
    const mc = createManualClock()
    await render(<IosMailInbox clock={mc.clock} />)
    await key(q('[data-mail-row="tom"] [data-swipe-surface]'), 'ArrowLeft')
    await act(async () => mc.frames(60, 16))
    await click('[data-mail-row="tom"] [data-swipe-action="trash"]')
    await act(async () => mc.frames(4, 16))
    // the content heads off the row (destructive), it does not return
    expect(offset('tom')).toBeLessThan(-230)
    await click('[data-mail-undo]')
    await act(async () => mc.frames(120, 16))
    expect(q('[data-mail-row="tom"]').hasAttribute('data-exiting')).toBe(false)
    expect(offset('tom')).toBeCloseTo(0, 1)
    await render(null)
    expect(mc.clock.size).toBe(0)
})
