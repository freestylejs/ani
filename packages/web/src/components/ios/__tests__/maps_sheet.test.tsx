// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../core/src/testing/index'
import { IosMapsSheet } from '../ios_maps_sheet'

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
const sheets = () => [...host.querySelectorAll<HTMLElement>('.ani-ios-sheet')]
const detents = () => sheets().map((sheet) => sheet.dataset.detent)
function key(target: HTMLElement, name: string) {
    return act(async () => {
        target.dispatchEvent(
            new KeyboardEvent('keydown', { key: name, bubbles: true })
        )
    })
}

it('the grabber steps the search sheet through its detents and reports each one', async () => {
    const mc = createManualClock()
    const change = vi.fn()
    await render(<IosMapsSheet clock={mc.clock} onDetentChange={change} />)
    expect(detents()).toEqual(['medium'])
    const grabber = host.querySelector<HTMLElement>('[data-sheet-grabber]')!
    await key(grabber, 'ArrowUp')
    await key(grabber, 'ArrowUp') // already at the top: no change
    expect(detents()).toEqual(['large'])
    await key(grabber, 'ArrowDown')
    await key(grabber, 'ArrowDown')
    await key(grabber, 'ArrowDown') // already at the bottom
    expect(detents()).toEqual(['collapsed'])
    expect(change.mock.calls.map(([detent]) => detent)).toEqual([
        'large',
        'medium',
        'collapsed',
    ])
    await act(async () => mc.frames(90, 16))
})

it('a place card rises over a collapsed search sheet and Escape returns both, then unmounts it', async () => {
    const mc = createManualClock()
    await render(<IosMapsSheet clock={mc.clock} defaultDetent="large" />)
    const row = host.querySelector<HTMLButtonElement>('[data-place="park"]')!
    await act(async () => row.click())
    // mounted hidden, raised in its own flush while the search sheet drops
    expect(detents()).toEqual(['collapsed', 'medium'])
    expect(document.activeElement).toBe(
        host.querySelector('[data-place-close]')
    )
    await act(async () => mc.frames(10, 16))
    await key(document.activeElement as HTMLElement, 'Escape')
    // the search sheet is back at once; jsdom has no geometry, so the card's
    // run reports 'no-change' and it unmounts without a fall (the browser
    // probe covers the fall itself)
    expect(detents()[0]).toBe('large')
    await act(async () => mc.frames(120, 16))
    expect(sheets()).toHaveLength(1)
    expect(detents()).toEqual(['large'])
    expect(document.activeElement).toBe(row)
})

it('reopening a place while its card falls keeps the card; nothing is left on the clock after unmount', async () => {
    const mc = createManualClock()
    await render(<IosMapsSheet clock={mc.clock} />)
    const ferry = host.querySelector<HTMLButtonElement>('[data-place="ferry"]')!
    await act(async () => ferry.click())
    await act(async () => mc.frames(30, 16))
    await act(async () =>
        host.querySelector<HTMLButtonElement>('[data-place-close]')!.click()
    )
    await act(async () => mc.frames(3, 16))
    // the search sheet is at the hidden card's restore detent; reopen
    await act(async () => ferry.click())
    await act(async () => mc.frames(120, 16))
    expect(detents()).toEqual(['collapsed', 'medium'])
    await act(async () => root.unmount())
    root = createRoot(host)
    expect(mc.clock.size).toBe(0)
})
