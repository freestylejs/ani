// What an audit of the layout engine and its neighbours found drawn wrong,
// each as an application meets it: shared elements that fly from where they
// were not, or do not fly; a participant the engine cannot follow; an exit
// lifted out of the flow in every kind of containing block; the curve of a
// view transition; the click after a drag that ends outside its element; and
// a page that scrolls while elements are in flight, held or on their way home.
import { ani } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { Pan } from '@freestylejs/ani-gesture'
import {
    createLayoutGroup,
    type LayoutReport,
    retimeViewTransition,
} from '@freestylejs/ani-layout'
import { AnimatePresence, usePresence } from '@freestylejs/ani-react/layout'
import {
    type CSSProperties,
    createElement,
    type HTMLAttributes,
    useState,
} from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import {
    land,
    type PresenceContextValue,
    popStyle,
} from '../../../packages/binding/src/presence_binding'
import {
    CASES,
    NAMES,
    type Name,
    PARENT,
    play,
    type Step,
    steps,
    TRANSITIONS,
} from '../../../packages/layout/src/__tests__/scroll_run'
import type { Box } from '../../../packages/layout/src/geometry'
import { createContainer, expectClose, expectEqual } from './assert'
import { silenceWarnings } from './layout_kit'

export const caseTimeouts: Record<string, number> = {
    LA5: 30_000,
    LA9: 30_000,
    LA11: 30_000,
    LA13: 30_000,
    LA20: 60_000,
}

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function make(css: string, parent: Element = createContainer()): HTMLElement {
    const element = document.createElement('div')
    element.style.cssText = css
    parent.append(element)
    return element
}
const boxOf = (element: Element): readonly number[] => {
    const { left, top, width, height } = element.getBoundingClientRect()
    return [left, top, width, height]
}
function expectBox(
    element: Element,
    box: readonly number[],
    eps: number,
    what: string
): void {
    const has = boxOf(element)
    if (has.some((x, i) => Math.abs(x - box[i]!) > eps))
        throw new Error(
            `${what}: drawn at ${has.map((x) => x.toFixed(1))}, not ${box.map((x) => x.toFixed(1))}`
        )
}
/** Writes what `popLayout` gives an element that leaves, as React does. */
function popOut(element: HTMLElement): void {
    const given: Record<string, string | number> = popStyle(
        element,
        {} as PresenceContextValue
    )
    const style = element.style as unknown as Record<string, string>
    for (const [key, value] of Object.entries(given))
        style[key] = typeof value === 'number' ? `${value}px` : value
    land(element)
}
function linearGroup() {
    const snaps: string[] = []
    const group = createLayoutGroup({
        transition: ani.curve({ duration: 0.4, ease: 'linear' }),
        onSnap: (_, why) => snaps.push(why),
    })
    return { group, snaps }
}
const SHEET = 'left: 300px; top: 100px; width: 200px; height: 200px;'

/** A view transition takes the curve it is given, and no other on top of it. */
export async function LA1(): Promise<string> {
    if (!document.startViewTransition) return 'no view transitions'
    const element = make(
        'position: absolute; left: 0; top: 0; width: 100px; height: 100px; background: red; view-transition-name: la1;'
    )
    const transition = document.startViewTransition(() => {
        element.style.left = '400px'
    })
    await transition.ready
    const count = retimeViewTransition(
        ani.curve({ duration: 0.4, ease: 'linear' })
    )
    if (count === 0) throw new Error('nothing was retimed')
    const running = document
        .getAnimations()
        .filter((one) =>
            (one.effect as KeyframeEffect).pseudoElement?.includes('(la1)')
        )
    for (const one of running) one.pause()
    const at = (part: number): number => {
        for (const one of running) one.currentTime = 400 * part
        const { transform } = getComputedStyle(
            document.documentElement,
            '::view-transition-group(la1)'
        )
        return new DOMMatrixReadOnly(transform).e
    }
    try {
        for (const part of [0, 0.25, 0.5, 0.75, 0.9999])
            expectClose(at(part), 400 * part, 0.5, `the group at ${part}`)
    } finally {
        transition.skipTransition()
        await transition.finished.catch(() => undefined)
    }
    return `${count} effects`
}

/** An exit lifted out of the flow stays where it is, whatever it is counted from. */
export function LA2(): string {
    const blocks: Record<string, string> = {
        plain: '',
        relative: 'position: relative',
        'size container': 'container-type: size',
        'inline-size container': 'container-type: inline-size',
        'content-visibility': 'content-visibility: auto',
        'contain: layout': 'contain: layout',
        'contain: style size': 'contain: style size',
        'backdrop-filter': 'backdrop-filter: blur(1px)',
        filter: 'filter: blur(0px)',
        'preserve-3d': 'transform-style: preserve-3d',
        'will-change: filter': 'will-change: filter',
        'will-change: opacity': 'will-change: opacity',
        'will-change: position': 'will-change: position',
        'will-change: contain': 'will-change: contain',
        'offset-path': 'offset-path: path("M0 0 L 1 0")',
        rotated: 'position: relative; rotate: 20deg',
        'rotated and scaled': 'rotate: -35deg; scale: 1.2 0.7',
        skewed: 'transform: skewX(15deg)',
        scaled: 'scale: 1.3 0.8',
        perspective: 'perspective: 400px',
        scrolled: 'position: relative; overflow: auto',
    }
    if ('currentCSSZoom' in document.documentElement) {
        blocks.zoomed = 'position: relative; zoom: 1.5'
        blocks['zoomed, not the block'] = 'zoom: 1.5'
    }
    const wrong: string[] = []
    for (const [name, css] of Object.entries(blocks)) {
        const outer = make(
            'position: absolute; left: 60px; top: 70px; width: 400px; height: 400px;'
        )
        const block = make(
            `margin: 31px 0 0 37px; width: 300px; height: 300px; border: 3px solid; padding: 5px; ${css}`,
            outer
        )
        const element = make('width: 90px; height: 40px; margin: 11px;', block)
        if (name === 'scrolled') {
            make('height: 2000px;', block)
            block.scrollTop = 33
        }
        const was = boxOf(element)
        popOut(element)
        try {
            expectBox(element, was, 0.2, name)
        } catch (error) {
            wrong.push((error as Error).message)
        }
        outer.remove()
    }
    if (wrong.length > 0) throw new Error(wrong.join('\n'))
    return `${Object.keys(blocks).length} blocks`
}

