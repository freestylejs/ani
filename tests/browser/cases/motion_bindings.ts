// The bindings of the motion engine (core ARCHITECTURE.md §6.6) and layout on
// it (layout ARCHITECTURE.md §7.7) in a real browser: every framework opens
// the same card with every engine, and what the page shows is what the value
// says.
import {
    type AniBrowserList,
    type AniBrowserValue,
    ani,
    type Engine,
} from '@freestylejs/ani-core'
import { useAni, useAniList } from '@freestylejs/ani-react'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    usePresence,
} from '@freestylejs/ani-react/layout'
import { useAni as useSolidAni } from '@freestylejs/ani-solid'
import { useAni as useSvelteAni } from '@freestylejs/ani-svelte'
import { useAni as useVueAni } from '@freestylejs/ani-vue'
import { render as renderSolid } from '@solidjs/web'
import { createElement, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { createSignal, flush } from 'solid-js'
import { mount, flushSync as settleSvelte, unmount } from 'svelte'
import { pop, push } from 'svelte/internal/client'
import { writable } from 'svelte/store'
import { createApp, defineComponent, h, nextTick, ref } from 'vue'
import { createContainer, expectClose, expectEqual, frames } from './assert'

const closed = { opacity: 0.2, translateY: 40 }
const open = { opacity: 1, translateY: 0 }
const soft = ani.spring({ duration: 0.3, bounce: 0.2 })
type Card = AniBrowserValue<{ opacity: number; translateY: number }>

interface Mounted {
    readonly card: Card
    readonly element: HTMLElement
    open(is: boolean): Promise<void> | void
    unmount(): void
}
type Options = { readonly engine?: Engine }

const FRAMEWORKS: Record<string, (options: Options) => Mounted> = {
    react(options) {
        const container = createContainer()
        const root = createRoot(container)
        let card!: Card
        function View({ isOpen }: { isOpen: boolean }) {
            const own = useAni(closed, {
                to: isOpen ? open : closed,
                transition: soft,
                ...options,
            })
            card = own
            return createElement('div', { ref: own.ref, style: own.style })
        }
        const show = (isOpen: boolean) =>
            flushSync(() => root.render(createElement(View, { isOpen })))
        show(false)
        return {
            card,
            element: container.firstElementChild as HTMLElement,
            open: show,
            unmount: () => root.unmount(),
        }
    },
    vue(options) {
        const container = createContainer()
        const isOpen = ref(false)
        let card!: Card
        const app = createApp(
            defineComponent(() => {
                const own = useVueAni(closed, {
                    to: () => (isOpen.value ? open : closed),
                    transition: soft,
                    ...options,
                })
                card = own
                // it renders with every change: the style it writes is the one of then
                return () =>
                    h(
                        'div',
                        { ref: own.ref, style: own.style },
                        String(isOpen.value)
                    )
            })
        )
        app.mount(container)
        return {
            card,
            element: container.firstElementChild as HTMLElement,
            open(is) {
                isOpen.value = is
                return nextTick()
            },
            unmount: () => app.unmount(),
        }
    },
    solid(options) {
        const container = createContainer()
        const [isOpen, setOpen] = createSignal(false)
        let card!: Card
        const dispose = renderSolid(() => {
            const own = useSolidAni(closed, () => ({
                to: isOpen() ? open : closed,
                transition: soft,
                ...options,
            }))
            card = own
            const element = document.createElement('div')
            Object.assign(element.style, own.style)
            own.ref(element)
            return element
        }, container)
        return {
            card,
            element: container.firstElementChild as HTMLElement,
            open: (is) => flush(() => void setOpen(is)),
            unmount: dispose,
        }
    },
    svelte(options) {
        const container = createContainer()
        const goal = writable(closed)
        let card!: Card
        let release: (() => void) | undefined
        // no compiler: a component is what runs between `push` and `pop`
        const component = (anchor: ChildNode, props: object) => {
            push(props as Record<string, unknown>, true)
            const own = useSvelteAni(closed, {
                to: goal,
                transition: soft,
                ...options,
            })
            card = own
            const element = document.createElement('div')
            element.setAttribute('style', own.style)
            anchor.before(element)
            release = own.ref(element)?.destroy ?? undefined
            pop()
        }
        const app = mount(component as never, { target: container })
        settleSvelte()
        return {
            card,
            element: container.querySelector('div') as HTMLElement,
            open: (is) => goal.set(is ? open : closed),
            unmount() {
                release?.()
                void unmount(app)
                // the element was placed by hand, so it is not the block's
                container.remove()
            },
        }
    },
}

function seen(element: Element): { opacity: number; translateY: number } {
    const { opacity, transform } = getComputedStyle(element)
    return {
        opacity: Number(opacity),
        translateY: new DOMMatrixReadOnly(transform === 'none' ? '' : transform)
            .f,
    }
}
function shows(
    element: Element,
    value: { readonly opacity: number; readonly translateY: number },
    name: string
): void {
    const picture = seen(element)
    expectClose(picture.opacity, value.opacity, 0.002, `${name}: opacity`)
    expectClose(picture.translateY, value.translateY, 0.15, `${name}: y`)
}
const until = async (done: () => boolean, name: string): Promise<void> => {
    for (let i = 0; i < 200; i++) {
        if (done()) return
        await frames(1)
    }
    throw new Error(`${name}: it never came`)
}

/** Opens a card with each engine, stops it on the way, and closes it. */
async function opensAndCloses(framework: string): Promise<string> {
    const make = FRAMEWORKS[framework]!
    const engines = [
        ['auto', undefined],
        ['frame', ani.frames],
        ['browser', ani.browser],
    ] as const
    for (const [by, engine] of engines) {
        const name = `${framework}, ${by}`
        const page = make(engine === undefined ? {} : { engine })
        const { card, element } = page
        await frames(2)
        shows(element, closed, `${name}, closed`)
        expectEqual(card.status, 'IDLE', `${name}: it does not move yet`)
        await page.open(true)
        await until(() => card.value.opacity > 0.4, name)
        card.stop()
        await frames(2)
        shows(element, card.value, `${name}, on the way`)
        await page.open(false)
        await until(() => card.status === 'IDLE', name)
        await frames(2)
        shows(element, closed, `${name}, closed again`)
        expectEqual(
            element.getAnimations().length,
            0,
            `${name}: nothing is left`
        )
        page.unmount()
        expectEqual(element.isConnected, false, `${name}: gone`)
    }
    return engines.map(([by]) => by).join(', ')
}

// one case a framework: each has the time of a case for its three engines
export const MB1_REACT = (): Promise<string> => opensAndCloses('react')
export const MB1_VUE = (): Promise<string> => opensAndCloses('vue')
export const MB1_SOLID = (): Promise<string> => opensAndCloses('solid')
export const MB1_SVELTE = (): Promise<string> => opensAndCloses('svelte')

function page() {
    const container = createContainer()
    const root = createRoot(container)
    return {
        container,
        render: (node: ReactNode) => flushSync(() => root.render(node)),
        unmount: () => root.unmount(),
    }
}

/** Rows that come later take the way of the others, in either engine. */
export async function MB2(): Promise<string> {
    for (const engine of [undefined, ani.frames, ani.browser]) {
        const view = page()
        let list!: AniBrowserList<typeof closed>
        function Rows({ count }: { count: number }) {
            const rows = useAniList(closed, {
                to: ani.stagger(ani.to(open, soft), 0.02),
                ...(engine && { engine }),
            })
            list = rows
            return Array.from({ length: count }, (_, i) =>
                createElement('div', {
                    key: i,
                    ref: rows.ref(i),
                    style: rows.style(i),
                })
            )
        }
        for (const count of [3, 6, 2]) {
            view.render(createElement(Rows, { count }))
            const rows = [...view.container.children]
            expectEqual(rows.length, count)
            await until(() => list.status === 'IDLE', `${count} rows`)
            await frames(2)
            expectEqual(list.value.length, count, 'as many items as rows')
            for (const row of rows) shows(row, open, `${count} rows`)
        }
        view.unmount()
    }
    return '3, 6, 2 rows'
}

/** A box glides to where layout puts it, and a note enters and leaves. */
export async function MB3(): Promise<string> {
    const view = page()
    const note = { enter: open, exit: closed }
    function Box() {
        return createElement('div', {
            ref: useLayout<HTMLDivElement>(),
            style: { width: 40, height: 40 },
            'data-box': '',
        })
    }
    function Note() {
        const own = usePresence(note, {
            transition: soft,
            engine: ani.browser,
        })
        return createElement('p', { ref: own.ref, style: own.style })
    }
    const show = (left: number, noted: boolean) =>
        view.render(
            createElement(
                LayoutGroup,
                { transition: ani.curve({ duration: 0.3, ease: 'linear' }) },
                createElement(
                    'div',
                    { style: { paddingLeft: left } },
                    createElement(Box)
                ),
                createElement(
                    AnimatePresence,
                    null,
                    noted ? createElement(Note, { key: 'note' }) : null
                )
            )
        )
    show(0, false)
    await frames(2)
    const box = view.container.querySelector('[data-box]') as HTMLElement
    const at = () => box.getBoundingClientRect().left
    const start = at()
    show(200, true)
    const p = view.container.querySelector('p') as HTMLElement
    shows(p, closed, 'the note as it enters')
    await frames(4)
    const middle = at() - start
    if (!(middle > 0 && middle < 200))
        throw new Error(`the box jumped to ${middle}`)
    await until(() => box.style.translate === '', 'the box')
    expectClose(at() - start, 200, 0.5, 'the box at rest')
    // the browser's own animation may be over a moment before the presence hears of it
    await until(
        () => p.getAnimations().length === 0 && p.style.opacity === '',
        'at rest the note is as the page says'
    )
    show(200, false)
    await until(() => !p.isConnected, 'the note leaves')
    view.unmount()
    return 'a box and a note'
}
