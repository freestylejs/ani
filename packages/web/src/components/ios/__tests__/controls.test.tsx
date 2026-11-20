// @vitest-environment jsdom
import {
    pointerEvent,
    stubPointerCapture,
} from '@freestylejs/ani-gesture/testing'
import { act, type ReactNode, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../core/src/testing/index'

let restoreCapture: (() => void) | undefined
beforeEach(() => {
    restoreCapture = stubPointerCapture()
})
afterEach(() => restoreCapture?.())
let host: HTMLDivElement
let root: Root
beforeEach(() => {
    ;(
        globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
})
afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    vi.restoreAllMocks()
})
async function render(node: ReactNode) {
    await act(async () => root.render(node))
}
async function press(element: Element, key: string) {
    await act(async () =>
        element.dispatchEvent(
            new KeyboardEvent('keydown', {
                key,
                bubbles: true,
                cancelable: true,
            })
        )
    )
}
/** One touch pointer event through the document's gesture tracker. */
async function pointer(
    element: Element,
    type: string,
    x: number,
    y: number,
    time: number,
    id = 1
) {
    const event = pointerEvent(type, x, y, time, { kind: 'touch', id })
    await act(async () => element.dispatchEvent(event))
    return event
}

/**
 * A touch press whose Pan begins at (x, y): it lands just past the 4 px touch
 * slop short of it along (dx, dy), 150 ms earlier (outside the release's
 * velocity windows), and the begin is a move to (x, y). Travel from the
 * begin then equals the travel from (x, y): a drag moves with the finger
 * after the recognizer took it, never by the slop it consumed.
 */
async function pressAt(
    element: Element,
    x: number,
    y: number,
    time: number,
    dx: number,
    dy: number
) {
    const n = Math.hypot(dx, dy) || 1
    await pointer(
        element,
        'pointerdown',
        x - (dx / n) * 4.5,
        y - (dy / n) * 4.5,
        time - 150
    )
    await pointer(element, 'pointermove', x, y, time)
}
async function load() {
    const modules = await Promise.all([
        import('../ios_slider').catch(() => null),
        import('../ios_exposure_slider').catch(() => null),
        import('../ios_swipe_actions').catch(() => null),
        import('../ios_pointer').catch(() => null),
    ])
    expect(
        modules.every(Boolean),
        'all four reusable controls must exist'
    ).toBe(true)
    return { ...modules[0]!, ...modules[1]!, ...modules[2]!, ...modules[3]! }
}

