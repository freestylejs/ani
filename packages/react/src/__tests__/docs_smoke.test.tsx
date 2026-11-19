// @vitest-environment jsdom

// The React examples of the docs, mounted as published (P8 phase E, E-01): each page's component is
// the exact body of its fence, rendered in jsdom under the default clock with a fake frame loop,
// driven through its props and events, and its rendered output is asserted.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as core from '@freestylejs/ani-core'
import * as testing from '@freestylejs/ani-core/testing'
import * as ani from '@freestylejs/ani-react'
import * as React from 'react'
import { act } from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    type FrameLoop,
    installFrameLoop,
    loadSmokeFence,
    runFence,
} from '../../../core/src/__tests__/docs/fence_runner'

;(
    globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true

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

async function mount(
    page: string,
    name: string,
    props: Record<string, unknown> = {}
) {
    const fence = loadSmokeFence(
        ROOT,
        `packages/web/content/docs/react/${page}`
    )
    const { component } = runFence(
        fence,
        {
            '@freestylejs/ani-core': core,
            '@freestylejs/ani-react': ani,
            react: React,
            'react/jsx-runtime': jsxRuntime,
        },
        `exports.component = ${name}`
    ) as { component: React.ComponentType<Record<string, unknown>> }
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () => {
        root.render(React.createElement(component, props))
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

describe('the React pages: the published examples run', () => {
    it('use-ani.mdx: the counter re-renders on each frame and the button plays it', async () => {
        const m = await mount('use-ani.mdx', 'Counter')
        const h1 = m.container.querySelector('h1') as HTMLElement
        expect(h1.textContent).toBe('Counter: 0')
        await act(async () =>
            (m.container.querySelector('button') as HTMLElement).click()
        )
        await m.frames(2.5)
        const n = Number.parseInt(h1.textContent?.replace(/\D/g, '') ?? '', 10)
        expect(n).toBeGreaterThan(40)
        expect(n).toBeLessThan(60)
        await m.frames(3)
        expect(h1.textContent).toBe('Counter: 100')
        await m.unmount()
        expect(core.defaultClock.size).toBe(0)
    })

    it('use-ani-ref.mdx: the bound element follows the timeline the button plays', async () => {
        const m = await mount('use-ani-ref.mdx', 'InteractiveBox')
        const div = m.container.querySelector('div') as HTMLElement
        expect(div.style.transform).toContain('translateX(0px)')
        await act(async () =>
            (m.container.querySelector('button') as HTMLElement).click()
        )
        await m.frames(1)
        expect(px(div.style.transform, 'translateX')).toBeGreaterThan(200)
        expect(px(div.style.transform, 'translateX')).toBeLessThan(300)
        await m.unmount()
    })

    it('use-ani-states.mdx: a hover moves the machine and the element', async () => {
        const m = await mount('use-ani-states.mdx', 'StateButton')
        const button = m.container.querySelector('button') as HTMLElement
        expect(button.getAttribute('data-state')).toBe('idle')
        await act(async () => {
            button.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
        })
        expect(button.getAttribute('data-state')).toBe('hover')
        await m.frames(0.6)
        expect(Number.parseFloat(button.style.opacity)).toBeCloseTo(1, 2)
        expect(px(button.style.transform, 'scale')).toBeCloseTo(1.25, 2)
        await m.unmount()
    })

    it('use-ani-group.mdx: the button reveals every item, staggered', async () => {
        const m = await mount('use-ani-group.mdx', 'List', {
            items: ['a', 'b', 'c'],
        })
        const items = [...m.container.querySelectorAll('li')] as HTMLElement[]
        expect(items.map((li) => li.style.opacity)).toEqual(['0', '0', '0'])
        await act(async () =>
            (m.container.querySelector('button') as HTMLElement).click()
        )
        await m.frames(0.25)
        const mid = items.map((li) => Number.parseFloat(li.style.opacity))
        expect(mid[0]).toBeGreaterThan(mid[2] as number)
        await m.frames(1)
        expect(items.map((li) => Number.parseFloat(li.style.opacity))).toEqual([
            1, 1, 1,
        ])
        await m.unmount()
    })

    it('use-follow.mdx: the dot springs to the pointer', async () => {
        const m = await mount('use-follow.mdx', 'Chaser')
        const dot = m.container.firstElementChild
            ?.firstElementChild as HTMLElement
        await act(async () => {
            ;(m.container.firstElementChild as HTMLElement).dispatchEvent(
                new MouseEvent('pointermove', {
                    clientX: 100,
                    clientY: 50,
                    bubbles: true,
                })
            )
        })
        await m.frames(1.5)
        expect(px(dot.style.transform, 'translateX')).toBeCloseTo(100, 0)
        await m.unmount()
    })

    it('use-timeline.mdx: the component owns the timeline and disposes it on unmount', async () => {
        const m = await mount('use-timeline.mdx', 'Box')
        const div = m.container.querySelector('div') as HTMLElement
        await act(async () =>
            (m.container.querySelector('button') as HTMLElement).click()
        )
        await m.frames(1.1)
        expect(px(div.style.transform, 'translateX')).toBeCloseTo(300, 0)
        await m.unmount()
        expect(core.defaultClock.size).toBe(0)
    })
})
