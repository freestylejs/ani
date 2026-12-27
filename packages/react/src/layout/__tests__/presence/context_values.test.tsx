// @vitest-environment jsdom

import type { PresenceContextValue } from '@freestylejs/ani-binding'
// AnimatePresence keeps each child's PresenceContext value while what it
// carries holds (presence_values.ts): a render that changes nothing for a
// child re-renders none of its consumers, so a memoized child stays skipped.
import { memo, StrictMode, useContext } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { mount } from '../../../__tests__/helpers'
import { AnimatePresence } from '../..'
import { PresenceContext } from '../../context'

const COUNT = 50

afterEach(() => {
    document.body.innerHTML = ''
})

function harness() {
    const renders = new Map<string, number>()
    const values = new Map<string, PresenceContextValue>()
    const Child = memo(function Child({ id }: { id: string }) {
        const value = useContext(PresenceContext)
        if (value) values.set(id, value)
        renders.set(id, (renders.get(id) ?? 0) + 1)
        return <span data-id={id} />
    })
    function App({
        ids,
        custom,
    }: {
        ids: readonly string[]
        custom?: unknown
    }) {
        return (
            <AnimatePresence custom={custom}>
                {ids.map((id) => (
                    <Child key={id} id={id} />
                ))}
            </AnimatePresence>
        )
    }
    const total = () => [...renders.values()].reduce((sum, n) => sum + n, 0)
    return { App, renders, values, total }
}

const ids = Array.from({ length: COUNT }, (_, i) => `item-${i}`)

describe('AnimatePresence context values', () => {
    it(`re-renders none of ${COUNT} memoized children when its own render changes nothing for them`, async () => {
        const { App, total, values } = harness()
        const custom = { theme: 'dark' }
        const view = await mount(<App ids={ids} custom={custom} />)
        expect(total()).toBe(COUNT)
        const before = new Map(values)
        await view.rerender(<App ids={ids} custom={custom} />)
        await view.rerender(<App ids={ids} custom={custom} />)
        // without the store every value is rebuilt each render: 50 more per render (150 here)
        expect(total()).toBe(COUNT)
        for (const id of ids) expect(values.get(id)).toBe(before.get(id))
        await view.unmount()
    })

    it('rebuilds every value when custom changes, and only then', async () => {
        const { App, total, values } = harness()
        const view = await mount(<App ids={ids} custom={1} />)
        await view.rerender(<App ids={ids} custom={2} />)
        expect(total()).toBe(2 * COUNT)
        for (const id of ids) expect(values.get(id)?.custom).toBe(2)
        // NaN is the same custom (Object.is), so it is no change
        await view.rerender(<App ids={ids} custom={Number.NaN} />)
        await view.rerender(<App ids={ids} custom={Number.NaN} />)
        expect(total()).toBe(3 * COUNT)
        await view.unmount()
    })

    it('rebuilds only the value of a child that starts to exit; it acts on that exit', async () => {
        const { App, renders, values } = harness()
        const view = await mount(<App ids={ids} />)
        const leaving = ids[7] as string
        const kept = values.get(ids[8] as string)
        await view.rerender(<App ids={ids.filter((id) => id !== leaving)} />)
        expect(renders.get(leaving)).toBe(2)
        expect(values.get(leaving)?.present).toBe(false)
        for (const id of ids)
            if (id !== leaving) expect(renders.get(id)).toBe(1)
        expect(values.get(ids[8] as string)).toBe(kept)
        // the kept exit's settle releases the departing child (no registrant waits)
        values.get(leaving)?.settle()
        await view.rerender(<App ids={ids.filter((id) => id !== leaving)} />)
        expect(document.querySelector(`[data-id="${leaving}"]`)).toBeNull()
        await view.unmount()
    })

    it('a child that re-enters gets a new value that is present again', async () => {
        const { App, values } = harness()
        const view = await mount(<App ids={ids} />)
        const first = values.get('item-3')
        // a registrant keeps the exit open, so the child is still mounted when it returns
        const id = first?.register()
        await view.rerender(<App ids={ids.filter((x) => x !== 'item-3')} />)
        const exiting = values.get('item-3')
        expect(exiting?.present).toBe(false)
        await view.rerender(<App ids={ids} />)
        const back = values.get('item-3')
        expect(back?.present).toBe(true)
        expect(back).not.toBe(exiting)
        if (id !== undefined) back?.unregister(id)
        await view.unmount()
    })

    it('keeps its values across StrictMode double renders, and a kept exit still acts', async () => {
        const { App, total, values } = harness()
        const strict = (list: readonly string[]) => (
            <StrictMode>
                <App ids={list} />
            </StrictMode>
        )
        const view = await mount(strict(ids))
        const mounted = total()
        const before = new Map(values)
        await view.rerender(strict(ids))
        await view.rerender(strict(ids))
        // the second render of each double render takes the values the first took
        expect(total()).toBe(mounted)
        for (const id of ids) expect(values.get(id)).toBe(before.get(id))
        const leaving = ids[5] as string
        const rest = ids.filter((id) => id !== leaving)
        await view.rerender(strict(rest))
        expect(values.get(leaving)?.present).toBe(false)
        await view.rerender(strict(rest))
        values.get(leaving)?.settle()
        await view.rerender(strict(rest))
        expect(document.querySelector(`[data-id="${leaving}"]`)).toBeNull()
        expect(document.querySelectorAll('[data-id]')).toHaveLength(COUNT - 1)
        await view.unmount()
    })
})