it('brightness keyboard input is semantic, bounded and leaves no clock subscription on unmount', async () => {
    const { IosSlider } = await load()
    const mc = createManualClock()
    const change = vi.fn()
    await render(
        <StrictMode>
            <IosSlider
                clock={mc.clock}
                defaultValue={0.5}
                onValueChange={change}
            />
        </StrictMode>
    )
    const slider = host.querySelector('[role="slider"]')!
    expect(slider.getAttribute('aria-valuenow')).toBe('0.5')
    await press(slider, 'ArrowUp')
    expect(change).toHaveBeenLastCalledWith(0.55)
    expect(slider.getAttribute('aria-valuenow')).toBe('0.55')
    await press(slider, 'End')
    expect(change).toHaveBeenLastCalledWith(1)
    await press(slider, 'ArrowUp')
    expect(slider.getAttribute('aria-valuenow')).toBe('1')
    await act(async () => mc.frames(150, 16))
    expect(mc.clock.size).toBe(0)
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('controlled brightness never changes without owner acceptance; disabled input is inert', async () => {
    const { IosSlider } = await load()
    const mc = createManualClock()
    const change = vi.fn()
    await render(
        <IosSlider clock={mc.clock} value={0.25} onValueChange={change} />
    )
    await press(host.querySelector('[role="slider"]')!, 'End')
    expect(change).toHaveBeenCalledWith(1)
    expect(
        host.querySelector('[role="slider"]')!.getAttribute('aria-valuenow')
    ).toBe('0.25')
    await render(
        <IosSlider
            clock={mc.clock}
            value={0.75}
            onValueChange={change}
            disabled={true}
        />
    )
    expect(
        host.querySelector('[role="slider"]')!.getAttribute('aria-valuenow')
    ).toBe('0.75')
    change.mockClear()
    await press(host.querySelector('[role="slider"]')!, 'Home')
    expect(change).not.toHaveBeenCalled()
})

it('exposure supports both ends, reset and an owner supplied image', async () => {
    const { IosExposureSlider } = await load()
    const mc = createManualClock()
    const change = vi.fn()
    await render(
        <IosExposureSlider
            clock={mc.clock}
            imageSrc="/fixture.jpg"
            onValueChange={change}
        />
    )
    const slider = host.querySelector('[role="slider"]')!
    await press(slider, 'End')
    expect(change).toHaveBeenLastCalledWith(100)
    await press(slider, 'Home')
    expect(change).toHaveBeenLastCalledWith(-100)
    const reset = host.querySelector<HTMLButtonElement>(
        '[data-exposure-reset]'
    )!
    await act(async () => reset.click())
    expect(change).toHaveBeenLastCalledWith(0)
    expect(host.querySelector('img')!.getAttribute('src')).toBe('/fixture.jpg')
})

it('swipe keyboard reveals an action, activates once and cancels without activation', async () => {
    const { IosSwipeActions } = await load()
    const mc = createManualClock()
    const action = vi.fn()
    await render(<IosSwipeActions clock={mc.clock} onAction={action} />)
    const row = host.querySelector<HTMLElement>('[data-swipe-surface]')!
    await press(row, 'ArrowLeft')
    await act(async () => mc.frames(100, 16))
    expect(
        host.querySelector('[data-swipe-root]')!.getAttribute('data-open')
    ).toBe('right')
    const button = host.querySelector<HTMLButtonElement>(
        '[data-swipe-action="flag"]'
    )!
    await act(async () => button.click())
    expect(action).toHaveBeenCalledExactlyOnceWith('flag')
    await press(row, 'ArrowRight')
    await press(row, 'Escape')
    await act(async () => mc.frames(100, 16))
    expect(action).toHaveBeenCalledTimes(1)
    expect(
        host.querySelector('[data-swipe-root]')!.getAttribute('data-open')
    ).toBe('none')
})

it('pointer is scoped, reusable and never writes document cursor styles', async () => {
    const { IosPointer } = await load()
    const mc = createManualClock()
    const select = vi.fn()
    const cursor = document.documentElement.style.cursor
    await render(
        <>
            <IosPointer clock={mc.clock} label="Appearance" onPress={select} />
            <IosPointer clock={mc.clock} label="Another" />
        </>
    )
    const buttons = host.querySelectorAll<HTMLButtonElement>(
        '[data-pointer-target="back"]'
    )
    await act(async () => buttons[0]!.click())
    expect(select).toHaveBeenCalledTimes(1)
    expect(buttons[1]!.textContent).toContain('Another')
    await render(null)
    expect(document.documentElement.style.cursor).toBe(cursor)
    expect(mc.clock.size).toBe(0)
})

it.each([
    'touch',
    'mouse',
] as const)('%s: the pointer button swells for the whole press and back at any end, never capturing', async (kind) => {
    const { IosPointer } = await load()
    const mc = createManualClock()
    const select = vi.fn()
    await render(<IosPointer clock={mc.clock} onPress={select} />)
    const button = host.querySelector<HTMLButtonElement>('button')!
    const scale = () =>
        Number(/scale\(([^)]+)\)/.exec(button.style.transform)?.[1] ?? 1)
    const send = (type: string, x: number, time: number) =>
        act(async () =>
            button.dispatchEvent(pointerEvent(type, x, 10, time, { kind }))
        )
    await send('pointerdown', 10, 0)
    // a press held past a tap's 500 ms still shows the press (maxDuration ∞)
    await act(async () => mc.frames(60, 16))
    expect(scale()).toBeCloseTo(0.95, 3)
    expect(button.hasPointerCapture(1)).toBe(false)
    await send('pointerup', 10, 1000)
    await act(async () => mc.frames(60, 16))
    expect(scale()).toBeCloseTo(1, 3)
    // sliding off the button (past the tap slop) ends the press too
    await send('pointerdown', 10, 2000)
    await act(async () => mc.frames(60, 16))
    expect(scale()).toBeCloseTo(0.95, 3)
    await send('pointermove', 40, 2016)
    await act(async () => mc.frames(60, 16))
    expect(scale()).toBeCloseTo(1, 3)
    await send('pointerup', 40, 2032)
    // activation is the button's own click, never the press
    expect(select).not.toHaveBeenCalled()
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('brightness ignores another pointer and cancels to its captured semantic baseline', async () => {
    const { IosSlider } = await load()
    const mc = createManualClock()
    const commit = vi.fn()
    await render(
        <IosSlider clock={mc.clock} defaultValue={0.5} onValueCommit={commit} />
    )
    const slider = host.querySelector<HTMLElement>('[role="slider"]')!
    await pressAt(slider, 50, 100, 100, 0, -1)
    await pointer(slider, 'pointermove', 50, 0, 120, 2)
    expect(slider.getAttribute('aria-valuenow')).toBe('0.5')
    await pointer(slider, 'pointermove', 50, 50, 140)
    expect(Number(slider.getAttribute('aria-valuenow'))).toBeGreaterThan(0.7)
    await pointer(slider, 'pointercancel', 50, 50, 150)
    expect(slider.getAttribute('aria-valuenow')).toBe('0.5')
    expect(slider.hasPointerCapture(1)).toBe(false)
    expect(commit).not.toHaveBeenCalled()
    await act(async () => mc.frames(150, 16))
    expect(mc.clock.size).toBe(0)
})

it('full swipe acts on the actually revealed side even when final velocity reverses', async () => {
    const { IosSwipeActions } = await load()
    const mc = createManualClock()
    const action = vi.fn()
    await render(<IosSwipeActions clock={mc.clock} onAction={action} />)
    const row = host.querySelector<HTMLElement>('[data-swipe-surface]')!
    await pointer(row, 'pointerdown', 0, 0, 1)
    // The Pan begins at 12 px; from there the final position stays beyond the
    // full-swipe threshold while the sampled velocity predicts the opposite
    // side. Both terminal position and velocity must be consumed; crossing
    // back below the threshold is tested separately.
    await pointer(row, 'pointermove', 12, 0, 20)
    await pointer(row, 'pointermove', 392, 0, 100)
    await pointer(row, 'pointerup', 332, 0, 110)
    expect(action).toHaveBeenCalledExactlyOnceWith('read')
    expect(row.hasPointerCapture(1)).toBe(false)
})

it('exposure release commits the same snapped semantic value that it displays', async () => {
    const { IosExposureSlider } = await load()
    const mc = createManualClock()
    const commit = vi.fn()
    await render(<IosExposureSlider clock={mc.clock} onValueCommit={commit} />)
    const slider = host.querySelector<HTMLElement>('[role="slider"]')!
    await pressAt(slider, 100, 50, 100, -1, 0)
    await pointer(slider, 'pointermove', 79, 50, 120)
    await pointer(slider, 'pointerup', 79, 50, 220)
    expect(commit).toHaveBeenCalledExactlyOnceWith(11)
    expect(slider.getAttribute('aria-valuenow')).toBe('11')
})