/** What a `::before` plays is not on its element. */
export async function LA3(): Promise<void> {
    const style = document.createElement('style')
    style.textContent = `
        @keyframes la3 { to { translate: 10px 0; } }
        .la3::before { content: ''; position: absolute; width: 4px; height: 4px; animation: la3 2s infinite alternate; }`
    document.head.append(style)
    const { group, snaps } = linearGroup()
    const element = make(
        'position: absolute; left: 0; top: 0; width: 80px; height: 80px;'
    )
    element.className = 'la3'
    group.add(element)
    await frame()
    const done = group.update(() => {
        element.style.left = '300px'
    })
    expectBox(element, [0, 0, 80, 80], 1, 'at the start')
    await done
    expectEqual(snaps, [])
    group.dispose()
    style.remove()
}

/** A child of a growing parent is drawn as it is, or said not to be. */
export async function LA4(): Promise<void> {
    const warnings = silenceWarnings()
    for (const [css, followed] of [
        ['translate: calc(5% + 10px) 4px', true],
        ['scale: 1.2', true],
        ['rotate: 30deg', false],
        ['zoom: 1.25', false],
    ] as const) {
        const { group, snaps } = linearGroup()
        const parent = make(
            'position: absolute; left: 20px; top: 20px; width: 91px; height: 117px;'
        )
        const child = make(`width: 126px; height: 143px; ${css}`, parent)
        group.add(parent)
        group.add(child)
        await frame()
        const was = boxOf(child)
        const done = group.update(() => {
            parent.style.width = '226px'
        })
        if (followed) {
            expectBox(child, was, 0.6, `${css}, at the start`)
            await sleep(150)
            expectBox(child, was, 0.6, `${css}, on its way`)
        }
        const report: LayoutReport = await done
        expectEqual(snaps, followed ? [] : ['unsupported'], css)
        expectEqual(report.snapped.length, followed ? 0 : 1, css)
        expectBox(child, was, 0.6, `${css}, at the end`)
        // a development build says why
        expectEqual(warnings.messages.splice(0).length > 0, !followed, css)
        group.dispose()
        parent.remove()
    }
    warnings.restore()
}

/** A scroll that ends with no word of it does not keep a shared element from flying. */
export async function LA5(): Promise<void> {
    // the card is moved back into view outside an update, which is warned of
    const said = silenceWarnings()
    try {
        for (const how of [
            'page shrinks',
            'scroller shrinks',
            'scroller opens',
        ]) {
            const { group, snaps } = linearGroup()
            const inner = how.startsWith('scroller')
            const around = make(
                inner
                    ? 'position: absolute; left: 0; top: 0; width: 400px; height: 400px; overflow: auto;'
                    : ''
            )
            const tall = make('height: 5000px; position: relative;', around)
            const card = make(
                'position: absolute; left: 10px; top: 20px; width: 80px; height: 80px;',
                tall
            )
            const removeCard = group.add(card, { layoutId: 'la5' })
            await group.update(() => undefined)
            const scroller = inner ? around : window
            if (how === 'scroller opens') {
                scroller.scrollTo({ top: 420, behavior: 'smooth' })
                await sleep(50)
                around.style.overflow = 'visible'
            } else {
                scroller.scrollTo(0, 3000)
                await sleep(300)
                tall.style.height = '1500px'
            }
            await sleep(600)
            card.style.top = `${(inner ? around.scrollTop : window.scrollY) + 60}px`
            await frame()
            const was = boxOf(card)
            const sheet = document.createElement('div')
            sheet.style.cssText = `position: fixed; ${SHEET}`
            const done = group.update(() => {
                removeCard()
                card.remove()
                document.body.append(sheet)
                group.add(sheet, { layoutId: 'la5' })
            })
            expectBox(sheet, was, 1, how)
            await done
            expectEqual(snaps, [], how)
            group.dispose()
            sheet.remove()
            around.remove()
            window.scrollTo(0, 0)
            await sleep(200)
        }
    } finally {
        said.restore()
    }
}

/** An element handed over from one of no size comes in where it is. */
export async function LA6(): Promise<void> {
    // nothing was on screen to fly from, which is warned of
    const said = silenceWarnings()
    try {
        for (const [how, gone] of [
            ['display: none', true],
            ['width: 0; height: 0', true],
            ['display: none', false],
        ] as const) {
            const { group } = linearGroup()
            const card = make(
                'position: absolute; left: 500px; top: 300px; width: 80px; height: 80px;'
            )
            const removeCard = group.add(card, { layoutId: 'la6' })
            await group.update(() => undefined)
            await group.update(() => {
                card.style.cssText += how
            })
            const sheet = make(`position: absolute; ${SHEET} display: none;`)
            const child = make(
                'position: absolute; left: 10px; top: 10px; width: 50px; height: 50px;',
                sheet
            )
            const done = group.update(() => {
                if (gone) {
                    removeCard()
                    card.remove()
                }
                sheet.style.display = ''
                group.add(sheet, { layoutId: 'la6' })
                group.add(child)
            })
            const what = `${how}, ${gone ? 'removed' : 'kept'}`
            expectBox(sheet, [300, 100, 200, 200], 1, what)
            expectBox(child, [310, 110, 50, 50], 1, `its child, ${what}`)
            await done
            expectBox(sheet, [300, 100, 200, 200], 1, `${what}, at the end`)
            group.dispose()
            card.remove()
            sheet.remove()
        }
    } finally {
        said.restore()
    }
}

