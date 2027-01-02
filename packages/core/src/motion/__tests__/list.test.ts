import { describe, it } from 'vitest'
import { ani } from '..'
import { bench, box, closed, code, is, line, near, open } from './kit'

describe('ani.list', () => {
    it('the items of a list appear in turn', () => {
        const b = bench(),
            els = [0, 1, 2].map(box),
            l = ani.list({ opacity: 0, translateY: 12 }, { clock: b.clock })
        l.bind(els)
        is(l.count, 3)
        l.to(ani.stagger(ani.to({ opacity: 1, translateY: 0 }, line(0.2)), 0.1))
        b.run(0.2)
        els.forEach((e, i) => near(+e.style.opacity, [1, 0.5, 0][i]!))
    })

    it('each item starts from its own values, with its own delay', () => {
        const b = bench(),
            l = ani.list((i) => ({ x: i * 10 }), { count: 4, clock: b.clock })
        l.to(
            ani.stagger({ x: 0 }, (i, n) => (n - 1 - i) * 0.1),
            line(1)
        )
        b.run(0.5)
        near(l.value[3]!.x, 15)
        near(l.value[0]!.x, 0)
        near(l.value[1]!.x, 7)
    })

    it('each item has its own target', () => {
        const b = bench(),
            l = ani.list({ x: 0 }, { count: 3, clock: b.clock })
        l.to((i) => ({ x: i * 80 }))
        b.run(3)
        is(
            l.value.map((v) => v.x),
            [0, 80, 160]
        )
        l.to(ani.stagger((i) => ({ x: i }), 0.1))
        b.run(3)
        is(
            l.value.map((v) => v.x),
            [0, 1, 2]
        )
    })

    it('one item moves by itself', () => {
        const b = bench(),
            l = ani.list({ x: 0 }, { count: 3, clock: b.clock })
        l.at(1).set({ x: 50 })
        l.at(1).to({ x: -300 }, { velocity: { x: -900 } })
        near(l.velocity[1]!.x, -900)
        b.run(3)
        is(
            l.value.map((v) => v.x),
            [0, -300, 0]
        )
    })

    it('items come and go', () => {
        const b = bench(),
            l = ani.list({ o: 0 }, { count: 2, clock: b.clock })
        l.to({ o: 1 })
        b.run(3)
        l.resize(3)
        is(
            l.value.map((v) => v.o),
            [1, 1, 0]
        )
        l.resize(1)
        is(l.count, 1)
    })

    it('a list turned around keeps the speed of each item', () => {
        const b = bench(),
            l = ani.list({ x: 0 }, { count: 3, clock: b.clock })
        l.to(ani.stagger({ x: 100 }, 0.05))
        b.run(0.12)
        const v = l.velocity.map((q: any) => q.x)
        l.to({ x: 0 })
        l.velocity.forEach((q: any, i: number) => near(q.x, v[i]!))
    })

    it('a definition for one moves a list as it is', () => {
        const b = bench(),
            one = ani.value(closed, { clock: b.clock }),
            l = ani.list(closed, { count: 2, clock: b.clock })
        one.to(open)
        l.to(ani.stagger(open, 0.1))
        b.run(4)
        is(l.value, [one.value, one.value])
    })

    it('an item taken away in flight lets go of the clock', () => {
        const b = bench(),
            l = ani.list({ x: 0 }, { count: 3, clock: b.clock })
        l.at(2).to({ x: 1 }, line(1))
        b.run(0.2)
        l.resize(2)
        is(l.status, 'IDLE')
        b.run(0.02)
        is(b.idle, true)
        const p = 0
        l.to({ x: 1 })
        l.at(1).scrub({ x: 1 }, () => p)
        l.resize(0)
        is(l.status, 'IDLE')
    })

    it('an item there is not is a coded error', () => {
        const b = bench(),
            l = ani.list({ x: 0 }, { count: 3, clock: b.clock }),
            t = l.at(2).timeline({ x: 1 })
        code(() => l.at(5).to({ x: 1 }), 'ANI_INVALID_OPTIONS')
        code(() => l.at(5).set({ x: 1 }), 'ANI_INVALID_OPTIONS')
        l.resize(1)
        code(() => t.play(), 'ANI_INVALID_OPTIONS')
        code(() => ani.list({ x: 0 }, { count: -1 }), 'ANI_INVALID_OPTIONS')
    })

    it('an item there is not does not move the whole list', () => {
        const l = ani.list({ x: 0 }, { count: 3, clock: bench().clock })
        code(() => l.at(-1), 'ANI_INVALID_OPTIONS')
        code(() => l.at(3), 'ANI_INVALID_OPTIONS')
    })

    it('a stagger is repeated as a whole', () => {
        const b = bench(),
            l = ani.list({ x: 0 }, { count: 3, clock: b.clock }),
            t = l.to(
                ani.loop(
                    ani.sequence([
                        ani.set({ x: 0 }),
                        ani.stagger(ani.to({ x: 1 }, line(0.2)), 0.1),
                    ]),
                    2
                )
            )
        near(t.duration, 0.8)
        for (let i = 1; i <= 38; i++) {
            b.run(0.02)
            // where one turn meets the next, both are right
            if (i === 20) continue
            const at = (i * 0.02) % 0.4
            l.value.forEach(({ x }, k) => {
                near(x, Math.min(1, Math.max(0, (at - 0.1 * k) / 0.2)), 1e-6)
            })
        }
    })

    it('a whole list is set, staggered in, and staggered out backwards in one definition', () => {
        const b = bench(),
            l = ani.list({ o: 1 }, { count: 3, clock: b.clock }),
            show = ani.sequence([
                ani.set({ o: 0 }),
                ani.stagger(ani.to({ o: 1 }, line(0.1)), 0.1),
                ani.delay(0.2),
                ani.stagger(
                    ani.to({ o: 0 }, line(0.1)),
                    (i, n) => (n - 1 - i) * 0.1
                ),
            ]),
            t = l.timeline(show)
        near(t.duration, 0.8)
        t.seek(0)
        is(
            l.value.map((v) => v.o),
            [0, 0, 0]
        )
        t.seek(0.15)
        near(l.value[0]!.o, 1)
        near(l.value[1]!.o, 0.5)
        t.seek(0.5)
        is(
            l.value.map((v) => v.o),
            [1, 1, 1]
        )
        t.seek(0.55)
        near(l.value[2]!.o, 0.5)
        near(l.value[0]!.o, 1)
        l.resize(4)
        near(l.timeline(show).duration, 1)
    })

    it('items that move alike are worked out once and drawn by one call', () => {
        const b = bench(),
            es = [box(), box(), box()],
            l = ani.list({ x: 0 }, { clock: b.clock })
        let n = 0
        l.bind(es, (v) => (n++, { left: v.x }))
        l.to({ x: 10 }, line(1))
        b.run(0.5)
        n = 0
        b.run(0.01)
        is(n, 1)
        is(new Set(es.map((e) => e.style.left)).size, 1)
        l.at(1).to({ x: 0 }, line(1))
        b.run(0.1)
        if (
            es[0]!.style.left === es[1]!.style.left ||
            es[0]!.style.left !== es[2]!.style.left
        )
            throw Error('shared too much')
        b.run(2)
        is(
            l.value.map((v) => v.x),
            [10, 0, 10]
        )
    })

    it('no old picture shows in the frame items part', () => {
        const b = bench(),
            es = [box(), box()],
            l = ani.list({ x: 0, o: 0 }, { clock: b.clock })
        l.bind(es, (v) => ({ left: v.x }))
        l.to({ x: 100 }, line(1))
        l.to(ani.sequence([ani.to({ o: 1 }, line(0.2)), ani.delay(0.3)]))
        for (let i = 0; i < 60; i++) {
            b.run(0.01)
            is(es[0]!.style.left, es[1]!.style.left)
            near(Number.parseFloat(es[1]!.style.left!), l.value[1]!.x)
        }
    })

    it('a hand one twin lets go of leaves the speed another twin was given', () => {
        const b = bench(),
            l = ani.list({ x: 0, y: 0 }, { count: 5, clock: b.clock })
        l.to({ y: 100 }, line(2))
        b.run(0.05, 10)
        for (const i of [1, 2, 3]) l.at(i).follow({ x: 10 }, ani.instant)
        b.run(0.02, 10)
        for (const i of [1, 2, 3]) l.at(i).follow({ x: 20 }, ani.instant)
        b.run(0.1, 10)
        is(l.at(3).velocity.x, 500)
        l.at(2).to({ y: 0 })
        is(l.at(3).velocity.x, 500)
    })

    it('an element bound past the end takes its style when its item comes', () => {
        const b = bench(),
            es = [box(), box(), box()],
            l = ani.list({ x: 0 }, { count: 1, clock: b.clock })
        const look = ani.style({ transform: ani.css`translateX(${'x'}px)` })
        for (let i = 0; i < 3; i++) l.bindAt(i, es[i]!, look)
        l.resize(3)
        l.to({ x: 10 }, line(0.1))
        b.run(0.2)
        is(es[2]!.style.transform, 'translateX(10px)')
    })

    it('an element whose item comes back with other keys takes its style for them', () => {
        const b = bench(),
            es = [box(), box()]
        let wide = false
        const l = ani.list(() => (wide ? { y: 5, x: 0 } : { x: 0 }), {
            count: 2,
            clock: b.clock,
        })
        const look = ani.style({ transform: ani.css`translateX(${'x'}px)` })
        l.bind(es, look)
        l.resize(1)
        wide = true
        l.resize(2)
        l.at(1).set({ x: 10 })
        is(es[1]!.style.transform, 'translateX(10px)')
    })

    it("one item moved from another value's onUpdate leaves the others alone", () => {
        const b = bench(),
            es = [box(), box(), box()],
            m = ani.value({ y: 0 }, { clock: b.clock }),
            l = ani.list({ x: 0 }, { clock: b.clock })
        l.bind(es, (v) => ({ left: v.x }))
        m.to({ y: 1 }, line(0.3))
        l.to({ x: 100 }, line(1))
        let k = 0
        m.onUpdate(() => {
            if (++k === 20) l.at(0).to({ x: 0 }, line(1))
        })
        for (let i = 0; i < 40; i++) {
            b.run(0.01)
            near(Number.parseFloat(es[2]!.style.left!), l.value[2]!.x)
        }
    })

    it('many timelines of one list start, wait, go on and end each by itself', async () => {
        const COUNT = 60
        const b = bench(),
            l = ani.list({ x: 0 }, { count: COUNT, clock: b.clock })
        const first = l.value.map((_, i) => l.at(i).to({ x: 100 }, line(1)))
        b.run(0.5)
        // every third goes another way, every fifth waits
        const second = first.map((_, i) =>
            i % 3 === 0 ? l.at(i).to({ x: 0 }, line(1)) : null
        )
        for (let i = 0; i < COUNT; i += 5) (second[i] ?? first[i]!).pause()
        for (let i = 0; i < COUNT; i++) near(l.at(i).value.x, 50)
        b.run(0.5)
        for (let i = 0; i < COUNT; i++) {
            const x = i % 5 === 0 ? 50 : i % 3 === 0 ? 25 : 100
            near(l.at(i).value.x, x)
            near(l.value[i]!.x, x)
            is(l.at(i).target.x, i % 3 === 0 ? 0 : 100)
        }
        // those that waited go on, last one first
        for (let i = COUNT - 5; i >= 0; i -= 5) (second[i] ?? first[i]!).play()
        b.run(1.1)
        for (let i = 0; i < COUNT; i++)
            near(l.at(i).value.x, i % 3 === 0 ? 0 : 100)
        const ends = await Promise.all(
            [...first, ...second.filter((run) => run !== null)].map(
                (run) => run.finished
            )
        )
        is(ends.filter((end) => end === 'interrupted').length, COUNT / 3)
        is(b.idle, true)
    })
})
