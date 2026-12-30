// @vitest-environment jsdom

import { ani } from '@freestylejs/ani-core'
import { writable } from 'svelte/store'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as hooks from '../index'
import { createManualClock } from './clock'
import { mountSource } from './docs_harness'

// the client runtime: the default entry of a node run is the server one
vi.mock(
    'svelte',
    async () => import('../../../../node_modules/svelte/src/index-client.js')
)
vi.mock(
    'svelte/store',
    async () =>
        import('../../../../node_modules/svelte/src/store/index-client.js')
)

const line = (duration: number) => ani.curve({ duration, ease: 'linear' })
const opacities = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLElement>('i')].map((el) =>
        Number(el.style.opacity)
    )

async function mount(source: string, fixture: object) {
    const container = document.createElement('div')
    document.body.append(container)
    const { svelte, instance } = await mountSource(source, container, {
        '@freestylejs/ani-svelte': hooks,
        fixture: { ...fixture, ani, line } as never,
    })
    return {
        container,
        /** Lets the page catch up with a change of its state. */
        async act(change: () => void) {
            change()
            svelte.flushSync()
            await svelte.tick()
        },
        unmount: () => svelte.unmount(instance),
    }
}

afterEach(() => {
    document.body.innerHTML = ''
})

describe('useAni of Svelte', () => {
    it('goes where a getter of its state says', async () => {
        const mc = createManualClock()
        const out = {} as { toggle(): void }
        const view = await mount(
            `<script>
                import { useAni } from '@freestylejs/ani-svelte'
                import { clock, line, out } from 'fixture'
                let isOpen = $state(false)
                out.toggle = () => { isOpen = !isOpen }
                const closed = { opacity: 0, translateY: 20 }
                const open = { opacity: 1, translateY: 0 }
                const card = useAni(closed, {
                    to: () => (isOpen ? open : closed),
                    transition: line(1),
                    clock,
                })
            </script>
            <i use:card.ref style={card.style}>{isOpen}</i>`,
            { clock: mc.clock, out }
        )
        const el = view.container.querySelector('i')!
        expect(el.style.transform).toBe('translateY(20px)')
        expect(mc.clock.size).toBe(0)
        await view.act(out.toggle)
        mc.frames(5, 100)
        expect(el.textContent).toBe('true')
        expect(el.style.opacity).toBe('0.5')
        await view.act(out.toggle)
        mc.frames(5, 100)
        expect(el.style.opacity).toBe('0.25')
        await view.unmount()
        expect(mc.clock.size).toBe(0)
    })

    it('`to` as a store, `parts`, and functions that read state', async () => {
        const mc = createManualClock()
        const goal = writable({ p: 0 })
        const out = {} as { widen(): void }
        const view = await mount(
            `<script>
                import { useAni, useAniValue } from '@freestylejs/ani-svelte'
                import { clock, line, out, goal } from 'fixture'
                let width = $state(100)
                out.widen = () => { width = 300 }
                const m = useAni({ p: 0 }, {
                    to: goal,
                    transition: line(1),
                    clock,
                    parts: {
                        dim: ({ p }) => ({ opacity: p / 2 }),
                        bar: ({ p }) => ({ width: p * width + 'px' }),
                    },
                })
                const dim = m.part('dim')
                const bar = m.part('bar')
                const half = useAniValue(m, (v) => Math.floor(v.p * 2))
            </script>
            <i use:dim.ref style={dim.style}></i>
            <b use:bar.ref style={bar.style}></b>
            <p>{$half}</p>`,
            { clock: mc.clock, out, goal }
        )
        const bar = view.container.querySelector('b')!
        expect(bar.style.width).toBe('0px')
        await view.act(() => goal.set({ p: 1 }))
        await view.act(() => mc.frames(5, 100))
        expect(view.container.querySelector('p')!.textContent).toBe('1')
        mc.frames(5, 100)
        expect(opacities(view.container)).toEqual([0.5])
        expect(bar.style.width).toBe('100px')
        await view.act(out.widen)
        expect(bar.style.width).toBe('300px')
        await view.unmount()
    })

    it('`transition` as a getter or a store: the next motion goes by it', async () => {
        const mc = createManualClock()
        const goal = writable({ opacity: 0 })
        const way = writable(line(2))
        const out = {} as { hurry(): void }
        const view = await mount(
            `<script>
                import { useAni } from '@freestylejs/ani-svelte'
                import { clock, line, out, goal, way } from 'fixture'
                let quick = $state(false)
                out.hurry = () => { quick = true }
                const a = useAni({ opacity: 0 }, {
                    to: goal,
                    transition: () => line(quick ? 0.5 : 2),
                    clock,
                })
                const b = useAni({ opacity: 0 }, { to: goal, transition: way, clock })
            </script>
            <i use:a.ref style={a.style}></i>
            <i use:b.ref style={b.style}></i>`,
            { clock: mc.clock, out, goal, way }
        )
        // the way alone moves nothing
        await view.act(() => {
            out.hurry()
            way.set(line(0.5))
        })
        expect(mc.clock.size).toBe(0)
        await view.act(() => goal.set({ opacity: 1 }))
        mc.frames(4, 100)
        expect(opacities(view.container)).toEqual([0.8, 0.8])
        await view.unmount()
    })
})

