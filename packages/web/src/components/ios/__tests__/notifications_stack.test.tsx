// @vitest-environment jsdom
import {
    pointerEvent,
    stubPointerCapture,
} from '@freestylejs/ani-gesture/testing'
import { act, type ReactNode, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../core/src/testing/index'
import { IosNotificationsStack } from '../ios_notifications_stack'
import { StackEngine } from '../notifications/stack_engine'
import { CLEAR_AT, FLICK_SPEED, STACK } from '../notifications/stack_geometry'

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
    await act(async () => root.render(<StrictMode>{node}</StrictMode>))
}
function q(selector: string): HTMLElement {
    const element = host.querySelector<HTMLElement>(selector)
    if (!element) throw new Error(`missing ${selector}`)
    return element
}
async function click(selector: string) {
    await act(async () => q(selector).click())
}
async function key(element: Element, name: string) {
    await act(async () =>
        element.dispatchEvent(
            new KeyboardEvent('keydown', {
                key: name,
                bubbles: true,
                cancelable: true,
            })
        )
    )
}
async function pointer(
    element: Element,
    type: string,
    x: number,
    y: number,
    time: number
) {
    await act(async () =>
        element.dispatchEvent(
            pointerEvent(type, x, y, time, { kind: 'touch', id: 1 })
        )
    )
}
async function frames(mc: ReturnType<typeof createManualClock>, n: number) {
    await act(async () => mc.frames(n, 1000 / 120))
}
const ids = () =>
    [...host.querySelectorAll<HTMLElement>('[data-notification]')].map(
        (card) => card.dataset.notification
    )
const card = (id: string) => q(`[data-notification="${id}"]`)
const glass = (id: string) =>
    Number(
        card(id).querySelector<HTMLElement>('.ani-ios-notif-glass')!.style
            .opacity
    )
const translateX = (id: string) =>
    Number(/translate3d\((-?[\d.]+)px/.exec(card(id).style.transform)![1])
const expanded = () =>
    q('[data-stack-root]').getAttribute('data-expanded') === 'true'

it('rejects duplicate ids', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {
        // React reports the thrown render; the assertion below is the check.
    })
    await expect(
        render(
            <IosNotificationsStack
                items={[
                    { id: 'x', title: 'One' },
                    { id: 'x', title: 'Two' },
                ]}
            />
        )
    ).rejects.toThrow('Notification ids must be unique.')
    error.mockRestore()
})