/** The first thing a group is told may be that one element takes another's place. */
export async function LA7(): Promise<void> {
    const { group, snaps } = linearGroup()
    const card = make(
        'position: absolute; left: 500px; top: 300px; width: 80px; height: 80px;'
    )
    const removeCard = group.add(card, { layoutId: 'la7' })
    await frame()
    const sheet = make(`position: absolute; ${SHEET} display: none;`)
    const done = group.update(() => {
        removeCard()
        card.remove()
        sheet.style.display = ''
        group.add(sheet, { layoutId: 'la7' })
    })
    expectBox(sheet, [500, 300, 80, 80], 1, 'at the start')
    await done
    expectBox(sheet, [300, 100, 200, 200], 1, 'at the end')
    expectEqual(snaps, [])
    group.dispose()
}

/** A drag that ends outside its element clicks nothing around it, and the next click counts. */
export async function LA8(): Promise<void> {
    const around = make(
        'position: fixed; left: 0; top: 0; width: 600px; height: 600px;'
    )
    const element = make(
        'position: absolute; left: 100px; top: 100px; width: 80px; height: 60px; background: gray;',
        around
    )
    let clicks = 0
    around.addEventListener('click', () => clicks++)
    const said: string[] = []
    const pan = new Pan({
        onBegin: () => said.push('begin'),
        onEnd: () => said.push('end'),
    })
    pan.attach(element)
    for (const [x, y] of [
        [350, 330],
        [150, 130],
    ] as const) {
        said.length = clicks = 0
        await window.aniPointerInput('move', 120, 120)
        await window.aniPointerInput('down')
        for (let i = 1; i <= 6; i++)
            await window.aniPointerInput(
                'move',
                120 + ((x - 120) * i) / 6,
                120 + ((y - 120) * i) / 6
            )
        await window.aniPointerInput('up')
        await sleep(60)
        expectEqual(said, ['begin', 'end'])
        expectEqual(clicks, 0, `clicks of a drag to ${x}, ${y}`)
        await window.aniPointerInput('move', 400, 400)
        await window.aniPointerInput('down')
        await window.aniPointerInput('up')
        await sleep(60)
        expectEqual(clicks, 1, 'the next click')
    }
    pan.attach(null)
}

/** What an exit lifted out of the flow stands in: a style, and what is around that. */
const AROUND: Record<
    string,
    { css: string; top?: number; left?: number; wide?: boolean; outer?: string }
> = {
    plain: { css: '' },
    relative: { css: 'position: relative' },
    scrolled: {
        css: 'position: relative; overflow: auto; height: 150px',
        top: 60,
    },
    'scrolled, static': { css: 'overflow: auto; height: 150px', top: 60 },
    'right to left, scrolled': {
        css: 'position: relative; overflow: auto; height: 150px; direction: rtl',
        top: 60,
    },
    'right to left, scrolled sideways': {
        css: 'position: relative; overflow: auto; height: 150px; direction: rtl',
        top: 20,
        left: -40,
        wide: true,
    },
    table: { css: 'display: table; border-spacing: 4px; position: relative' },
    grid: {
        css: 'display: grid; grid-template-columns: 1fr 2fr; gap: 7px; position: relative; align-items: center; justify-items: end',
    },
    flex: {
        css: 'display: flex; position: relative; align-items: flex-end; justify-content: center; gap: 9px; flex-wrap: wrap',
    },
    zoomed: { css: 'position: relative; zoom: 1.5' },
    'zoomed, static': { css: 'zoom: 1.5' },
    'in a zoomed page': { css: 'position: relative', outer: 'zoom: 0.8' },
    // of one height, or it would move about its middle as the exit leaves it
    scaled: { css: 'scale: 1.3 0.7; height: 200px' },
    rotated: { css: 'rotate: 15deg; position: relative; height: 200px' },
    fixed: { css: 'position: fixed; left: 30px; top: 40px' },
    contents: { css: 'display: contents; position: relative' },
    'size container': {
        css: 'container-type: size; width: 260px; height: 190px',
    },
    'inline size container': { css: 'container-type: inline-size' },
    vertical: { css: 'position: relative; writing-mode: vertical-rl' },
    bordered: {
        css: 'position: relative; border: 3px solid; border-left-width: 11px; padding: 6px',
    },
    columns: { css: 'columns: 2; position: relative' },
    inline: { css: 'display: inline; position: relative' },
    'inline block': { css: 'display: inline-block; position: relative' },
}
/** The style an exit has of its own. */
const LEAVING: Record<string, string> = {
    box: 'width: 60px; height: 30px; margin: 4px 0 0 6px',
    auto: 'padding: 3px; border: 1px solid',
    scaled: 'width: 60px; height: 30px; scale: 1.2; transform-origin: 0 0',
    turned: 'width: 60px; height: 30px; rotate: 20deg',
    fixed: 'position: fixed; left: 200px; top: 90px; width: 50px; height: 30px',
    absolute:
        'position: absolute; right: 12px; bottom: 9px; width: 50px; height: 30px',
    sticky: 'position: sticky; top: 0; width: 60px; height: 30px',
    inline: 'display: inline-block; width: 60px; height: 30px; vertical-align: middle',
    percent: 'width: 50%; height: 30px; max-width: 80px',
    limited: 'min-width: 120px; width: 40px; max-height: 25px; height: 60px',
    ratio: 'width: 60px; aspect-ratio: 2 / 1',
}

