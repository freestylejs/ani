// @vitest-environment jsdom

// The Svelte examples of the docs, mounted as published (P8 phase E, E-01): each page's component is
// compiled with Svelte's own compiler (client output), mounted in jsdom under the default clock (a fake
// frame loop), driven through its markup, and its rendered output is asserted.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as core from '@freestylejs/ani-core'
import * as testing from '@freestylejs/ani-core/testing'
import { Finger, stubPointerCapture } from '@freestylejs/ani-gesture/testing'
import * as layout from '@freestylejs/ani-layout/next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    cardRecipeTests,
    recordLayoutGroups,
} from '../../../core/src/__tests__/docs/card_recipe'
import {
    mockComputedStyle,
    placeCardsByOrder,
} from '../../../core/src/__tests__/docs/dom_geometry'
import type { Modules } from '../../../core/src/__tests__/docs/fence_runner'
import {
    type FrameLoop,
    installFrameLoop,
    loadSmokeFence,
    loadUsageFence,
} from '../../../core/src/__tests__/docs/fence_runner'
import { mountSource } from './docs_harness'

// the client build of `svelte`: the default entry of a node run is the server one, which has no components
vi.mock(
    'svelte',
    async () =>
        await import('../../../../node_modules/svelte/src/index-client.js')
)
// and its stores, which know the state of a component
vi.mock(
    'svelte/store',
    async () =>
        await import(
            '../../../../node_modules/svelte/src/store/index-client.js'
        )
)

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..')

async function mountFence(
    page: string,
    target: HTMLElement,
    section = 'svelte',
    extra: Modules = {},
    contains?: string
) {
    const path = `packages/web/content/docs/${section}/${page}`
    const fence =
        contains === undefined
            ? loadSmokeFence(ROOT, path)
            : loadUsageFence(ROOT, path, contains)
    return mountSource(fence.source, target, extra)
}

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
async function open(page: string, contains?: string) {
    const target = document.createElement('div')
    document.body.append(target)
    const { svelte, instance } = await mountFence(
        page,
        target,
        'svelte',
        {},
        contains
    )
    return {
        target,
        async frames(seconds: number) {
            for (let i = 0; i < Math.round(seconds / 0.016); i++) {
                loop.frame(16)
                await svelte.tick()
            }
        },
        tick: () => svelte.tick(),
        async unmount() {
            await svelte.unmount(instance)
        },
    }
}

const px = (value: string, name: string): number =>
    Number.parseFloat(
        new RegExp(`${name}\\((-?[\\d.]+)`).exec(value)?.[1] ?? 'NaN'
    )

const opacity = (element: HTMLElement): number =>
    Number.parseFloat(element.style.opacity)

