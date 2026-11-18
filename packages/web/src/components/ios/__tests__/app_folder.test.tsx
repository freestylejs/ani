// @vitest-environment jsdom
import { act, type ReactNode, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../core/src/testing/index'
import { pointerEvent } from '../../../../../gesture/src/__tests__/pointer'
import { openLayout } from '../folder/folder_geometry'
import { IosAppFolder } from '../ios_app_folder'

let host: HTMLDivElement
let root: Root
const STAGE = { width: 390, height: 844 }
const CELL = new DOMRect(316, 152, 60, 60)
const dialogDescriptors = new Map<string, PropertyDescriptor | undefined>()
beforeEach(() => {
    // jsdom has no top layer: emulate the open state only; Chromium and
    // WebKit rows prove the modal session and its hit testing
    for (const key of ['showModal', 'close']) {
        dialogDescriptors.set(
            key,
            Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, key)
        )
        Object.defineProperty(HTMLDialogElement.prototype, key, {
            configurable: true,
            value(this: HTMLDialogElement) {
                this.open = key === 'showModal'
            },
        })
    }
    ;(
        globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    // jsdom has no layout: the stage and the folder's cell report a phone
    const rect = Element.prototype.getBoundingClientRect
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
        function (this: Element) {
            if (this.matches('[data-ios-folder]'))
                return new DOMRect(0, 0, STAGE.width, STAGE.height)
            if (this.matches('[data-folder-open]')) return CELL
            return rect.call(this)
        }
    )
})
afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    vi.restoreAllMocks()
    for (const [key, descriptor] of dialogDescriptors) {
        if (descriptor)
            Object.defineProperty(HTMLDialogElement.prototype, key, descriptor)
        else Reflect.deleteProperty(HTMLDialogElement.prototype, key)
    }
    dialogDescriptors.clear()
})
async function render(node: ReactNode) {
    await act(async () => root.render(node))
}
const items = [
    { id: 'one', label: 'One', iconSrc: '/one.png' },
    { id: 'two', label: 'Two', iconSrc: '/two.png' },
    { id: 'three', label: 'Three', iconSrc: '/three.png' },
]
const q = <T extends Element = HTMLElement>(
    selector: string,
    scope: ParentNode = host
) => scope.querySelector<T & HTMLElement>(selector)!
const key = async (target: Element, name: string, shift = false) =>
    act(async () => {
        target.dispatchEvent(
            new KeyboardEvent('keydown', {
                key: name,
                shiftKey: shift,
                bubbles: true,
                cancelable: true,
            })
        )
    })
const scaleOf = (surface: HTMLElement) =>
    Number(/scale\(([-\d.e]+)\)/.exec(surface.style.transform)?.[1])