/** An exit lifted out of the flow stays where it is drawn, in every kind of parent. */
export async function LA9(): Promise<string> {
    const wrong: string[] = []
    let done = 0
    for (const [around, { css, top, left, wide, outer = '' }] of Object.entries(
        AROUND
    ))
        for (const [kind, own] of Object.entries(LEAVING)) {
            const page = make(
                `position: absolute; left: 31px; top: 47px; width: 400px; height: 420px; ${outer}`
            )
            const block = make(css, page)
            const rows = ['one', 'two', 'three'].map((text) => {
                const row = make(`break-inside: avoid; ${own}`, block)
                row.textContent = text
                return row
            })
            if (wide) make('width: 900px; height: 5px', block)
            if (top) make('height: 700px', block)
            if (top) block.scrollTop = top
            if (left) block.scrollLeft = left
            const row = rows[1]!
            // in two columns at once, it has no one place to stay in
            if (row.getClientRects().length > 1) {
                page.remove()
                continue
            }
            const was = boxOf(row)
            popOut(row)
            done++
            try {
                expectBox(row, was, 0.6, `${around} / ${kind}`)
            } catch (error) {
                wrong.push((error as Error).message)
            }
            page.remove()
        }
    if (wrong.length > 0) throw new Error(wrong.join('\n'))
    return `${done} exits`
}

/** One that leaves while it still comes in is lifted from where it is drawn. */
export async function LA10(): Promise<string> {
    const ways: Record<string, Keyframe[]> = {
        translate: [{ translate: '-300px 40px' }, { translate: '0px 0px' }],
        transform: [
            { transform: 'translateX(-300px) scale(0.5)' },
            { transform: 'none' },
        ],
        scale: [{ scale: '0.2' }, { scale: '1' }],
    }
    const wrong: string[] = []
    for (const [name, frames] of Object.entries(ways))
        for (const moving of ['itself', 'the list']) {
            const list = make(
                'position: absolute; left: 340px; top: 60px; width: 300px; height: 300px;'
            )
            const row = make('width: 120px; height: 40px;', list)
            make('width: 120px; height: 40px;', list)
            const rest = boxOf(row)
            // slow, so that it hardly moves between the two reads compared here,
            // and a third of a second on is still far from where it began
            const running = (moving === 'itself' ? row : list).animate(frames, {
                duration: 12_000,
                easing: 'linear',
            })
            running.currentTime = 5000
            await sleep(350)
            popOut(row)
            running.cancel()
            try {
                expectBox(row, rest, 0.6, `${name} of ${moving}`)
            } catch (error) {
                wrong.push((error as Error).message)
            }
            list.remove()
        }
    if (wrong.length > 0) throw new Error(wrong.join('\n'))
    return `${Object.keys(ways).length * 2} exits`
}

/**
 * Every landing ends: its element rests and the clock stops, whatever the
 * browser's rounding says of a place that is measured again on the way.
 */
export async function LA11(): Promise<string> {
    let seed = 7
    const random = () => {
        seed = (seed * 48271) % 2147483647
        return seed / 2147483647
    }
    const int = (from: number, to: number) =>
        Math.round(from + random() * (to - from))
    const wrong: string[] = []
    const rounds = 250
    for (let round = 0; round < rounds; round++) {
        const { clock, frame: step, frames } = createManualClock()
        const group = createLayoutGroup({
            clock,
            reducedMotion: 'ignore',
            transition:
                round % 2
                    ? ani.spring({ duration: 0.4, bounce: 0.2 })
                    : ani.curve({ duration: 0.4, ease: 'inOut' }),
        })
        const page = make(
            `position: absolute; left: ${int(0, 40)}px; top: ${int(0, 40)}px; width: 700px; display: flex; flex-wrap: wrap; gap: 8px;`
        )
        const size = () =>
            `width: ${int(40, 260)}px; height: ${int(30, 200)}px;`
        const cards = [0, 1, 2].map(() => make(size(), page))
        const inner = make(size(), cards[0])
        for (const one of [...cards, inner]) group.add(one)
        void group.update(() => undefined)
        step(16)
        const all = [...cards, inner]
        // what is inside a card is not held while the card is, nor the reverse
        const held = round % 4 < 2 ? cards : [inner, cards[1]!, cards[2]!]
        const landings: Promise<unknown>[] = []
        for (let turn = 0; turn < 3; turn++) {
            const one = held[int(0, 2)]!
            const hold = group.take(one)
            hold.move({ x: int(-120, 120), y: int(-120, 120) })
            step(16)
            landings.push(hold.release({ x: int(-400, 400), y: 0 }))
            for (let change = 0; change < 2; change++) {
                frames(int(0, 6))
                void group.update(() => {
                    const other = all[int(0, 3)]!
                    if (int(0, 1)) other.style.height = `${int(30, 200)}px`
                    else other.style.marginLeft = `${int(0, 90)}px`
                })
            }
        }
        frames(300)
        const { holds, tracks } = group.stats
        if (holds + tracks > 0)
            wrong.push(`${round}: ${holds} holds, ${tracks} tracks left`)
        else await Promise.all(landings)
        const posed = all.filter(({ style }) => style.translate || style.scale)
        if (posed.length > 0) wrong.push(`${round}: a pose is left`)
        group.dispose()
        page.remove()
    }
    if (wrong.length > 0) throw new Error(wrong.join('\n'))
    return `${rounds} layouts`
}

/**
 * A box that closes does not jump when what it closes to changes by less than
 * a pixel: it is drawn many times that size, and the change with it.
 */
