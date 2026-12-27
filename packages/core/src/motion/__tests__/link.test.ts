import { describe, expect, it } from 'vitest'
import { ani } from '..'
import { Link } from '../link'
import { styled } from '../link_face'
import { ListLink } from '../link_list'
import { watchLooks } from '../link_watch'
import { bench, box, drawn, host, is, later, line, near } from './kit'

describe('what a component says of a value', () => {
    it('another look on the way is drawn, by either engine, whatever it looks like at the end', () => {
        const h = host()
        const e = box()
        const look = (unit: number) => ({
            to: { x: 0 },
            render: ({ x }: { x: number }) => ({ width: `${x * unit}px` }),
        })
        const m = ani.value(
            { x: 100 },
            { engine: h.engine, transition: line(1) }
        )
        const link = new Link(m, look(1))
        link.attach(e as never)
        link.say(look(1))
        h.pass(500)
        near(drawn(e, 'width')[0]!, 50, 0.2)
        const asked = e.runs.length
        // the same look by another function: what plays goes on
        link.say(look(1))
        h.pass(20)
        is(e.runs.length, asked)
        link.say(look(3))
        h.pass(20)
        near(drawn(e, 'width')[0]!, 3 * m.value.x, 0.5)
        link.dispose()
    })

    it('counts what its functions read when that changes what they draw', () => {
        const b = bench()
        let height = 100
        const m = ani.value({ p: 0 }, { clock: b.clock, transition: line(1) })
        const said = {
            render: ({ p }: { p: number }) => ({ height: p * height }),
        }
        const link = new Link(m, said, true)
        let asks = 0
        const changed = watchLooks(link, () => asks++)
        is(changed(), 0)
        height = 200
        // it stands where every height looks alike
        is(changed(), 0)
        m.to({ p: 1 })
        is(asks, 1)
        is(changed(), 0)
        height = 300
        is(changed(), 1)
        is(changed(), 1)
        m.set({ p: 0.5 })
        is(asks, 2)
        // a function that moves what it draws is not asked for ever
        const loops = new Link(m, {
            render: ({ p }: { p: number }) => {
                m.set({ p })
                return { height: p }
            },
        })
        const again: () => number = watchLooks(loops, () => again())
        again()
        link.dispose()
    })

    it('a value that is changed in place, where the application may do that', () => {
        const b = bench()
        const m = ani.value({ x: 0 }, { clock: b.clock })
        const goal = { x: 0 }
        const link = new Link(m, {}, true)
        link.go(link.ask(goal))
        goal.x = 5
        link.go(link.ask(goal))
        is(m.target, { x: 5 })
        link.dispose()
    })

    it('items an application makes itself, without an element', async () => {
        const b = bench()
        const list = ani.list({ x: 0 }, { clock: b.clock, transition: line(1) })
        const said = { to: ani.stagger({ x: 1 }, 1) }
        const link = new ListLink(list, said)
        list.resize(2)
        link.say(said)
        b.run(3)
        is(list.value, [{ x: 1 }, { x: 1 }])
        list.resize(4)
        link.say({ ...said })
        b.run(0.5)
        is(
            list.value.map(({ x }) => Math.round(x * 100)),
            [100, 100, 50, 0]
        )
        const e = { style: {} }
        const undo = link.attach(e, 0)
        await later()
        // from here on they are as many as its elements
        expect(list.value).toHaveLength(1)
        undo()
        await later()
        expect(list.value).toHaveLength(0)
        link.dispose()
    })

    it('parts said after their elements came each draw their own', () => {
        const b = bench()
        const link = new Link(ani.value({ x: 2 }, { clock: b.clock }), {}, true)
        const [one, two] = [box(), box()]
        link.attach(one as never, 0, 'one')
        link.attach(two as never, 0, 'two')
        link.say({
            parts: {
                one: ({ x }: { x: number }) => ({ width: `${x}px` }),
                two: ({ x }: { x: number }) => ({ width: `${x * 10}px` }),
            },
        })
        is([one.style.width, two.style.width], ['2px', '20px'])
        link.dispose()
    })

    it('elements beyond the count a list was said to have are items once it has none', async () => {
        const b = bench()
        const list = ani.list({ x: 0 }, { clock: b.clock, transition: line(1) })
        const to = () => ({ x: 1 })
        const link = new ListLink(list, { to, count: 1 }, true)
        for (let i = 0; i < 3; i++) link.attach(box() as never, i)
        link.say({ to, count: 1 })
        await later()
        is(list.count, 1)
        // another function that says the same of the items there were
        link.say({ to: () => ({ x: 1 }) })
        is(list.count, 3)
        b.run(2)
        is(list.value, [{ x: 1 }, { x: 1 }, { x: 1 }])
        link.dispose()
    })
})

describe('styled', () => {
    it('gives each value its own style, by a getter they share', () => {
        const values = [1, 2].map((x) => ani.value({ x }))
        values.forEach((value, i) => styled(value, () => i))
        const [a, b] = values.map(
            (value) => Object.getOwnPropertyDescriptor(value, 'style')!
        )
        expect(a!.get).toBe(b!.get)
        expect(a!.enumerable).toBe(false)
        expect(values.map((value) => (value as never)['style'])).toEqual([0, 1])
    })
})
