import { describe, it } from 'vitest'
import { physics } from '~/physics'
import { ani } from '..'
import {
    bench,
    box,
    closed,
    code,
    is,
    line,
    near,
    open,
    settled,
    springOf,
} from './kit'

describe('definitions put together', () => {
    it('a sequence gives a spring its written time and hands the velocity on', () => {
        const b = bench(),
            m = ani.value(
                { x: 0 },
                { transition: springOf({ duration: 0.3 }), clock: b.clock }
            )
        m.to({ x: ani.sequence([100, 0]) })
        b.run(0.3)
        const s = physics.spring({ duration: 0.3 }),
            x = 100 + s.at(0.3, -100, 0),
            v = s.velocity(0.3, -100, 0)
        near(m.value.x, x)
        b.run(0.1)
        near(m.value.x, s.at(0.1, x, v))
    })

    it('a parallel lasts as long as its longest branch', () => {
        const m = ani.value({ x: 0, o: 0 }, { clock: bench().clock })
        near(
            m.to({ o: ani.to(1, line(0.5)), x: ani.to(1, line(0.8)) }).duration,
            0.8
        )
        const n = ani.value({ x: 0, o: 0 }, { clock: bench().clock })
        near(
            n.to(
                ani.parallel([
                    ani.to({ o: 1 }, line(0.5)),
                    ani.to({ x: 1 }, line(0.8)),
                ])
            ).duration,
            0.8
        )
    })

    it('a delay', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        m.to(ani.delay(0.2, ani.to({ x: 1 }, line(0.2))))
        b.run(0.2)
        near(m.value.x, 0)
        b.run(0.1)
        near(m.value.x, 0.5)
    })

    it('a stagger over the keys of one element', () => {
        const b = bench(),
            m = ani.value(
                { a: 0, b: 0 },
                { transition: line(0.2), clock: b.clock }
            )
        m.to(ani.stagger([{ a: 1 }, { b: 1 }], 0.1))
        b.run(0.2)
        near(m.value.a, 1)
        near(m.value.b, 0.5)
    })

    it('a loop of three', () => {
        const b = bench(),
            m = ani.value({ s: 1 }, { transition: line(0.1), clock: b.clock })
        near(m.to({ s: ani.loop(ani.sequence([2, 1]), 3) }).duration, 0.6)
        b.run(0.5)
        near(m.value.s, 2)
    })

    it('an endless loop is left for another value', () => {
        const b = bench(),
            m = ani.value({ s: 1, x: 0 }, { clock: b.clock })
        if (m.to({ s: ani.loop(ani.sequence([1.2, 1])) }).duration !== Infinity)
            throw Error('finite')
        m.to({ x: 5 })
        b.run(4.3)
        if (m.value.s <= 1) throw Error('loop stopped')
        m.to({ s: 1 })
        b.run(3)
        is(m.value, { s: 1, x: 5 })
        is(m.status, 'IDLE')
    })

    it('a turn that starts over each time', () => {
        const b = bench(),
            m = ani.value({ rotate: 0 }, { clock: b.clock })
        m.to({
            rotate: ani.loop(ani.sequence([ani.set(0), ani.to(360, line(1))])),
        })
        b.run(2.25)
        near(m.value.rotate, 90)
    })

    it('a definition built by a function when it runs', () => {
        const b = bench(),
            m = ani.value({ y: 200 }, { clock: b.clock }),
            recover = (over: number, end: number) =>
                ani.sequence([ani.to(over, line(0.3)), ani.to(end, line(0.5))])
        const go = m.to({ y: recover(-30, 0) })
        b.run(0.3)
        near(m.value.y, -30)
        near(go.duration, 0.8)
    })

    it('the way written innermost wins', () => {
        const b = bench(),
            m = ani.value(
                { x: 0, y: 0, z: 0 },
                { transition: line(4), clock: b.clock }
            )
        const go = m.to(
            ani.sequence([
                ani.to({ x: 1, y: ani.to(1, line(0.5)) }, line(1)),
                { z: 1 },
            ])
        )
        b.run(0.25)
        near(m.value.y, 0.5)
        near(m.value.x, 0.25)
        near(go.duration, 5)
    })

    it('several elements in one sequence: a card after its backdrop', () => {
        const b = bench(),
            bg = box(),
            card = box(),
            m = ani.value({ dim: 0, y: 40, card: 0 }, { clock: b.clock })
        m.bind(bg, (v) => ({ opacity: v.dim }))
        m.bind(card, (v) => ({
            opacity: v.card,
            transform: `translateY(${v.y}px)`,
        }))
        m.to(ani.sequence([ani.to({ dim: 0.5 }, line(0.2)), { card: 1, y: 0 }]))
        b.run(0.2)
        is(card.style.opacity, '0')
        b.run(3)
        is(
            [bg.style.opacity, card.style.opacity, card.style.transform],
            ['0.5', '1', 'translateY(0px)']
        )
    })

    it('await does the next thing after the end', async () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        const run = m.to({ x: 1 }, line(0.1))
        b.run(0.2)
        is(await run.finished, 'ended')
    })

    it('a state is a definition with a name', () => {
        const b = bench(),
            m = ani.value(closed, { clock: b.clock })
        m.to(open)
        b.run(4)
        is(m.value, { height: 400, r: 0 })
        m.to(closed, springOf({ duration: 0.2 }))
        b.run(4)
        is(m.value, { height: 80, r: 12 })
    })

    it('a state chosen by data comes from an object, and an unknown name says so', () => {
        const b = bench(),
            looks = { closed, open },
            m = ani.value(looks.closed, { clock: b.clock })
        m.to(looks['open' as keyof typeof looks])
        b.run(4)
        is(m.value.height, 400)
        code(() => m.to((looks as any).opne), 'ANI_INVALID_NODE')
    })

    it("the state being gone to is the application's to keep", () => {
        const m = ani.value(closed, { clock: bench().clock })
        m.to(open)
        is(m.target, { height: 400, r: 0 })
        m.to({ r: 3 })
        is(m.target, { height: 400, r: 3 })
    })

    it('an endless loop in an endless loop', () => {
        const b = bench(),
            blink = ani.loop(
                ani.sequence([
                    ani.to({ x: 1 }, line(0.1)),
                    ani.to({ x: 0 }, line(0.1)),
                ])
            ),
            m = ani.value({ x: 0, y: 0 }, { clock: b.clock })
        m.to(ani.loop(blink))
        b.run(0.25)
        near(m.value.x, 0.5)
        m.set({ x: 0 })
        m.to(ani.loop(ani.parallel([ani.to({ y: 1 }, line(1)), blink])))
        b.run(0.45)
        near(m.value.y, 0.45)
        near(m.value.x, 0.5)
    })

    it('a definition that only waits takes as long', async () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            t = m.to(ani.sequence([ani.delay(0.2), ani.delay(0.1)]))
        near(t.duration, 0.3)
        b.run(0.2)
        is(t.status, 'PLAYING')
        b.run(0.15)
        is(await settled(t.finished), 'ended')
        is(b.idle, true)
    })

    it('of two steps for one key at one instant the later written wins', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        m.to(
            ani.parallel([
                ani.sequence([ani.to({ x: 1000 }, line(1))]),
                { x: 0 },
            ])
        )
        b.run(0.1)
        near(m.value.x, 0)
    })

    it('a way for a whole group, under those written inside', () => {
        const b = bench(),
            steps = ani.sequence([{ x: 1 }, ani.to({ x: 0 }, line(1))]),
            m = ani.value({ x: 0, y: 0 }, { clock: b.clock }),
            t = m.to(
                ani.sequence([
                    ani.to(steps, line(0.2)),
                    ani.to({ y: 1 }, line(0.1)),
                ])
            )
        near(t.duration, 1.3)
        b.run(0.1)
        near(m.value.x, 0.5)
        b.run(0.6)
        near(m.value.x, 0.5)
        const pulse = ani.to(ani.sequence([2, 1]), line(0.1)),
            n = ani.value({ s: 1 }, { clock: b.clock })
        n.to({ s: pulse })
        b.run(0.05)
        near(n.value.s, 1.5)
    })
})