export async function LA12(): Promise<string> {
    let worst = 0
    const wrong: string[] = []
    for (const [from, to] of [
        [600, 20],
        [200, 100],
        [400, 8],
    ] as const)
        for (const side of ['width', 'height'] as const)
            for (const origin of ['0 0', '50% 50%'])
                for (const change of [0.3, 0.5, 0.9, -0.9]) {
                    const { clock, frames } = createManualClock()
                    const group = createLayoutGroup({
                        clock,
                        reducedMotion: 'ignore',
                        transition: ani.curve({
                            duration: 0.4,
                            ease: 'linear',
                        }),
                    })
                    const box = make(
                        `position: absolute; left: 20px; top: 20px; width: 60px; height: 60px; transform-origin: ${origin}; ${side}: ${from}px;`
                    )
                    group.add(box)
                    void group.update(() => undefined)
                    void group.update(() => {
                        box.style[side] = `${to}px`
                    })
                    frames(4)
                    const was = boxOf(box)
                    void group.update(() => {
                        box.style[side] = `${to + change}px`
                    })
                    const jump = Math.max(
                        ...boxOf(box).map((x, i) => Math.abs(x - was[i]!))
                    )
                    worst = Math.max(worst, jump)
                    // a change of less than `threshold` is let through at once;
                    // sizes are laid out to 1/64 px, and that is drawn larger too
                    if (jump > Math.max(1, 0.5 + from / to / 32))
                        wrong.push(
                            `${side} ${from} to ${to}, ${change} on the way: ${jump.toFixed(1)} px`
                        )
                    frames(60)
                    if (group.stats.tracks > 0) wrong.push(`${from}: no end`)
                    group.dispose()
                    box.remove()
                }
    if (wrong.length > 0) throw new Error(wrong.join('\n'))
    return `at most ${worst.toFixed(2)} px`
}

/** Rows that leave by `popLayout`, as a page has them. */
function exits(
    ids: readonly string[],
    rowOf: (id: string, isPresent: boolean) => HTMLAttributes<HTMLDivElement>,
    className = ''
) {
    const host = make(
        'position: absolute; left: 30px; top: 20px; width: 300px;'
    )
    host.className = className
    const Row = ({ id }: { readonly id: string }) => {
        const { ref, style, isPresent } = usePresence(
            { enter: { opacity: 1 }, exit: { opacity: 0 } },
            { transition: ani.curve({ duration: 5, ease: 'linear' }) }
        )
        const own = rowOf(id, isPresent)
        return createElement('div', {
            ...own,
            ref,
            id,
            style: { ...own.style, ...style },
        })
    }
    let set: (shown: readonly string[]) => void = () => undefined
    let setMode: (mode: 'sync' | 'popLayout') => void = () => undefined
    const List = () => {
        const [shown, setShown] = useState(ids)
        const [mode, to] = useState<'sync' | 'popLayout'>('popLayout')
        set = setShown
        setMode = to
        return createElement(
            AnimatePresence,
            { mode, initial: false },
            shown.map((id) => createElement(Row, { key: id, id }))
        )
    }
    const root = createRoot(host)
    flushSync(() => root.render(createElement(List)))
    return {
        host,
        row: (id: string) => host.querySelector<HTMLElement>(`#${id}`)!,
        show: (...shown: string[]) => flushSync(() => set(shown)),
        mode: (mode: 'sync' | 'popLayout') => flushSync(() => setMode(mode)),
        dispose: () => {
            root.unmount()
            host.remove()
        },
    }
}
function sheetOf(css: string): HTMLStyleElement {
    const sheet = document.createElement('style')
    sheet.textContent = css
    document.head.append(sheet)
    return sheet
}

/** A row that leaves keeps the CSS transitions of its own, there and back. */
export async function LA13(): Promise<string> {
    const sheet = sheetOf(`
        .la13 > * { height: 40px; transition: background-color 2s linear; background-color: rgb(0, 0, 0); }
        .la13 > .leaves { background-color: rgb(200, 0, 0); }`)
    const list = exits(
        ['a', 'b', 'c'],
        (_, isPresent) => ({ className: isPresent ? '' : 'leaves' }),
        'la13'
    )
    const red = () =>
        Number(/\d+/.exec(getComputedStyle(list.row('b')).backgroundColor)?.[0])
    await frame()
    list.show('a', 'c')
    await frame()
    if (red() > 60) throw new Error(`it starts at ${red()} of 200`)
    await sleep(600)
    const half = red()
    if (half < 30 || half > 170) throw new Error(`on its way at ${half}`)
    list.show('a', 'b', 'c')
    const back = red()
    await frame()
    if (Math.abs(back - half) > 25 || red() < half - 60)
        throw new Error(`back from ${half} at ${back}, then ${red()}`)
    list.dispose()
    sheet.remove()
    return `${half} of 200 as it turned back`
}

/** What stays does not start its CSS animation again as another is lifted out. */
export async function LA14(): Promise<string> {
    const sheet = document.createElement('style')
    sheet.textContent = `
        @keyframes la14 { from { translate: 200px; } }
        .la14 > :last-child { animation: la14 300ms linear; }
        .la14 > :nth-last-child(2) { animation: la14 4s linear; }
    `
    document.head.append(sheet)
    const list = make(
        'position: absolute; left: 40px; top: 20px; width: 300px;'
    )
    list.className = 'la14'
    const rows = ['a', 'b', 'c', 'd'].map(() => make('height: 30px;', list))
    await sleep(600)
    const [, leaves, slow, over] = rows as [
        HTMLElement,
        HTMLElement,
        HTMLElement,
        HTMLElement,
    ]
    const was = [boxOf(slow)[0]!, boxOf(over)[0]!] as const
    popOut(leaves)
    for (let i = 0; i < 3; i++) {
        // it goes on, 50 px a second
        const now = boxOf(slow)[0]!
        if (now > was[0] + 0.1 || now < was[0] - 25)
            throw new Error(`one on its way: ${was[0]} to ${now}`)
        expectClose(boxOf(over)[0]!, was[1], 0.01, 'one that was over')
        await frame()
    }
    sheet.remove()
    list.remove()
    return 'both as they were'
}

