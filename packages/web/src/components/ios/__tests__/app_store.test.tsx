// @vitest-environment jsdom
import {
    pointerEvent,
    stubPointerCapture,
} from '@freestylejs/ani-gesture/testing'
import { act, type ReactNode, StrictMode, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../core/src/testing/index'
import { IosAppStore } from '../ios_app_store'
import { STORE_ITEMS } from '../store_shared'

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
    // jsdom has no <dialog> modality.
    HTMLDialogElement.prototype.showModal ??= function (
        this: HTMLDialogElement
    ) {
        this.setAttribute('open', '')
    }
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
        this.removeAttribute('open')
    }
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
async function frames(mc: ReturnType<typeof createManualClock>, n: number) {
    await act(async () => mc.frames(n, 1000 / 120))
}
const dialog = () => host.querySelector('dialog')

it('rejects a focus outside the photo', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {
        // React reports the thrown render; the assertion is the check.
    })
    await expect(
        render(
            <IosAppStore
                items={[{ ...STORE_ITEMS[0]!, imageFocus: { x: 1.2, y: 0 } }]}
            />
        )
    ).rejects.toThrow('Store image focus must be fractions in [0, 1].')
    error.mockRestore()
})

it('crops each photo at its focus; one surface opens, the card hides under it, and nothing crossfades', async () => {
    const mc = createManualClock()
    const change = vi.fn()
    await render(<IosAppStore clock={mc.clock} onSelectionChange={change} />)
    expect(q('[data-ios-store]').dataset.engine).toBe('frames')
    expect(q('[data-store-card="a"] img').style.objectPosition).toBe('50% 60%')
    await click('[data-store-card="a"]')
    expect(change).toHaveBeenLastCalledWith('a')
    expect(dialog()?.hasAttribute('open')).toBe(true)
    expect(q('.ani-ios-store-grid').hasAttribute('inert')).toBe(true)
    // The grid card is hidden, not faded; the article is the only thing that moves.
    expect(q('[data-store-card="a"]').style.visibility).toBe('hidden')
    expect(q('[data-store-card="a"]').style.opacity).toBe('')
    expect(host.querySelectorAll('[data-store-detail]')).toHaveLength(1)
    await frames(mc, 180)
    expect(q('[data-store-detail="a"]').style.clipPath).toBe('')
    expect(Number(q('[data-store-close]').style.opacity)).toBe(1)
    expect(q('[data-store-close]').classList.contains('is-visible')).toBe(true)
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('closes from the close button, Escape and the page around the article; focus returns to the card', async () => {
    const mc = createManualClock()
    const change = vi.fn()
    await render(<IosAppStore clock={mc.clock} onSelectionChange={change} />)
    for (const close of ['button', 'escape', 'page'] as const) {
        await click('[data-store-card="c"]')
        await frames(mc, 180)
        if (close === 'button') await click('[data-store-close]')
        else if (close === 'escape')
            await act(async () => {
                dialog()!.dispatchEvent(
                    new Event('cancel', { cancelable: true })
                )
            })
        else await click('.ani-ios-store-page')
        expect(change).toHaveBeenLastCalledWith(null)
        // Still drawn while it flies home.
        expect(dialog()).not.toBeNull()
        await frames(mc, 200)
        expect(dialog(), close).toBeNull()
        expect(q('[data-store-card="c"]').style.visibility).toBe('')
        expect(document.activeElement).toBe(q('[data-store-card="c"]'))
    }
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('a click inside the article does not close it', async () => {
    const mc = createManualClock()
    await render(<IosAppStore clock={mc.clock} />)
    await click('[data-store-card="a"]')
    await frames(mc, 180)
    await click('[data-store-detail="a"] .ani-ios-store-body')
    await frames(mc, 30)
    expect(dialog()).not.toBeNull()
})

it('a finger sinks the card and lifts it; a tap opens it', async () => {
    const mc = createManualClock()
    await render(<IosAppStore clock={mc.clock} />)
    const card = q('[data-store-card="d"]')
    await act(async () =>
        card.dispatchEvent(
            pointerEvent('pointerdown', 10, 10, 100, { kind: 'touch', id: 1 })
        )
    )
    // a touch waits 0.15 s, as a scroll view does, before the card sinks
    await frames(mc, 12)
    expect(card.style.transform).toBe('')
    await frames(mc, 60)
    expect(card.style.transform).toBe('scale(0.9600)')
    await act(async () =>
        card.dispatchEvent(
            pointerEvent('pointerup', 10, 10, 180, { kind: 'touch', id: 1 })
        )
    )
    await frames(mc, 60)
    expect(card.style.transform).toBe('')
})

it('controlled: the owner opens and closes it, and a reopen in flight turns it around', async () => {
    const mc = createManualClock()
    let set: (id: string | null) => void = () => undefined
    function Owner() {
        const [id, setId] = useState<string | null>(null)
        set = setId
        return (
            <IosAppStore
                clock={mc.clock}
                selectedId={id}
                onSelectionChange={setId}
            />
        )
    }
    await render(<Owner />)
    await act(async () => set('b'))
    await frames(mc, 180)
    expect(q('[data-store-detail="b"]')).toBeTruthy()
    await act(async () => set(null))
    await frames(mc, 6)
    await act(async () => set('b'))
    await frames(mc, 200)
    expect(dialog()).not.toBeNull()
    expect(q('[data-store-card="b"]').style.visibility).toBe('hidden')
    await act(async () => set(null))
    await frames(mc, 200)
    expect(dialog()).toBeNull()
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('reduced motion: the article crossfades in place', async () => {
    const mc = createManualClock({ reducedMotion: true })
    await render(<IosAppStore clock={mc.clock} />)
    await click('[data-store-card="a"]')
    const detail = () => q('[data-store-detail="a"]')
    // '' is the rest; the crossfade starts from a written 0
    const fade = detail().style.getPropertyValue('--ani-store-fade')
    expect(fade).not.toBe('')
    expect(Number(fade)).toBe(0)
    expect(q('[data-store-detail="a"]').style.opacity).toBe('')
    expect(q('[data-store-detail="a"]').style.clipPath).toBe('')
    await frames(mc, 40)
    expect(detail().style.getPropertyValue('--ani-store-fade')).toBe('')
    await click('[data-store-close]')
    await frames(mc, 40)
    expect(dialog()).toBeNull()
})