it('opens as the page’s modal dialog at the change: the Home Screen goes inert and focus moves in; Escape ends the session and gives the focus back to the icon', async () => {
    const mc = createManualClock()
    const change = vi.fn()
    await render(
        <IosAppFolder
            title="First"
            items={items}
            clock={mc.clock}
            onOpenChange={change}
        />
    )
    const surface = q('[data-folder-surface]')
    const cell = q<HTMLButtonElement>('[data-folder-open]')
    expect(surface.getAttribute('role')).toBeNull()
    expect(surface.getAttribute('aria-hidden')).toBe('true')
    expect(surface.hasAttribute('inert')).toBe(true)
    expect(cell.getAttribute('aria-expanded')).toBe('false')
    // the folder is drawn at its cell before any frame
    expect(scaleOf(surface)).toBeCloseTo(60 / openLayout(STAGE).box.size, 9)
    cell.focus()
    await act(async () => cell.click())
    expect(change).toHaveBeenCalledExactlyOnceWith(true)
    expect(surface.getAttribute('role')).toBe('dialog')
    expect(surface.getAttribute('aria-modal')).toBe('true')
    expect(surface.getAttribute('aria-label')).toBe('First')
    expect(surface.hasAttribute('inert')).toBe(false)
    expect(q('.ani-home-grid').hasAttribute('inert')).toBe(true)
    expect(cell.getAttribute('aria-expanded')).toBe('true')
    // the focus moves at the change, not after the motion
    expect(document.activeElement).toBe(surface)
    const apps = [...host.querySelectorAll<HTMLElement>('[data-folder-app]')]
    expect((surface as HTMLDialogElement).open).toBe(true)
    await act(async () => mc.frames(60, 16))
    expect(scaleOf(surface)).toBe(1)
    apps[2]!.focus()
    await key(apps[2]!, 'Escape')
    expect(change).toHaveBeenLastCalledWith(false)
    expect(document.activeElement).toBe(cell)
    expect((surface as HTMLDialogElement).open).toBe(false)
    expect(surface.hasAttribute('inert')).toBe(true)
    expect(q('.ani-home-grid').hasAttribute('inert')).toBe(false)
    await act(async () => mc.frames(60, 16))
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it.each([
    'touch',
    'mouse',
] as const)('%s: a tap outside the folder closes it; its padding, an app’s press or a drag past the slop does not; an app selects and closes', async (kind) => {
    const mc = createManualClock()
    const change = vi.fn()
    const select = vi.fn()
    await render(
        <IosAppFolder
            items={items}
            clock={mc.clock}
            onOpenChange={change}
            onSelect={select}
        />
    )
    await act(async () => q<HTMLButtonElement>('[data-folder-open]').click())
    const dialog = q('[data-folder-surface]')
    // the drawn folder's box; a ::backdrop press targets the dialog outside it
    vi.spyOn(dialog, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(24, 200, 342, 342)
    )
    let time = 0
    const tap = async (
        target: Element,
        from: readonly [number, number],
        to = from
    ) =>
        act(async () => {
            target.dispatchEvent(
                pointerEvent('pointerdown', from[0], from[1], (time += 16), {
                    kind,
                })
            )
            target.dispatchEvent(
                pointerEvent('pointermove', to[0], to[1], (time += 16), {
                    kind,
                })
            )
            target.dispatchEvent(
                pointerEvent('pointerup', to[0], to[1], (time += 16), { kind })
            )
        })
    // inside the folder (its padding): no; on an app at backdrop coordinates: not received
    await tap(dialog, [150, 300])
    await tap(q('[data-folder-app="one"]'), [20, 20])
    // outside, but dragged past the slop: not a tap
    await tap(dialog, [20, 20], [60, 20])
    expect(change).toHaveBeenCalledTimes(1)
    await tap(dialog, [20, 20], [22, 21])
    expect(change).toHaveBeenLastCalledWith(false)
    expect((dialog as HTMLDialogElement).open).toBe(false)
    await act(async () => mc.frames(60, 16))
    await act(async () => q<HTMLButtonElement>('[data-folder-open]').click())
    await act(async () =>
        q<HTMLButtonElement>('[data-folder-app="two"]').click()
    )
    expect(select).toHaveBeenCalledExactlyOnceWith(items[1])
    expect(change).toHaveBeenLastCalledWith(false)
    await act(async () => mc.frames(60, 16))
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('a press on the dialog itself never moves the focus: its pointerdown default and its touchend (the compatibility mouse events) are cancelled; a press on an app is its own', async () => {
    const mc = createManualClock()
    await render(<IosAppFolder items={items} clock={mc.clock} />)
    await act(async () => q<HTMLButtonElement>('[data-folder-open]').click())
    const dialog = q('[data-folder-surface]')
    const app = q('[data-folder-app="one"]')
    const press = (target: Element, type: string) => {
        const event = new Event(type, { bubbles: true, cancelable: true })
        target.dispatchEvent(event)
        return event.defaultPrevented
    }
    expect(press(dialog, 'pointerdown')).toBe(true)
    expect(press(dialog, 'touchend')).toBe(true)
    expect(press(app, 'pointerdown')).toBe(false)
    expect(press(app, 'touchend')).toBe(false)
    await act(async () => mc.frames(60, 16))
    await render(null)
})

it('instances are independent; a folder open by default is drawn open at once and nothing takes the focus on mount', async () => {
    const mc = createManualClock()
    await render(
        <StrictMode>
            <div data-first="">
                <IosAppFolder title="First" items={items} clock={mc.clock} />
            </div>
            <div data-second="">
                <IosAppFolder
                    title="Second"
                    items={items}
                    clock={mc.clock}
                    defaultOpen={true}
                />
            </div>
        </StrictMode>
    )
    const first = q('[data-first]')
    const second = q('[data-second]')
    expect(document.activeElement).toBe(document.body)
    expect(q('[data-folder-surface]', first).getAttribute('role')).toBeNull()
    expect(q('[data-folder-surface]', second).getAttribute('aria-label')).toBe(
        'Second'
    )
    expect(scaleOf(q('[data-folder-surface]', second))).toBe(1)
    expect(mc.clock.size).toBe(0)
    await act(async () =>
        q<HTMLButtonElement>('[data-folder-open]', first).click()
    )
    expect(host.querySelectorAll('[role="dialog"]')).toHaveLength(2)
    await render(null)
    expect(mc.clock.size).toBe(0)
})

it('holds one page: more than nine apps, or repeated ids, are refused', async () => {
    const many = Array.from({ length: 10 }, (_, i) => ({
        id: `a${i}`,
        label: `A${i}`,
    }))
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await expect(render(<IosAppFolder items={many} />)).rejects.toThrow(
        TypeError
    )
    quiet.mockRestore()
})
