// The Solid adapter in a real browser. What it does is React's: `SB5` plays
// the programs of `packages/solid/src/__tests__/homology` in both, side by
// side, where the page is laid out for real.
import { ani } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { reactPage } from '../../../packages/solid/src/__tests__/homology/react_page'
import {
    type Handles,
    type PageProps,
    programOf,
    seen,
} from '../../../packages/solid/src/__tests__/homology/scene'
import { solidPage } from '../../../packages/solid/src/__tests__/homology/solid_page'
import { createContainer, expectClose, expectEqual, frames } from './assert'
import {
    cardPage,
    dragPage,
    latePage,
    layoutPage,
    listPage,
    notesPage,
    open,
    rowsPage,
} from './solid_pages'

const until = async (done: () => boolean, name: string): Promise<void> => {
    for (let i = 0; i < 300; i++) {
        if (done()) return
        await frames(1)
    }
    throw new Error(`${name}: it never came`)
}
const opacityOf = (element: Element): number =>
    Number(getComputedStyle(element).opacity)

/** Rows that come later take the way of the others, in either engine. */
export async function SB1(): Promise<void> {
    for (const engine of [undefined, ani.browser]) {
        const page = rowsPage(engine)
        for (const count of [3, 6, 2]) {
            page.show(count)
            const rows = [...page.container.children]
            expectEqual(rows.length, count)
            await until(() => page.list.status === 'IDLE', `${count} rows`)
            await frames(2)
            expectEqual(page.list.value.length, count, 'as many items as rows')
            for (const row of rows)
                expectClose(
                    opacityOf(row),
                    open.opacity,
                    0.01,
                    `${engine ? 'browser' : 'frame'}, a row of ${count}`
                )
        }
        page.dispose()
    }
}

/** A box glides to where layout puts it; notes enter, move up and leave. */
export async function SB2(): Promise<void> {
    const page = layoutPage()
    const box = page.container.querySelector('[data-box]') as HTMLElement
    const at = () => box.getBoundingClientRect().left
    const start = at()
    await frames(2)
    page.show(200, ['a', 'b'])
    const [first, second] = page.container.querySelectorAll('p')
    expectClose(opacityOf(second!), 0.2, 0.01, 'a note as it enters')
    await frames(4)
    const middle = at() - start
    if (!(middle > 0 && middle < 200))
        throw new Error(`the box jumped to ${middle}`)
    await until(() => box.style.translate === '', 'the box')
    expectClose(at() - start, 200, 0.5, 'the box at rest')
    await until(() => second!.style.opacity === '', 'the notes are in')
    const low = second!.getBoundingClientRect().top
    page.show(200, ['b'])
    expectEqual(getComputedStyle(first!).position, 'absolute', 'out of the way')
    await frames(4)
    const between = second!.getBoundingClientRect().top
    if (!(between < low)) throw new Error('the other note did not move up')
    await until(() => !first!.isConnected, 'the note leaves')
    expectEqual(page.container.querySelectorAll('p').length, 1)
    page.dispose()
    expectEqual(page.container.childElementCount, 0)
}

/** A card dragged by a pointer lands in its new place. */
export async function SB3(): Promise<void> {
    const { container, dispose } = dragPage()
    const card = container.querySelector('[data-card]') as HTMLElement
    const left = () => card.getBoundingClientRect().left
    const start = left()
    const point = (type: string, x: number) =>
        card.dispatchEvent(
            new PointerEvent(type, {
                bubbles: true,
                cancelable: true,
                pointerId: 1,
                pointerType: 'mouse',
                isPrimary: true,
                button: type === 'pointermove' ? -1 : 0,
                buttons: type === 'pointerup' ? 0 : 1,
                clientX: x,
                clientY: 20,
            })
        )
    card.setPointerCapture = () => undefined
    await frames(2)
    point('pointerdown', 50)
    for (let x = 60; x <= 130; x += 10) {
        point('pointermove', x)
        await frames(1)
    }
    expectClose(left() - start, 80, 6, 'it follows the pointer')
    point('pointerup', 130)
    await frames(2)
    expectEqual(card.style.order, '2')
    await until(() => card.style.translate === '', 'it lands')
    expectClose(left() - start, 200, 0.5, 'in its new place')
    dispose()
}

/** A component that goes in the middle of a motion leaves nothing that moves. */
export async function SB4(): Promise<void> {
    for (const engine of [undefined, ani.browser]) {
        const page = cardPage(engine)
        page.open()
        await until(() => opacityOf(page.element) > 0.4, 'on its way')
        page.dispose()
        expectEqual(page.element.isConnected, false)
        // its value ends after everything else of it, as React's does
        await Promise.resolve()
        expectEqual(page.element.getAnimations().length, 0)
    }
}

