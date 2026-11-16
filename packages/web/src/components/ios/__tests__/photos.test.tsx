// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../core/src/testing/index'
import {
    pointerEvent,
    stubPointerCapture,
} from '../../../../../gesture/src/__tests__/pointer'
import { IosPhotos } from '../ios_photos'

// The Photos viewer's one-finger Pan in jsdom, by touch and by mouse: a tap
// toggles the chrome, a downward flick dismisses, a short drag settles back,
// and the click after a drag is the library's to cancel. jsdom has no layout:
// every box reports one rect and the platform's computed defaults are
// supplied, so the layout drive can take the photo. The drawn geometry is
// proven by the real Chromium/WebKit case `ios_beds:Photos`.

stubPointerCapture()

/** Whether the photo can be driven (a browser-like computed transform). */
let drivable = true
let host: HTMLDivElement
let root: Root
beforeEach(() => {
    ;(
        globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    drivable = true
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
            // a browser computes an inline translate to its matrix
            const shift = /^translateY\((-?[\d.]+)px\)$/.exec(style.transform)
            if (shift && drivable)
                Object.defineProperty(style, 'transform', {
                    value: `matrix(1, 0, 0, 1, 0, ${shift[1]})`,
                })
            if (!style.transformOrigin)
                Object.defineProperty(style, 'transformOrigin', {
                    value: '0px 0px',
                })
            return style
        }
    )
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(700)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(390)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(390)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(0, 155, 390, 390)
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
const viewer = () => host.querySelector<HTMLElement>('[data-photo-viewer]')
const chromeOpacity = () =>
    Number(
        host.querySelector<HTMLElement>('.ani-ios-photos-chrome-inner')!.style
            .opacity || 1
    )

it.each([
    'touch',
    'mouse',
] as const)('%s: a tap toggles the chrome, a short drag settles back, a downward flick dismisses', async (kind) => {
    const mc = createManualClock()
    const change = vi.fn()
    await render(<IosPhotos clock={mc.clock} onOpenChange={change} />)
    await act(async () =>
        host.querySelector<HTMLButtonElement>('[data-photo-thumb]')!.click()
    )
    await act(async () => mc.frames(60, 16))
    const id = change.mock.calls[0]![0] as string
    expect(viewer()?.dataset.photoViewer).toBe(id)
    const crop = host.querySelector<HTMLElement>('[data-photo-crop]')!
    let time = 0
    const send = (type: string, y: number, dt = 16) => {
        time += dt
        const event = pointerEvent(type, 200, y, time, { kind })
        crop.dispatchEvent(event)
        return event
    }
    // a lift inside the slop is a tap: the chrome hides, a second tap shows it
    let down: PointerEvent | undefined
    await act(async () => {
        down = send('pointerdown', 300)
        send('pointermove', 301)
        send('pointerup', 301)
    })
    // a touch press is never prevented; a mouse press on a Pan is (G-5.5)
    expect(down!.defaultPrevented).toBe(kind === 'mouse')
    await act(async () => mc.frames(60, 16))
    expect(chromeOpacity()).toBeCloseTo(0, 2)
    await act(async () => {
        send('pointerdown', 300)
        send('pointerup', 300)
    })
    await act(async () => mc.frames(60, 16))
    expect(chromeOpacity()).toBeCloseTo(1, 2)
    // a short drag (40 px, under 16 % of 700) released after a 200 ms rest
    // (velocity 0) settles back and keeps the viewer
    await act(async () => {
        send('pointerdown', 300)
        send('pointermove', 330)
        expect(crop.hasPointerCapture(1)).toBe(true)
        send('pointerup', 340, 200)
    })
    expect(crop.hasPointerCapture(1)).toBe(false)
    const click = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        detail: 1,
    })
    await act(async () => {
        crop.dispatchEvent(click)
    })
    expect(click.defaultPrevented).toBe(true)
    await act(async () => mc.frames(90, 16))
    expect(viewer()).not.toBeNull()
    expect(change).toHaveBeenCalledTimes(1)
    // a downward flick (40 px in the last 32 ms: 1250 px/s, past 320) dismisses
    await act(async () => {
        send('pointerdown', 300, 1000)
        send('pointermove', 320)
        send('pointermove', 340)
        send('pointerup', 360)
    })
    expect(change).toHaveBeenLastCalledWith(null)
    await act(async () => mc.frames(120, 16))
    expect(viewer()).toBeNull()
})

it.each([
    'touch',
    'mouse',
] as const)('%s: a refused take declines the gesture: no capture, no tap, no cancelled click', async (kind) => {
    const mc = createManualClock()
    const change = vi.fn()
    await render(<IosPhotos clock={mc.clock} onOpenChange={change} />)
    await act(async () =>
        host.querySelector<HTMLButtonElement>('[data-photo-thumb]')!.click()
    )
    await act(async () => mc.frames(60, 16))
    // the viewer's transform stays unparseable: the drive refuses the take
    drivable = false
    const crop = host.querySelector<HTMLElement>('[data-photo-crop]')!
    let time = 0
    const send = (type: string, y: number) =>
        crop.dispatchEvent(pointerEvent(type, 200, y, (time += 16), { kind }))
    await act(async () => {
        send('pointerdown', 300)
        send('pointermove', 360)
        send('pointermove', 420)
    })
    // the Pan failed at the press ('owner'): it never began or captured
    expect(crop.hasPointerCapture(1)).toBe(false)
    await act(async () => send('pointerup', 480))
    const click = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        detail: 1,
    })
    await act(async () => {
        crop.dispatchEvent(click)
    })
    expect(click.defaultPrevented).toBe(false)
    await act(async () => mc.frames(60, 16))
    // neither a dismissal nor a tap: the viewer and its chrome stay
    expect(viewer()).not.toBeNull()
    expect(change).toHaveBeenCalledTimes(1)
    expect(chromeOpacity()).toBeCloseTo(1, 2)
})
