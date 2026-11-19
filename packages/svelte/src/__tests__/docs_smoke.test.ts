// @vitest-environment jsdom

// The Svelte examples of the docs, mounted as published (P8 phase E, E-01): each page's component is
// compiled with Svelte's own compiler (client output), mounted in jsdom under the default clock (a fake
// frame loop), driven through its markup, and its rendered output is asserted.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as core from '@freestylejs/ani-core'
import * as testing from '@freestylejs/ani-core/testing'
import * as gesture from '@freestylejs/ani-gesture'
import { Finger, stubPointerCapture } from '@freestylejs/ani-gesture/testing'
import * as layout from '@freestylejs/ani-layout'
import * as ani from '@freestylejs/ani-svelte'
import { compile } from 'svelte/compiler'
import ts from 'typescript'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as client from '../../../../node_modules/svelte/src/internal/client/index.js'
import * as legacy from '../../../../node_modules/svelte/src/internal/flags/legacy.js'
import { cardRecipeTests } from '../../../core/src/__tests__/docs/card_recipe'
import {
    mockComputedStyle,
    placeCardsByOrder,
} from '../../../core/src/__tests__/docs/dom_geometry'
import {
    type FrameLoop,
    installFrameLoop,
    loadSmokeFence,
    type Modules,
} from '../../../core/src/__tests__/docs/fence_runner'

// the client build of `svelte`: the default entry of a node run is the server one, which has no components
vi.mock(
    'svelte',
    async () =>
        await import('../../../../node_modules/svelte/src/index-client.js')
)

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..')

async function mountFence(
    page: string,
    target: HTMLElement,
    section = 'svelte'
) {
    const svelte = await import('svelte')
    const fence = loadSmokeFence(
        ROOT,
        `packages/web/content/docs/${section}/${page}`
    )
    const compiled = compile(fence.source, {
        generate: 'client',
        filename: 'Example.svelte',
    })
    const output = ts.transpileModule(compiled.js.code, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
        },
    }).outputText
    const modules: Modules = {
        svelte,
        'svelte/internal/client': client,
        'svelte/internal/disclose-version': {},
        'svelte/internal/flags/legacy': legacy,
        '@freestylejs/ani-core': core,
        '@freestylejs/ani-svelte': ani,
        '@freestylejs/ani-gesture': gesture,
        '@freestylejs/ani-layout': layout,
    }
    const exports: Record<string, unknown> = {}
    new Function('exports', 'require', output)(exports, (specifier: string) => {
        if (!(specifier in modules))
            throw new Error(
                `the fence imports "${specifier}", which is not a public entry`
            )
        return modules[specifier]
    })
    const instance = svelte.mount(exports.default as never, { target })
    await svelte.tick()
    return { svelte, instance }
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

async function open(page: string) {
    const target = document.createElement('div')
    document.body.append(target)
    const { svelte, instance } = await mountFence(page, target)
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

describe('the Svelte pages: the published examples run', () => {
    it('use-ani.mdx: the store feeds the counter, played on mount and by the button', async () => {
        const m = await open('use-ani.mdx')
        const h1 = m.target.querySelector('h1') as HTMLElement
        await m.frames(2.5)
        const n = Number.parseInt(h1.textContent?.replace(/\D/g, '') ?? '', 10)
        expect(n).toBeGreaterThan(40)
        expect(n).toBeLessThan(60)
        await m.frames(3)
        expect(h1.textContent).toBe('Counter: 100')
        ;(m.target.querySelector('button') as HTMLElement).click()
        await m.frames(0.5)
        expect(
            Number.parseInt(h1.textContent?.replace(/\D/g, '') ?? '', 10)
        ).toBeLessThan(20)
        await m.unmount()
    })

    it('use-ani-ref.mdx: the action binds the element, which follows the timeline on click', async () => {
        const m = await open('use-ani-ref.mdx')
        const div = m.target.querySelector('div') as HTMLElement
        expect(div.getAttribute('style')).toContain('translateX(0px)')
        div.click()
        await m.frames(0.5)
        expect(px(div.style.transform, 'translateX')).toBeGreaterThan(200)
        expect(px(div.style.transform, 'translateX')).toBeLessThan(300)
        await m.unmount()
    })

    it('use-ani-states.mdx: a hover moves the machine to its state and the element to its pose', async () => {
        const m = await open('use-ani-states.mdx')
        const button = m.target.querySelector('button') as HTMLElement
        expect(button.getAttribute('data-state')).toBe('idle')
        button.dispatchEvent(new MouseEvent('mouseenter'))
        await m.tick()
        expect(button.getAttribute('data-state')).toBe('hover')
        await m.frames(0.5)
        expect(Number.parseFloat(button.style.opacity)).toBeCloseTo(1, 2)
        button.dispatchEvent(new MouseEvent('mouseleave'))
        await m.tick()
        expect(button.getAttribute('data-state')).toBe('idle')
        await m.unmount()
    })

    it('use-ani-group.mdx: the button plays every element of the group, staggered', async () => {
        const m = await open('use-ani-group.mdx')
        const items = [...m.target.querySelectorAll('li')] as HTMLElement[]
        expect(items).toHaveLength(3)
        ;(m.target.querySelector('button') as HTMLElement).click()
        await m.frames(0.25)
        const mid = items.map((li) => Number.parseFloat(li.style.opacity))
        expect(mid[0]).toBeGreaterThan(mid[2] as number)
        await m.frames(1)
        expect(items.map((li) => Number.parseFloat(li.style.opacity))).toEqual([
            1, 1, 1,
        ])
        await m.unmount()
    })

    it('use-follow.mdx: the dot springs to the pointer of the window', async () => {
        const m = await open('use-follow.mdx')
        const dot = m.target.querySelector('.dot') as HTMLElement
        window.dispatchEvent(
            new MouseEvent('pointermove', { clientX: 100, clientY: 50 })
        )
        await m.frames(1.5)
        expect(px(dot.style.transform, 'translateX')).toBeCloseTo(100, 0)
        await m.unmount()
    })

    it('use-timeline.mdx: the timeline made by the component plays on click and is disposed with it', async () => {
        const m = await open('use-timeline.mdx')
        const div = m.target.querySelector('div') as HTMLElement
        div.click()
        await m.frames(1.1)
        expect(Number.parseFloat(div.style.opacity)).toBeCloseTo(1, 2)
        await m.unmount()
        expect(core.defaultClock.size, 'the owner disposed what it made').toBe(
            0
        )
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
    cardRecipeTests({
        async mount() {
            const target = document.createElement('div')
            document.body.append(target)
            const { svelte, instance } = await mountFence(
                'svelte.mdx',
                target,
                'recipes'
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
