// @vitest-environment jsdom
import { act, type ReactNode, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { IosViewAppStore } from '../ios_view_app_store'
import { STORE_ITEMS } from '../store_shared'

let host: HTMLDivElement
let root: Root
beforeEach(() => {
    ;(
        globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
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

it('the feed stays mounted under the open article: same nodes, inert, the open card hidden, the scroll kept', async () => {
    await render(<IosViewAppStore />)
    const grid = q('.ani-ios-store-grid')
    const header = q('.ani-ios-store-header')
    const cards = [...host.querySelectorAll('[data-store-card]')]
    const scroller = q('[data-ios-store]')
    scroller.scrollTop = 120
    await act(async () => q('[data-store-card="b"]').click())
    expect(q('[data-store-detail="b"]')).toBeTruthy()
    // The very same feed, under the article.
    expect(q('.ani-ios-store-grid')).toBe(grid)
    expect(q('.ani-ios-store-header')).toBe(header)
    expect([...host.querySelectorAll('[data-store-card]')]).toEqual(cards)
    expect(grid.hasAttribute('inert')).toBe(true)
    expect(q('[data-store-card="b"]').style.visibility).toBe('hidden')
    // The article draws its close button, as the App Store does.
    expect(q('[data-store-close]').classList.contains('is-visible')).toBe(true)
    for (const id of ['a', 'c', 'd'])
        expect(q(`[data-store-card="${id}"]`).style.visibility).toBe('')
    await act(async () => q('[data-store-close]').click())
    expect(host.querySelector('[data-store-detail]')).toBeNull()
    expect(q('.ani-ios-store-grid')).toBe(grid)
    expect(grid.hasAttribute('inert')).toBe(false)
    expect(q('[data-store-card="b"]').style.visibility).toBe('')
    expect(scroller.scrollTop).toBe(120)
    await act(async () => undefined)
    expect(document.activeElement).toBe(q('[data-store-card="b"]'))
})

it('scopes its snapshot CSS: the card pair is clipped to its rounded frame, the leaving side fades over an opaque arriving side, and the scrim has its own name and timing under the card', async () => {
    await render(<IosViewAppStore items={STORE_ITEMS} />)
    const id = q('[data-ios-store]').dataset.viewInstance!
    const css = host.querySelector('style')!.textContent!
    expect(css).toContain(
        `[data-view-instance="${id}"] [data-store-scrim]{view-transition-name:${id}-scrim}`
    )
    expect(css).toMatch(
        new RegExp(
            `::view-transition-group\\(\\.${id}-snapshot\\)\\{z-index:2;[^}]*overflow:clip;border-radius:20px\\}`
        )
    )
    expect(css).toMatch(
        new RegExp(`::view-transition-group\\(${id}-scrim\\)\\{z-index:1;`)
    )
    expect(css).toMatch(
        new RegExp(
            `::view-transition-new\\(\\.${id}-snapshot\\)\\{animation:none;`
        )
    )
    expect(css).toMatch(
        new RegExp(
            `::view-transition-old\\(\\.${id}-snapshot\\)\\{z-index:1;[^}]*animation:ani-store-view-out \\d+ms ease-out both\\}`
        )
    )
})
