// @vitest-environment jsdom

// The Solid pages of the docs and the README, mounted as published: each example is the exact body of its fence,
// compiled by Solid's compiler and rendered in jsdom under the default clock with a fake frame loop, driven through
// its events, and what it shows is asserted. Where elements stand is said by each test (`placeEveryElement`).
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as core from '@freestylejs/ani-core'
import * as testing from '@freestylejs/ani-core/testing'
import { Finger, stubPointerCapture } from '@freestylejs/ani-gesture/testing'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    type Box,
    mockComputedStyle,
    placeEveryElement,
} from '../../../core/src/__tests__/docs/dom_geometry'
import {
    captureErrors,
    type ErrorLog,
} from '../../../core/src/__tests__/docs/exercise'
import {
    type FrameLoop,
    installFrameLoop,
    loadSmokeFence,
    loadUsageFence,
} from '../../../core/src/__tests__/docs/fence_runner'
import { act } from './act'
import { mountSolidFence } from './docs_harness'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..')
const README = 'packages/solid/README.md'

let loop: FrameLoop
let errors: ErrorLog
let warned: ReturnType<typeof vi.spyOn>
let restoreCapture: () => void
let boxOf: (element: HTMLElement) => Box

const SQUARE: Box = { x: 20, y: 20, w: 80, h: 80 }

beforeEach(() => {
    testing.resetDefaultClock()
    loop = installFrameLoop(window)
    errors = captureErrors(window)
    warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    restoreCapture = stubPointerCapture()
    boxOf = () => SQUARE
    mockComputedStyle()
    placeEveryElement((element) => boxOf(element))
})