describe('useAniList of Svelte', () => {
    it('`count` as a getter: rows it takes in later go where the others went', async () => {
        const mc = createManualClock()
        const out = {} as { show(many: number): void; rows: { count: number } }
        const view = await mount(
            `<script>
                import { useAniList } from '@freestylejs/ani-svelte'
                import { clock, line, out } from 'fixture'
                let many = $state(2)
                out.show = (now) => { many = now }
                const rows = useAniList({ opacity: 0 }, {
                    to: () => ({ opacity: 1 }),
                    transition: line(1),
                    count: () => many,
                    clock,
                })
                out.rows = rows
            </script>
            {#each [0, 1, 2, 3] as i (i)}<i use:rows.ref={i} style={rows.style(i)}></i>{/each}`,
            { clock: mc.clock, out }
        )
        mc.frames(10, 100)
        expect(out.rows.count).toBe(2)
        expect(opacities(view.container)).toEqual([1, 1, 0, 0])
        await view.act(() => out.show(4))
        mc.frames(10, 100)
        expect(out.rows.count).toBe(4)
        expect(opacities(view.container)).toEqual([1, 1, 1, 1])
        await view.act(() => out.show(1))
        expect(out.rows.count).toBe(1)
        await view.unmount()
        expect(mc.clock.size).toBe(0)
    })

    it('keyed rows that move, come and go', async () => {
        const mc = createManualClock()
        const out = {} as {
            show(items: string[]): void
            rows: { count: number; set(v: unknown): void }
        }
        const view = await mount(
            `<script>
                import { useAniList } from '@freestylejs/ani-svelte'
                import { ani, clock, line, out } from 'fixture'
                let items = $state(['a', 'b', 'c'])
                out.show = (next) => { items = next }
                const rows = useAniList({ opacity: 0 }, {
                    to: () => ani.stagger(ani.to({ opacity: 1 }, line(1)), 0.5),
                    clock,
                    parts: { dot: ({ opacity }) => ({ width: opacity + 'px' }) },
                })
                out.rows = rows
                const dot = rows.part('dot')
            </script>
            {#each items as item, i (item)}
                <i use:rows.ref={i} style={rows.style(i)}><b use:dot.ref={i} style={dot.style(i)}></b></i>
            {/each}`,
            { clock: mc.clock, out }
        )
        expect(out.rows.count).toBe(3)
        mc.frames(10, 100)
        expect(opacities(view.container)).toEqual([1, 0.5, 0])
        await view.act(() => out.show(['b', 'c']))
        expect(out.rows.count).toBe(2)
        expect(opacities(view.container)).toEqual([1, 0.5])
        mc.frames(5, 100)
        await view.act(() => out.show(['c', 'b', 'd', 'e']))
        expect(opacities(view.container)).toEqual([1, 1, 0, 0])
        mc.frames(5, 100)
        expect(opacities(view.container)).toEqual([1, 1, 0.5, 0])
        out.rows.set((i: number) => ({ opacity: i / 10 }))
        expect(opacities(view.container)).toEqual([0, 0.1, 0.2, 0.3])
        expect(view.container.querySelectorAll('b')[3]!.style.width).toBe(
            '0.3px'
        )
        await view.unmount()
        expect(mc.clock.size).toBe(0)
    })
})

