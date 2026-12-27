// @vitest-environment jsdom

// The React examples of the docs, mounted as published (P8 phase E, E-01): each page's component is
// the exact body of its fence, rendered in jsdom under the default clock with a fake frame loop,
// driven through its props and events, and its rendered output is asserted.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as core from '@freestylejs/ani-core'
import * as next from '@freestylejs/ani-core/next'
import * as testing from '@freestylejs/ani-core/testing'
import { Finger, stubPointerCapture } from '@freestylejs/ani-gesture/testing'
import * as React from 'react'
import { act } from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    type FrameLoop,
    installFrameLoop,
    loadSmokeFence,
    loadUsageFence,
    runFence,
} from '../../../core/src/__tests__/docs/fence_runner'
import * as reactGesture from '../gesture/index'
import * as ani from '../next/index'

;(
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..')

const README = 'packages/react/README.md'

let loop: FrameLoop

beforeEach(() => {
    testing.resetDefaultClock()
    loop = installFrameLoop(window)
})

afterEach(() => {
    loop.restore()
    testing.resetDefaultClock()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

/** The component `name` of the smoke example of a page, or of the `other` example that has it. */
async function mount(page: string, name: string, other = false) {
    const path =
        page === README ? page : `packages/web/content/docs/react/${page}`
    const fence = other
        ? loadUsageFence(ROOT, path, `function ${name}(`)
        : loadSmokeFence(ROOT, path)
    const { component } = runFence(
        fence,
        {
            '@freestylejs/ani-core/next': next,
            '@freestylejs/ani-react/next': ani,
            '@freestylejs/ani-react/gesture': reactGesture,
            react: React,
            'react/jsx-runtime': jsxRuntime,
        },
        `exports.component = ${name}`
    ) as { component: React.ComponentType<Record<string, unknown>> }
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
        root.render(React.createElement(component))
    })
    return {
        container,
        async frames(seconds: number) {
            for (let i = 0; i < Math.round(seconds / 0.016); i++)
                await act(async () => loop.frame(16))
        },
        async unmount() {
            await act(async () => root.unmount())
        },
    }
}

const px = (value: string, name: string): number =>
    Number.parseFloat(
        new RegExp(`${name}\\((-?[\\d.]+)`).exec(value)?.[1] ?? 'NaN'
    )

const opacity = (element: HTMLElement): number =>
    Number.parseFloat(element.style.opacity)
const click = (element: Element | null) =>
    act(async () => (element as HTMLElement).click())

describe('the React pages: the published examples run', () => {
    it('use-ani.mdx: a click opens the card, another on the way turns it back, and unmount leaves nothing', async () => {
        const m = await mount('use-ani.mdx', 'Card')
        const card = m.container.querySelector('button') as HTMLElement
        expect(card.style.opacity).toBe('0.4')
        expect(card.style.transform).toBe('translateY(24px)')
        expect(core.defaultClock.size, 'it rests').toBe(0)
        await click(card)
        await m.frames(0.1)
        expect(opacity(card)).toBeGreaterThan(0.45)
        expect(opacity(card)).toBeLessThan(0.95)
        await m.frames(1.5)
        expect(card.style.opacity).toBe('1')
        expect(px(card.style.transform, 'translateY')).toBe(0)
        expect(core.defaultClock.size, 'it rests').toBe(0)

        await click(card)
        await m.frames(0.1)
        const on = px(card.style.transform, 'translateY')
        expect(on).toBeGreaterThan(1)
        expect(on).toBeLessThan(23)
        await click(card)
        await m.frames(0.016)
        // it turns back from where it is, with the speed it has
        expect(
            Math.abs(px(card.style.transform, 'translateY') - on)
        ).toBeLessThan(5)
        await m.unmount()
        expect(core.defaultClock.size).toBe(0)
    })

    it('use-ani.mdx: the counter renders what it shows and the button plays it', async () => {
        const m = await mount('use-ani.mdx', 'Counter', true)
        const button = m.container.querySelector('button') as HTMLElement
        expect(button.textContent).toBe('0')
        await click(button)
        await m.frames(2.5)
        expect(Number(button.textContent)).toBeGreaterThan(40)
        expect(Number(button.textContent)).toBeLessThan(60)
        await m.frames(3)
        expect(button.textContent).toBe('100')
        await m.unmount()
        expect(core.defaultClock.size).toBe(0)
    })

    it('use-ani.mdx: the dot springs to the pointer', async () => {
        const m = await mount('use-ani.mdx', 'Chaser', true)
        const dot = m.container.querySelector('i') as HTMLElement
        const move = (clientX: number, clientY: number) =>
            act(async () => {
                dot.parentElement?.dispatchEvent(
                    new MouseEvent('pointermove', {
                        clientX,
                        clientY,
                        bubbles: true,
                    })
                )
            })
        await move(100, 50)
        await m.frames(1.5)
        expect(px(dot.style.transform, 'translateX')).toBeCloseTo(100, 0)
        expect(px(dot.style.transform, 'translateY')).toBeCloseTo(50, 0)
        await m.unmount()
        expect(core.defaultClock.size).toBe(0)
    })

    it('use-ani.mdx: one value lifts the card and shows its shadow', async () => {
        const m = await mount('use-ani.mdx', 'Lifted', true)
        const card = m.container.querySelector('div') as HTMLElement
        const shadow = m.container.querySelector('i') as HTMLElement
        expect(shadow.style.opacity).toBe('0')
        await act(async () => {
            card.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }))
        })
        await m.frames(1.5)
        expect(px(card.style.transform, 'translateY')).toBeCloseTo(-8, 1)
        expect(opacity(shadow)).toBeCloseTo(1, 2)
        await m.unmount()
        expect(core.defaultClock.size).toBe(0)
    })

    it('use-ani-list.mdx: the rows come in staggered, and a late one goes where they went', async () => {
        const m = await mount('use-ani-list.mdx', 'List')
        const rows = () =>
            [...m.container.querySelectorAll('li')] as HTMLElement[]
        expect(rows().map((li) => li.style.opacity)).toEqual(['0', '0', '0'])
        await m.frames(0.15)
        const [a, b, c] = rows().map(opacity) as [number, number, number]
        expect(a).toBeGreaterThan(b)
        expect(b).toBeGreaterThan(c)
        await m.frames(1.5)
        expect(rows().map(opacity)).toEqual([1, 1, 1])

        await click(m.container.querySelector('button'))
        expect(rows().map(opacity)).toEqual([1, 1, 1, 0])
        await m.frames(0.15)
        expect(opacity(rows()[3] as HTMLElement)).toBeGreaterThan(0)
        expect(opacity(rows()[3] as HTMLElement)).toBeLessThan(1)
        await m.unmount()
        expect(core.defaultClock.size, 'unmounted on the way').toBe(0)
    })

    it('use-ani-list.mdx: the tab that is picked is the one that shows', async () => {
        const m = await mount('use-ani-list.mdx', 'Tabs', true)
        const tabs = [...m.container.querySelectorAll('button')]
        await m.frames(1.5)
        expect(tabs.map(opacity)).toEqual([1, 0.5, 0.5])
        await click(tabs[2] as HTMLElement)
        await m.frames(1.5)
        expect(tabs.map(opacity)).toEqual([0.5, 0.5, 1])
        await m.unmount()
        expect(core.defaultClock.size).toBe(0)
    })

    it('README.md: the card follows the finger, and goes home with its speed', async () => {
        const restore = stubPointerCapture()
        try {
            const m = await mount(README, 'Draggable', true)
            const surface = m.container.firstElementChild as HTMLElement
            const card = surface.firstElementChild as HTMLElement
            const finger = new Finger({
                kind: 'touch',
                clock: { now: () => loop.now },
            })
            const x = () => px(card.style.transform, 'translateX')
            const drag = async () => {
                finger.down(surface, 0, 0)
                await m.frames(0.016)
                for (let at = 20; at <= 60; at += 20) {
                    finger.move(surface, at, 0)
                    await m.frames(0.016)
                }
                expect(x(), 'under the finger').toBe(60)
            }
            await drag()
            finger.up(surface, 60, 0)
            await m.frames(0.032)
            expect(x(), 'on with the speed of the finger').toBeGreaterThan(65)
            await m.frames(1.5)
            expect(x()).toBeCloseTo(0, 1)

            await drag()
            finger.cancel(surface)
            await m.frames(0.032)
            expect(x(), 'a cancelled touch only goes home').toBeLessThan(60)
            await drag()
            await m.unmount()
            expect(core.defaultClock.size, 'unmounted in a drag').toBe(0)
        } finally {
            restore()
        }
    })
})