afterEach(() => {
    errors.stop()
    restoreCapture()
    loop.restore()
    testing.resetDefaultClock()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

/** The smoke example of a page, or the other one that has the component `name`. */
async function mount(
    page: string,
    name?: string,
    props?: Record<string, unknown>
) {
    const path =
        page === README ? page : `packages/web/content/docs/solid/${page}`
    const fence = name
        ? loadUsageFence(ROOT, path, `function ${name}(`)
        : loadSmokeFence(ROOT, path)
    let mounted!: Awaited<ReturnType<typeof mountSolidFence>>
    await act(async () => {
        mounted = await mountSolidFence(fence, props)
    })
    expect(mounted.length).toBe(1)
    const { container, dispose } = mounted[0]!
    const all = <E extends HTMLElement = HTMLElement>(selector: string) => [
        ...container.querySelectorAll<E>(selector),
    ]
    return {
        container,
        all,
        one: (selector: string) => {
            const found = all(selector)
            expect(found.length, selector).toBe(1)
            return found[0]!
        },
        async frames(seconds: number) {
            for (let i = 0; i < Math.round(seconds / 0.016); i++)
                await act(() => loop.frame(16))
        },
        /** Takes it away, which leaves nothing. `said`: what development says of it. */
        async unmount(said: string[] = []) {
            await act(() => dispose())
            expect(core.defaultClock.size, 'nothing goes on').toBe(0)
            expect(errors.errors, 'what the page throws').toEqual([])
            expect(
                warned.mock.calls.map(([text]: unknown[]) =>
                    String(text).slice(1, String(text).indexOf(']'))
                ),
                'what development says'
            ).toEqual(said)
        },
    }
}

const px = (value: string, name: string): number =>
    Number.parseFloat(
        new RegExp(`${name}\\((-?[\\d.]+)`).exec(value)?.[1] ?? 'NaN'
    )
const opacity = (element: HTMLElement): number =>
    Number.parseFloat(element.style.opacity)
const click = (element: HTMLElement) => act(() => element.click())
const top = (element: HTMLElement) => element.getBoundingClientRect().y
const left = (element: HTMLElement) => element.getBoundingClientRect().x
/** Whether it is drawn between two places. */
function between(value: number, a: number, b: number): void {
    expect(value).toBeGreaterThan(Math.min(a, b) + 1)
    expect(value).toBeLessThan(Math.max(a, b) - 1)
}
/** The place of an element among those of its parent that take room. */
function place(element: HTMLElement): number {
    const inFlow = [...element.parentElement!.children].filter(
        (other) => (other as HTMLElement).style.position !== 'absolute'
    )
    return inFlow.indexOf(element)
}
const touch = () =>
    new Finger({ kind: 'touch', clock: { now: () => loop.now } })

describe('use-ani.mdx', () => {
    for (const [title, page, name] of [
        ['the card', 'use-ani.mdx', undefined],
        ['the card of the README', README, 'Card'],
    ] as const)
        it(`${title}: a click opens it, another on the way turns it back`, async () => {
            const m = await mount(page, name)
            const card = m.one('button')
            expect(card.style.opacity).toBe('0.4')
            expect(card.style.transform).toBe('translateY(24px)')
            expect(core.defaultClock.size, 'it rests').toBe(0)
            await click(card)
            await m.frames(0.1)
            expect(opacity(card)).toBeGreaterThan(0.45)
            expect(opacity(card)).toBeLessThan(0.95)
            await m.frames(1.5)
            expect(card.style.opacity).toBe('1')
            expect(core.defaultClock.size, 'it rests').toBe(0)

            await click(card)
            await m.frames(0.1)
            const on = px(card.style.transform, 'translateY')
            between(on, 0, 24)
            await click(card)
            await m.frames(0.016)
            expect(
                Math.abs(px(card.style.transform, 'translateY') - on)
            ).toBeLessThan(5)
            await m.unmount()
        })

    it('the dot springs to the pointer', async () => {
        const m = await mount('use-ani.mdx', 'Chaser')
        const dot = m.one('i')
        await act(() =>
            dot.parentElement!.dispatchEvent(
                new MouseEvent('pointermove', {
                    clientX: 100,
                    clientY: 50,
                    bubbles: true,
                })
            )
        )
        await m.frames(1.5)
        expect(px(dot.style.transform, 'translateX')).toBeCloseTo(100, 0)
        expect(px(dot.style.transform, 'translateY')).toBeCloseTo(50, 0)
        await m.unmount()
    })

    it('one value lifts the card and shows its shadow', async () => {
        const m = await mount('use-ani.mdx', 'Lifted')
        const card = m.one('div')
        const shadow = m.one('i')
        expect(shadow.style.opacity).toBe('0')
        await act(() => card.dispatchEvent(new MouseEvent('pointerenter')))
        await m.frames(1.5)
        expect(px(card.style.transform, 'translateY')).toBeCloseTo(-8, 1)
        expect(opacity(shadow)).toBeCloseTo(1, 2)
        await act(() => card.dispatchEvent(new MouseEvent('pointerleave')))
        await m.frames(1.5)
        expect(opacity(shadow)).toBeCloseTo(0, 2)
        await m.unmount()
    })

    it('the counter shows what it counts', async () => {
        const m = await mount('use-ani.mdx', 'Counter')
        const button = m.one('button')
        expect(button.textContent).toBe('0')
        await click(button)
        await m.frames(0.15)
        between(Number(button.textContent), 0, 100)
        await m.frames(3)
        expect(button.textContent).toBe('100')
        await m.unmount()
    })

    it('a clock of the component runs at a quarter of the speed', async () => {
        const m = await mount('use-ani.mdx', 'SlowMotion')
        const card = m.one('button')
        await click(card)
        await m.frames(0.6)
        between(px(card.style.transform, 'translateX'), 0, 190)
        await m.frames(6)
        expect(px(card.style.transform, 'translateX')).toBeCloseTo(200, 0)
        await m.unmount()
    })
})

describe('use-ani-list.mdx', () => {
    it('the rows come in staggered, and a late one goes where they went', async () => {
        const m = await mount('use-ani-list.mdx')
        const rows = () => m.all('li').map(opacity)
        expect(rows()).toEqual([0, 0, 0])
        await m.frames(0.15)
        const [a, b, c] = rows() as [number, number, number]
        expect(a).toBeGreaterThan(b)
        expect(b).toBeGreaterThan(c)
        await m.frames(1.5)
        expect(rows()).toEqual([1, 1, 1])

        await click(m.one('button'))
        expect(rows()).toEqual([1, 1, 1, 0])
        await m.frames(0.15)
        expect(rows()[3]).toBeGreaterThan(0)
        expect(rows()[3]).toBeLessThan(1)
        await m.unmount()
    })

    it('the tab that is picked is the one that shows', async () => {
        const m = await mount('use-ani-list.mdx', 'Tabs')
        const tabs = m.all('button')
        await m.frames(1.5)
        expect(tabs.map(opacity)).toEqual([1, 0.5, 0.5])
        await click(tabs[2]!)
        await m.frames(1.5)
        expect(tabs.map(opacity)).toEqual([0.5, 0.5, 1])
        await m.unmount()
    })
})

describe('gesture.mdx', () => {
    for (const [title, page, name] of [
        ['the card', 'gesture.mdx', undefined],
        ['the card of the README', README, 'Draggable'],
    ] as const)
        it(`${title} follows the finger, and goes home with its speed`, async () => {
            const m = await mount(page, name)
            const surface = m.container.firstElementChild as HTMLElement
            const card = m
                .all('div')
                .find((element) => element.style.transform !== '')!
            const finger = touch()
            const x = () => px(card.style.transform, 'translateX')
            const drag = async () => {
                await act(() => finger.down(surface, 0, 0))
                await m.frames(0.016)
                for (let at = 20; at <= 60; at += 20) {
                    await act(() => finger.move(surface, at, 0))
                    await m.frames(0.016)
                }
                expect(x(), 'under the finger').toBe(60)
            }
            await drag()
            await act(() => finger.up(surface, 60, 0))
            await m.frames(0.032)
            expect(x(), 'on with the speed of the finger').toBeGreaterThan(65)
            await m.frames(1.5)
            expect(x()).toBeCloseTo(0, 1)

            await drag()
            await act(() => finger.cancel(surface))
            await m.frames(0.032)
            expect(x(), 'a cancelled touch only goes home').toBeLessThan(60)
            // jsdom has no styles for the browser to have taken it by
            warned.mockClear()
            await drag()
            await m.unmount()
        })

    it('the drawer opens by a flick, and stays while it is locked', async () => {
        const m = await mount('gesture.mdx', 'Drawer')
        const drawer = m.one('aside')
        const x = () => px(drawer.style.transform, 'translateX')
        const flick = async () => {
            const finger = touch()
            await act(() => finger.down(drawer, 0, 0))
            for (let at = 20; at <= 60; at += 20) {
                await m.frames(0.016)
                await act(() => finger.move(drawer, at, 0))
            }
            await act(() => finger.up(drawer, 60, 0))
            await m.frames(1.5)
        }
        await click(m.one('button'))
        await flick()
        expect(x()).toBe(0)
        await click(m.one('button'))
        await flick()
        expect(x()).toBeCloseTo(240, 0)
        await m.unmount()
    })

    it('one tap makes the photo larger, and two take it back', async () => {
        const m = await mount('gesture.mdx', 'Photo')
        const photo = m.one('div')
        const scale = () => px(photo.style.transform, 'scale')
        const tap = async () => {
            const finger = touch()
            await act(() => finger.down(photo, 10, 10))
            await m.frames(0.032)
            await act(() => finger.up(photo, 10, 10))
        }
        await tap()
        // a second tap may still come: a timer of the page says that none did
        await m.frames(0.6)
        await act(() => new Promise((done) => setTimeout(done, 450)))
        await m.frames(1.5)
        expect(scale()).toBeCloseTo(2, 2)
        await tap()
        await m.frames(0.048)
        await tap()
        await m.frames(1.5)
        expect(scale()).toBeCloseTo(1, 2)
        await m.unmount()
    })
})

describe('layout.mdx', () => {
    const rows = (element: HTMLElement): Box =>
        element.tagName === 'LI'
            ? { x: 20, y: 60 + 50 * place(element), w: 200, h: 40 }
            : SQUARE

    for (const [title, page, name] of [
        ['the list', 'layout.mdx', undefined],
        ['the list of the README', README, 'List'],
    ] as const)
        it(`${title} turns around, each row on its way`, async () => {
            boxOf = rows
            const m = await mount(page, name)
            const [a, b, c] = m.all('li') as [
                HTMLElement,
                HTMLElement,
                HTMLElement,
            ]
            expect([a, b, c].map(top)).toEqual([60, 110, 160])
            await click(m.one('button'))
            expect(m.all('li')).toEqual([c, b, a])
            expect([a, b, c].map(top), 'where they were').toEqual([
                60, 110, 160,
            ])
            await m.frames(0.1)
            between(top(a), 60, 160)
            between(top(c), 60, 160)
            expect(top(b)).toBe(110)
            await m.frames(1.5)
            expect([a, b, c].map(top)).toEqual([160, 110, 60])
            expect([a, b, c].map((li) => li.style.translate)).toEqual([
                '',
                '',
                '',
            ])
            await m.unmount()
        })

    it('the card that is told of opens, and its button keeps its size', async () => {
        boxOf = (element) => {
            const isOpen =
                element.closest('.card')?.classList.contains('open') === true
            if (element.tagName === 'BUTTON')
                return { x: isOpen ? 60 : 30, y: 30, w: 60, h: 20 }
            return { x: 20, y: 20, w: isOpen ? 300 : 100, h: isOpen ? 200 : 60 }
        }
        const m = await mount('layout.mdx', 'Details')
        const card = m.one('.card')
        await click(m.one('button'))
        await m.frames(0.1)
        const grown = Number.parseFloat(card.style.scale)
        expect(grown).toBeGreaterThan(100 / 300)
        expect(grown).toBeLessThan(1)
        // the button undoes the scale of the card
        expect(
            Number.parseFloat(m.one('button').style.scale) * grown
        ).toBeCloseTo(1, 3)
        await m.frames(1)
        expect(card.style.scale).toBe('')
        await m.unmount()
    })

    it('each tile starts a little after the one before it', async () => {
        boxOf = (element) =>
            element.closest('.wide') && element.tagName === 'LI'
                ? { ...rows(element), x: 220 }
                : rows(element)
        const m = await mount('layout.mdx', 'Board', {
            names: ['a', 'b', 'c'],
            isCalm: true,
        })
        expect(m.all('li').map(top)).toEqual([60, 110, 160])
        await m.unmount()
    })

    it('`update` says how the motion ended', async () => {
        boxOf = (element) =>
            element.tagName === 'I'
                ? {
                      ...SQUARE,
                      x:
                          element.parentElement!.style.textAlign === 'right'
                              ? 200
                              : 20,
                  }
                : SQUARE
        const m = await mount('layout.mdx', 'Settings')
        const knob = m.one('i')
        await click(m.one('button'))
        await m.frames(0.1)
        between(left(knob), 20, 200)
        await click(m.one('button'))
        expect(knob.title).toBe('interrupted')
        await m.frames(1)
        expect(left(knob)).toBe(20)
        expect(knob.title).toBe('ended')
        await m.unmount()
    })

    it('what late data pushes aside moves', async () => {
        boxOf = (element) =>
            element.tagName === 'FOOTER'
                ? {
                      ...SQUARE,
                      y: element.parentElement!.querySelector('p') ? 200 : 20,
                  }
                : SQUARE
        let arrive!: (news: string) => void
        const news = new Promise<string>((done) => {
            arrive = done
        })
        const m = await mount('layout.mdx', 'Feed', { load: () => news })
        expect(m.all('p').length).toBe(0)
        const footer = m.one('footer')
        await act(() => arrive('Rain'))
        expect(m.one('p').textContent).toBe('Rain')
        await m.frames(0.1)
        between(top(footer), 20, 200)
        await m.frames(1)
        expect(top(footer)).toBe(200)
        await m.unmount()
    })

    it('the focus is moved as the surface opens', async () => {
        const m = await mount('layout.mdx', 'Detail')
        expect(document.activeElement).toBe(m.one('button'))
        await m.unmount()
    })
})

describe('shared-elements.mdx', () => {
    beforeEach(() => {
        // the CSS of the page: an inline element cannot be moved
        const css = document.createElement('style')
        css.textContent = 'span, img { display: block }'
        document.body.append(css)
    })

    it('the underline goes to the tab that is picked', async () => {
        boxOf = (element) => {
            const tab = element.closest('button')
            const at = tab ? place(tab) : 0
            return { x: 20 + 100 * at, y: 20, w: 90, h: 4 }
        }
        const m = await mount('shared-elements.mdx')
        const tabs = m.all('button')
        expect(left(m.one('.underline'))).toBe(20)
        await click(tabs[2]!)
        expect(tabs[2]!.contains(m.one('.underline'))).toBe(true)
        expect(left(m.one('.underline'))).toBe(20)
        await m.frames(0.1)
        between(left(m.one('.underline')), 20, 220)
        await m.frames(1.5)
        expect(left(m.one('.underline'))).toBe(220)
        await m.unmount()
    })

    it('a card opens into its detail, and comes back', async () => {
        boxOf = (element) =>
            element.closest('.detail')
                ? { x: 200, y: 100, w: 400, h: 300 }
                : { x: 20, y: 20, w: 100, h: 75 }
        const cards = ['a', 'b'].map((id) => ({
            id,
            title: `Card ${id}`,
            image: `${id}.png`,
        }))
        const m = await mount('shared-elements.mdx', 'Cards', { cards })
        await click(m.all('.card')[0]!)
        expect(m.all('.card').length).toBe(1)
        const detail = m.one('.detail')
        expect(detail.querySelector('h2')!.textContent).toBe('Card a')
        await m.frames(0.1)
        between(left(detail), 20, 200)
        await m.frames(2)
        expect(left(detail)).toBe(200)

        await click(m.one('.detail button'))
        expect(m.all('.card').length).toBe(2)
        await m.frames(0.1)
        expect(m.one('.detail'), 'it is there until the card is back').toBe(
            detail
        )
        between(left(m.all('.card')[0]!), 20, 200)
        await m.frames(2)
        expect(m.all('.detail').length).toBe(0)
        expect(left(m.all('.card')[0]!)).toBe(20)
        // jsdom does not compute `translateY(0px)` to a matrix, as a browser does
        await m.unmount(['ANI_DEV_LAYOUT_ANCESTOR_TRANSFORM'])
    })
})

describe('presence.mdx', () => {
    it('the toast comes in, and leaves before it goes', async () => {
        const m = await mount('presence.mdx')
        const button = m.one('button')
        await click(button)
        expect(opacity(m.one('p'))).toBe(0)
        await m.frames(1.5)
        const toast = m.one('p')
        await click(button)
        await m.frames(0.05)
        expect(m.one('p')).toBe(toast)
        expect(opacity(toast)).toBeGreaterThan(0)
        expect(opacity(toast)).toBeLessThan(1)
        await click(button)
        await m.frames(1.5)
        expect(m.one('p'), 'the exit was turned back').toBe(toast)
        await click(button)
        await m.frames(1.5)
        expect(m.all('p').length).toBe(0)
        await m.unmount()
    })

    it('the dialog comes in from what `initial` says', async () => {
        const m = await mount('presence.mdx', 'Dialog')
        const dialog = m.one('[role="dialog"]')
        expect(dialog.inert).not.toBe(true)
        await m.frames(1.5)
        await m.unmount()
    })

    it('a row that is pressed leaves, and the others close up at once', async () => {
        boxOf = (element) =>
            element.tagName === 'LI' && element.style.position !== 'absolute'
                ? { x: 20, y: 60 + 50 * place(element), w: 200, h: 40 }
                : { x: 20, y: 60, w: 200, h: 40 }
        const m = await mount('presence.mdx', 'List')
        const [a, b] = m.all('li') as [HTMLElement, HTMLElement]
        await click(a)
        expect(m.all('li').length).toBe(3)
        expect(a.style.position).toBe('absolute')
        await m.frames(0.1)
        between(top(b), 60, 110)
        await m.frames(1.5)
        expect(m.all('li').length).toBe(2)
        expect(top(b)).toBe(60)
        await m.unmount()
    })

    it('the slide that leaves hears which way it went', async () => {
        const m = await mount('presence.mdx', 'Slides')
        const [previous, next] = m.all('button') as [HTMLElement, HTMLElement]
        const classes = () => m.all('li div').map((div) => div.className)
        await click(next)
        expect(classes()).toEqual(['slide to-left', 'slide'])
        await m.frames(1.5)
        expect(m.one('li div').textContent).toBe('2')
        await click(previous)
        expect(classes().sort()).toEqual(['slide', 'slide to-right'])
        await m.unmount()
    })

    it('an exit of its own ends as the transition does, or by its limit', async () => {
        const m = await mount('presence.mdx', 'Screen')
        const button = m.one('button')
        await click(button)
        await click(button)
        const dialog = m.one('[role="dialog"]')
        expect(dialog.dataset.leaving).toBe('true')
        await m.frames(0.3)
        await act(() =>
            dialog.dispatchEvent(new Event('transitionend', { bubbles: true }))
        )
        expect(m.all('[role="dialog"]').length).toBe(0)
        await click(button)
        await click(button)
        await m.frames(0.4)
        expect(m.all('[role="dialog"]').length).toBe(1)
        await m.frames(0.2)
        expect(m.all('[role="dialog"]').length).toBe(0)
        await m.unmount()
    })
})

describe('direct-manipulation.mdx', () => {
    it('the card is under the finger, and lands where it was', async () => {
        const m = await mount('direct-manipulation.mdx')
        const card = m.one('.card')
        const finger = touch()
        await act(() => finger.down(card, 30, 30))
        for (let at = 50; at <= 90; at += 20) {
            await m.frames(0.016)
            await act(() => finger.move(card, at, 30))
        }
        await m.frames(0.016)
        expect(left(card)).toBeCloseTo(80, 0)
        await act(() => finger.up(card, 90, 30))
        await m.frames(1.5)
        expect(left(card)).toBe(20)
        await m.unmount()
    })

    it('a row that is dropped flies to its new place', async () => {
        boxOf = (element) =>
            element.tagName === 'LI'
                ? {
                      x: 20,
                      y: 56 * Number(element.style.order),
                      w: 200,
                      h: 56,
                  }
                : SQUARE
        const m = await mount('direct-manipulation.mdx', 'Shopping')
        const [water, bread, tea] = m.all('li') as [
            HTMLElement,
            HTMLElement,
            HTMLElement,
        ]
        const finger = touch()
        await act(() => finger.down(water, 30, 10))
        for (let y = 30; y <= 110; y += 20) {
            await m.frames(0.016)
            await act(() => finger.move(water, 30, y))
        }
        await m.frames(0.016)
        expect(top(water)).toBeCloseTo(100, 0)
        await act(() => finger.up(water, 30, 110))
        expect([water, bread, tea].map((row) => row.style.order)).toEqual([
            '2',
            '0',
            '1',
        ])
        await m.frames(0.032)
        between(top(bread), 0, 56)
        expect(top(water)).toBeGreaterThan(90)
        await m.frames(1.5)
        expect([water, bread, tea].map(top)).toEqual([112, 0, 56])
        await m.unmount()
    })
})