describe('what Svelte watches', () => {
    it('a goal a row: rows that come react, those that left are not asked', async () => {
        const mc = createManualClock()
        const out = {} as { set(change: (items: any[]) => void): void }
        const view = await mount(
            `<script>
                import { useAniList } from '@freestylejs/ani-svelte'
                import { clock, line, out } from 'fixture'
                const items = $state([])
                out.set = (change) => change(items)
                const rows = useAniList((i) => ({ opacity: i / 10 }), {
                    to: () => (i) => ({ opacity: items[i].on ? 1 : 0.5 }),
                    transition: line(1),
                    clock,
                })
            </script>
            {#each items as item, i (item.id)}<i use:rows.ref={i} style={rows.style(i)}></i>{/each}`,
            { clock: mc.clock, out }
        )
        const seen = async (change: (items: any[]) => void) => {
            await view.act(() => out.set(change))
            await new Promise((resolve) => setTimeout(resolve))
            mc.frames(10, 100)
            return opacities(view.container)
        }
        expect(
            await seen((all) =>
                all.push({ id: 1, on: false }, { id: 2, on: true })
            )
        ).toEqual([0.5, 1])
        await seen((all) => all.push({ id: 3, on: false }))
        expect(await seen((all) => (all[2].on = true))).toEqual([0.5, 1, 1])
        // they change places, and none starts over
        expect(await seen((all) => all.reverse())).toEqual([1, 1, 0.5])
        expect(await seen((all) => all.pop())).toEqual([1, 1])
        expect(await seen((all) => (all.length = 0))).toEqual([])
        expect(await seen((all) => all.push({ id: 4, on: true }))).toEqual([1])
        await view.unmount()
        expect(mc.clock.size).toBe(0)
    })

    it('a goal changed in place, a style beside its own, and state that only some values read', async () => {
        const mc = createManualClock()
        const out = {} as Record<'go' | 'paint' | 'grow', () => void>
        const view = await mount(
            `<script>
                import { useAni } from '@freestylejs/ani-svelte'
                import { clock, line, out } from 'fixture'
                const goal = $state({ opacity: 0 })
                let color = $state('red')
                let height = $state(100)
                out.go = () => { goal.opacity = 1 }
                out.paint = () => { color = 'blue' }
                out.grow = () => { height = 300 }
                const options = { to: () => goal, transition: line(1), clock }
                const c = useAni({ opacity: 0 }, options)
                const d = useAni({ opacity: 0 }, {
                    ...options,
                    render: ({ opacity: p }) => ({ height: p === 0 ? '0px' : p * height + 'px' }),
                })
            </script>
            <i use:c.ref style="{c.style}; color: {color}"></i><b use:d.ref></b>`,
            { clock: mc.clock, out }
        )
        await view.act(out.go)
        mc.frames(10, 100)
        await view.act(out.paint)
        const i = view.container.querySelector('i')!
        expect([i.style.opacity, i.style.color]).toEqual(['1', 'blue'])
        await view.act(out.grow)
        expect(view.container.querySelector('b')!.style.height).toBe('300px')
        await view.unmount()
    })

    it('a getter that keeps throwing is told', async () => {
        const mc = createManualClock()
        const out = {} as { set(user: object | null): void }
        const told = vi.fn()
        vi.stubGlobal('queueMicrotask', (run: () => void) =>
            Promise.resolve().then(run).catch(told)
        )
        const view = await mount(
            `<script>
                import { useAni } from '@freestylejs/ani-svelte'
                import { clock, line, out } from 'fixture'
                let user = $state({ on: false })
                out.set = (next) => { user = next }
                const c = useAni({ opacity: 0 }, {
                    to: () => ({ opacity: user.on ? 1 : 0 }), transition: line(1), clock,
                })
            </script>
            <i use:c.ref style={c.style}></i>`,
            { clock: mc.clock, out }
        )
        await view.act(() => out.set(null))
        await new Promise((resolve) => setTimeout(resolve))
        expect(told).toHaveBeenCalledTimes(1)
        await view.act(() => out.set({ on: true }))
        mc.frames(10, 100)
        expect(opacities(view.container)).toEqual([1])
        await view.unmount()
        vi.unstubAllGlobals()
    })
})
