// @vitest-environment jsdom

// The Vue examples of the docs, mounted as published (P8 phase E, E-01): each page's single-file
// component fence is compiled with Vue's own SFC compiler, mounted in jsdom under the default clock
// (a fake frame loop), driven through its template (click, hover, pointer), and its rendered output is
// asserted. A broken example (a wrong binding, a removed handler) fails here, not only in a type check.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as core from '@freestylejs/ani-core'
import * as testing from '@freestylejs/ani-core/testing'
import { Finger, stubPointerCapture } from '@freestylejs/ani-gesture/testing'
import * as layout from '@freestylejs/ani-layout/next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as vue from 'vue'
import {
    cardRecipeTests,
    recordLayoutGroups,
} from '../../../core/src/__tests__/docs/card_recipe'
import {
    mockComputedStyle,
    placeCardsByOrder,
} from '../../../core/src/__tests__/docs/dom_geometry'
import {
    type FrameLoop,
    installFrameLoop,
    loadSmokeFence,
    loadUsageFence,
} from '../../../core/src/__tests__/docs/fence_runner'
import { compileFence } from './docs_harness'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..')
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

/** The smoke example of a page, or the one with `contains` in it. */
async function mount(page: string, contains?: string) {
    const path = `packages/web/content/docs/vue/${page}`
    const fence =
        contains === undefined
            ? loadSmokeFence(ROOT, path)
            : loadUsageFence(ROOT, path, contains)
    const container = document.createElement('div')
    document.body.append(container)
    const app = vue.createApp(compileFence(fence.source))
    app.mount(container)
    await vue.nextTick()
    return {
        container,
        app,
        async frames(seconds: number) {
            const count = Math.round(seconds / 0.016)
            for (let i = 0; i < count; i++) {
                loop.frame(16)
                await vue.nextTick()
            }
        },
    }
}

const px = (value: string, name: string): number =>
    Number.parseFloat(
        new RegExp(`${name}\\((-?[\\d.]+)`).exec(value)?.[1] ?? 'NaN'
    )

const opacity = (element: HTMLElement): number =>
    Number.parseFloat(element.style.opacity)

