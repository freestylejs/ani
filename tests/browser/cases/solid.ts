// The Solid adapter in a real browser. What it does is React's: `SB5` plays
// the programs of `packages/solid/src/__tests__/homology` in both, side by
// side, where the page is laid out for real.
import { ani } from '@freestylejs/ani-core/next'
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
import { cardPage, dragPage, layoutPage, open, rowsPage } from './solid_pages'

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
