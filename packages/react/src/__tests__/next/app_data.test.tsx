// @vitest-environment jsdom
// Functions written in a render that read what the component has by then.

import { type AniList, ani } from '@freestylejs/ani-core/next'
import { memo, useEffect, useReducer, useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import { useAni, useAniList, useAniValue } from '../../next'
import { act, mount } from '../helpers'

afterEach(() => {
    document.body.innerHTML = ''
})

const line = (duration: number) => ani.curve({ duration, ease: 'linear' })
const styles = (view: { container: HTMLElement }, name: string) =>
    [...view.container.querySelectorAll<HTMLElement>('i')].map((el) =>
        el.style.getPropertyValue(name)
    )

interface Row {
    readonly o: number
}

describe('a list whose functions read an array of the application', () => {
    const data = (...all: number[]): Row[] => all.map((o) => ({ o }))

    it.each([
        false,
        true,
    ])('shrinks, empties and grows (count: %s)', async (counts) => {
        const mc = createManualClock()
        function Rows({ items }: { items: Row[] }) {
            const rows = useAniList((i) => ({ opacity: items[i]!.o / 2 }), {
                to: (i) => ({ opacity: items[i]!.o }),
                parts: {
                    bar: ({ opacity }, i) => ({
                        width: `${opacity * 100 * items[i]!.o}px`,
                    }),
                },
                transition: line(1),
                clock: mc.clock,
                ...(counts && { count: items.length }),
            })
            return items.map((_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: rows by place
                <div key={i}>
                    <i ref={rows.ref(i)} style={rows.style(i)} />
                    <b {...rows.part('bar', i)} />
                </div>
            ))
        }
        const view = await mount(<Rows items={[]} />)
        await view.rerender(<Rows items={data(1, 0.8)} />)
        expect(styles(view, 'opacity')).toEqual(['0.5', '0.4'])
        mc.frames(10, 100)
        await view.rerender(<Rows items={data(1, 0.8, 0.2)} />)
        expect(styles(view, 'opacity')).toEqual(['1', '0.8', '0.1'])
        mc.frames(10, 100)
        expect(styles(view, 'opacity')).toEqual(['1', '0.8', '0.2'])
        await view.rerender(<Rows items={data(1)} />)
        await view.rerender(<Rows items={[]} />)
        await view.rerender(<Rows items={data(0.6)} />)
        expect(styles(view, 'opacity')).toEqual(['0.3'])
        mc.frames(10, 100)
        expect(styles(view, 'opacity')).toEqual(['0.6'])
        expect(view.container.querySelector('b')!.style.width).toBe('36px')
        expect(mc.clock.size).toBe(0)
        await view.unmount()
    })

    it('a goal of `(index, count)` is another one for another count', async () => {
        const mc = createManualClock()
        function Rows({ n }: { n: number }) {
            const rows = useAniList(
                { opacity: 0 },
                {
                    to: (i, count) => ({ opacity: (i + 1) / count }),
                    transition: line(1),
                    clock: mc.clock,
                }
            )
            return Array.from({ length: n }, (_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: rows by place
                <i key={i} ref={rows.ref(i)} style={rows.style(i)} />
            ))
        }
        const view = await mount(<Rows n={2} />)
        mc.frames(10, 100)
        expect(styles(view, 'opacity')).toEqual(['0.5', '1'])
        await view.rerender(<Rows n={4} />)
        mc.frames(10, 100)
        expect(styles(view, 'opacity')).toEqual(['0.25', '0.5', '0.75', '1'])
        await view.rerender(<Rows n={2} />)
        mc.frames(10, 100)
        expect(styles(view, 'opacity')).toEqual(['0.5', '1'])
        await view.unmount()
    })

    it('sends only the rows it says something else of', async () => {
        const mc = createManualClock()
        function Rows({ on }: { on: number }) {
            const rows = useAniList(
                { opacity: 0 },
                {
                    to: (i) =>
                        i === on
                            ? ani.to({ opacity: 0.5 })
                            : ani.loop(ani.to({ opacity: 1 })),
                    transition: line(1),
                    clock: mc.clock,
                }
            )
            return [0, 1, 2].map((i) => (
                <i key={i} ref={rows.ref(i)} style={rows.style(i)} />
            ))
        }
        const view = await mount(<Rows on={0} />)
        mc.frames(4, 100)
        expect(styles(view, 'opacity')).toEqual(['0.2', '0.4', '0.4'])
        await view.rerender(<Rows on={1} />)
        mc.frames(2, 100)
        // the last one goes on with its loop
        expect(styles(view, 'opacity')[2]).toBe('0.6')
        await view.unmount()
    })
})

describe('late rows', () => {
    it('wait for each other and for no one else, however deep the stagger is', async () => {
        const mc = createManualClock()
        function Rows({ n, last }: { n: number; last?: boolean }) {
            const rows = useAniList(
                { opacity: 0 },
                {
                    to: last
                        ? ani.stagger(
                              { opacity: 1 },
                              (i, all) => (all - 1 - i) * 0.1
                          )
                        : ani.sequence([
                              ani.delay(0.1),
                              ani.stagger({ opacity: 1 }, 0.1),
                          ]),
                    transition: line(0.1),
                    clock: mc.clock,
                }
            )
            return Array.from({ length: n }, (_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: rows by place
                <i key={i} ref={rows.ref(i)} style={rows.style(i)} />
            ))
        }
        const view = await mount(<Rows n={20} />)
        mc.frames(25, 100)
        await view.rerender(<Rows n={22} />)
        mc.frames(2, 100)
        expect(styles(view, 'opacity').slice(18)).toEqual(['1', '1', '1', '0'])
        mc.frames(1, 100)
        expect(styles(view, 'opacity')[21]).toBe('1')
        await view.unmount()

        const other = await mount(<Rows n={3} last />)
        mc.frames(5, 100)
        await other.rerender(<Rows n={6} last />)
        mc.frames(1, 100)
        expect(styles(other, 'opacity')).toEqual(['1', '1', '1', '0', '0', '1'])
        mc.frames(2, 100)
        expect(styles(other, 'opacity')).toEqual(Array(6).fill('1'))
        await other.unmount()
    })

    it('`count` comes and goes', async () => {
        const mc = createManualClock()
        let list!: { readonly value: readonly unknown[] }
        function Rows({ n, count }: { n: number; count?: number }) {
            const rows = useAniList(
                { opacity: 0 },
                {
                    to: { opacity: 1 },
                    transition: line(1),
                    clock: mc.clock,
                    count,
                }
            )
            list = rows
            return Array.from({ length: n }, (_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: rows by place
                <i key={i} ref={rows.ref(i)} style={rows.style(i)} />
            ))
        }
        const view = await mount(<Rows n={3} />)
        await view.rerender(<Rows n={2} count={5} />)
        expect(list.value).toHaveLength(5)
        await view.rerender(<Rows n={3} />)
        expect(list.value).toHaveLength(3)
        await view.rerender(<Rows n={4} />)
        await view.rerender(<Rows n={3} />)
        expect(list.value).toHaveLength(3)
        mc.frames(10, 100)
        expect(styles(view, 'opacity')).toEqual(['1', '1', '1'])
        await view.unmount()
    })
})

describe('what draws it', () => {
    it('comes, changes and goes', async () => {
        const mc = createManualClock()
        type Draw = (
            v: { opacity: number },
            i: number
        ) => Record<string, string>
        let card!: { set(v: { opacity: number }): void }
        function Card({ render, more }: { render?: Draw; more?: boolean }) {
            const own = useAni(
                { opacity: 1 },
                {
                    clock: mc.clock,
                    render,
                    parts: {
                        a: () => ({ left: '1px' }),
                        ...(more && { b: () => ({ left: '2px' }) }),
                    },
                }
            )
            card = own
            return (
                <>
                    <i ref={own.ref} style={own.style} />
                    <b {...own.part('a')} />
                    {more && <b {...own.part('b')} />}
                </>
            )
        }
        const view = await mount(<Card />)
        await view.rerender(
            <Card
                more
                render={({ opacity }) => ({
                    width: `${opacity}px`,
                    height: '1px',
                })}
            />
        )
        const [a, b] = view.container.querySelectorAll('b')
        expect([a!.style.left, b!.style.left]).toEqual(['1px', '2px'])
        const i = view.container.querySelector('i')!
        // the style a key had is the page's again
        expect([i.style.width, i.style.opacity]).toEqual(['1px', ''])
        await view.rerender(
            <Card more render={(_, index) => ({ width: `${index + 5}px` })} />
        )
        expect(i.getAttribute('style')).toBe('width: 5px;')
        await view.rerender(<Card more />)
        act(() => card.set({ opacity: 0.5 }))
        expect(i.getAttribute('style')).toBe('opacity: 0.5;')
        await view.unmount()
    })

    it('a new one tells no listener: nothing moved', async () => {
        const mc = createManualClock()
        let renders = 0
        let card!: { set(v: { x: number }): void }
        function Card() {
            renders++
            const [seen, see] = useState({ x: 0 })
            const own = useAni(
                { x: 0 },
                { clock: mc.clock, render: ({ x }) => ({ left: `${x}px` }) }
            )
            card = own
            useEffect(
                () => own.onUpdate(({ value }) => see({ x: value.x })),
                [own]
            )
            return <i ref={own.ref}>{seen.x}</i>
        }
        const view = await mount(<Card />)
        await act(async () => card.set({ x: 1 }))
        expect(renders).toBe(2)
        expect(view.container.textContent).toBe('1')
        await view.unmount()
    })
})

describe('what is the same', () => {
    it('an ease written in line does not start again', async () => {
        const mc = createManualClock()
        const ease = (power: number) =>
            ani.curve({ duration: 1, ease: (t) => t ** power })
        function Card({ power }: { power: number; n: number }) {
            const card = useAni(
                { opacity: 0 },
                {
                    to: ani.sequence([
                        ani.set({ opacity: 0 }),
                        ani.to({ opacity: 1 }, ease(power)),
                    ]),
                    clock: mc.clock,
                }
            )
            return <i ref={card.ref} style={card.style} />
        }
        const view = await mount(<Card power={1} n={0} />)
        for (let n = 1; n <= 10; n++) {
            mc.frames(1, 100)
            await view.rerender(<Card power={1} n={n} />)
        }
        expect(styles(view, 'opacity')).toEqual(['1'])
        await view.rerender(<Card power={2} n={0} />)
        mc.frames(5, 100)
        expect(styles(view, 'opacity')).toEqual(['0.25'])
        await view.unmount()
    })

    it('a goal takes a held timeline over, and a stagger of one value is rejected', async () => {
        const mc = createManualClock()
        let run: { readonly status: string } | null = null
        function Card({ to }: { to?: object }) {
            const card = useAni({ x: 0 }, { to: to as never, clock: mc.clock })
            run ??= card.to({ x: 100 }).seek(0).pause()
            return <i ref={card.ref} />
        }
        const view = await mount(<Card />)
        expect(run!.status).toBe('PAUSED')
        await view.rerender(<Card to={{ x: 0 }} />)
        expect(run!.status).toBe('IDLE')
        await expect(
            view.rerender(<Card to={ani.stagger({ x: 0 }, 0.1)} />)
        ).rejects.toThrow('ani.stagger')
    })

    it('`useAniValue`: a list that grows at rest, and a `Set`', async () => {
        const mc = createManualClock()
        type List = AniList<{ opacity: number }>
        const Count = memo(({ list }: { list: List }) => {
            const n = useAniValue(list, (all) => all.length)
            const on = useAniValue(
                list,
                (all) =>
                    new Set(
                        all.flatMap(({ opacity }, i) =>
                            opacity > 0 ? [i] : []
                        )
                    )
            )
            return <p>{`${n}: ${[...on].join()}`}</p>
        })
        let grow!: () => void
        let list!: { at(i: number): { set(v: object): void } }
        function Rows() {
            const [n, more] = useReducer((n: number) => n + 2, 1)
            const rows = useAniList({ opacity: 0 }, { clock: mc.clock })
            grow = more
            list = rows as never
            return (
                <>
                    <Count list={rows} />
                    {Array.from({ length: n }, (_, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: rows by place
                        <i key={i} ref={rows.ref(i)} />
                    ))}
                </>
            )
        }
        const view = await mount(<Rows />)
        await act(async () => grow())
        expect(view.container.querySelector('p')!.textContent).toBe('3: ')
        await act(async () => list.at(1).set({ opacity: 1 }))
        expect(view.container.querySelector('p')!.textContent).toBe('3: 1')
        await view.unmount()
    })
})
