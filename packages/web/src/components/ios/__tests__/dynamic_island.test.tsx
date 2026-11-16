// @vitest-environment jsdom
import { act, type ReactNode, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../core/src/testing/index'
import {
    pointerEvent,
    stubPointerCapture,
} from '../../../../../gesture/src/__tests__/pointer'
import {
    IosDynamicIsland,
    type IosDynamicIslandActivity,
} from '../ios_dynamic_island'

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
    vi.useRealTimers()
    vi.restoreAllMocks()
})

async function render(node: ReactNode) {
    await act(async () => root.render(node))
}
const q = <T extends Element = HTMLElement>(
    selector: string,
    scope?: ParentNode
) => (scope ?? host).querySelector<T>(selector)
const control = (id: string, scope?: ParentNode) =>
    q<HTMLButtonElement>(`[data-island-control="${id}"]`, scope)!
async function press(element: HTMLElement) {
    await act(async () => element.click())
}
async function settle(mc: ReturnType<typeof createManualClock>) {
    await act(async () => mc.frames(60, 16))
}
const shape = (scope?: ParentNode) =>
    q('[data-island-pill]', scope)!.getAttribute('data-shape')
const scenes = (scope?: ParentNode) =>
    [...(scope ?? host).querySelectorAll('[data-scene]')].map((node) =>
        node.getAttribute('data-scene')
    )
function pressEscape(target: EventTarget = document.body) {
    return act(async () => {
        target.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
        )
    })
}

