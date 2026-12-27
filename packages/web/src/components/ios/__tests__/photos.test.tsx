// @vitest-environment jsdom
import {
    captures,
    Finger,
    stubPointerCapture,
} from '@freestylejs/ani-gesture/testing'
import { LayoutGroup } from '@freestylejs/ani-react/next/layout'
import { act, type ReactNode, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../core/src/testing/index'
import { IosPhotos } from '../ios_photos'
import { DOUBLE_TAP_SCALE, ViewerGesture } from '../photo_gesture'

// The Photos viewer's gestures in jsdom, wired through the bed: the stage
// takes a Pan and a Pinch (simultaneous), a double tap and a single tap that
// waits for it, by touch (one and two fingers) and by mouse. jsdom has no
// layout: every box reports one rect and the platform's computed defaults are
// supplied, so the layout drive can take the photo. The controller's rules
// are proven in `photo_gesture.test.ts`; the drawn geometry by the real
// Chromium/WebKit cases `ios_touch_beds`.

let restoreCapture: (() => void) | undefined
beforeEach(() => {
    restoreCapture = stubPointerCapture()
})
afterEach(() => restoreCapture?.())
/** Whether the photo can be driven (a browser-like computed transform). */
let drivable = true
let host: HTMLDivElement
let root: Root
/** Layout reads during the moves of a drag (the press reads once). */
let reads = 0
beforeEach(() => {
    ;(
        globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    drivable = true
    reads = 0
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
            // a browser computes an inline transform to its matrix
            const shift = /^translateY\((-?[\d.]+)px\)$/.exec(style.transform)
            if (shift && drivable)
                Object.defineProperty(style, 'transform', {
                    value: `matrix(1, 0, 0, 1, 0, ${shift[1]})`,
                })
            const zoom = parseZoom(style.transform)
            if (zoom)
                Object.defineProperty(style, 'transform', {
                    value: `matrix(${zoom.scale}, 0, 0, ${zoom.scale}, ${zoom.x}, ${zoom.y})`,
                })
            if (!style.transformOrigin)
                Object.defineProperty(style, 'transformOrigin', {
                    value: '0px 0px',
                })
            return style
        }
    )
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(
        () => {
            reads++
            return 700
        }
    )
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(390)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(390)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
        () => {
            reads++
            return new DOMRect(0, 155, 390, 390)
        }
    )
})
afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
})

function parseZoom(transform: string) {
    const match =
        /^translateX\((-?[\d.e-]+)px\) translateY\((-?[\d.e-]+)px\) scale\((-?[\d.e-]+)\)$/.exec(
            transform
        )
    return match
        ? {
              x: Number(match[1]),
              y: Number(match[2]),
              scale: Number(match[3]),
          }
        : null
}

async function render(node: ReactNode) {
    await act(async () => root.render(node))
}
const q = <E extends HTMLElement = HTMLElement>(selector: string) =>
    host.querySelector<E>(selector)
const viewer = () => q('[data-photo-viewer]')
const stage = () => q('[data-photo-stage]')!
const crop = () => q('[data-photo-crop]')!
const zoomOf = () => parseZoom(q('[data-photo-crop] img')!.style.transform)!
const chromeOpacity = () =>
    Number(q('.ani-ios-photos-chrome-inner')!.style.opacity || 1)

/** Renders the bed (optionally under StrictMode) and opens the first photo on a manual clock. */
async function open(strict = false) {
    const mc = createManualClock()
    const change = vi.fn()
    const bed = <IosPhotos clock={mc.clock} onOpenChange={change} />
    await render(strict ? <StrictMode>{bed}</StrictMode> : bed)
    await act(async () => q<HTMLButtonElement>('[data-photo-thumb]')!.click())
    await act(async () => mc.frames(60, 16))
    expect(viewer()?.dataset.photoViewer).toBe(change.mock.calls[0]![0])
    return { mc, change }
}

