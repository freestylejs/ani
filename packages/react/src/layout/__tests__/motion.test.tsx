// @vitest-environment jsdom

import { ani } from '@freestylejs/ani-core'
import type {
    EngineGroupOptions,
    EngineOptions,
} from '@freestylejs/ani-layout/adapter'
import { StrictMode } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import { act, mount } from '../../__tests__/helpers'
import { AnimatePresence, LayoutGroup, useLayout, usePresence } from '../index'

const engine = vi.hoisted(() => ({
    added: [] as unknown[],
}))
vi.mock('@freestylejs/ani-layout/adapter', async (original) => {
    const actual =
        await original<typeof import('@freestylejs/ani-layout/adapter')>()
    return {
        ...actual,
        createEngineGroup(options: EngineGroupOptions = {}) {
            const group = actual.createEngineGroup(options)
            const { add } = group
            group.add = (element: HTMLElement, own?: EngineOptions) => {
                engine.added.push(own?.motion)
                return add(element, own)
            }
            return group
        },
    }
})

const line = (duration: number) => ani.curve({ duration, ease: 'linear' })
const soft = ani.spring({ duration: 0.4, bounce: 0.1 })
const fade = {
    enter: { opacity: 1, translateY: 0 },
    exit: { opacity: 0, translateY: 10 },
}

afterEach(() => {
    engine.added.length = 0
    document.body.innerHTML = ''
})

describe('the motion of usePresence', () => {
    const setup = () => {
        const mc = createManualClock()
        function Toast() {
            const toast = usePresence(fade, {
                transition: line(1),
                clock: mc.clock,
            })
            return <p ref={toast.ref} style={toast.style} />
        }
        const page = (shown: boolean) => (
            <StrictMode>
                <AnimatePresence>
                    {shown ? <Toast key="t" /> : null}
                </AnimatePresence>
            </StrictMode>
        )
        return { mc, page }
    }
    const turn = (mc: ReturnType<typeof createManualClock>, frames: number) =>
        act(async () => mc.frames(frames, 100))

    it('enters from where the exit ends, leaves, and turns back on the way', async () => {
        const { mc, page } = setup()
        const view = await mount(page(false))
        const toast = () => view.container.querySelector('p')
        await view.rerender(page(true))
        expect(toast()!.style.opacity).toBe('0')
        await turn(mc, 5)
        expect(toast()!.style.opacity).toBe('0.5')
        expect(toast()!.style.transform).toBe('translateY(5px)')
        await turn(mc, 6)
        // at rest it is as the page says
        expect(toast()!.style.opacity).toBe('')
        await view.rerender(page(false))
        await turn(mc, 4)
        expect(toast()!.style.opacity).toBe('0.6')
        await view.rerender(page(true))
        await turn(mc, 5)
        expect(toast()!.style.opacity).toBe('0.8')
        await view.rerender(page(false))
        await turn(mc, 11)
        expect(toast()).toBeNull()
        expect(mc.clock.size).toBe(0)
        await view.unmount()
    })

    it('an entrance cut short by `popLayout` keeps what it draws and no longer moves', async () => {
        const mc = createManualClock()
        function Toast() {
            const toast = usePresence(
                {
                    initial: { opacity: 1, translateY: 20 },
                    enter: { opacity: 1, translateY: 0 },
                    // where the entrance is when it is cut short
                    exit: { opacity: 0, translateY: 10 },
                },
                { transition: line(1), clock: mc.clock }
            )
            return <p ref={toast.ref} style={toast.style} />
        }
        const page = (shown: boolean) => (
            <AnimatePresence mode="popLayout" initial={true}>
                {shown ? <Toast key="t" /> : null}
            </AnimatePresence>
        )
        const view = await mount(page(true))
        const toast = view.container.querySelector('p')!
        await turn(mc, 5)
        expect(toast.style.transform).toBe('translateY(10px)')
        await view.rerender(page(false))
        expect(toast.style.position).toBe('absolute')
        expect(toast.style.transform).toBe('translateY(10px)')
        await turn(mc, 5)
        expect(toast.style.opacity).toBe('0.5')
        expect(toast.style.transform).toBe('translateY(10px)')
        await view.unmount()
    })

    it('a server sends an element that will enter as it starts', () => {
        const { page } = setup()
        const html = renderToString(
            <AnimatePresence initial={true}>
                {
                    (page(true).props.children as { props: { children: any } })
                        .props.children
                }
            </AnimatePresence>
        )
        expect(html).toContain('opacity:0;transform:translateY(10px)')
    })
})

describe('layout and presence by definitions', () => {
    it('`transition` and `delay` reach the engine, a group first', async () => {
        function Card() {
            return <i ref={useLayout({ delay: 0.1 })} />
        }
        function Own() {
            return <i ref={useLayout({ transition: line(0.2) })} />
        }
        const view = await mount(
            <LayoutGroup transition={soft}>
                <Card />
                <Own />
            </LayoutGroup>
        )
        const spring = { type: 'spring', duration: 0.4, bounce: 0.1 }
        expect(engine.added[0]).toEqual({ ...spring, delay: 0.1 })
        expect(engine.added[1]).toMatchObject({ type: 'timing', duration: 0.2 })
        await view.unmount()
    })

    it('`motion` is an error that says what takes its place', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined)
        const props = { motion: { duration: 1 } } as object
        await expect(mount(<LayoutGroup {...props} />)).rejects.toThrow(
            'transition: ani.spring(...)'
        )
        vi.restoreAllMocks()
    })
})
