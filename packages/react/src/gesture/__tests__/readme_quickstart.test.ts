// @vitest-environment jsdom
/**
 * The gesture README's quick start, executed as written (CP4-J-001): the
 * snippet is read from the README, transpiled and run against the real
 * `createLayoutGroup` and `createPointerSession`, so the published example
 * cannot drift from the API again. Only the clock is substituted (a manual
 * clock, so the release can be stepped to its landing).
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPointerSession } from '@freestylejs/ani-gesture'
import { createLayoutGroup, type LayoutGroup } from '@freestylejs/ani-layout'
import ts from 'typescript'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import {
    pointerEvent,
    stubPointerCapture,
} from '../../../../gesture/src/__tests__/pointer'

stubPointerCapture()

// a path string: under jsdom the global URL is not Node's
const README = join(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../gesture/README.md'
)
const TEARDOWN = '// teardown'

/** The quick start's TypeScript block, split at its teardown comment. */
function quickStart(): { body: string; teardown: string } {
    const text = readFileSync(README, 'utf8')
    const section = text.slice(text.indexOf('## Quick start'))
    const block = /```ts\n([\s\S]*?)```/.exec(section)?.[1]
    if (block === undefined) throw new Error('no quick start block')
    const lines = block.split('\n')
    const imports = lines.filter((line) => line.startsWith('import '))
    expect(imports).toEqual([
        "import { createLayoutGroup } from '@freestylejs/ani-layout'",
        "import { createPointerSession } from '@freestylejs/ani-gesture'",
    ])
    const code = lines.filter((line) => !line.startsWith('import ')).join('\n')
    const at = code.indexOf(TEARDOWN)
    expect(at, 'the quick start shows its teardown').toBeGreaterThan(0)
    const js = (source: string) =>
        ts.transpileModule(source, {
            compilerOptions: { target: ts.ScriptTarget.ES2022 },
        }).outputText
    return { body: js(code.slice(0, at)), teardown: js(code.slice(at)) }
}

/** A fixed 100×40 box at (0, 0) that follows the inline translate. */
function place(element: HTMLElement): void {
    element.getBoundingClientRect = () => {
        const [tx = 0, ty = 0] = element.style.translate
            .split(' ')
            .map((part) => Number.parseFloat(part) || 0)
        return {
            x: tx,
            y: ty,
            left: tx,
            top: ty,
            right: tx + 100,
            bottom: ty + 40,
            width: 100,
            height: 40,
            toJSON: () => ({}),
        } as DOMRect
    }
    Object.defineProperty(element, 'offsetWidth', { value: 100 })
    Object.defineProperty(element, 'offsetHeight', { value: 40 })
}

interface Running {
    readonly group: LayoutGroup
    readonly card: HTMLElement
    readonly mc: ReturnType<typeof createManualClock>
    readonly teardown: () => void
}

let running: Running | null = null

function runQuickStart(): Running {
    const card = document.createElement('div')
    card.id = 'card'
    document.body.append(card)
    place(card)
    const mc = createManualClock()
    let group: LayoutGroup | null = null
    const create = (options?: Parameters<typeof createLayoutGroup>[0]) => {
        group = createLayoutGroup({ ...options, clock: mc.clock })
        return group
    }
    const { body, teardown } = quickStart()
    const scope = new Function(
        'createLayoutGroup',
        'createPointerSession',
        `${body}\nreturn () => { ${teardown} }`
    ) as (
        c: typeof createLayoutGroup,
        p: typeof createPointerSession
    ) => () => void
    const end = scope(create as typeof createLayoutGroup, createPointerSession)
    if (group === null) throw new Error('the quick start made no group')
    running = { group, card, mc, teardown: end }
    return running
}

function settle(mc: Running['mc']): void {
    for (let i = 0; i < 200 && mc.clock.size > 0; i++) mc.frame(1000 / 60)
}

// jsdom does not compute transforms: read the inline ones (as the layout tests do)
beforeEach(() => {
    const real = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((elt: Element) => {
        const raw = real(elt)
        const html = elt as HTMLElement
        return new Proxy(raw, {
            get(target, prop, receiver) {
                if (prop === 'translate') return html.style.translate || 'none'
                if (prop === 'scale') return html.style.scale || 'none'
                if (prop === 'rotate') return html.style.rotate || 'none'
                if (prop === 'transform') return html.style.transform || 'none'
                if (prop === 'transformOrigin') return '50px 20px'
                const value = Reflect.get(target, prop, receiver)
                return typeof value === 'function' ? value.bind(target) : value
            },
        })
    })
})

afterEach(() => {
    vi.restoreAllMocks()
    running?.group.dispose()
    running?.card.remove()
    running = null
})

describe('gesture README quick start (CP4-J-001)', () => {
    it('drags the registered card: take on press, move with the finger, release to its landing', () => {
        const { group, card, mc, teardown } = runQuickStart()
        card.dispatchEvent(pointerEvent('pointerdown', 10, 10, 0))
        expect(group.stats.holds).toBe(1)
        card.dispatchEvent(pointerEvent('pointermove', 40, 22, 16))
        mc.frame(16)
        const moved = card.getBoundingClientRect()
        expect(moved.x).toBeCloseTo(30, 0)
        expect(moved.y).toBeCloseTo(12, 0)
        card.dispatchEvent(pointerEvent('pointerup', 50, 26, 32))
        settle(mc) // stats.holds counts the landing until it lands
        expect(group.stats.holds).toBe(0)
        expect(mc.clock.size).toBe(0)
        expect(card.getBoundingClientRect().x).toBeCloseTo(0, 3)
        teardown()
    })

    it('a cancelled gesture hands the card back', () => {
        const { group, card, mc, teardown } = runQuickStart()
        card.dispatchEvent(pointerEvent('pointerdown', 10, 10, 0))
        card.dispatchEvent(pointerEvent('pointermove', 30, 10, 16))
        mc.frame(16)
        card.dispatchEvent(pointerEvent('pointercancel', 30, 10, 32))
        settle(mc)
        expect(group.stats.holds).toBe(0)
        expect(card.getBoundingClientRect().x).toBeCloseTo(0, 3)
        teardown()
    })

    it('teardown during a live gesture cancels it and unregisters the card', () => {
        const { group, card, mc, teardown } = runQuickStart()
        card.dispatchEvent(pointerEvent('pointerdown', 10, 10, 0))
        card.dispatchEvent(pointerEvent('pointermove', 30, 10, 16))
        mc.frame(16)
        expect(group.stats.holds).toBe(1)
        teardown()
        settle(mc)
        expect(group.stats.holds).toBe(0)
        expect(card.style.translate).toBe('')
        // the card is no longer a participant: a new take throws
        expect(() => group.take(card)).toThrow(TypeError)
    })
})