it.each([
    'touch',
    'mouse',
] as const)('%s: a single tap toggles the chrome once the double tap has failed; a double tap zooms toward the tap and back, and never toggles it (mutation: single-not-waiting)', async (kind) => {
    const { mc } = await open()
    const f = new Finger({ kind: kind, id: 1 })
    const tap = (x: number, y: number, t: number) => {
        f.down(stage(), x, y, t)
        f.up(stage(), x, y, t + 40)
    }
    let down: PointerEvent | undefined
    await act(async () => {
        down = f.down(stage(), 200, 300, 0)
        f.up(stage(), 200, 300, 40)
    })
    // a touch press is never prevented; a mouse press on a Pan is (G-5.5)
    expect(down!.defaultPrevented).toBe(kind === 'mouse')
    // the single tap waits for the double tap's interval
    await act(async () => mc.frames(10, 16))
    expect(chromeOpacity()).toBeCloseTo(1, 2)
    await act(async () => vi.advanceTimersByTime(400))
    await act(async () => mc.frames(60, 16))
    expect(chromeOpacity()).toBeCloseTo(0, 2)
    // a double tap at (100, 255): the box point (100, 100) stays under it
    await act(async () => {
        tap(100, 255, 1000)
        tap(100, 255, 1100)
    })
    await act(async () => mc.frames(120, 16))
    const zoomed = zoomOf()
    expect(zoomed.scale).toBeCloseTo(DOUBLE_TAP_SCALE, 4)
    expect((100 - zoomed.x) / zoomed.scale).toBeCloseTo(100, 2)
    expect((100 - zoomed.y) / zoomed.scale).toBeCloseTo(100, 2)
    expect(crop().hasAttribute('data-zoomed')).toBe(true)
    await act(async () => vi.advanceTimersByTime(400))
    await act(async () => {
        tap(300, 300, 2000)
        tap(300, 300, 2100)
    })
    await act(async () => mc.frames(120, 16))
    expect(zoomOf()).toEqual({ x: 0, y: 0, scale: 1 })
    expect(crop().hasAttribute('data-zoomed')).toBe(false)
    await act(async () => vi.advanceTimersByTime(400))
    await act(async () => mc.frames(60, 16))
    // neither double tap toggled the chrome
    expect(chromeOpacity()).toBeCloseTo(0, 2)
})

it.each([
    'touch',
    'mouse',
] as const)('%s: a short drag settles back and its click is cancelled; a downward flick dismisses; the moves read no layout (mutation: per-move layout read)', async (kind) => {
    const { mc, change } = await open()
    const f = new Finger({ kind: kind, id: 1 })
    // a short drag (40 px, under 16 % of 700) released after a 200 ms rest
    // (velocity 0) settles back and keeps the viewer
    await act(async () => {
        f.down(stage(), 200, 300, 0)
        const pressed = reads
        f.move(stage(), 200, 316, 16)
        f.move(stage(), 200, 330, 32)
        expect(reads).toBe(pressed)
        expect(stage().hasPointerCapture(1)).toBe(true)
        expect(crop().style.getPropertyValue('--drag-s')).not.toBe('')
        f.up(stage(), 200, 340, 232)
    })
    expect(stage().hasPointerCapture(1)).toBe(false)
    const click = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        detail: 1,
    })
    await act(async () => {
        stage().dispatchEvent(click)
    })
    expect(click.defaultPrevented).toBe(true)
    await act(async () => mc.frames(90, 16))
    expect(viewer()).not.toBeNull()
    expect(crop().style.getPropertyValue('--drag-s')).toBe('')
    expect(change).toHaveBeenCalledTimes(1)
    // a downward flick (40 px in the last 32 ms: 1250 px/s, past 320) dismisses
    await act(async () => {
        f.down(stage(), 200, 300, 1000)
        f.move(stage(), 200, 320, 1016)
        f.move(stage(), 200, 340, 1032)
        f.up(stage(), 200, 360, 1048)
    })
    expect(change).toHaveBeenLastCalledWith(null)
    await act(async () => mc.frames(120, 16))
    expect(viewer()).toBeNull()
})

