// @vitest-environment jsdom

// The Vue examples of the docs, mounted as published (P8 phase E, E-01): each page's single-file
// component fence is compiled with Vue's own SFC compiler, mounted in jsdom under the default clock
// (a fake frame loop), driven through its template (click, hover, pointer), and its rendered output is
// asserted. A broken example (a wrong binding, a removed handler) fails here, not only in a type check.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as core from '@freestylejs/ani-core'
import * as testing from '@freestylejs/ani-core/testing'
import * as gesture from '@freestylejs/ani-gesture'
import { Finger, stubPointerCapture } from '@freestylejs/ani-gesture/testing'
import * as layout from '@freestylejs/ani-layout'
import * as ani from '@freestylejs/ani-vue'
import ts from 'typescript'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as vue from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'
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

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..')
const MODULES: Modules = {
    vue,
    '@freestylejs/ani-core': core,
    '@freestylejs/ani-core/testing': testing,
    '@freestylejs/ani-vue': ani,
    '@freestylejs/ani-gesture': gesture,
    '@freestylejs/ani-layout': layout,
}

/** The component a single-file-component fence defines, compiled the way a Vue build does. */
export function compileFence(
    source: string,
    extra: Modules = {}
): vue.Component {
    const { descriptor } = parse(source)
    const script = compileScript(descriptor, {
        id: 'docs',
        inlineTemplate: true,
    })
    const output = ts.transpileModule(script.content, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
        },
    }).outputText
    const modules = { ...MODULES, ...extra }
    const exports: Record<string, unknown> = {}
    new Function('exports', 'require', output)(exports, (specifier: string) => {
        if (!(specifier in modules))
            throw new Error(
                `the fence imports "${specifier}", which is not a public entry`
            )
        return modules[specifier]
    })
    return exports.default as vue.Component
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

async function mount(page: string) {
    const fence = loadSmokeFence(ROOT, `packages/web/content/docs/vue/${page}`)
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

describe('the Vue pages: the published examples run', () => {
    it('use-ani.mdx: the counter reads the timeline through the ref and the button plays it', async () => {
        const m = await mount('use-ani.mdx')
        const h1 = m.container.querySelector('h1') as HTMLElement
        expect(h1.textContent).toBe('Counter: 0')
        ;(m.container.querySelector('button') as HTMLElement).click()
        await m.frames(2.5)
        expect(
            Number.parseInt(h1.textContent?.replace(/\D/g, '') ?? '', 10)
        ).toBeGreaterThan(40)
        expect(
            Number.parseInt(h1.textContent?.replace(/\D/g, '') ?? '', 10)
        ).toBeLessThan(60)
        await m.frames(3)
        expect(h1.textContent).toBe('Counter: 100')
        m.app.unmount()
    })

    it('use-ani-ref.mdx: the element renders the initial style and follows the timeline on click', async () => {
        const m = await mount('use-ani-ref.mdx')
        const div = m.container.querySelector('div') as HTMLElement
        expect(div.style.transform).toContain('translateX(0px)')
        div.click()
        await m.frames(0.5)
        expect(px(div.style.transform, 'translateX')).toBeGreaterThan(200)
        expect(px(div.style.transform, 'translateX')).toBeLessThan(300)
        await m.frames(1.6)
        expect(px(div.style.transform, 'translateX')).toBeCloseTo(0, 0)
        m.app.unmount()
        expect(core.defaultClock.size).toBe(0)
    })

    it('use-ani-states.md: a hover moves the machine to its state and the element to its pose', async () => {
        const m = await mount('use-ani-states.md')
        const button = m.container.querySelector('button') as HTMLElement
        expect(button.getAttribute('data-state')).toBe('idle')
        button.dispatchEvent(new MouseEvent('mouseenter'))
        await vue.nextTick()
        expect(button.getAttribute('data-state')).toBe('hover')
        await m.frames(0.5)
        expect(Number.parseFloat(button.style.opacity)).toBeCloseTo(1, 2)
        expect(px(button.style.transform, 'scale')).toBeCloseTo(1.1, 2)
        button.dispatchEvent(new MouseEvent('mouseleave'))
        await vue.nextTick()
        expect(button.getAttribute('data-state')).toBe('idle')
        await m.frames(0.7)
        expect(Number.parseFloat(button.style.opacity)).toBeCloseTo(0.7, 2)
        m.app.unmount()
    })

    it('use-ani-group.md: the button plays every element of the group, staggered', async () => {
        const m = await mount('use-ani-group.md')
        const items = [...m.container.querySelectorAll('li')] as HTMLElement[]
        expect(items.map((li) => li.style.opacity)).toEqual(['0', '0', '0'])
        ;(m.container.querySelector('button') as HTMLElement).click()
        await m.frames(0.25)
        const mid = items.map((li) => Number.parseFloat(li.style.opacity))
        expect(mid[0]).toBeGreaterThan(mid[2] as number) // the stagger: the first leads
        await m.frames(1)
        expect(items.map((li) => Number.parseFloat(li.style.opacity))).toEqual([
            1, 1, 1,
        ])
        m.app.unmount()
    })

    it('use-follow.md: the dot springs to the pointer', async () => {
        const m = await mount('use-follow.md')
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
    })

    it('use-timeline.md: the timeline made by the component plays on click and is disposed with it', async () => {
        const m = await mount('use-timeline.md')
        const div = m.container.querySelector('div') as HTMLElement
        expect(div.style.opacity).toBe('0')
        div.click()
        await m.frames(1.1)
        expect(Number.parseFloat(div.style.opacity)).toBeCloseTo(1, 2)
        m.app.unmount()
        expect(core.defaultClock.size, 'the owner disposed what it made').toBe(
            0
        )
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
    cardRecipeTests({
        async mount() {
            const fence = loadSmokeFence(
                ROOT,
                'packages/web/content/docs/recipes/vue.mdx'
            )
            const container = document.createElement('div')
            document.body.append(container)
            app = vue.createApp(compileFence(fence.source))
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