it('collapsed: real content, only the front card reachable, the header hidden and inert', async () => {
    const mc = createManualClock()
    await render(<IosNotificationsStack clock={mc.clock} />)
    expect(ids()).toEqual([
        'messages',
        'calendar',
        'mail',
        'fitness',
        'weather',
    ])
    const text = host.textContent ?? ''
    for (const title of ['Maya Chen', 'Design review', 'Rain starting'])
        expect(text).toContain(title)
    expect(ids().map((id) => card(id!).hasAttribute('inert'))).toEqual([
        false,
        true,
        true,
        true,
        true,
    ])
    // The material shows on the front card and two rear cards only.
    expect(ids().map((id) => glass(id!))).toEqual([1, 1, 1, 0, 0])
    expect(q('[data-stack-header]').hasAttribute('inert')).toBe(true)
    expect(q('[data-stack-expand]').getAttribute('aria-label')).toBe(
        'Expand notifications'
    )
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('expands from the front card and collapses by Show less and by Escape', async () => {
    const mc = createManualClock()
    const change = vi.fn()
    await render(
        <IosNotificationsStack clock={mc.clock} onExpandedChange={change} />
    )
    await click('[data-stack-expand]')
    expect(change).toHaveBeenLastCalledWith(true)
    expect(expanded()).toBe(true)
    await frames(mc, 150)
    expect(ids().every((id) => !card(id!).hasAttribute('inert'))).toBe(true)
    expect(q('[data-stack-header]').hasAttribute('inert')).toBe(false)
    await click('[data-stack-collapse]')
    expect(change).toHaveBeenLastCalledWith(false)
    // Interrupted mid-flight and expanded again.
    await frames(mc, 4)
    await click('[data-stack-expand]')
    await frames(mc, 150)
    expect(expanded()).toBe(true)
    await key(q('[data-ios-lock]'), 'Escape')
    await frames(mc, 150)
    expect(change).toHaveBeenLastCalledWith(false)
    expect(expanded()).toBe(false)
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('a swipe follows the finger and rests open on the actions; Options selects, Clear clears', async () => {
    const mc = createManualClock()
    const select = vi.fn()
    const clear = vi.fn()
    await render(
        <IosNotificationsStack
            clock={mc.clock}
            defaultExpanded={true}
            onSelect={select}
            onClear={clear}
        />
    )
    await frames(mc, 150)
    const target = card('mail')
    await pointer(target, 'pointerdown', 300, 200, 1000)
    await pointer(target, 'pointermove', 280, 201, 1016)
    await pointer(target, 'pointermove', 220, 202, 1100)
    // 1:1 from where the Pan began (the slop is absorbed).
    expect(translateX('mail')).toBeLessThan(-50)
    expect(translateX('mail')).toBeGreaterThan(-80)
    await pointer(target, 'pointermove', 200, 202, 1300)
    await pointer(target, 'pointerup', 200, 202, 1400)
    await frames(mc, 150)
    expect(translateX('mail')).toBeCloseTo(-STACK.actions, 0)
    const actions = q('[data-notification-actions="mail"]')
    expect(actions.getAttribute('data-open')).toBe('true')
    await click('[data-notification-options="mail"]')
    expect(select).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ id: 'mail' })
    )
    await click('[data-notification-clear="mail"]')
    expect(ids()).toContain('mail')
    await frames(mc, 150)
    expect(ids()).not.toContain('mail')
    expect(clear).toHaveBeenCalledExactlyOnceWith(['mail'])
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('keyboard: ArrowLeft opens the actions, Escape closes them, Delete clears', async () => {
    const mc = createManualClock()
    await render(
        <IosNotificationsStack clock={mc.clock} defaultExpanded={true} />
    )
    await frames(mc, 150)
    const button = q('[data-notification="calendar"] .ani-ios-notif-hit')
    await key(button, 'ArrowLeft')
    expect(
        q('[data-notification-actions="calendar"]').getAttribute('data-open')
    ).toBe('true')
    await key(button, 'Escape')
    expect(
        q('[data-notification-actions="calendar"]').getAttribute('data-open')
    ).toBe('false')
    // Escape with nothing open collapses the list.
    await key(button, 'Escape')
    expect(expanded()).toBe(false)
    await click('[data-stack-expand]')
    await frames(mc, 150)
    await key(q('[data-notification="calendar"] .ani-ios-notif-hit'), 'Delete')
    await frames(mc, 150)
    expect(ids()).toEqual(['messages', 'mail', 'fitness', 'weather'])
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('closing the actions hands a focus in them to their card: Escape from Options or Clear, or a touch on another card (mutation: actions-focus-stranded)', async () => {
    const mc = createManualClock()
    await render(
        <IosNotificationsStack clock={mc.clock} defaultExpanded={true} />
    )
    await frames(mc, 150)
    const hit = (id: string) =>
        q(`[data-notification="${id}"] .ani-ios-notif-hit`)
    for (const control of ['options', 'clear'] as const) {
        await key(hit('calendar'), 'ArrowLeft')
        await frames(mc, 60)
        const button = q(`[data-notification-${control}="calendar"]`)
        button.focus()
        await key(button, 'Escape')
        expect(
            q('[data-notification-actions="calendar"]').getAttribute(
                'data-open'
            )
        ).toBe('false')
        expect(document.activeElement).toBe(hit('calendar'))
        await frames(mc, 60)
        expect(document.activeElement).toBe(hit('calendar'))
    }
    // a touch on another card closes the open one
    await key(hit('calendar'), 'ArrowLeft')
    await frames(mc, 60)
    q('[data-notification-options="calendar"]').focus()
    const other = card('mail')
    await pointer(other, 'pointerdown', 300, 200, 1000)
    await pointer(other, 'pointermove', 280, 201, 1016)
    await pointer(other, 'pointermove', 270, 201, 1032)
    await pointer(other, 'pointerup', 270, 201, 1100)
    await frames(mc, 60)
    expect(
        q('[data-notification-actions="calendar"]').getAttribute('data-open')
    ).toBe('false')
    expect(document.activeElement).toBe(hit('calendar'))
    await frames(mc, 150)
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('a new notification drops in at the front and is drawn (StrictMode remounts keep it)', async () => {
    const mc = createManualClock()
    await render(
        <IosNotificationsStack clock={mc.clock} defaultExpanded={true} />
    )
    await frames(mc, 150)
    await click('[data-stack-new]')
    expect(ids()[0]).toBe('arrival-0')
    await frames(mc, 200)
    expect(glass('arrival-0')).toBe(1)
    expect(
        Number(
            /translate3d\([^,]+,(-?[\d.]+)px/.exec(
                card('arrival-0').style.transform
            )![1]
        )
    ).toBeCloseTo(STACK.header, 0)
    // The header stays above the cards and clickable.
    await click('[data-stack-collapse]')
    expect(expanded()).toBe(false)
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('Clear All sweeps everything away; Restore brings the notifications back', async () => {
    const mc = createManualClock()
    const clear = vi.fn()
    await render(
        <IosNotificationsStack
            clock={mc.clock}
            defaultExpanded={true}
            onClear={clear}
        />
    )
    await frames(mc, 150)
    await click('[data-stack-clear]')
    await frames(mc, 3)
    expect(ids()).toHaveLength(5)
    await frames(mc, 300)
    expect(ids()).toHaveLength(0)
    expect(clear.mock.calls.flat(2).sort()).toEqual([
        'calendar',
        'fitness',
        'mail',
        'messages',
        'weather',
    ])
    expect(q('[data-stack-restore]').hidden).toBe(false)
    await click('[data-stack-restore]')
    await frames(mc, 150)
    expect(ids()).toHaveLength(5)
    expect(q('[data-stack-restore]').hidden).toBe(true)
    await render(null)
    expect(mc.clock.size).toBe(0)
})

describe('focus follows what is still reachable (J-005)', () => {
    const hit = (id: string) =>
        q(`[data-notification="${id}"] .ani-ios-notif-hit`)
    const focused = () => document.activeElement
    async function open(mc: ReturnType<typeof createManualClock>) {
        await render(
            <IosNotificationsStack clock={mc.clock} defaultExpanded={true} />
        )
        await frames(mc, 150)
    }

    it('Delete on a card hands focus to the next card, at once', async () => {
        const mc = createManualClock()
        await open(mc)
        hit('calendar').focus()
        await key(hit('calendar'), 'Delete')
        expect(card('calendar').hasAttribute('inert')).toBe(true)
        expect(focused()).toBe(hit('mail'))
        await frames(mc, 150)
        expect(ids()).not.toContain('calendar')
        expect(focused()).toBe(hit('mail'))
    })

    it('the last card of the list hands it to the one before', async () => {
        const mc = createManualClock()
        await open(mc)
        hit('weather').focus()
        await key(hit('weather'), 'Delete')
        expect(focused()).toBe(hit('fitness'))
    })

    it('Clear in the actions hands it to the next card; the actions go inert with their card', async () => {
        const mc = createManualClock()
        await open(mc)
        await key(hit('mail'), 'ArrowLeft')
        const clear = q('[data-notification-clear="mail"]')
        clear.focus()
        await act(async () => clear.click())
        expect(
            q('[data-notification-actions="mail"]').hasAttribute('inert')
        ).toBe(true)
        expect(focused()).toBe(hit('fitness'))
    })

    it('Clear All: the list holds it while they fly; Restore takes it, and hands it to the front card once they are back', async () => {
        const mc = createManualClock()
        await open(mc)
        const all = q('[data-stack-clear]')
        all.focus()
        await act(async () => all.click())
        expect(q('[data-stack-header]').hasAttribute('inert')).toBe(true)
        expect(focused()).toBe(q('[data-stack-root] [role="list"]'))
        await frames(mc, 300)
        expect(ids()).toHaveLength(0)
        expect(focused()).toBe(q('[data-stack-restore]'))
        await act(async () => q('[data-stack-restore]').click())
        expect(focused()).toBe(hit('messages'))
    })

    it('a focus the engine drops as it hides the element (Chromium focus fixup) is rescued from where it was (mutation: no-fallen-rescue)', async () => {
        const mc = createManualClock()
        await open(mc)
        const all = q('[data-stack-clear]')
        all.focus()
        await act(async () => all.click())
        await frames(mc, 300)
        const restore = q('[data-stack-restore]')
        expect(focused()).toBe(restore)
        // as Chromium does at its next style update: the focused element,
        // hidden, loses the focus to the page before the bed hears of it
        restore.hidden = true
        restore.blur()
        expect(focused()).toBe(document.body)
        await act(async () => restore.click())
        expect(focused()).toBe(hit('messages'))
    })

    it('a focus moved away on purpose is never taken back (mutation: stale-rescue)', async () => {
        const mc = createManualClock()
        await open(mc)
        hit('weather').focus()
        hit('weather').blur()
        expect(focused()).toBe(document.body)
        await act(async () => q('[data-stack-collapse]').click())
        await frames(mc, 60)
        expect(card('weather').hasAttribute('inert')).toBe(true)
        expect(focused()).toBe(document.body)
    })

    it('removing the only notification hands focus to Restore', async () => {
        const mc = createManualClock()
        const only = [
            { id: 'one', app: 'Messages', title: 'Mina', body: 'On my way' },
        ]
        await render(<IosNotificationsStack clock={mc.clock} items={only} />)
        await frames(mc, 30)
        hit('one').focus()
        await key(hit('one'), 'Delete')
        expect(focused()).toBe(q('[data-stack-root] [role="list"]'))
        await frames(mc, 150)
        expect(focused()).toBe(q('[data-stack-restore]'))
    })

    it.each([
        ['a rear card', false],
        ['a rear card’s actions', true],
    ])('collapsing over %s hands focus to the front card', async (_, actions) => {
        const mc = createManualClock()
        await open(mc)
        if (actions) {
            await key(hit('mail'), 'ArrowLeft')
            const options = q('[data-notification-options="mail"]')
            options.focus()
            // The first Escape closes the actions, the second collapses.
            await key(options, 'Escape')
            await key(options, 'Escape')
        } else {
            hit('mail').focus()
            await key(hit('mail'), 'Escape')
        }
        expect(expanded()).toBe(false)
        expect(card('mail').hasAttribute('inert')).toBe(true)
        expect(focused()).toBe(hit('messages'))
    })

    it('Show less hands focus from the hidden header to the front card', async () => {
        const mc = createManualClock()
        await open(mc)
        const less = q('[data-stack-collapse]')
        less.focus()
        await act(async () => less.click())
        expect(focused()).toBe(hit('messages'))
    })

    it('a focus outside the stack is never taken', async () => {
        const mc = createManualClock()
        const outside = document.createElement('button')
        document.body.append(outside)
        await open(mc)
        outside.focus()
        // A flick clears calendar while the keyboard is elsewhere.
        const target = card('calendar')
        await pointer(target, 'pointerdown', 300, 200, 1000)
        await pointer(target, 'pointermove', 280, 200, 1016)
        await pointer(target, 'pointermove', 60, 200, 1050)
        await pointer(target, 'pointerup', 40, 200, 1066)
        expect(target.hasAttribute('inert')).toBe(true)
        await key(q('[data-stack-root]'), 'Escape')
        await frames(mc, 150)
        expect(ids()).not.toContain('calendar')
        expect(focused()).toBe(outside)
        outside.remove()
    })
})

describe('focus belongs to its own stack (A-RJ-002)', () => {
    it.each([
        'expands',
        'collapses',
    ] as const)('another stack that %s never takes a focus in this stack’s actions, immediately or after it settles', async (change) => {
        const mc = createManualClock()
        const scene = (expandedA: boolean) => (
            <>
                <div data-stack-a="">
                    <IosNotificationsStack
                        clock={mc.clock}
                        expanded={expandedA}
                    />
                </div>
                <div data-stack-b="">
                    <IosNotificationsStack
                        clock={mc.clock}
                        defaultExpanded={true}
                    />
                </div>
            </>
        )
        const startA = change === 'collapses'
        await render(scene(startA))
        await frames(mc, 120)
        const b = q('[data-stack-b]')
        const hit = b.querySelector<HTMLElement>(
            '[data-notification="calendar"] .ani-ios-notif-hit'
        )!
        await key(hit, 'ArrowLeft')
        await frames(mc, 120)
        // the same item ids in both stacks: only B's are open
        const options = b.querySelector<HTMLElement>(
            '[data-notification-options="calendar"]'
        )!
        options.focus()
        expect(document.activeElement).toBe(options)
        await render(scene(!startA))
        expect(document.activeElement).toBe(options)
        await frames(mc, 120)
        expect(document.activeElement).toBe(options)
        // B's own close still hands its focus to B's card
        await key(options, 'Escape')
        expect(document.activeElement).toBe(hit)
    })
})

describe('a swipe decides from the lift, not the last move (FJ-P7-001)', () => {
    // jsdom lays out nothing: the engine's 340 px card fallback, so a resting
    // release clears past .62 × 340 = 210.8 px. A touch begins past its 4 px
    // slop; the travel counts from there (the move to 294 begins at −6).
    const THRESHOLD = -CLEAR_AT * 340
    async function swipe(
        target: Element,
        lastMove: number,
        lift: number,
        liftTime = 1400
    ) {
        await pointer(target, 'pointerdown', 300, 200, 1000)
        await pointer(target, 'pointermove', 294, 200, 1016)
        await pointer(target, 'pointermove', 294 + lastMove, 200, 1100)
        await pointer(target, 'pointerup', 294 + lift, 200, liftTime)
    }
    function releases() {
        const { prototype } = StackEngine
        return vi.spyOn(prototype, 'release')
    }

    it.each([
        { lastMove: -44, lift: -264, cleared: true },
        { lastMove: -264, lift: -14, cleared: false },
        // two pixels either side of the threshold
        { lastMove: -210, lift: -212, cleared: true },
        { lastMove: -212, lift: -210, cleared: false },
    ])('expanded: last move $lastMove px, lift $lift px → cleared $cleared', async ({
        lastMove,
        lift,
        cleared,
    }) => {
        expect(lift < THRESHOLD).toBe(cleared)
        const mc = createManualClock()
        const clear = vi.fn()
        const release = releases()
        await render(
            <IosNotificationsStack
                clock={mc.clock}
                defaultExpanded={true}
                onClear={clear}
            />
        )
        await frames(mc, 150)
        const target = card('mail')
        await pointer(target, 'pointerdown', 300, 200, 1000)
        await pointer(target, 'pointermove', 294, 200, 1016)
        await pointer(target, 'pointermove', 294 + lastMove, 200, 1100)
        expect(translateX('mail')).toBeCloseTo(lastMove, 1)
        // 300 ms after the last move: the release speed is zero, so only the
        // lift's position can decide
        await pointer(target, 'pointerup', 294 + lift, 200, 1400)
        expect(release).toHaveBeenLastCalledWith('mail', 0)
        expect(translateX('mail'), 'the lift is drawn').toBeCloseTo(lift, 1)
        await frames(mc, 180)
        expect(ids().includes('mail'), 'the lift decides').toBe(!cleared)
        if (cleared) expect(clear).toHaveBeenCalledExactlyOnceWith(['mail'])
        else {
            expect(clear).not.toHaveBeenCalled()
            // kept: open on its actions past half of them, closed inside
            const rest = lift < -STACK.actions / 2 ? -STACK.actions : 0
            expect(translateX('mail')).toBeCloseTo(rest, 1)
        }
        await render(null)
        expect(mc.clock.size).toBe(0)
    })

    it.each([
        { lastMove: -44, lift: -264, cleared: true },
        { lastMove: -264, lift: -14, cleared: false },
    ])('collapsed: the front card carries the stack; last move $lastMove px, lift $lift px → cleared $cleared', async ({
        lastMove,
        lift,
        cleared,
    }) => {
        const mc = createManualClock()
        const clear = vi.fn()
        const release = releases()
        await render(<IosNotificationsStack clock={mc.clock} onClear={clear} />)
        await frames(mc, 150)
        const all = ids()
        await swipe(card('messages'), lastMove, lift)
        expect(release).toHaveBeenLastCalledWith('messages', 0)
        expect(translateX('messages')).toBeCloseTo(lift, 1)
        expect(translateX('weather')).toBeCloseTo(lift, 1)
        await frames(mc, 240)
        if (cleared) {
            expect(ids()).toEqual([])
            expect(clear).toHaveBeenCalledExactlyOnceWith(all)
        } else {
            expect(ids()).toEqual(all)
            expect(clear).not.toHaveBeenCalled()
            for (const id of all) expect(translateX(id!)).toBeCloseTo(0, 1)
        }
        await render(null)
        expect(mc.clock.size).toBe(0)
    })

    it('the release keeps the finger’s signed velocity: a quick lift past a short move clears, a quick lift back closes', async () => {
        const mc = createManualClock()
        const release = releases()
        await render(
            <IosNotificationsStack clock={mc.clock} defaultExpanded={true} />
        )
        await frames(mc, 150)
        // a flick: a short last move, the lift 40 px further 10 ms later
        await swipe(card('mail'), -20, -60, 1110)
        const [, flick] = release.mock.lastCall!
        expect(flick).toBeLessThan(-FLICK_SPEED)
        expect(translateX('mail')).toBeCloseTo(-60, 1)
        await frames(mc, 180)
        expect(ids()).not.toContain('mail')
        // open on its actions, then a quick lift back to the right
        await key(
            card('fitness').querySelector('.ani-ios-notif-hit')!,
            'ArrowLeft'
        )
        await frames(mc, 150)
        expect(translateX('fitness')).toBeCloseTo(-STACK.actions, 0)
        await swipe(card('fitness'), 10, 60, 1110)
        const [, back] = release.mock.lastCall!
        expect(back).toBeGreaterThan(1000)
        await frames(mc, 180)
        expect(ids()).toContain('fitness')
        expect(translateX('fitness')).toBeCloseTo(0, 1)
        expect(
            q('[data-notification-actions="fitness"]').getAttribute('data-open')
        ).toBe('false')
        await render(null)
        expect(mc.clock.size).toBe(0)
    })
})