describe('the Svelte pages: the published examples run', () => {
    it('use-ani.mdx: a click opens the card, another on the way turns it back, and unmount leaves nothing', async () => {
        const m = await open('use-ani.mdx')
        const card = m.target.querySelector('button') as HTMLElement
        const click = async () => {
            card.click()
            await m.tick()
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
        await m.unmount()
        expect(core.defaultClock.size, 'the owner disposed what it made').toBe(
            0
        )
    })

    it('use-ani.mdx: the counter renders what it shows and the button plays it', async () => {
        const m = await open('use-ani.mdx', 'useAniValue')
        const button = m.target.querySelector('button') as HTMLElement
        expect(button.textContent).toBe('0')
        button.click()
        await m.frames(2.5)
        expect(Number(button.textContent)).toBeGreaterThan(40)
        expect(Number(button.textContent)).toBeLessThan(60)
        await m.frames(3)
        expect(button.textContent).toBe('100')
        await m.unmount()
        expect(core.defaultClock.size).toBe(0)
    })

    it('use-ani.mdx: the dot springs to the pointer of the window', async () => {
        const m = await open('use-ani.mdx', 'const dot')
        const dot = m.target.querySelector('.dot') as HTMLElement
        window.dispatchEvent(
            new MouseEvent('pointermove', { clientX: 100, clientY: 50 })
        )
        await m.frames(1.5)
        expect(px(dot.style.transform, 'translateX')).toBeCloseTo(100, 0)
        expect(px(dot.style.transform, 'translateY')).toBeCloseTo(50, 0)
        await m.unmount()
        expect(core.defaultClock.size).toBe(0)
    })

    it('use-ani.mdx: one value lifts the card and shows its shadow', async () => {
        const m = await open('use-ani.mdx', 'shadow')
        const card = m.target.querySelector('div') as HTMLElement
        const shadow = m.target.querySelector('i') as HTMLElement
        expect(shadow.style.opacity).toBe('0')
        card.dispatchEvent(new MouseEvent('pointerenter'))
        await m.frames(1.5)
        expect(px(card.style.transform, 'translateY')).toBeCloseTo(-8, 1)
        expect(opacity(shadow)).toBeCloseTo(1, 2)
        card.dispatchEvent(new MouseEvent('pointerleave'))
        await m.frames(1.5)
        expect(px(card.style.transform, 'translateY')).toBeCloseTo(0, 1)
        expect(opacity(shadow)).toBeCloseTo(0, 2)
        await m.unmount()
        expect(core.defaultClock.size).toBe(0)
    })

    it('use-ani-list.mdx: the rows come in staggered, and a late one goes where they went', async () => {
        const m = await open('use-ani-list.mdx')
        const rows = () => [...m.target.querySelectorAll('li')] as HTMLElement[]
        expect(rows().map((li) => li.style.opacity)).toEqual(['0', '0', '0'])
        await m.frames(0.15)
        const [a, b, c] = rows().map(opacity) as [number, number, number]
        expect(a).toBeGreaterThan(b)
        expect(b).toBeGreaterThan(c)
        await m.frames(1.5)
        expect(rows().map(opacity)).toEqual([1, 1, 1])

        ;(m.target.querySelector('button') as HTMLElement).click()
        await m.tick()
        expect(rows().map(opacity)).toEqual([1, 1, 1, 0])
        await m.frames(0.15)
        expect(opacity(rows()[3] as HTMLElement)).toBeGreaterThan(0)
        expect(opacity(rows()[3] as HTMLElement)).toBeLessThan(1)
        await m.unmount()
        expect(core.defaultClock.size, 'unmounted on the way').toBe(0)
    })

    it('use-ani-list.mdx: the tab that is picked is the one that shows', async () => {
        const m = await open('use-ani-list.mdx', 'picked')
        const tabs = [...m.target.querySelectorAll('button')]
        await m.frames(1.5)
        expect(tabs.map(opacity)).toEqual([1, 0.5, 0.5])
        tabs[2]?.click()
        await m.frames(1.5)
        expect(tabs.map(opacity)).toEqual([0.5, 0.5, 1])
        await m.unmount()
        expect(core.defaultClock.size).toBe(0)
    })
})

// ------------------------------------------------------------------ gesture and layout in Svelte

describe('recipes/svelte.mdx: the published Svelte recipe', () => {
    let handle: Awaited<ReturnType<typeof open>> | null = null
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
            const target = document.createElement('div')
            document.body.append(target)
            const { svelte, instance } = await mountFence(
                'svelte.mdx',
                target,
                'recipes',
                { '@freestylejs/ani-layout/next': recorder.module }
            )
            handle = {
                target,
                frames: async () => undefined,
                tick: svelte.tick,
                unmount: async () => {
                    await svelte.unmount(instance)
                },
            }
            return target.querySelector('.card') as HTMLElement
        },
        async frames(count) {
            const svelte = await import('svelte')
            for (let i = 0; i < count; i++) {
                loop.frame(16)
                await svelte.tick()
            }
        },
        async unmount() {
            await handle?.unmount()
        },
        now: () => loop.now,
        finger: () =>
            new Finger({ kind: 'touch', clock: { now: () => loop.now } }),
        clockSize: () => core.defaultClock.size,
    })
})
