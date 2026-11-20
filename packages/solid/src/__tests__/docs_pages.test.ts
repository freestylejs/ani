// @vitest-environment jsdom

// The Solid pages of the docs, mounted as published (P8 phase E, E-01): each page's component is the exact
// body of its fence, compiled to Solid's hyperscript and rendered with Solid's runtime in jsdom under the
// default clock (a fake frame loop). Its own click, hover, pointer binding and cleanup run, and the rendered
// output is asserted.
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as core from '@freestylejs/ani-core'
import * as testing from '@freestylejs/ani-core/testing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    captureErrors,
    type ErrorLog,
} from '../../../core/src/__tests__/docs/exercise'
import {
    type FrameLoop,
    installFrameLoop,
    loadSmokeFence,
} from '../../../core/src/__tests__/docs/fence_runner'
import { mountSolidFence } from './docs_harness'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..')

let loop: FrameLoop
let errors: ErrorLog

beforeEach(() => {
    testing.resetDefaultClock()
    loop = installFrameLoop(window)
    errors = captureErrors(window)
})

afterEach(() => {
    errors.stop()
    loop.restore()
    testing.resetDefaultClock()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

function open(page: string) {
    const [mounted] = mountSolidFence(
        loadSmokeFence(ROOT, `packages/web/content/docs/solid/${page}`)
    )
    if (!mounted) throw new Error(`${page}: no component rendered`)
    return {
        container: mounted.container,
        frames(seconds: number) {
            loop.frames(Math.round(seconds / 0.016), 16)
        },
        close() {
            mounted.dispose()
            expect(errors.errors, 'what the page throws').toEqual([])
            expect(
                core.defaultClock.size,
                'the owner released what it made'
            ).toBe(0)
        },
    }
}

const px = (value: string, name: string): number =>
    Number.parseFloat(
        new RegExp(`${name}\\((-?[\\d.]+)`).exec(value)?.[1] ?? 'NaN'
    )

describe('the Solid pages: the published examples run', () => {
    it('create-ani.mdx: the counter follows the timeline and the button starts it', () => {
        const m = open('create-ani.mdx')
        const h1 = m.container.querySelector('h1') as HTMLElement
        expect(h1.textContent).toBe('Counter: 0')
        ;(m.container.querySelector('button') as HTMLElement).click()
        m.frames(2.5)
        const n = Number.parseInt(h1.textContent?.replace(/\D/g, '') ?? '', 10)
        expect(n).toBeGreaterThan(40)
        expect(n).toBeLessThan(60)
        m.frames(3)
        expect(h1.textContent).toBe('Counter: 100')
        // closed while it plays: the component owns the timeline, so nothing keeps running
        ;(m.container.querySelector('button') as HTMLElement).click()
        m.frames(0.5)
        m.close()
    })

    it('create-ani-ref.mdx: the bound element renders its initial style and follows the timeline', () => {
        const m = open('create-ani-ref.mdx')
        const div = m.container.querySelector('div') as HTMLElement
        expect(div.getAttribute('style')).toContain('translateX(0px)')
        ;(m.container.querySelector('button') as HTMLElement).click()
        m.frames(1)
        expect(px(div.style.transform, 'translateX')).toBeGreaterThan(200)
        expect(px(div.style.transform, 'translateX')).toBeLessThan(300)
        m.close()
    })

    it('create-ani-states.mdx: a hover moves the machine to its state and the element to its pose', () => {
        const m = open('create-ani-states.mdx')
        const button = m.container.querySelector('button') as HTMLElement
        expect(button.getAttribute('data-state')).toBe('idle')
        button.dispatchEvent(new MouseEvent('mouseenter'))
        expect(button.getAttribute('data-state')).toBe('hover')
        m.frames(0.5)
        expect(Number.parseFloat(button.style.opacity)).toBeCloseTo(1, 2)
        button.dispatchEvent(new MouseEvent('mouseleave'))
        expect(button.getAttribute('data-state')).toBe('idle')
        m.close()
    })

    it('create-ani-group.mdx: the button shows every item, staggered', () => {
        const m = open('create-ani-group.mdx')
        const items = [...m.container.querySelectorAll('div')] as HTMLElement[]
        expect(items).toHaveLength(3)
        ;(m.container.querySelector('button') as HTMLElement).click()
        m.frames(0.2)
        const mid = items.map((item) => Number.parseFloat(item.style.opacity))
        expect(mid[0]).toBeGreaterThan(mid[2] as number)
        m.frames(1)
        expect(
            items.map((item) => Number.parseFloat(item.style.opacity))
        ).toEqual([1, 1, 1])
        m.close()
    })

    it('create-follow.mdx: the element springs to the pointer', () => {
        const m = open('create-follow.mdx')
        const el = m.container.querySelector('div') as HTMLElement
        el.dispatchEvent(
            new MouseEvent('pointermove', {
                clientX: 100,
                clientY: 50,
                bubbles: true,
            })
        )
        m.frames(1.5)
        expect(px(el.style.transform, 'translateX')).toBeCloseTo(100, 0)
        expect(px(el.style.transform, 'translateY')).toBeCloseTo(50, 0)
        m.close()
    })

    it('create-timeline.mdx: the click plays the timeline the component owns', () => {
        const m = open('create-timeline.mdx')
        const el = m.container.querySelector('div') as HTMLElement
        el.click()
        m.frames(1.1)
        expect(Number.parseFloat(el.style.opacity)).toBeCloseTo(1, 2)
        m.close()
    })
})
