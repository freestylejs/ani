// @vitest-environment jsdom
import { LayoutGroup } from '@freestylejs/ani-react/next/layout'
import { act, type ReactNode, StrictMode } from 'react'
import { flushSync } from 'react-dom'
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

async function keyOn(target: HTMLElement, name: string) {
    await act(async () => {
        target.focus()
        target.dispatchEvent(
            new KeyboardEvent('keydown', {
                key: name,
                bubbles: true,
                cancelable: true,
            })
        )
    })
}
async function search(text: string) {
    const input = q('input[type="search"]') as HTMLInputElement
    await act(async () => {
        Object.getOwnPropertyDescriptor(
            HTMLInputElement.prototype,
            'value'
        )!.set!.call(input, text)
        input.dispatchEvent(new Event('input', { bubbles: true }))
    })
}

it('an action that closes or leaves the row gives its focus to the row at once; Escape on an action does too (mutation: action-focus-stranded)', async () => {
    const mc = createManualClock()
    await render(<IosSwipeActions clock={mc.clock} />)
    const surface = q('[data-swipe-surface]')
    const trailing = q('.ani-ios-swipe-actions[data-side="right"]')
    await keyOn(surface, 'ArrowLeft')
    await act(async () => mc.frames(40, 16))
    const flag = q('[data-swipe-action="flag"]')
    expect(flag.tabIndex).toBe(0)
    flag.focus()
    await act(async () => flag.click())
    expect(document.activeElement).toBe(surface)
    await act(async () => mc.frames(40, 16))
    expect(trailing.getAttribute('aria-hidden')).toBe('true')
    expect(document.activeElement).toBe(surface)
    // Escape on a focused action
    await keyOn(surface, 'ArrowLeft')
    await act(async () => mc.frames(40, 16))
    await keyOn(q('[data-swipe-action="more"]'), 'Escape')
    expect(document.activeElement).toBe(surface)
    await act(async () => mc.frames(40, 16))
    expect(trailing.getAttribute('aria-hidden')).toBe('true')
    // the leading side's primary action performs and comes back
    await keyOn(surface, 'ArrowRight')
    await act(async () => mc.frames(40, 16))
    const read = q('[data-swipe-action="read"]')
    read.focus()
    await act(async () => read.click())
    expect(document.activeElement).toBe(surface)
    await act(async () => mc.frames(40, 16))
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('a deleted focused message hands the focus on: the next message, else Undo; Undo leaving with its message filtered out hands it to Search (mutation: mail-focus-fallback)', async () => {
    const mc = createManualClock()
    await render(<IosMailInbox clock={mc.clock} />)
    const trashFocused = async (id: string) => {
        await keyOn(
            q(`[data-mail-row="${id}"] [data-swipe-surface]`),
            'ArrowLeft'
        )
        await act(async () => mc.frames(40, 16))
        const trash = q(`[data-mail-row="${id}"] [data-swipe-action="trash"]`)
        trash.focus()
        await act(async () => trash.click())
    }
    // with a next message
    await trashFocused('maya')
    expect(document.activeElement).toBe(
        q('[data-mail-row="daniel"] [data-swipe-surface]')
    )
    await act(async () => mc.frames(120, 16))
    // the only message the search leaves
    await search('Northwind')
    expect(live()).toEqual(['northwind'])
    await trashFocused('northwind')
    expect(document.activeElement).toBe(q('[data-mail-undo]'))
    await act(async () => mc.frames(120, 16))
    // Undo leaves with the last undo; its message is filtered out
    await act(async () => q('[data-mail-undo]').click())
    await act(async () => mc.frames(2, 16))
    await search('zzz')
    q('[data-mail-undo]').focus()
    await act(async () => q('[data-mail-undo]').click())
    expect(host.querySelector('[data-mail-undo]')).toBeNull()
    expect(document.activeElement).toBe(q('input[type="search"]'))
    await act(async () => mc.frames(120, 16))
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('a restored message appears in its place: its presence writes no geometry; the list’s spring makes room (mutation: undo-ease-geometry)', async () => {
    const mc = createManualClock()
    await render(<IosMailInbox clock={mc.clock} />)
    await click('[data-mail-row="northwind"] [data-swipe-action="trash"]')
    await act(async () => mc.frames(120, 16))
    await click('[data-mail-undo]')
    const row = q('[data-mail-row="northwind"]')
    const opacities: number[] = []
    for (let i = 0; i < 40; i++) {
        const translate = row.style.translate
        const x = translate ? Number.parseFloat(translate.split(' ')[0]!) : 0
        expect(x, `frame ${i}: translate ${translate}`).toBe(0)
        expect(row.style.transform, `frame ${i}`).not.toMatch(
            /translateX|translate3d\(-/
        )
        opacities.push(Number(row.style.opacity || 1))
        await act(async () => mc.frame(16))
    }
    // it fades in
    expect(opacities[0]).toBeLessThan(0.5)
    expect(opacities.at(-1)).toBe(1)
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it.each([
    true,
    false,
])('the unread dot only fades, in either direction: no geometry tween, reduced motion %s (FJ-P7-002)', async (reducedMotion) => {
    const mc = createManualClock({ reducedMotion })
    await render(<IosMailInbox clock={mc.clock} />)
    const row = q('[data-mail-row="tom"]')
    const dot = q('[data-mail-row="tom"] .ani-ios-mailrow-dot')
    const look = () => {
        const style = getComputedStyle(dot)
        return {
            unread: row.querySelector('[data-unread]') !== null,
            opacity: style.opacity,
            transform: style.transform || 'none',
            transition: style.transition,
        }
    }
    // a CSS transition runs on the document's timeline, not Ani's clock: the
    // only property it may animate is opacity, so no motion mode scales it
    const still = { transform: 'none', transition: 'opacity .18s' }
    expect(look()).toEqual({ unread: false, opacity: '0', ...still })
    const label = () =>
        q('[data-mail-row="tom"] [data-swipe-action="read"]').textContent
    expect(label()).toContain('Unread')
    await click('[data-mail-row="tom"] [data-swipe-action="read"]')
    await act(async () => mc.frames(60, 16))
    expect(look()).toEqual({ unread: true, opacity: '1', ...still })
    expect(label()).toContain('Read')
    expect(label()).not.toContain('Unread')
    await click('[data-mail-row="tom"] [data-swipe-action="read"]')
    await act(async () => mc.frames(60, 16))
    expect(look()).toEqual({ unread: false, opacity: '0', ...still })
    await render(null)
    expect(mc.clock.size).toBe(0)
})

// G-01: the bed's clock drives its row presence explicitly, so a bed nested in
// another group (or a clock changed in the exit's commit) keeps the clock the
// row's exit started on (layout §9.6, an explicit clock wins).
it.each([
    { nested: true },
    { nested: false },
])('a trashed row leaves on the bed’s clock (nested in a paused group: $nested)', async ({
    nested,
}) => {
    const outer = createManualClock()
    const inner = createManualClock()
    outer.clock.pause()
    const bed = <IosMailInbox clock={inner.clock} />
    await render(
        nested ? <LayoutGroup clock={outer.clock}>{bed}</LayoutGroup> : bed
    )
    await click('[data-mail-row="daniel"] [data-swipe-action="trash"]')
    const leaving = () =>
        host.querySelector('[data-mail-row="daniel"][data-exiting]') !== null
    expect(leaving()).toBe(true)
    await act(async () => inner.frames(2, 16))
    expect(leaving()).toBe(true)
    await act(async () => inner.frames(118, 16))
    // done on the bed's clock while the outer clock stands still
    expect(leaving()).toBe(false)
})

it('a row trashed in the commit that changes the clock leaves on the clock it started with', async () => {
    const old = createManualClock()
    const next = createManualClock()
    await render(<IosMailInbox clock={old.clock} />)
    await act(async () => {
        flushSync(() => {
            q('[data-mail-row="daniel"] [data-swipe-action="trash"]').click()
            root.render(<IosMailInbox clock={next.clock} />)
        })
    })
    const leaving = () =>
        host.querySelector('[data-mail-row="daniel"][data-exiting]') !== null
    expect(leaving()).toBe(true)
    await act(async () => next.frames(120, 16))
    expect(leaving()).toBe(true)
    await act(async () => old.frames(120, 16))
    expect(leaving()).toBe(false)
})