/** The same programs in React and in Solid: the same page after every step. */
export async function SB5(): Promise<string> {
    let steps = 0
    for (let seed = 1; seed <= 40; seed++) {
        const { first, steps: program } = programOf(seed, 14)
        const pages = []
        for (const page of [reactPage, solidPage]) {
            const mc = createManualClock()
            const handles = { log: [] } as unknown as Handles
            const container = createContainer()
            // both at one place: a browser lays a page out in parts of a pixel
            container.style.cssText =
                'position: absolute; top: 0; left: 0; width: 600px'
            const view = await page(container, {
                state: first,
                clock: mc.clock as PageProps['clock'],
                handles,
            })
            const shows = () =>
                `${seen(container)}\nmoving ${mc.clock.size}, left ${handles.log.splice(0).sort()}`
            const boxes = () => {
                const { top, left } = container.getBoundingClientRect()
                return [...container.querySelectorAll('*')].flatMap((el) => {
                    const box = el.getBoundingClientRect()
                    return [
                        box.left - left,
                        box.top - top,
                        box.width,
                        box.height,
                    ]
                })
            }
            pages.push({ ...view, mc, handles, shows, boxes, container })
        }
        const [react, solid] = pages as [
            (typeof pages)[number],
            (typeof pages)[number],
        ]
        const compare = (at: string): void => {
            expectEqual(solid.shows(), react.shows(), at)
            const theirs = react.boxes()
            for (const [i, n] of solid.boxes().entries())
                expectClose(n, theirs[i]!, 0, `${at}, box ${i >> 2}`)
        }
        compare(`seed ${seed}, first`)
        for (const [n, step] of program.entries()) {
            for (const page of pages) {
                const { handles, mc } = page
                if (step.kind === 'state') await page.show(step.state)
                else if (step.kind === 'update') await page.update(step.state)
                else
                    await page.act(() => {
                        if (step.kind === 'frames')
                            mc.frames(step.count, step.dt)
                        else if (step.kind === 'card')
                            handles.card.to(step.goal)
                        else if (step.kind === 'set')
                            handles.card.set(step.value)
                        else if (step.kind === 'stop') handles.card.stop()
                        else handles.finish()
                    })
            }
            compare(`seed ${seed}, step ${n} (${step.kind})`)
            steps++
        }
        for (const page of pages) {
            await page.unmount()
            page.container.remove()
        }
    }
    return `${steps} steps`
}

const byId = (page: { container: HTMLElement }, id: string) =>
    page.container.querySelector<HTMLElement>(`[data-id="${id}"]`)!
/** Where it is drawn in its page. */
const topOf = (page: { container: HTMLElement }, id: string): number =>
    byId(page, id).getBoundingClientRect().top -
    page.container.getBoundingClientRect().top

/** What the console was told while `run` ran. */
async function hearing(run: () => Promise<void>): Promise<string[]> {
    const said: string[] = []
    const { warn } = console
    console.warn = (...args: unknown[]) => {
        said.push(String(args[0]))
    }
    try {
        await run()
    } finally {
        console.warn = warn
    }
    return said
}
/** The flush of a change, and what observes the page, are over. */
const later = () => new Promise((done) => setTimeout(done))

/** Frames of 16 ms: each row is on its straight way of 0.3 s from `from` to `to`. */
async function onItsWay(
    page: { container: HTMLElement },
    frame: () => void,
    from: Record<string, number>,
    to: Record<string, number>
): Promise<void> {
    for (let n = 1; n <= 20; n++) {
        frame()
        await Promise.resolve()
        const done = Math.min(1, (n * 0.016) / 0.3)
        for (const id of Object.keys(to))
            expectClose(
                topOf(page, id),
                from[id]! + (to[id]! - from[id]!) * done,
                0.5,
                `${id}, frame ${n}`
            )
    }
    for (const id of Object.keys(to))
        expectEqual(byId(page, id).style.translate, '', `${id} at rest`)
}

const ABC = { a: 0, b: 20, c: 40 }
const CAB = { c: 0, a: 20, b: 40 }