/** An exit turned back is in the flow at once, also under `transition: all`. */
export async function LA15(): Promise<string> {
    const own: Record<string, string> = {
        margin: 'margin: 12px 0 0 9px; width: 120px;',
        percent: 'width: 50%; padding: 7px;',
        offset: 'position: relative; left: 14px; top: 3px; width: 120px;',
        important: 'width: 120px; transition: all 400ms linear 0s !important;',
    }
    const ids = Object.keys(own)
    const sheet =
        sheetOf(`.la15 > * { height: 40px; transition: all 400ms linear; }
        ${ids.map((id) => `.la15 > #${id} { ${own[id]} }`).join('\n')}`)
    const list = exits(ids, () => ({}), 'la15')
    const wrong: string[] = []
    for (const id of ids) {
        const was = boxOf(list.row(id))
        for (const shown of [ids.filter((one) => one !== id), ids]) {
            list.show(...shown)
            await frame()
            await frame()
            try {
                expectBox(list.row(id), was, 0.6, `${id} of ${shown}`)
            } catch (error) {
                wrong.push((error as Error).message)
            }
        }
    }
    list.dispose()
    sheet.remove()
    if (wrong.length > 0) throw new Error(wrong.join('\n'))
    return `${ids.length} exits turned back`
}

/**
 * What a rule that counts children plays on those that stay goes on as another
 * is lifted out, and the page is told nothing of it.
 */
export async function LA16(): Promise<string> {
    const sheet = sheetOf(`
        @keyframes la16 { from { translate: 0px; } to { translate: 400px; } }
        .la16 > * { height: 30px; }
        .la16.moved > :last-child { transition: translate 4s linear; translate: 400px; }
        .la16 > :nth-last-child(2) { animation: la16 4s linear infinite; }
        .la16.held > * { animation-play-state: paused; }
        .la16 > :nth-last-child(3) { animation: la16 200ms linear both; }
        .la16 > :nth-last-child(4)::before { content: ''; animation: la16 4s linear; }`)
    const list = exits(
        ['leaves', 'before', 'over', 'loop', 'moves'],
        () => ({}),
        'la16'
    )
    const { host, row } = list
    // and one in a shadow tree, by its part
    const inner = document.createElement('span')
    inner.setAttribute('part', 'dot')
    inner.style.display = 'block'
    const card = document.createElement('span')
    card.className = 'la16-card'
    card.attachShadow({ mode: 'open' }).append(inner)
    row('moves').append(card)
    sheet.textContent +=
        '.la16.moved > :last-child .la16-card::part(dot) { transition: translate 4s linear; translate: 400px; }'
    // a transition starts from a style that was there
    await frame()
    await frame()
    host.classList.add('moved')
    await sleep(500)
    host.classList.add('held')
    await frame()
    await frame()
    const told: string[] = []
    for (const type of ['run', 'start', 'end', 'cancel'])
        for (const kind of ['animation', 'transition'])
            host.addEventListener(kind + type, (event) =>
                told.push(`${event.type} of ${(event.target as Element).id}`)
            )
    const times = () => {
        const [dot] = inner.getAnimations()
        return [
            ...['before', 'over', 'loop', 'moves'].map(
                (id) => row(id).getAnimations({ subtree: true })[0]
            ),
            dot,
        ].map((one) => Number(one?.currentTime ?? Number.NaN))
    }
    const was = times()
    const at = boxOf(row('moves'))[0]!
    const began = performance.now()
    list.show('before', 'over', 'loop', 'moves')
    const wrong: string[] = []
    const check = (when: string) => {
        const late = performance.now() - began + 60
        for (const [i, now] of times().entries())
            if (!(now >= was[i]! - 1 && now <= was[i]! + late))
                wrong.push(`${when}, ${i}: from ${was[i]} to ${now}`)
        const now = boxOf(row('moves'))[0]!
        if (now < at - 1 || now > at + late / 10 + 1)
            wrong.push(`${when}: drawn at ${at}, then ${now}`)
    }
    check('at once')
    await sleep(300)
    check('later')
    const held = times()[2]!
    if (Math.abs(held - was[2]!) > 1)
        wrong.push(`one that is held: ${was[2]} to ${held}`)
    host.classList.remove('held')
    await sleep(200)
    if (times()[2]! < was[2]! + 50) wrong.push('the one held never runs again')
    if (told.length > 0) wrong.push(told.join(', '))
    list.dispose()
    sheet.remove()
    if (wrong.length > 0) throw new Error(wrong.join('\n'))
    return `${was.length} went on`
}

/** An exit turned back has the page's own margins and offsets again. */
export async function LA17(): Promise<string> {
    const own: Record<string, CSSProperties> = {
        longhand: { marginBottom: 8 },
        two: { marginTop: 5, marginLeft: 9 },
        none: { margin: 0 },
        text: { margin: '0px', marginBottom: '0px' },
        shorthand: { margin: '3px 0 8px 2px' },
        logical: { marginInlineStart: 12, marginBlock: 4 },
        // of a margin and a logical one the later counts
        centred: { margin: 0, marginInline: 'auto', width: 200 },
        start: { margin: 8, marginInlineStart: 24 },
        end: { margin: '0 auto', marginBlockEnd: 12, width: 200 },
        edges: { position: 'relative', inset: 0, insetInlineStart: 10 },
        inset: { position: 'relative', inset: '3px auto auto 14px' },
        offset: { position: 'relative', left: 14, top: 3 },
        size: { width: 120, boxSizing: 'content-box', padding: 4 },
    }
    const ids = Object.keys(own)
    // a margin by the sheet, which one that is lost would bring out
    const sheet = sheetOf('.la17 > * { height: 20px; margin: 6px; }')
    const list = exits(ids, (id) => ({ style: own[id]! }), 'la17')
    const wrong: string[] = []
    const was = ids.map((id) => boxOf(list.row(id)))
    const css = ids.map((id) => list.row(id).style.cssText)
    for (const id of ids) {
        list.show(...ids.filter((one) => one !== id))
        await frame()
        try {
            expectBox(list.row(id), was[ids.indexOf(id)]!, 0.6, `${id} leaves`)
        } catch (error) {
            wrong.push((error as Error).message)
        }
        list.show(...ids)
        await frame()
        for (const [i, one] of ids.entries()) {
            const now = boxOf(list.row(one))
            if (now.some((x, k) => Math.abs(x - was[i]![k]!) > 0.1))
                wrong.push(`${one} at ${now}, not ${was[i]}, after ${id}`)
        }
        const now = list.row(id).style
        for (const name of css[ids.indexOf(id)]!.matchAll(/([\w-]+):/g))
            if (now.getPropertyValue(name[1]!) === '')
                wrong.push(`${id} without its ${name[1]}: ${now.cssText}`)
    }
    list.dispose()
    sheet.remove()
    if (wrong.length > 0) throw new Error(wrong.join('\n'))
    return `${ids.length} styles`
}

/**
 * An exit touches nothing but what leaves: no child comes or goes for its
 * measure, a scroll-driven animation follows its scroller, one that was over
 * runs when a rule starts it again, and an item inside the one that leaves has
 * its own transitions. One of a percent size keeps the size it had.
 */
export async function LA18(): Promise<string> {
    const sheet = sheetOf(`
        @keyframes la18 { from { width: 0px; } to { width: 100px; } }
        .la18 { padding: 16px; }
        .la18 > * { height: 30px; }
        .la18 > :last-child { animation: la18 100ms linear both; }
        .la18.again > :last-child { animation: la18 4s linear both; }
        .la18-bar { position: fixed; animation: la18 linear both; animation-timeline: scroll(root); }
        .la18-in { width: 200px; transition: width 1s linear; }
        .la18-in.out { width: 0px; }`)
    const tall = make('height: 4000px; width: 10px;')
    const bar = make('')
    bar.className = 'la18-bar'
    const Inner = () => {
        const { ref, style, isPresent } = usePresence(
            { enter: { opacity: 1 }, exit: { opacity: 0 } },
            { transition: ani.curve({ duration: 5, ease: 'linear' }) }
        )
        return createElement('i', {
            ref,
            className: `la18-in${isPresent ? '' : ' out'}`,
            style: { display: 'block', ...style },
        })
    }
    const list = exits(
        ['wide', 'around', 'last'],
        (id) => ({
            style: id === 'wide' ? { minWidth: '100%' } : {},
            children: id === 'around' && createElement(Inner),
        }),
        'la18'
    )
    const { host, row } = list
    const wrong: string[] = []
    const scrolled = async (top: number) => {
        window.scrollTo(0, top)
        await frame()
        await frame()
        await frame()
        return bar.getBoundingClientRect().width
    }
    const driven = CSS.supports('animation-timeline: scroll()')
    const far = await scrolled(900)
    await scrolled(300)
    await sleep(150)
    let children = 0
    const watch = new MutationObserver((records) => {
        children += records.length
    })
    watch.observe(host, { childList: true, subtree: true })

    const wide = boxOf(row('wide'))
    list.show('around', 'last')
    expectBox(row('wide'), wide, 0.1, 'of a percent size')
    await frame()

    const inner = row('around').firstElementChild!
    list.show('last')
    await sleep(300)
    const width = inner.getBoundingClientRect().width
    if (width < 20 || width > 180)
        wrong.push(`the one inside is ${width} wide on its way from 200 to 0`)

    host.classList.add('again')
    await frame()
    await sleep(200)
    const again = row('last').getAnimations()[0]
    if (again?.playState !== 'running')
        wrong.push(`the one that runs again is ${again?.playState}`)

    if (driven) {
        const now = await scrolled(900)
        if (Math.abs(now - far) > 0.5)
            wrong.push(`the bar is ${now} wide, not ${far}`)
    }
    watch.disconnect()
    if (children > 0) wrong.push(`${children} changes of children`)
    window.scrollTo(0, 0)
    list.dispose()
    for (const one of [tall, bar, sheet]) one.remove()
    if (wrong.length > 0) throw new Error(wrong.join('\n'))
    return driven ? 'with a scroll-driven one' : 'without a scroll-driven one'
}

/**
 * What leaves stays where it is drawn, in a parent that its children place too:
 * as another comes in for it, as it goes alone, and as two go at once. What is
 * scrolled to its end stays there.
 */
export async function LA19(): Promise<string> {
    const parents: Record<string, string> = {
        plain: 'width: 300px',
        'centered by a transform':
            'position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%)',
        'centered by margins':
            'position: absolute; inset: 0; margin: auto; width: fit-content; height: fit-content',
        'at the end of the page': 'position: fixed; right: 10px; bottom: 10px',
        'centered children':
            'position: relative; width: 300px; height: 300px; display: flex; flex-direction: column; align-items: center; justify-content: center',
        'centered and scaled':
            'position: absolute; left: 50%; top: 50%; translate: -50% -50%; scale: 1.5 0.8',
        'centered and turned':
            'position: absolute; left: 50%; top: 50%; translate: -50% -50%; rotate: 30deg',
        'centered lines': 'width: 300px; text-align: center; line-height: 1.5',
    }
    const wrong: string[] = []
    const size = (id: string): CSSProperties =>
        ['d', 'e'].includes(id)
            ? { width: 120, height: 90 }
            : { width: 80.4, height: 40.3 }
    for (const [name, css] of Object.entries(parents))
        for (const [how, shown, left] of [
            ['one for one', ['a', 'x', 'c'], ['b']],
            ['a larger one', ['a', 'd', 'c'], ['b']],
            ['alone', ['a', 'c'], ['b']],
            ['two', ['c'], ['a', 'b']],
            ['all for one', ['e'], ['a', 'b', 'c']],
            ['all', [], ['a', 'b', 'c']],
        ] as const) {
            const list = exits(['a', 'b', 'c'], (id) => ({ style: size(id) }))
            list.host.style.cssText = css
            const was = left.map((id) => boxOf(list.row(id)))
            list.show(...shown)
            for (const when of ['at once', 'a frame later']) {
                for (const [i, id] of left.entries())
                    try {
                        expectBox(
                            list.row(id),
                            was[i]!,
                            0.2,
                            `${name}, ${how}, ${id} ${when}`
                        )
                    } catch (error) {
                        wrong.push((error as Error).message)
                    }
                await frame()
            }
            list.dispose()
        }

    const ids = Array.from({ length: 12 }, (_, i) => `r${i}`)
    for (const swapped of ['r11', 'r1']) {
        const list = exits(ids, () => ({ style: { height: 40 } }))
        const { host } = list
        host.style.cssText =
            'position: relative; width: 200px; height: 200px; overflow: auto'
        host.scrollTop = 1000
        const end = host.scrollTop
        const box = boxOf(list.row(swapped))
        // told of the scroll above
        await frame()
        await frame()
        let scrolls = 0
        host.addEventListener('scroll', () => scrolls++)
        list.show(...ids.map((id) => (id === swapped ? 'new' : id)))
        await frame()
        await frame()
        if (host.scrollTop !== end || scrolls > 0)
            wrong.push(
                `${swapped} for another: scrolled from ${end} to ${host.scrollTop}, ${scrolls} events`
            )
        try {
            expectBox(list.row(swapped), box, 0.2, `${swapped} at the end`)
        } catch (error) {
            wrong.push((error as Error).message)
        }
        list.dispose()
    }

    // what scrolls is empty after the change, and does not tell its scale
    const rows = ['a', 'b', 'c', 'd']
    const emptied = exits(rows, () => ({
        style: { height: 40, flexShrink: 0 },
    }))
    emptied.host.style.cssText =
        'position: relative; display: flex; flex-direction: column-reverse; width: 200px; max-height: 100px; overflow: auto; scale: 0.5'
    emptied.host.scrollTop = -1000
    const from = emptied.host.scrollTop
    const were = rows.map((id) => boxOf(emptied.row(id)))
    emptied.show()
    const scrolled = (emptied.host.scrollTop - from) * 0.5
    for (const [i, id] of rows.entries())
        try {
            const [x, y, width, height] = were[i]!
            expectBox(
                emptied.row(id),
                [x!, y! - scrolled, width!, height!],
                0.2,
                `${id} of an emptied scroller`
            )
        } catch (error) {
            wrong.push((error as Error).message)
        }
    emptied.dispose()

    // the mode changes as one is on its way out
    const turned = exits(['a', 'b'], () => ({ style: size('a') }))
    turned.host.style.cssText = parents['centered by a transform']!
    turned.mode('sync')
    turned.show('a')
    await frame()
    const stood = boxOf(turned.row('b'))
    turned.mode('popLayout')
    for (const when of ['at once', 'a frame later']) {
        try {
            expectBox(turned.row('b'), stood, 0.2, `lifted on its way, ${when}`)
        } catch (error) {
            wrong.push((error as Error).message)
        }
        await frame()
    }
    turned.dispose()

    // one that is fixed does not go along as the page gets shorter
    let high = 3000
    const fixed = exits(['a', 'b'], (id) => ({
        style:
            id === 'a'
                ? { height: high }
                : { position: 'fixed', left: 50, top: 60, ...size(id) },
    }))
    window.scrollTo(0, 2000)
    const before = window.scrollY
    const held = boxOf(fixed.row('b'))
    high = 40
    fixed.show('a')
    if (window.scrollY >= before) wrong.push('the page is as long as before')
    try {
        expectBox(fixed.row('b'), held, 0.2, 'a fixed one')
    } catch (error) {
        wrong.push((error as Error).message)
    }
    fixed.dispose()
    if (wrong.length > 0) throw new Error(wrong.join('\n'))
    return `${Object.keys(parents).length} parents`
}

/**
 * Nothing jumps as the page, or a scroller, scrolls while elements are in
 * flight, held or on their way home: the cases of the unit test
 * (`scroll_run.ts`), and random runs, on real layout and real rects.
 */
export async function LA20(): Promise<string> {
    const speeds = Object.values(TRANSITIONS)
    const wrong: string[] = []
    const middle = 500
    let runs = 0
    const run = (
        what: string,
        scroller: boolean,
        played: readonly Step[],
        speed: number
    ) => {
        const host = make(
            `overflow-anchor: none; ${scroller ? 'position: fixed; inset: 0; overflow: auto;' : 'position: absolute; left: 0; top: 0;'}`
        )
        const page = make(
            'position: relative; width: 1000px; height: 3000px;',
            host
        )
        const root = document.documentElement
        root.style.overflowAnchor = 'none'
        const element = {} as Record<Name, HTMLElement>
        for (const name of NAMES) {
            const parent = PARENT[name]
            element[name] = make(
                'position: absolute;',
                parent ? element[parent] : page
            )
        }
        const rect = (one: HTMLElement): Box => {
            const [x, y, w, h] = boxOf(one)
            return { x: x!, y: y!, w: w!, h: h! }
        }
        const found = play(
            {
                element,
                lay(layout, scrolled) {
                    for (const name of NAMES) {
                        const { x, y, w, h } = layout[name]
                        const top = PARENT[name] ? y : y + middle
                        Object.assign(element[name].style, {
                            left: `${x}px`,
                            top: `${top}px`,
                            width: `${w}px`,
                            height: `${h}px`,
                        })
                    }
                    if (scroller) host.scrollTop = middle + scrolled
                    else window.scrollTo(0, middle + scrolled)
                },
                rect,
                // what the engines round a place to, a few times over
                held: 0.1,
            },
            played,
            speeds[speed % 3]!
        )
        if (found.length > 0) wrong.push(`${what}: ${found[0]}`)
        runs += 1
        root.style.overflowAnchor = ''
        host.remove()
        window.scrollTo(0, 0)
    }
    for (const scroller of [false, true]) {
        const where = scroller ? 'a scroller' : 'the page'
        for (const [name, played] of CASES)
            for (const speed of speeds.keys())
                run(`${where}, ${name}, ${speed}`, scroller, played, speed)
        for (let seed = 0; seed < 150; seed++)
            run(`${where}, seed ${seed}`, scroller, steps(seed), seed)
    }
    if (wrong.length > 0) throw new Error(wrong.join('\n'))
    return `${runs} runs`
}
