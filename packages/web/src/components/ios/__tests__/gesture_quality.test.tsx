// @vitest-environment jsdom

import { follow } from '@freestylejs/ani-core'
import {
    pointerEvent,
    stubPointerCapture,
} from '@freestylejs/ani-gesture/testing'
import { act, type ReactNode, useLayoutEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../core/src/testing/index'
import { exposureNotch } from '../interaction_math'
import { IosExposureSlider } from '../ios_exposure_slider'
import { IosSlider } from '../ios_slider'
import { IosSwipeActions } from '../ios_swipe_actions'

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
function q(selector: string): HTMLElement {
    const element = host.querySelector<HTMLElement>(selector)
    if (!element) throw new Error(`Missing ${selector}`)
    return element
}
/** Dispatches one pointer event (mouse unless `kind` says otherwise); returns it. */
async function pointer(
    element: HTMLElement,
    ...args: Parameters<typeof pointerEvent>
) {
    const event = pointerEvent(...args)
    await act(async () => {
        element.dispatchEvent(event)
    })
    return event
}

/**
 * A press whose Pan begins at (x, y): the press lands just past one slop
 * (touch/pen 4 px, mouse 6 px) short of it along (dx, dy), 150 ms earlier
 * (outside the release's velocity windows), and the begin is a move to
 * (x, y). Travel from the begin then equals the travel from (x, y): what a
 * drag moves is the finger's motion after the recognizer took it, never the
 * slop it consumed.
 */
async function pressAt(
    element: HTMLElement,
    x: number,
    y: number,
    time: number,
    dx: number,
    dy: number,
    options: Parameters<typeof pointerEvent>[4] = {}
) {
    const slop = (options.kind ?? 'mouse') === 'mouse' ? 6.5 : 4.5
    const n = Math.hypot(dx, dy) || 1
    await pointer(
        element,
        'pointerdown',
        x - (dx / n) * slop,
        y - (dy / n) * slop,
        time - 150,
        options
    )
    await pointer(element, 'pointermove', x, y, time, options)
}
async function key(element: HTMLElement, name: string) {
    await act(async () => {
        element.dispatchEvent(
            new KeyboardEvent('keydown', {
                key: name,
                bubbles: true,
                cancelable: true,
            })
        )
    })
}
const rail = () =>
    Number(q('[data-ios-exposure]').style.getPropertyValue('--ani-rail-value'))
const level = () =>
    Number.parseFloat(
        q('[data-ios-slider]').style.getPropertyValue('--ani-level')
    ) / 100

it('Exposure includes a final-up position even when timestamps have the same resolution bucket', async () => {
    const mc = createManualClock()
    const commit = vi.fn()
    await render(<IosExposureSlider clock={mc.clock} onValueCommit={commit} />)
    const slider = q('[role="slider"]')
    await pressAt(slider, 100, 50, 100, -1, 0)
    await pointer(slider, 'pointermove', 90, 50, 100)
    await pointer(slider, 'pointerup', 60, 50, 100)
    expect(commit).toHaveBeenCalledExactlyOnceWith(20)
    await act(async () => mc.frames(200, 16))
    expect(rail()).toBeCloseTo(20, 6)
    expect(mc.clock.size).toBe(0)
})

it('a touch vertical-scroll intent neither changes nor commits a horizontal control', async () => {
    const mc = createManualClock()
    const change = vi.fn(),
        commit = vi.fn()
    await render(
        <IosExposureSlider
            clock={mc.clock}
            onValueChange={change}
            onValueCommit={commit}
        />
    )
    const slider = q('[role="slider"]')
    const down = await pointer(slider, 'pointerdown', 100, 50, 100, {
        kind: 'touch',
    })
    // touch-action decides for touch: the press is never prevented
    expect(down.defaultPrevented).toBe(false)
    await pointer(slider, 'pointermove', 92, 130, 130, { kind: 'touch' })
    await pointer(slider, 'pointerup', 90, 160, 150, { kind: 'touch' })
    expect(change).not.toHaveBeenCalled()
    expect(commit).not.toHaveBeenCalled()
    expect(slider.hasPointerCapture(1)).toBe(false)
    expect(rail()).toBe(0)
})

it('Exposure re-catch freezes its displayed value and the next move is one-to-one', async () => {
    const mc = createManualClock()
    await render(<IosExposureSlider clock={mc.clock} />)
    const slider = q('[role="slider"]')
    await key(slider, 'End')
    await act(async () => mc.frames(5, 16))
    const before = rail()
    expect(before).toBeGreaterThan(0)
    expect(before).toBeLessThan(100)
    // the re-catch freezes the rail; the begin (past the 4 px touch slop,
    // G-4.1) draws no step; from there the rail moves 1:1 (2 px a step)
    const touch = { kind: 'touch' }
    await pointer(slider, 'pointerdown', 100, 50, 100, touch)
    expect(rail()).toBeCloseTo(before, 10)
    await pointer(slider, 'pointermove', 95.5, 50, 110, touch)
    expect(rail()).toBeCloseTo(before, 10)
    await pointer(slider, 'pointermove', 91.5, 50, 120, touch)
    expect(rail()).toBeCloseTo(before + 2, 8)
    await pointer(slider, 'pointercancel', 91.5, 50, 130, touch)
    await act(async () => mc.frames(200, 16))
    expect(mc.clock.size).toBe(0)
})

it('Exposure recatch in elastic overshoot is one-to-one in presented coordinates', async () => {
    const mc = createManualClock()
    await render(<IosExposureSlider clock={mc.clock} />)
    const slider = q('[role="slider"]')
    await pressAt(slider, 300, 50, 200, -1, 0)
    await pointer(slider, 'pointermove', -300, 50, 250)
    await pointer(slider, 'pointerup', -300, 50, 300)
    const before = rail()
    expect(before).toBeGreaterThan(100)
    // the re-catch by touch: the begin (past the 4 px slop, G-4.1) draws no
    // step; 4 px further is two steps
    await pointer(slider, 'pointerdown', 100, 50, 400, { kind: 'touch' })
    expect(rail()).toBeCloseTo(before, 8)
    await pointer(slider, 'pointermove', 104.5, 50, 410, { kind: 'touch' })
    expect(rail()).toBeCloseTo(before, 8)
    await pointer(slider, 'pointermove', 108.5, 50, 420, { kind: 'touch' })
    expect(rail()).toBeCloseTo(before - 2, 6)
})

it('controlled brightness follows accepted input without elastic recovery while still held', async () => {
    const mc = createManualClock()
    function Owner() {
        const [value, setValue] = useState(0.5)
        return (
            <IosSlider
                clock={mc.clock}
                value={value}
                onValueChange={setValue}
            />
        )
    }
    await render(<Owner />)
    const slider = q('[data-ios-slider]')
    await pressAt(slider, 50, 120, 100, 0, -1)
    await pointer(slider, 'pointermove', 50, 75, 120)
    expect(level()).toBeCloseTo(0.7, 8)
    expect(slider.hasAttribute('data-dragging')).toBe(true)
    expect(mc.clock.size).toBe(0)
    await pointer(slider, 'pointermove', 50, -200, 140)
    expect(level()).toBe(1)
    const heldTransform = slider.style.transform
    await act(async () => mc.frames(5, 16))
    expect(slider.style.transform).toBe(heldTransform)
    expect(slider.hasAttribute('data-dragging')).toBe(true)
})

it('brightness recatch does not jump an in-flight displayed fill to the semantic target', async () => {
    const mc = createManualClock()
    await render(<IosSlider clock={mc.clock} />)
    const slider = q('[data-ios-slider]')
    await key(slider, 'End')
    await act(async () => mc.frames(5, 16))
    const before = level()
    expect(before).toBeLessThan(1)
    await pointer(slider, 'pointerdown', 50, 120, 100)
    expect(level()).toBeCloseTo(before, 8)
    // the begin (past the slop) draws no step; then 22.5 px is 0.1
    await pointer(slider, 'pointermove', 50, 113.5, 110)
    expect(level()).toBeCloseTo(before, 8)
    await pointer(slider, 'pointermove', 50, 91, 120)
    expect(level()).toBeCloseTo(before + 0.1, 8)
})

it('brightness recatch of an over-pull still springing back holds the drawn pull and drags on from it', async () => {
    const mc = createManualClock()
    await render(<IosSlider clock={mc.clock} />)
    const slider = q('[data-ios-slider]')
    const pull = () => {
        const m = /translateY\(([-\d.e]+)px\)/.exec(slider.style.transform)
        return m ? Number(m[1]) : 0
    }
    await key(slider, 'End')
    await act(async () => mc.frames(600, 16))
    expect(level()).toBeCloseTo(1, 3)
    expect(mc.clock.size).toBe(0)
    // over-pull 60 px past the top (a 15 px rubber band), lift, 6 frames back
    await pressAt(slider, 50, 120, 100, 0, -1)
    await pointer(slider, 'pointermove', 50, 60, 120)
    expect(pull()).toBeCloseTo(-15, 6)
    await pointer(slider, 'pointerup', 50, 60, 400)
    await act(async () => mc.frames(5, 16))
    const before = pull()
    await act(async () => mc.frames(1, 16))
    const inFlight = pull()
    expect(inFlight).toBeLessThan(-2)
    expect(inFlight - before).toBeGreaterThan(0.05)
    // the press takes it where it is drawn and holds it there
    await pointer(slider, 'pointerdown', 50, 100, 1000)
    expect(slider.hasAttribute('data-dragging')).toBe(true)
    expect(pull()).toBeCloseTo(inFlight, 8)
    await act(async () => mc.frames(4, 16))
    expect(pull()).toBeCloseTo(inFlight, 8)
    // the begin (past the 6 px mouse slop) draws no step; 10 px down then
    // takes 10 px off the caught over-pull (its rubber band inverted)
    await pointer(slider, 'pointermove', 50, 107, 1100)
    expect(pull()).toBeCloseTo(inFlight, 8)
    const over = (-inFlight * 20) / (20 + inFlight)
    await pointer(slider, 'pointermove', 50, 117, 1110)
    expect(pull()).toBeCloseTo(-((over - 10) * 20) / (over - 10 + 20), 6)
    // past the top the level reads from the caught pose, not from rest
    await pointer(slider, 'pointermove', 50, 107 + over + 22.5, 1120)
    expect(level()).toBeCloseTo(0.9, 6)
    expect(pull()).toBeCloseTo(0, 8)
})

it('controlled commit reports the bounded final request, not the previous batched owner value', async () => {
    const mc = createManualClock()
    const commit = vi.fn()
    function Owner() {
        const [value, setValue] = useState(0)
        return (
            <IosExposureSlider
                clock={mc.clock}
                value={value}
                onValueChange={setValue}
                onValueCommit={commit}
            />
        )
    }
    await render(<Owner />)
    const slider = q('[role="slider"]')
    await key(slider, 'End')
    expect(slider.getAttribute('aria-valuenow')).toBe('100')
    expect(commit).toHaveBeenCalledExactlyOnceWith(100)
})

it('controlled rejection keeps the displayed value and still reports the requested commit truthfully', async () => {
    const mc = createManualClock()
    const change = vi.fn(),
        commit = vi.fn()
    await render(
        <IosExposureSlider
            clock={mc.clock}
            value={25}
            onValueChange={change}
            onValueCommit={commit}
        />
    )
    await key(q('[role="slider"]'), 'End')
    expect(change).toHaveBeenLastCalledWith(100)
    expect(commit).toHaveBeenCalledExactlyOnceWith(100)
    await act(async () => mc.frames(200, 16))
    expect(rail()).toBe(25)
    expect(q('[role="slider"]').getAttribute('aria-valuenow')).toBe('25')
})

it('foreign pointers, lost capture, repeated terminal events and disable cannot double-commit', async () => {
    const mc = createManualClock()
    const commit = vi.fn()
    await render(<IosExposureSlider clock={mc.clock} onValueCommit={commit} />)
    const slider = q('[role="slider"]')
    await pointer(slider, 'pointerdown', 100, 50, 100)
    await pointer(slider, 'pointermove', 0, 50, 120, { id: 2 })
    expect(rail()).toBe(0)
    await pointer(slider, 'pointermove', 80, 50, 140)
    await pointer(slider, 'lostpointercapture', 80, 50, 150)
    await pointer(slider, 'pointerup', 80, 50, 160)
    expect(commit).not.toHaveBeenCalled()
    await act(async () => mc.frames(200, 16))
    expect(rail()).toBe(0)
    await pointer(slider, 'pointerdown', 100, 50, 200)
    await pointer(slider, 'pointermove', 80, 50, 220)
    await render(
        <IosExposureSlider
            clock={mc.clock}
            onValueCommit={commit}
            disabled={true}
        />
    )
    expect(slider.hasPointerCapture(1)).toBe(false)
    await pointer(slider, 'pointerup', 80, 50, 240)
    expect(commit).not.toHaveBeenCalled()
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('swipe velocity cannot throw the surface into a side that has no actions', async () => {
    const mc = createManualClock()
    await render(<IosSwipeActions clock={mc.clock} rightActions={[]} />)
    const row = q('[data-swipe-surface]')
    await pointer(row, 'pointerdown', 0, 50, 100)
    await pointer(row, 'pointermove', 80, 50, 180)
    await pointer(row, 'pointerup', 20, 50, 190)
    for (let i = 0; i < 80; i++) {
        await act(async () => mc.frame(16))
        const translate = Number.parseFloat(
            /translateX\(([^p]+)/.exec(row.style.transform)?.[1] ?? '0'
        )
        expect(translate).toBeGreaterThanOrEqual(-0.01)
    }
})

it('a rejected controlled flick cannot seed velocity into the authoritative value', async () => {
    const mc = createManualClock()
    const commit = vi.fn()
    await render(
        <IosExposureSlider
            clock={mc.clock}
            value={25}
            onValueChange={() => undefined}
            onValueCommit={commit}
        />
    )
    const slider = q('[role="slider"]')
    await pressAt(slider, 100, 50, 100, -1, 0)
    await pointer(slider, 'pointermove', 80, 50, 120)
    await pointer(slider, 'pointerup', 60, 50, 140)
    expect(commit).toHaveBeenCalledExactlyOnceWith(100)
    for (let i = 0; i < 100; i++) {
        await act(async () => mc.frame(16))
        expect(rail()).toBe(25)
        expect(q('[data-exposure-reset] span').textContent).toBe('25')
        expect(slider.getAttribute('aria-valuenow')).toBe('25')
    }
    expect(mc.clock.size).toBe(0)
})

it.each([
    'batched',
    'synchronous',
] as const)('%s controlled acceptance preserves the same release trajectory as uncontrolled input', async (mode) => {
    const traces: number[][] = []
    for (const controlled of [false, true]) {
        const mc = createManualClock()
        function Owner() {
            const [value, setValue] = useState(25)
            return (
                <IosExposureSlider
                    clock={mc.clock}
                    defaultValue={25}
                    {...(controlled
                        ? {
                              value,
                              onValueChange:
                                  mode === 'synchronous'
                                      ? (next: number) =>
                                            flushSync(() => setValue(next))
                                      : setValue,
                          }
                        : {})}
                />
            )
        }
        await render(<Owner key={String(controlled)} />)
        const slider = q('[role="slider"]')
        await pointer(slider, 'pointerdown', 100, 50, 100)
        await pointer(slider, 'pointermove', 90, 50, 140)
        await pointer(slider, 'pointerup', 86, 50, 180)
        const trace: number[] = [rail()]
        for (let i = 0; i < 100; i++) {
            await act(async () => mc.frame(16))
            trace.push(rail())
        }
        traces.push(trace)
        await render(null)
        expect(mc.clock.size).toBe(0)
    }
    traces[0]!.forEach((value, i) =>
        expect(traces[1]![i]).toBeCloseTo(value, 8)
    )
})

it('optional coalesced failure falls back and a clock regression preserves terminal position without invented speed', async () => {
    const mc = createManualClock()
    const commit = vi.fn()
    await render(<IosExposureSlider clock={mc.clock} onValueCommit={commit} />)
    const slider = q('[role="slider"]')
    await pressAt(slider, 100, 50, 100, -1, 0, { failCoalesced: true })
    await pointer(slider, 'pointermove', 90, 50, 120, { failCoalesced: true })
    await pointer(slider, 'pointerup', 40, 50, 110, { failCoalesced: true })
    expect(commit).toHaveBeenCalledExactlyOnceWith(30)
    expect(slider.hasPointerCapture(1)).toBe(false)
    await act(async () => mc.frames(200, 16))
    expect(rail()).toBe(30)
    expect(mc.clock.size).toBe(0)
})

it('malformed terminal coordinates cancel instead of committing stale input', async () => {
    const mc = createManualClock()
    const commit = vi.fn()
    await render(<IosExposureSlider clock={mc.clock} onValueCommit={commit} />)
    const slider = q('[role="slider"]')
    await pointer(slider, 'pointerdown', 100, 50, 100)
    await pointer(slider, 'pointermove', 50, 50, 120)
    await pointer(slider, 'pointerup', Number.NaN, 50, 140)
    expect(commit).not.toHaveBeenCalled()
    expect(slider.hasPointerCapture(1)).toBe(false)
    await act(async () => mc.frames(200, 16))
    expect(rail()).toBe(0)
    expect(mc.clock.size).toBe(0)
})

it('swipe consumes final-up geometry from the recognized begin: a crossing in the lift performs, a reversal below the threshold does not', async () => {
    const mc = createManualClock()
    const action = vi.fn()
    await render(<IosSwipeActions clock={mc.clock} onAction={action} />)
    let row = q('[data-swipe-surface]')
    // the Pan begins at 12 px (past the mouse slop); the lift alone travels
    // 340 px from there, past the full swipe
    await pointer(row, 'pointerdown', 0, 50, 100)
    await pointer(row, 'pointermove', 12, 50, 116)
    await pointer(row, 'pointerup', 352, 50, 200)
    expect(action).toHaveBeenCalledExactlyOnceWith('read')
    await render(null)
    action.mockClear()
    await render(<IosSwipeActions clock={mc.clock} onAction={action} />)
    row = q('[data-swipe-surface]')
    await pointer(row, 'pointerdown', 0, 50, 300)
    await pointer(row, 'pointermove', 12, 50, 316)
    await pointer(row, 'pointermove', 352, 50, 400)
    await pointer(row, 'pointerup', 212, 50, 410)
    expect(action).not.toHaveBeenCalled()
    expect(row.hasPointerCapture(1)).toBe(false)
})

it.each([
    ['touch', 4],
    ['pen', 4],
    ['mouse', 6],
] as const)('%s: the swipe row moves from the recognizer’s begin; the slop it consumed never steps the row (mutation: swipe-raw-translation)', async (kind, slop) => {
    const mc = createManualClock()
    await render(<IosSwipeActions clock={mc.clock} />)
    const row = q('[data-swipe-surface]')
    const offset = () =>
        Number(/translate3d\(([-\d.e]+)px/.exec(row.style.transform)?.[1] ?? 0)
    const drawn: number[] = []
    let t = 100
    for (const [type, x] of [
        ['pointerdown', 100],
        ['pointermove', 100 - (slop - 2)],
        ['pointermove', 100 - (slop + 2)],
        ['pointermove', 100 - (slop + 6)],
    ] as const) {
        await pointer(row, type, x, 50, (t += 16), { kind })
        drawn.push(offset())
    }
    // below the slop nothing; the begin at slop + 2 draws 0; 4 px later, -4
    expect(drawn).toEqual([0, 0, 0, -4])
    await pointer(row, 'pointercancel', 0, 50, (t += 16), { kind })
    await act(async () => mc.frames(60, 16))
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('a held control releases capture and clock work on unmount without a late commit', async () => {
    const mc = createManualClock()
    const commit = vi.fn()
    await render(<IosExposureSlider clock={mc.clock} onValueCommit={commit} />)
    const slider = q('[role="slider"]')
    await pointer(slider, 'pointerdown', 100, 50, 100)
    await pointer(slider, 'pointermove', 80, 50, 120)
    await render(null)
    expect(slider.hasPointerCapture(1)).toBe(false)
    expect(mc.clock.size).toBe(0)
    expect(commit).not.toHaveBeenCalled()
})

it('rejected release keeps every painted value channel on the controlled value', async () => {
    const mc = createManualClock()
    await render(<IosExposureSlider clock={mc.clock} value={25} />)
    const slider = q('[role="slider"]')
    await pointer(slider, 'pointerdown', 100, 50, 100)
    await pointer(slider, 'pointermove', 80, 50, 120)
    await pointer(slider, 'pointerup', 60, 50, 140)
    for (let i = 0; i < 120; i++) {
        await act(async () => mc.frame(16))
        const surface = q('[data-ios-exposure]')
        const activity = Number(
            surface.style.getPropertyValue('--ani-rail-activity')
        )
        expect(rail()).toBe(25)
        expect(q('[data-exposure-reset] span').textContent).toBe('25')
        expect(slider.getAttribute('aria-valuenow')).toBe('25')
        expect(Number(surface.style.getPropertyValue('--ani-brightness'))).toBe(
            2 ** 0.25
        )
        expect(
            Number(q('[data-exposure-arc]').style.strokeDashoffset)
        ).toBeCloseTo(2 * Math.PI * 48 * 0.75, 8)
        // Activity has its own legitimate recovery; the notch's value channel
        // must stay authoritative throughout that recovery, not just at settle.
        for (const element of host.querySelectorAll<HTMLElement>(
            '[data-tick]'
        )) {
            const tick = Number(element.dataset.tick)
            const pose = exposureNotch(tick, 25, activity)
            expect(element.style.transform).toBe(
                `translateX(-50%) scaleY(${pose.height / 20})`
            )
            expect(Number(element.style.opacity)).toBeCloseTo(pose.opacity, 6)
        }
    }
    expect(mc.clock.size).toBe(0)
})

it.each([
    'quantize',
    'disable',
] as const)('a %s owner cannot consume the release velocity', async (mode) => {
    const mc = createManualClock()
    function Owner() {
        const [value, setValue] = useState(25)
        const [disabled, setDisabled] = useState(false)
        return (
            <IosExposureSlider
                clock={mc.clock}
                value={value}
                disabled={disabled}
                onValueChange={(next) => {
                    setValue(
                        mode === 'quantize' ? Math.round(next / 10) * 10 : next
                    )
                    if (mode === 'disable' && next > 40) setDisabled(true)
                }}
            />
        )
    }
    await render(<Owner />)
    const slider = q('[role="slider"]')
    await pressAt(slider, 100, 50, 100, -1, 0)
    await pointer(slider, 'pointermove', 90, 50, 140)
    expect(rail()).toBe(30)
    // up 20 px from the press (35) at -10 px / 20 ms = -500 px/s (G-6.1):
    // 250 steps/s, projected 0.12 s = 30 steps, so the proposal is 65; the
    // quantizing owner takes 70, the disabling owner takes 65 and disables
    await pointer(slider, 'pointerup', 80, 50, 160)
    const target = mode === 'quantize' ? 70 : 65
    expect(slider.getAttribute('aria-valuenow')).toBe(String(target))
    const reference = follow(
        { value: 30 },
        {
            clock: mc.clock,
            spring: { duration: 0.3359, bounce: 0.0646 },
            tolerance: { position: 0.001, speed: 0.001 },
        }
    )
    try {
        void reference.set({ value: target }, { velocity: { value: 0 } })
        for (let i = 0; i < 120; i++) {
            await act(async () => mc.frame(16))
            expect(rail()).toBeCloseTo(reference.value.value, 8)
        }
    } finally {
        reference.dispose()
    }
    expect(mc.clock.size).toBe(0)
})

it('keyboard in the same batch supersedes a pending controlled release', async () => {
    const mc = createManualClock()
    function Owner() {
        const [value, setValue] = useState(25)
        return (
            <IosExposureSlider
                clock={mc.clock}
                value={value}
                onValueChange={setValue}
            />
        )
    }
    await render(<Owner />)
    const slider = q('[role="slider"]')
    await pressAt(slider, 100, 50, 100, -1, 0)
    await pointer(slider, 'pointermove', 90, 50, 140)
    await act(async () => {
        slider.dispatchEvent(pointerEvent('pointerup', 86, 50, 180))
        slider.dispatchEvent(
            new KeyboardEvent('keydown', {
                key: 'Home',
                bubbles: true,
                cancelable: true,
            })
        )
    })
    const reference = follow(
        { value: 30 },
        {
            clock: mc.clock,
            spring: { duration: 0.3359, bounce: 0.0646 },
            tolerance: { position: 0.001, speed: 0.001 },
        }
    )
    try {
        void reference.set({ value: -100 }, { velocity: { value: 0 } })
        for (let i = 0; i < 120; i++) {
            await act(async () => mc.frame(16))
            expect(rail()).toBeCloseTo(reference.value.value, 8)
        }
        expect(slider.getAttribute('aria-valuenow')).toBe('-100')
    } finally {
        reference.dispose()
    }
})

it('a later owner update cannot replay a rejected release velocity', async () => {
    const mc = createManualClock()
    const show = (value: number) =>
        render(<IosExposureSlider clock={mc.clock} value={value} />)
    await show(25)
    const slider = q('[role="slider"]')
    await pointer(slider, 'pointerdown', 100, 50, 100)
    await pointer(slider, 'pointermove', 90, 50, 140)
    await pointer(slider, 'pointerup', 86, 50, 180)
    await act(async () => mc.frames(120, 16))
    await show(43)
    const reference = follow(
        { value: 25 },
        {
            clock: mc.clock,
            spring: { duration: 0.3359, bounce: 0.0646 },
            tolerance: { position: 0.001, speed: 0.001 },
        }
    )
    try {
        void reference.set({ value: 43 })
        for (let i = 0; i < 120; i++) {
            await act(async () => mc.frame(16))
            expect(rail()).toBeCloseTo(reference.value.value, 8)
        }
    } finally {
        reference.dispose()
    }
})

it('coalesced samples with a foreign pointer id cannot manufacture velocity', async () => {
    const mc = createManualClock()
    const commit = vi.fn()
    await render(<IosExposureSlider clock={mc.clock} onValueCommit={commit} />)
    const slider = q('[role="slider"]')
    await pointer(slider, 'pointerdown', 100, 50, 0)
    // The real pointer never moves. A foreign coalesced sample 400 px away
    // must neither meet the slop nor become a speed sample.
    await pointer(slider, 'pointermove', 100, 50, 200, {
        coalesced: [
            {
                x: 500,
                y: 50,
                time: 180,
                id: 2,
            },
        ],
    })
    await pointer(slider, 'pointerup', 100, 50, 210)
    expect(commit).toHaveBeenCalledExactlyOnceWith(0)
    expect(slider.hasPointerCapture(1)).toBe(false)
})

it('coalesced out-and-back movement cannot turn a brightness drag into a tap', async () => {
    const mc = createManualClock()
    const commit = vi.fn()
    await render(
        <IosSlider clock={mc.clock} defaultValue={0.5} onValueCommit={commit} />
    )
    const slider = q('[role="slider"]')
    await pointer(slider, 'pointerdown', 50, 180, 100)
    // only a move carries coalesced samples (G-2.4); the slop sees each one
    await pointer(slider, 'pointermove', 50, 180, 140, {
        coalesced: [
            { x: 50, y: 100, time: 120 },
            { x: 50, y: 180, time: 140 },
        ],
    })
    await pointer(slider, 'pointerup', 50, 180, 150)
    expect(commit).toHaveBeenCalledExactlyOnceWith(0.5)
})

it('disabled is authoritative in pointerup before passive cancellation effects run', async () => {
    const mc = createManualClock()
    const commit = vi.fn()
    function Owner({ disabled }: { disabled: boolean }) {
        useLayoutEffect(() => {
            if (disabled)
                q('[role="slider"]').dispatchEvent(
                    pointerEvent('pointerup', 40, 50, 140)
                )
        }, [disabled])
        return (
            <IosExposureSlider
                clock={mc.clock}
                disabled={disabled}
                onValueCommit={commit}
            />
        )
    }
    await render(<Owner disabled={false} />)
    const slider = q('[role="slider"]')
    await pointer(slider, 'pointerdown', 100, 50, 100)
    await pointer(slider, 'pointermove', 80, 50, 120)
    await render(<Owner disabled={true} />)
    expect(commit).not.toHaveBeenCalled()
    expect(slider.hasPointerCapture(1)).toBe(false)
})

it('recatching in the release batch invalidates the old pending release', async () => {
    const mc = createManualClock()
    function Owner() {
        const [value, setValue] = useState(25)
        return (
            <IosExposureSlider
                clock={mc.clock}
                value={value}
                onValueChange={setValue}
            />
        )
    }
    await render(<Owner />)
    const slider = q('[role="slider"]')
    // by touch: the re-catch's begin (past the 4 px touch slop, G-4.1)
    // draws no step; 4 px further is two steps
    const touch = { kind: 'touch' }
    await pressAt(slider, 100, 50, 100, -1, 0, touch)
    await pointer(slider, 'pointermove', 90, 50, 140, touch)
    await act(async () => {
        slider.dispatchEvent(pointerEvent('pointerup', 86, 50, 180, touch))
        slider.dispatchEvent(pointerEvent('pointerdown', 100, 50, 190, touch))
        slider.dispatchEvent(pointerEvent('pointermove', 95.5, 50, 200, touch))
        slider.dispatchEvent(pointerEvent('pointermove', 91.5, 50, 210, touch))
    })
    expect(slider.hasPointerCapture(1)).toBe(true)
    for (let i = 0; i < 10; i++) {
        await act(async () => mc.frame(16))
        expect(rail()).toBe(32)
    }
    expect(mc.clock.size).toBe(0)
    await pointer(slider, 'pointercancel', 91.5, 50, 230, touch)
    await act(async () => mc.frames(120, 16))
    expect(rail()).toBe(30)
    expect(slider.hasPointerCapture(1)).toBe(false)
    expect(mc.clock.size).toBe(0)
})

it.each([
    'touch',
    'mouse',
] as const)("%s: the click after a swipe drag is the library's to cancel; a tap on a closed row leaves it closed, on an open row closes it", async (kind) => {
    const mc = createManualClock()
    await render(<IosSwipeActions clock={mc.clock} />)
    const row = q('[data-swipe-surface]')
    const click = async () => {
        const event = new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            detail: 1,
        })
        await act(async () => {
            row.dispatchEvent(event)
        })
        return event
    }
    const down = await pointer(row, 'pointerdown', 100, 50, 100, { kind })
    // a touch press is never prevented; a mouse press on a Pan is (G-5.5)
    expect(down.defaultPrevented).toBe(kind === 'mouse')
    await pointer(row, 'pointermove', 60, 50, 140, { kind })
    // the whole row takes the drag (a touch on the actions moves it too)
    const root = q('[data-swipe-root]')
    expect(root.hasPointerCapture(1)).toBe(true)
    await pointer(row, 'pointerup', 60, 50, 400, { kind })
    expect(root.hasPointerCapture(1)).toBe(false)
    expect((await click()).defaultPrevented).toBe(true)
    await act(async () => mc.frames(100, 16))
    expect(root.getAttribute('data-open')).toBe('none')
    // a lift inside the slop is a tap: its click is the row's own, and a
    // closed row stays closed (UIKit opens the item, not the actions)
    const tap = async (time: number) => {
        await pointer(row, 'pointerdown', 100, 50, time, { kind })
        await pointer(row, 'pointermove', 102, 50, time + 20, { kind })
        await pointer(row, 'pointerup', 102, 50, time + 40, { kind })
        expect((await click()).defaultPrevented).toBe(false)
        await act(async () => mc.frames(100, 16))
    }
    await tap(600)
    expect(root.getAttribute('data-open')).toBe('none')
    await act(async () => {
        row.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })
        )
    })
    await act(async () => mc.frames(100, 16))
    expect(root.getAttribute('data-open')).toBe('right')
    // a tap on an open row closes it
    await tap(1000)
    expect(root.getAttribute('data-open')).toBe('none')
})