/** A list turned about goes where layout puts it, frame by frame; with nobody told it jumps, and says so. */
export async function SB6(): Promise<void> {
    const mc = createManualClock()
    const frame = () => mc.frame(16)
    const told = listPage(mc.clock, { told: true })
    const quiet = await hearing(async () => {
        await later()
        told.show(['c', 'a', 'b'])
        await later()
        expectClose(topOf(told, 'c'), 40, 0.01, 'it starts from where it was')
        await onItsWay(told, frame, ABC, CAB)
        told.dispose()
        await later()
    })
    expectEqual(quiet.length, 0, `nothing to say: ${quiet[0]}`)

    const untold = listPage(mc.clock, { told: false })
    const heard = await hearing(async () => {
        await later()
        untold.show(['c', 'a', 'b'])
        await later()
        expectClose(topOf(untold, 'c'), 0, 0.01, 'it is there at once')
    })
    expectEqual(heard.length, 3, 'one word for each row that moved')
    for (const text of heard) {
        if (!text.startsWith('[ANI_DEV_LAYOUT_UNCAPTURED] '))
            throw new Error(`another word: ${text}`)
        if (!text.includes('Solid: pass what moves the elements to `on`'))
            throw new Error(`it does not say what to do: ${text}`)
    }
    // the same change through the group moves
    void untold.group().update(() => untold.set(['a', 'b', 'c']))
    expectClose(topOf(untold, 'c'), 0, 0.01, 'from where it was')
    await onItsWay(untold, frame, CAB, ABC)
    untold.dispose()
}

/** The same list drawn by the browser itself: animations, and no style. */
export async function SB7(): Promise<void> {
    const mc = createManualClock()
    const page = listPage(mc.clock, { told: true, engine: 'waapi' })
    await later()
    page.show(['c', 'a', 'b'])
    await later()
    const row = byId(page, 'c')
    expectEqual(row.getAnimations().length, 1, 'an animation of the browser')
    expectEqual(row.style.translate, '', 'and no style')
    await until(() => topOf(page, 'c') < 30, 'it moves')
    await until(() => row.getAnimations().length === 0, 'it ends')
    expectClose(topOf(page, 'c'), 0, 0.5, 'in its place')
    page.dispose()
}

/** Data that comes late pushes what is under it: seen where the group is told of it, told of where it is not. */
export async function SB8(): Promise<void> {
    const mc = createManualClock()
    for (const told of [true, false]) {
        const page = latePage(mc.clock, told)
        const heard = await hearing(async () => {
            await later()
            expectClose(topOf(page, 'last'), 0, 0.01, 'alone')
            page.come()
            await later()
        })
        const end =
            page.container.querySelector('i')!.getBoundingClientRect().height +
            20
        expectClose(topOf(page, 'last'), told ? 0 : end, 0.5, `told: ${told}`)
        expectEqual(heard.length, told ? 0 : 1, `told: ${told}, ${heard}`)
        if (!told && !heard[0]!.startsWith('[ANI_DEV_LAYOUT_UNCAPTURED] '))
            throw new Error(`another word: ${heard[0]}`)
        if (told)
            await onItsWay(page, () => mc.frame(16), { last: 0 }, { last: end })
        page.dispose()
    }
}

/** A note that is lifted out on its way in, or as layout moves it, stays where it is drawn. */
export async function SB9(): Promise<void> {
    const mc = createManualClock()
    const page = notesPage(mc.clock)
    const boxOf = (id: string) => byId(page, id).getBoundingClientRect()
    const same = (a: DOMRect, b: DOMRect, name: string): void => {
        for (const side of ['left', 'top', 'width', 'height'] as const)
            expectClose(a[side], b[side], 0.5, `${name}: ${side}`)
    }
    page.show(['a', 'b'])
    await later()
    for (let n = 0; n < 8; n++) mc.frame(16)
    const entering = boxOf('b')
    if (!(entering.width > 80 && entering.width < 100))
        throw new Error(`it is not on its way in: ${entering.width}`)
    page.show(['a'])
    await later()
    expectEqual(byId(page, 'b').style.position, 'absolute')
    same(boxOf('b'), entering, 'on its way in')
    // it comes back, and is where the page has it
    page.show(['a', 'b'])
    await later()
    for (let n = 0; n < 40; n++) mc.frame(16)
    await later()
    expectEqual(byId(page, 'b').style.position, '')
    expectClose(boxOf('b').width, 100, 0.01, 'in again')
    // moved by layout, then lifted
    page.show(['b'])
    await later()
    for (let n = 0; n < 6; n++) mc.frame(16)
    const moving = boxOf('b')
    page.show([])
    await later()
    same(boxOf('b'), moving, 'as layout moves it')
    for (let n = 0; n < 40; n++) mc.frame(16)
    await until(
        () => page.container.querySelector('[data-id]') === null,
        'both leave'
    )
    expectEqual(mc.clock.size, 0, 'nothing moves on')
    page.dispose()
}