it('uncontrolled: the controls drive one persistent shape and report every change', async () => {
    // the countdown reads the injected manual clock, never wall time
    const mc = createManualClock({ reducedMotion: true })
    const change = vi.fn()
    await render(
        <IosDynamicIsland clock={mc.clock} onActivityChange={change} />
    )
    const pill = q('[data-island-pill]')!
    expect(shape()).toBe('idle')
    expect(scenes()).toEqual([])
    expect(
        host.querySelector('[data-ios-device]')!.getAttribute('aria-label')
    ).toBe('Dynamic Island')
    // the device draws no static sensor housing: the island is the real element
    expect(host.querySelector('.ani-ios-device-island')).toBeNull()

    await press(control('timer'))
    await settle(mc)
    expect(change).toHaveBeenLastCalledWith('timer')
    expect(shape()).toBe('timer')
    expect(scenes()).toEqual(['timer'])
    expect(q('[data-scene="timer"]')!.textContent).toBe('4:59')
    expect(control('timer').getAttribute('aria-pressed')).toBe('true')
    expect(control('idle').getAttribute('aria-pressed')).toBe('false')

    await press(control('music'))
    await settle(mc)
    expect(shape()).toBe('music')
    expect(scenes()).toEqual(['music'])
    expect(q('[data-island-expand]')).not.toBeNull()

    await press(control('split'))
    await settle(mc)
    expect(shape()).toBe('split')
    expect(scenes()).toEqual(['timer'])
    expect(q('[data-island-bubble]')).not.toBeNull()

    await press(control('idle'))
    await settle(mc)
    expect(shape()).toBe('idle')
    expect(scenes()).toEqual([])
    expect(q('[data-island-bubble]')).toBeNull()
    // the shape element never remounts across all of these
    expect(q('[data-island-pill]')).toBe(pill)
    expect(change.mock.calls.map(([value]) => value)).toEqual([
        'timer',
        'music',
        'split',
        'idle',
    ])
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('controlled: the owner decides; a refused proposal changes nothing', async () => {
    const mc = createManualClock({ reducedMotion: true })
    const proposed: IosDynamicIslandActivity[] = []
    function Owner({ accept }: { accept: boolean }) {
        const [activity, setActivity] =
            useState<IosDynamicIslandActivity>('timer')
        return (
            <IosDynamicIsland
                clock={mc.clock}
                activity={activity}
                onActivityChange={(next) => {
                    proposed.push(next)
                    if (accept) setActivity(next)
                }}
            />
        )
    }
    await render(<Owner accept={false} />)
    expect(shape()).toBe('timer')
    await press(control('call'))
    await settle(mc)
    expect(proposed).toEqual(['call'])
    expect(shape()).toBe('timer')
    expect(scenes()).toEqual(['timer'])

    await render(<Owner accept={true} />)
    await press(control('call'))
    await settle(mc)
    expect(shape()).toBe('call')
    expect(scenes()).toEqual(['call'])
    expect(q('[data-scene="call"]')!.getAttribute('aria-label')).toBe(
        'Incoming call'
    )
    expect(q('[data-scene="call"]')!.textContent).toContain('Maya Chen')
    expect(q('[data-scene="call"]')!.textContent).toContain('mobile')

    await press(q('[data-island-accept]')!)
    await settle(mc)
    expect(proposed.at(-1)).toBe('call-active')
    expect(shape()).toBe('call-active')
    expect(q('[data-scene="call-active"]')!.textContent).toBe('0:00')
    await press(control('idle'))
    await settle(mc)
    expect(shape()).toBe('idle')
})

it('defaultActivity seeds the uncontrolled state and decline dismisses the call', async () => {
    const mc = createManualClock({ reducedMotion: true })
    await render(<IosDynamicIsland clock={mc.clock} defaultActivity="call" />)
    expect(shape()).toBe('call')
    expect(scenes()).toEqual(['call'])
    const decline = q<HTMLButtonElement>('[data-island-decline]')!
    expect(decline.getAttribute('aria-label')).toBe('Decline')
    expect(q('[data-island-accept]')!.getAttribute('aria-label')).toBe('Accept')
    await press(decline)
    await settle(mc)
    expect(shape()).toBe('idle')
    expect(scenes()).toEqual([])
})

it('music: tap expands the compact island into a keyboard-operable card, Escape collapses and returns focus', async () => {
    const mc = createManualClock({ reducedMotion: true })
    await render(<IosDynamicIsland clock={mc.clock} defaultActivity="music" />)
    const expand = q<HTMLButtonElement>('[data-island-expand]')!
    expect(expand.getAttribute('aria-label')).toContain('Golden Hour')
    expand.focus()
    await press(expand)
    await settle(mc)
    expect(shape()).toBe('music-expanded')
    expect(scenes()).toEqual(['music-expanded'])
    expect(q('[data-island-expand]')).toBeNull()
    // focus moved into the opened card in the same commit
    expect(document.activeElement).toBe(q('[data-island-play]'))
    expect(q('[data-scene="music-expanded"]')!.textContent).toContain(
        'Golden Hour'
    )
    expect(q('[data-scene="music-expanded"]')!.textContent).toContain(
        'Maya Rowe'
    )
    const bar = q('[role="progressbar"]')!
    expect(bar.getAttribute('aria-valuetext')).toBe('1:12 of 3:34')

    const play = q<HTMLButtonElement>('[data-island-play]')!
    expect(play.getAttribute('aria-label')).toBe('Pause')
    await press(play)
    expect(play.getAttribute('aria-label')).toBe('Play')
    expect(
        host.querySelector('[data-ios-island]')!.getAttribute('data-playing')
    ).toBe('false')
    await press(q('[data-island-next]')!)
    expect(q('[data-scene="music-expanded"]')!.textContent).toContain(
        'Low Tide'
    )

    await pressEscape(play)
    await settle(mc)
    expect(shape()).toBe('music')
    expect(scenes()).toEqual(['music'])
    expect(document.activeElement).toBe(q('[data-island-expand]'))
})

it('tapping outside the expanded music card collapses it', async () => {
    const mc = createManualClock({ reducedMotion: true })
    await render(
        <IosDynamicIsland clock={mc.clock} defaultActivity="music-expanded" />
    )
    const scrim = q('[data-island-scrim]')!
    await act(async () => {
        scrim.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    })
    await settle(mc)
    expect(shape()).toBe('music')
    expect(q('[data-island-scrim]')).toBeNull()
})

it.each([
    'touch',
    'mouse',
] as const)('%s: long-press expands the compact music island and leaves no timer behind', async (kind) => {
    vi.useFakeTimers()
    const mc = createManualClock({ reducedMotion: true })
    await render(<IosDynamicIsland clock={mc.clock} defaultActivity="music" />)
    const expand = q<HTMLButtonElement>('[data-island-expand]')!
    const send = (type: string, x: number, time: number) =>
        expand.dispatchEvent(pointerEvent(type, x, 10, time, { kind }))
    const idle = vi.getTimerCount()
    await act(async () => {
        send('pointerdown', 10, 0)
    })
    expect(vi.getTimerCount()).toBe(idle + 1)
    await act(async () => {
        vi.advanceTimersByTime(200)
    })
    expect(shape()).toBe('music')
    // releasing early cancels the press
    await act(async () => {
        send('pointerup', 10, 200)
    })
    expect(vi.getTimerCount()).toBe(idle)
    await act(async () => {
        vi.advanceTimersByTime(1000)
    })
    expect(shape()).toBe('music')
    // moving past the hold's allowable movement (10 px) cancels it too
    await act(async () => {
        send('pointerdown', 10, 1300)
        send('pointermove', 30, 1316)
        vi.advanceTimersByTime(1000)
    })
    expect(shape()).toBe('music')
    await act(async () => {
        send('pointerup', 30, 2400)
    })
    await act(async () => {
        send('pointerdown', 10, 2500)
        vi.advanceTimersByTime(449)
    })
    expect(shape()).toBe('music')
    await act(async () => {
        vi.advanceTimersByTime(1)
    })
    await settle(mc)
    expect(shape()).toBe('music-expanded')
})

it('Escape collapses expanded islands: music returns to compact, the call banner is dismissed', async () => {
    const mc = createManualClock({ reducedMotion: true })
    const change = vi.fn()
    await render(
        <IosDynamicIsland
            clock={mc.clock}
            defaultActivity="music-expanded"
            onActivityChange={change}
        />
    )
    await pressEscape()
    await settle(mc)
    expect(shape()).toBe('music')
    expect(change).toHaveBeenLastCalledWith('music')
    // compact states ignore Escape
    await pressEscape()
    expect(change).toHaveBeenCalledTimes(1)
    await press(control('call'))
    await settle(mc)
    await pressEscape(q('[data-island-decline]')!)
    await settle(mc)
    expect(shape()).toBe('idle')
})

it('accepting a call collapses to a compact pill with a running timer', async () => {
    vi.useFakeTimers()
    const mc = createManualClock({ reducedMotion: true })
    await render(<IosDynamicIsland clock={mc.clock} defaultActivity="call" />)
    q<HTMLButtonElement>('[data-island-accept]')!.focus()
    await press(q('[data-island-accept]')!)
    await settle(mc)
    expect(shape()).toBe('call-active')
    expect(scenes()).toEqual(['call-active'])
    // focus left the departing accept button for the panel, not the body
    expect(document.activeElement).toBe(control('call'))
    expect(q('[data-scene="call-active"]')!.textContent).toBe('0:00')
    await act(async () => {
        // seven seconds of the bed's clock; the interval schedules the reads
        mc.advance(7000)
        vi.advanceTimersByTime(7000)
    })
    expect(q('[data-scene="call-active"]')!.textContent).toBe('0:07')
})

it('the timer counts down once per second and keeps its count when the shape becomes split', async () => {
    vi.useFakeTimers()
    const mc = createManualClock({ reducedMotion: true })
    await render(<IosDynamicIsland clock={mc.clock} defaultActivity="timer" />)
    await act(async () => {
        mc.advance(3000)
        vi.advanceTimersByTime(3000)
    })
    expect(q('[data-scene="timer"]')!.textContent).toBe('4:56')
    await press(control('split'))
    await settle(mc)
    expect(scenes()).toEqual(['timer'])
    expect(q('[data-scene="timer"]')!.textContent).toBe('4:56')
    expect(q('[data-island-bubble]')!.getAttribute('aria-label')).toBe(
        'Music playing'
    )
})

it('two instances keep separate state and Escape stays with the focused one', async () => {
    const mc = createManualClock({ reducedMotion: true })
    await render(
        <>
            <div data-case="a">
                <IosDynamicIsland
                    clock={mc.clock}
                    defaultActivity="music-expanded"
                />
            </div>
            <div data-case="b">
                <IosDynamicIsland
                    clock={mc.clock}
                    defaultActivity="music-expanded"
                />
            </div>
        </>
    )
    const a = q('[data-case="a"]')!
    const b = q('[data-case="b"]')!
    await press(control('timer', a))
    await settle(mc)
    expect(shape(a)).toBe('timer')
    expect(shape(b)).toBe('music-expanded')
    await press(control('call', b))
    await settle(mc)
    expect(shape(a)).toBe('timer')
    expect(shape(b)).toBe('call')
})

it('Escape stays with the instance that owns the focus', async () => {
    const mc = createManualClock({ reducedMotion: true })
    await render(
        <>
            <div data-case="a">
                <IosDynamicIsland
                    clock={mc.clock}
                    defaultActivity="music-expanded"
                />
            </div>
            <div data-case="b">
                <IosDynamicIsland
                    clock={mc.clock}
                    defaultActivity="music-expanded"
                />
            </div>
        </>
    )
    const first = q('[data-case="a"]')!
    const second = q('[data-case="b"]')!
    await pressEscape(q('[data-island-play]', second)!)
    await settle(mc)
    expect(shape(first)).toBe('music-expanded')
    expect(shape(second)).toBe('music')
})

it('unmount leaves no intervals, press timers or document listeners', async () => {
    vi.useFakeTimers()
    const mc = createManualClock()
    const add = vi.spyOn(document, 'addEventListener')
    const remove = vi.spyOn(document, 'removeEventListener')
    await render(
        <IosDynamicIsland clock={mc.clock} defaultActivity="music-expanded" />
    )
    await press(control('split'))
    await act(async () => mc.frames(5, 16))
    expect(vi.getTimerCount()).toBeGreaterThan(0)
    const keydowns = (spy: typeof add) =>
        spy.mock.calls.filter(([type]) => type === 'keydown').length
    await render(null)
    expect(vi.getTimerCount()).toBe(0)
    expect(keydowns(remove)).toBe(keydowns(add))
    expect(mc.clock.size).toBe(0)
})

it('reduced motion renders only the final state with no residual blur or opacity', async () => {
    const mc = createManualClock({ reducedMotion: true })
    await render(<IosDynamicIsland clock={mc.clock} />)
    await press(control('timer'))
    await act(async () => mc.frames(3, 16))
    expect(scenes()).toEqual(['timer'])
    await press(control('music'))
    await act(async () => mc.frames(3, 16))
    expect(scenes()).toEqual(['music'])
    for (const layer of host.querySelectorAll<HTMLElement>(
        '[data-scene] .ani-island-inner'
    )) {
        const style = layer.getAttribute('style') ?? ''
        expect(style).not.toMatch(/blur\(([1-9])/)
        expect(style).not.toMatch(/opacity:\s*0(?!\.)/)
    }
    expect(mc.clock.size).toBe(0)
})

it('animated path retargets mid-morph without leaving a stuck scene', async () => {
    const mc = createManualClock()
    await render(<IosDynamicIsland clock={mc.clock} />)
    await press(control('music'))
    await act(async () => mc.frames(2, 16))
    await press(q('[data-island-expand]')!)
    await act(async () => mc.frames(3, 16))
    // interrupt the morph within ~50 ms
    await press(control('timer'))
    await act(async () => mc.frames(2, 16))
    await press(control('music'))
    await act(async () => mc.frames(120, 16))
    expect(shape()).toBe('music')
    expect(scenes()).toEqual(['music'])
    expect(q('[data-island-pill]')!.hasAttribute('inert')).toBe(false)
    for (const piece of host.querySelectorAll(
        '[data-scene] .ani-island-piece'
    )) {
        expect(piece.hasAttribute('inert')).toBe(false)
        expect(piece.hasAttribute('data-exiting')).toBe(false)
    }
    await render(null)
    expect(mc.clock.size).toBe(0)
})