it('touch: two fingers pinch the photo about their focal; the keyboard zooms in, out and to fit; Escape closes it unzoomed', async () => {
    const { mc, change } = await open()
    const a = new Finger({ kind: 'touch', id: 1 })
    const b = new Finger({ kind: 'touch', id: 2, primary: false })
    await act(async () => {
        a.down(stage(), 150, 300, 0)
        b.down(stage(), 250, 300, 0)
        for (let i = 1; i <= 10; i++) {
            a.move(stage(), 150 - 5 * i, 300, 10 * i)
            b.move(stage(), 250 + 5 * i, 300, 10 * i)
        }
    })
    const pinched = zoomOf()
    // the Pinch began at finger A's first step, focal (197.5, 300): that box
    // point (197.5, 145) is still under the focal, now at (200, 300). The
    // frame clock writes lengths on a 0.001 px grid (core C-12.2), so the
    // written pose places it to within half a grid step over the scale
    expect(pinched.scale).toBeGreaterThan(1.5)
    expect((200 - pinched.x) / pinched.scale).toBeCloseTo(197.5, 3)
    expect((145 - pinched.y) / pinched.scale).toBeCloseTo(145, 3)
    expect(crop().hasAttribute('data-zoomed')).toBe(true)
    await act(async () => {
        a.up(stage(), 100, 300, 300)
        b.up(stage(), 300, 300, 300)
    })
    await act(async () => mc.frames(120, 16))
    expect(zoomOf().scale).toBeCloseTo(pinched.scale, 6)
    // the photo stayed open: a pinch never dismisses it
    expect(change).toHaveBeenCalledTimes(1)
    const key = async (name: string) => {
        await act(async () =>
            viewer()!.dispatchEvent(
                new KeyboardEvent('keydown', { key: name, bubbles: true })
            )
        )
        await act(async () => mc.frames(120, 16))
    }
    await key('0')
    expect(zoomOf()).toEqual({ x: 0, y: 0, scale: 1 })
    await key('+')
    expect(zoomOf().scale).toBeCloseTo(2, 4)
    await key('=')
    expect(zoomOf().scale).toBeCloseTo(4, 4)
    await key('-')
    expect(zoomOf().scale).toBeCloseTo(2, 4)
    // Escape: the photo flies home from its fitted box
    await act(async () =>
        viewer()!.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
        )
    )
    expect(change).toHaveBeenLastCalledWith(null)
    const closing = q('[data-photo-crop] img')
    expect(parseZoom(closing!.style.transform)).toEqual({
        x: 0,
        y: 0,
        scale: 1,
    })
    expect(crop().hasAttribute('data-zoomed')).toBe(false)
})

it.each([
    'touch',
    'mouse',
] as const)('%s: a photo that cannot be held declines the press (D-G42): no Pan, no capture, no click suppressed, nothing moves (mutation: refusal-continues)', async (kind) => {
    const { mc, change } = await open()
    // the viewer's transform stays unparseable: the drive refuses the take
    drivable = false
    const fails = vi.spyOn(ViewerGesture.prototype, 'panFail')
    const begins = vi.spyOn(ViewerGesture.prototype, 'panBegin')
    const f = new Finger({ kind: kind, id: 1 })
    await act(async () => {
        f.down(stage(), 200, 300, 0)
        f.move(stage(), 200, 360, 16)
        f.move(stage(), 200, 420, 32)
    })
    // the press failed once, before recognition: nothing captured it
    expect(fails).toHaveBeenCalledTimes(1)
    expect(begins).not.toHaveBeenCalled()
    expect(captures.get(stage())).toBeUndefined()
    expect(zoomOf()).toEqual({ x: 0, y: 0, scale: 1 })
    await act(async () => f.up(stage(), 200, 480, 48))
    // the click that follows the lift reaches the page
    const click = new MouseEvent('click', {
        detail: 1,
        bubbles: true,
        cancelable: true,
    })
    stage().dispatchEvent(click)
    expect(click.defaultPrevented).toBe(false)
    await act(async () => mc.frames(120, 16))
    expect(fails).toHaveBeenCalledTimes(1)
    expect(viewer()).not.toBeNull()
    expect(change).toHaveBeenCalledTimes(1)
    expect(zoomOf()).toEqual({ x: 0, y: 0, scale: 1 })
    expect(chromeOpacity()).toBeCloseTo(1, 2)
})