describe('the Vue pages: the published examples run', () => {
    it('use-ani.mdx: a click opens the card, another on the way turns it back, and unmount leaves nothing', async () => {
        const m = await mount('use-ani.mdx')
        const card = m.container.querySelector('button') as HTMLElement
        const click = async () => {
            card.click()
            await vue.nextTick()
        }
        expect(card.style.opacity).toBe('0.4')
        expect(card.style.transform).toBe('translateY(24px)')
        expect(core.defaultClock.size, 'it rests').toBe(0)
        await click()
        await m.frames(0.1)
        expect(opacity(card)).toBeGreaterThan(0.45)
        expect(opacity(card)).toBeLessThan(0.95)
        await m.frames(1.5)
        expect(card.style.opacity).toBe('1')
        expect(px(card.style.transform, 'translateY')).toBe(0)
        expect(core.defaultClock.size, 'it rests').toBe(0)

        await click()
        await m.frames(0.1)
        const on = px(card.style.transform, 'translateY')
        expect(on).toBeGreaterThan(1)
        expect(on).toBeLessThan(23)
        await click()
        await m.frames(0.016)
        // it turns back from where it is, with the speed it has
        expect(
            Math.abs(px(card.style.transform, 'translateY') - on)
        ).toBeLessThan(5)
        m.app.unmount()
        expect(core.defaultClock.size, 'the owner disposed what it made').toBe(
            0
        )
    })

    it('use-ani.mdx: the counter renders what it shows and the button plays it', async () => {
        const m = await mount('use-ani.mdx', 'useAniValue')
        const button = m.container.querySelector('button') as HTMLElement
        expect(button.textContent).toBe('0')
        button.click()
        await m.frames(2.5)
        expect(Number(button.textContent)).toBeGreaterThan(40)
        expect(Number(button.textContent)).toBeLessThan(60)
        await m.frames(3)
        expect(button.textContent).toBe('100')
        m.app.unmount()
        expect(core.defaultClock.size).toBe(0)
    })

    it('use-ani.mdx: the dot springs to the pointer', async () => {
        const m = await mount('use-ani.mdx', 'chase')
        const dot = m.container.querySelector('.dot') as HTMLElement
        ;(m.container.querySelector('.stage') as HTMLElement).dispatchEvent(
            new MouseEvent('pointermove', {
                clientX: 100,
                clientY: 50,
                bubbles: true,
            })
        )
        await m.frames(1.5)
        expect(px(dot.style.transform, 'translateX')).toBeCloseTo(100, 0)
        expect(px(dot.style.transform, 'translateY')).toBeCloseTo(50, 0)
        m.app.unmount()
        expect(core.defaultClock.size).toBe(0)
    })

    it('use-ani.mdx: one value lifts the card and shows its shadow', async () => {
        const m = await mount('use-ani.mdx', 'shadow')
        const card = m.container.querySelector('div') as HTMLElement
        const shadow = m.container.querySelector('i') as HTMLElement
        expect(shadow.style.opacity).toBe('0')
        card.dispatchEvent(new MouseEvent('pointerenter'))
        await m.frames(1.5)
        expect(px(card.style.transform, 'translateY')).toBeCloseTo(-8, 1)
        expect(opacity(shadow)).toBeCloseTo(1, 2)
        card.dispatchEvent(new MouseEvent('pointerleave'))
        await m.frames(1.5)
        expect(px(card.style.transform, 'translateY')).toBeCloseTo(0, 1)
        expect(opacity(shadow)).toBeCloseTo(0, 2)
        m.app.unmount()
        expect(core.defaultClock.size).toBe(0)
    })

    it('use-ani-list.mdx: the rows come in staggered, and a late one goes where they went', async () => {
        const m = await mount('use-ani-list.mdx')
        const rows = () =>
            [...m.container.querySelectorAll('li')] as HTMLElement[]
        expect(rows().map((li) => li.style.opacity)).toEqual(['0', '0', '0'])
        await m.frames(0.15)
        const [a, b, c] = rows().map(opacity) as [number, number, number]
        expect(a).toBeGreaterThan(b)
        expect(b).toBeGreaterThan(c)
        await m.frames(1.5)
        expect(rows().map(opacity)).toEqual([1, 1, 1])

        ;(m.container.querySelector('button') as HTMLElement).click()
        await vue.nextTick()
        expect(rows().map(opacity)).toEqual([1, 1, 1, 0])
        await m.frames(0.15)
        expect(opacity(rows()[3] as HTMLElement)).toBeGreaterThan(0)
        expect(opacity(rows()[3] as HTMLElement)).toBeLessThan(1)
        m.app.unmount()
        expect(core.defaultClock.size, 'unmounted on the way').toBe(0)
    })

    it('use-ani-list.mdx: the tab that is picked is the one that shows', async () => {
        const m = await mount('use-ani-list.mdx', 'picked')
        const tabs = [...m.container.querySelectorAll('button')]
        await m.frames(1.5)
        expect(tabs.map(opacity)).toEqual([1, 0.5, 0.5])
        tabs[2]?.click()
        await m.frames(1.5)
        expect(tabs.map(opacity)).toEqual([0.5, 0.5, 1])
        m.app.unmount()
        expect(core.defaultClock.size).toBe(0)
    })
})

// ------------------------------------------------------------------ gesture and layout in Vue

describe('recipes/vue.mdx: the published Vue recipe', () => {
    let app: vue.App | null = null
    let restoreCapture: () => void = () => undefined
    beforeEach(() => {
        restoreCapture = stubPointerCapture()
        mockComputedStyle()
        placeCardsByOrder()
    })
    afterEach(() => {
        restoreCapture()
    })
    const recorder = recordLayoutGroups(layout)
    cardRecipeTests({
        layout: recorder,
        async mount() {
            const fence = loadSmokeFence(
                ROOT,
                'packages/web/content/docs/recipes/vue.mdx'
            )
            const container = document.createElement('div')
            document.body.append(container)
            app = vue.createApp(
                compileFence(fence.source, {
                    '@freestylejs/ani-layout/next': recorder.module,
                })
            )
            app.mount(container)
            await vue.nextTick()
            return container.querySelector('.card') as HTMLElement
        },
        async frames(count) {
            for (let i = 0; i < count; i++) {
                loop.frame(16)
                await vue.nextTick()
            }
        },
        async unmount() {
            app?.unmount()
        },
        now: () => loop.now,
        finger: () =>
            new Finger({ kind: 'touch', clock: { now: () => loop.now } }),
        clockSize: () => core.defaultClock.size,
    })
})
