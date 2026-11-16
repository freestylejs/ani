// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../core/src/testing/index'
import {
    pointerEvent,
    stubPointerCapture,
} from '../../../../../gesture/src/__tests__/pointer'
import { IosMapsSheet } from '../ios_maps_sheet'

stubPointerCapture()

let host: HTMLDivElement
let root: Root
beforeEach(() => {
    ;(
        globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    // jsdom has no layout engine and returns empty computed radius
    // longhands and individual transforms: supply the platform's defaults.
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
            for (const property of [
                'translate',
                'scale',
                'rotate',
                'transform',
            ] as const)
                if (!style[property])
                    Object.defineProperty(style, property, { value: 'none' })
            if (!style.transformOrigin)
                Object.defineProperty(style, 'transformOrigin', {
                    value: '0px 0px',
                })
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

it.each([
    'touch',
    'mouse',
] as const)('%s: a downward flick lands the sheet on the projected detent, and the click after the drag is cancelled', async (kind) => {
    const mc = createManualClock()
    const change = vi.fn()
    // an 800 px stage: detents large 56, medium 400, collapsed 682. Every
    // box reports the same rect (jsdom has no layout), so the sheet's top
    // relative to its stage reads 0 at the take and at the release
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(390)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(744)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(0, 0, 390, 744)
    )
    await render(<IosMapsSheet clock={mc.clock} onDetentChange={change} />)
    const grabber = host.querySelector<HTMLElement>('[data-sheet-grabber]')!
    const sheet = sheets()[0]!
    const send = (type: string, y: number, time: number) =>
        act(async () => {
            grabber.dispatchEvent(pointerEvent(type, 200, y, time, { kind }))
        })
    const down = pointerEvent('pointerdown', 200, 420, 0, { kind })
    await act(async () => {
        grabber.dispatchEvent(down)
    })
    // a touch press is never prevented; a mouse press on a Pan is (G-5.5)
    expect(down.defaultPrevented).toBe(kind === 'mouse')
    await send('pointermove', 440, 16)
    expect(sheet.hasPointerCapture(1)).toBe(true)
    await send('pointermove', 470, 32)
    // 50 px in 32 ms: 1562.5 px/s, projected at UIScrollView's rate 0.998
    // by about 780 px: nearest to the collapsed detent (G-6.3)
    await send('pointerup', 490, 48)
    await act(async () => mc.frames(2, 16))
    expect(change).toHaveBeenCalledExactlyOnceWith('collapsed')
    expect(sheet.hasPointerCapture(1)).toBe(false)
    const click = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        detail: 1,
    })
    await act(async () => {
        grabber.dispatchEvent(click)
    })
    expect(click.defaultPrevented).toBe(true)
    await act(async () => mc.frames(90, 16))
    expect(change).toHaveBeenCalledTimes(1)
    // a tap on the grabber is still its own click: it steps the detent
    await send('pointerdown', 420, 1000)
    await send('pointerup', 421, 1050)
    await act(async () => grabber.click())
    await act(async () => mc.frames(2, 16))
    expect(change).toHaveBeenLastCalledWith('medium')
    await act(async () => mc.frames(90, 16))
})

it.each([
    'touch',
    'mouse',
] as const)('%s: a refused take declines the drag: no capture, no detent, and the click is not cancelled', async (kind) => {
    const mc = createManualClock()
    const change = vi.fn()
    // jsdom's zero-sized boxes: the layout drive refuses to take the sheet
    await render(<IosMapsSheet clock={mc.clock} onDetentChange={change} />)
    const grabber = host.querySelector<HTMLElement>('[data-sheet-grabber]')!
    const sheet = sheets()[0]!
    const send = (type: string, y: number, time: number) =>
        act(async () => {
            grabber.dispatchEvent(pointerEvent(type, 200, y, time, { kind }))
        })
    await send('pointerdown', 420, 0)
    await send('pointermove', 460, 16)
    await send('pointermove', 520, 32)
    // the Pan failed at the press ('owner'): it never began, so it holds and
    // captures nothing, and arms no click canceller
    expect(sheet.hasPointerCapture(1)).toBe(false)
    await send('pointerup', 540, 48)
    const click = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        detail: 1,
    })
    await act(async () => {
        grabber.dispatchEvent(click)
    })
    expect(click.defaultPrevented).toBe(false)
    await act(async () => mc.frames(2, 16))
    // only the grabber's own click stepped the detent
    expect(change).toHaveBeenCalledExactlyOnceWith('large')
    await act(async () => mc.frames(90, 16))
})