type Clock = ReturnType<typeof createManualClock>

/** Dispatches a viewer key and runs the landing. */
async function key(mc: Clock, name: string) {
    await act(async () =>
        viewer()!.dispatchEvent(
            new KeyboardEvent('keydown', { key: name, bubbles: true })
        )
    )
    await act(async () => mc.frames(120, 16))
}

const DURING: ReadonlyArray<readonly [string, (mc: Clock) => Promise<void>]> = [
    [
        'a zoomed overscroll',
        async (mc) => {
            await key(mc, '+')
            const f = new Finger({ kind: 'touch', id: 1 })
            await act(async () => {
                f.down(stage(), 200, 300, 0)
                f.move(stage(), 205, 300, 10)
                f.move(stage(), 705, 300, 20)
            })
            expect(zoomOf().x).toBeGreaterThan(0)
        },
    ],
    [
        'a pinch',
        async () => {
            const a = new Finger({ kind: 'touch', id: 1 })
            const b = new Finger({ kind: 'touch', id: 2, primary: false })
            await act(async () => {
                a.down(stage(), 150, 300, 0)
                b.down(stage(), 250, 300, 0)
                for (let i = 1; i <= 20; i++) {
                    a.move(stage(), 150 - 6 * i, 300, 10 * i)
                    b.move(stage(), 250 + 6 * i, 300, 10 * i)
                }
            })
            expect(zoomOf().scale).toBeGreaterThan(2)
        },
    ],
    [
        'zoomed momentum',
        async (mc) => {
            await key(mc, '+')
            const f = new Finger({ kind: 'touch', id: 1 })
            await act(async () => {
                f.down(stage(), 200, 300, 1000)
                for (let i = 1; i <= 10; i++)
                    f.move(stage(), 200 - 5 * i, 300, 1000 + 10 * i)
                f.up(stage(), 150, 300, 1100)
                mc.frames(3, 16)
            })
            const coasting = zoomOf().x
            await act(async () => mc.frame(16))
            expect(zoomOf().x).toBeLessThan(coasting)
        },
    ],
    [
        'a dismiss drag (a live hold)',
        async () => {
            const f = new Finger({ kind: 'touch', id: 1 })
            await act(async () => {
                f.down(stage(), 200, 300, 0)
                f.move(stage(), 200, 360, 16)
                f.move(stage(), 200, 420, 32)
            })
            // the hold is live: the drag is drawing the photo
            expect(crop().style.getPropertyValue('--drag-s')).not.toBe('')
        },
    ],
]

describe('a keyboard command supersedes a live touch (CP4-R2-D01)', () => {
    it.each(
        [false, true].flatMap((strict) =>
            (['pan', 'pinch'] as const).flatMap((kind) =>
                (['0', '+', '-'] as const).map(
                    (key) => [strict, kind, key] as const
                )
            )
        )
    )('StrictMode %s, a live %s, key %s: the next samples, zero-travel or small, never write back the replaced pose; the lift settles nothing', async (strict, kind, key) => {
        const { mc } = await open(strict)
        const press = async (name: string) =>
            act(async () =>
                viewer()!.dispatchEvent(
                    new KeyboardEvent('keydown', { key: name, bubbles: true })
                )
            )
        await press('+')
        await act(async () => mc.frames(120, 16))
        expect(zoomOf().scale).toBeCloseTo(2, 4)
        const fingers =
            kind === 'pan'
                ? [{ f: new Finger({ kind: 'touch', id: 1 }), x: 200, y: 300 }]
                : [
                      {
                          f: new Finger({ kind: 'touch', id: 1 }),
                          x: 150,
                          y: 300,
                      },
                      {
                          f: new Finger({
                              kind: 'touch',
                              id: 2,
                              primary: false,
                          }),
                          x: 250,
                          y: 300,
                      },
                  ]
        let time = 1000
        const step = (dx: number, spread: number) => {
            time += 16
            fingers.forEach((p, i) => {
                p.x += dx + (i === 0 ? -spread : spread)
                p.y += dx
                p.f.move(stage(), p.x, p.y, time)
            })
        }
        await act(async () => {
            for (const p of fingers) p.f.down(stage(), p.x, p.y, time)
            for (let i = 0; i < 6; i++)
                if (kind === 'pan') step(6, 0)
                else step(0, 3)
        })
        const stale = zoomOf()
        await press(key)
        await act(async () => mc.frames(4, 16))
        const landing = zoomOf()
        await act(async () => step(0, 0))
        expect(zoomOf()).toEqual(landing)
        await act(async () => mc.frames(120, 16))
        const landed = zoomOf()
        expect(landed.scale).not.toBeCloseTo(stale.scale, 2)
        await act(async () => {
            step(0, 0)
            step(3, 0)
        })
        expect(zoomOf()).toEqual(landed)
        await act(async () => {
            time += 16
            for (const p of fingers) p.f.up(stage(), p.x, p.y, time)
        })
        await act(async () => mc.frames(120, 16))
        expect(zoomOf()).toEqual(landed)
        expect(viewer()).not.toBeNull()
    })
})

describe('unmount is terminal (CP4-D04, mutation: dispose-not-terminal)', () => {
    it.each(
        DURING
    )('during %s: after the detach microtasks and the clock, nothing subscribes, writes or warns', async (_, during) => {
        const { mc } = await open()
        await during(mc)
        const warnings = [vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')]
        const detached = host.firstElementChild!
        await act(async () => root.unmount())
        root = createRoot(host)
        const writes: MutationRecord[] = []
        const observer = new MutationObserver((records) =>
            writes.push(...records)
        )
        observer.observe(detached, {
            attributes: true,
            subtree: true,
            childList: true,
        })
        // the recognizers' deferred detach delivers their terminals now
        await act(async () => {
            await Promise.resolve()
            await Promise.resolve()
        })
        await act(async () => mc.frames(120, 16))
        await act(async () => {
            await Promise.resolve()
        })
        observer.disconnect()
        expect(mc.clock.size).toBe(0)
        expect(writes).toEqual([])
        for (const warning of warnings) expect(warning).not.toHaveBeenCalled()
    })
})

// G-01: the viewer's presence runs on the bed's clock explicitly, so a bed
// nested in another group closes on its own clock (layout §9.6).
it('nested in a paused group, the viewer opens and closes on the bed’s clock', async () => {
    const outer = createManualClock()
    const mc = createManualClock()
    outer.clock.pause()
    const change = vi.fn()
    await render(
        <LayoutGroup clock={outer.clock}>
            <IosPhotos clock={mc.clock} onOpenChange={change} />
        </LayoutGroup>
    )
    await act(async () => q<HTMLButtonElement>('[data-photo-thumb]')!.click())
    await act(async () => mc.frames(60, 16))
    expect(viewer()?.dataset.photoViewer).toBe(change.mock.calls[0]![0])
    await act(async () =>
        viewer()!.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
        )
    )
    expect(change).toHaveBeenLastCalledWith(null)
    await act(async () => mc.frames(120, 16))
    expect(viewer()).toBeNull()
})
