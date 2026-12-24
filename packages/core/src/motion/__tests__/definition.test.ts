import { describe, it } from 'vitest'
import { ani } from '..'
import { bench, box, code, is, line, near } from './kit'

describe('definitions', () => {
    it('small definitions are put together and moved by several values', () => {
        const b = bench(),
            quick = line(0.2),
            fade = { opacity: ani.to(1, quick) },
            rise = { translateY: ani.to(0, line(0.4)) },
            enter = { ...fade, ...rise },
            card = ani.value(
                { opacity: 0, translateY: 20 },
                { clock: b.clock }
            ),
            dim = ani.value({ opacity: 0 }, { clock: b.clock })
        card.to(enter)
        dim.to(fade)
        b.run(0.1)
        near(card.value.opacity, 0.5)
        near(card.value.translateY, 15)
        near(dim.value.opacity, 0.5)
    })

    it('any definition fits in any other', () => {
        const b = bench(),
            m = ani.value(
                { x: 0, y: 0 },
                { transition: line(0.1), clock: b.clock }
            ),
            hop = ani.sequence([1, 0]),
            twice = ani.loop(hop, 2)
        near(
            m.to(
                ani.sequence([
                    { x: twice },
                    ani.parallel([{ x: 5 }, { y: hop }]),
                    { y: 9 },
                ])
            ).duration,
            0.7
        )
        b.run(0.5)
        near(m.value.x, 5)
        near(m.value.y, 1)
        b.run(0.2)
        is(m.value, { x: 5, y: 9 })
    })

    it('two values play one definition and know nothing of each other', () => {
        const b = bench(),
            m = {
                x: ani.sequence([ani.to(1, line(0.2)), ani.to(0, line(0.2))]),
            },
            p = ani.value({ x: 0 }, { clock: b.clock }),
            q = ani.value({ x: 0 }, { clock: b.clock })
        p.to(m)
        b.run(0.1)
        q.to(m)
        b.run(0.2)
        near(p.value.x, 0.5)
        near(q.value.x, 1)
        p.stop()
        b.run(0.05)
        near(q.value.x, 0.75)
    })

    it('a definition that names no key fits any key', () => {
        const b = bench(),
            pop = ani.sequence([ani.to(1.2, line(0.1)), ani.to(1, line(0.1))]),
            m = ani.value({ scale: 1, glow: 1 }, { clock: b.clock })
        m.to({ scale: pop, glow: ani.delay(0.1, pop) })
        b.run(0.1)
        near(m.value.scale, 1.2)
        near(m.value.glow, 1)
        b.run(0.1)
        near(m.value.glow, 1.2)
        code(() => m.to(pop as any), 'ANI_INVALID_CONFIG')
    })

    it('bind() draws at once, scrub() goes straight, and the same target returns the timeline under way', async () => {
        const b = bench(),
            m = ani.value({ x: 4 }, { clock: b.clock, transition: line(1) }),
            e: any = { style: {} }
        m.bind(e, (v) => ({ opacity: v.x }))
        near(+e.style.opacity, 4)
        let p = 0.5
        const off = m.scrub({ x: 10 }, () => p)
        near(m.value.x, 7)
        p = 0
        b.run(0.1)
        near(m.value.x, 4)
        off.pause()
        near(m.value.x, 4)
        m.scrub({ x: 10 }, () => p)
        m.set({ x: 100 })
        b.run(0.1)
        near(m.value.x, 100)
        if (m.status !== 'IDLE') throw Error(m.status)
        const r: string[] = []
        void m.to({ x: 0 }).finished.then((x) => r.push(x))
        b.run(0.5)
        void m.to({ x: 0 }).finished.then((x) => r.push(x))
        near(m.value.x, 50, 2)
        b.run(1)
        await 0
        await 0
        if (r.join() !== 'ended,ended') throw Error(r.join())
    })

    it('to() takes the speed of a finger, and the first step of a sequence leaves with it', () => {
        const b = bench(),
            m = ani.value({ x: 0, y: 0 }, { clock: b.clock })
        m.set({ x: 50 })
        m.to({ x: 0 }, { velocity: { x: 900 }, transition: line(1) })
        near(m.value.x, 50)
        m.to({ x: 0 }, { velocity: { x: 900 } })
        near(m.velocity.x, 900)
        m.set({ x: 1 })
        near(m.velocity.x, 0)
        m.to(ani.delay(0.1, { x: 0 }), { velocity: { x: 500 } })
        b.run(0.1)
        near(m.value.x, 1)
        near(m.velocity.x, 500)
        code(() => m.to({ x: 0 }, { velocity: { y: 1 } }), 'ANI_INVALID_CONFIG')
        code(() => m.to({ x: 0 }, { duration: 1 } as any), 'ANI_INVALID_NODE')
    })

    it('a value with a unit is text', () => {
        const b = bench(),
            e = box(),
            m = ani.value({ width: ani.length('0%') }, { clock: b.clock })
        m.bind(e)
        m.to({ width: ani.to('50%', line(1)) })
        b.run(0.5)
        is(m.value.width, '25%')
        is(e.style.width, '25%')
    })

    it('steps made from an array', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { transition: line(0.1), clock: b.clock })
        m.to({ x: ani.sequence([0, 1, 2, 3]) })
        b.run(0.35)
        near(m.value.x, 2.5)
    })

    it('a definition in the wrong place says how to put it right', () => {
        const m = ani.value({ x: 0 }, { clock: bench().clock })
        code(
            () => m.to(ani.stagger({ x: 1 }, 0.1) as any),
            'ANI_INVALID_CONFIG'
        )
        code(
            () => m.to(ani.sequence([ani.stagger({ x: 1 }, 0.1)]) as any),
            'ANI_INVALID_CONFIG'
        )
        code(() => m.to({ x: ani.to({ x: 1 }) } as any), 'ANI_INVALID_CONFIG')
    })

    it('a function in a definition is asked once a timeline', () => {
        const b = bench(),
            l = ani.list({ x: 0 }, { count: 2, clock: b.clock })
        let n = 0
        const t = l.timeline(() => ({ x: ++n }), line(1))
        void t.duration
        t.play()
        b.run(1.1)
        is(
            l.value.map((v) => v.x),
            [1, 2]
        )
        t.seek(0)
        t.seek(9)
        is(
            l.value.map((v) => v.x),
            [1, 2]
        )
        is(n, 2)
        const j = bench({ reducedMotion: true }),
            k = ani.list({ x: 0 }, { count: 2, clock: j.clock })
        n = 0
        const u = k.to(() => ({ x: ++n }), line(1))
        u.seek(9)
        is(
            k.value.map((v) => v.x),
            [1, 2]
        )
    })

    it('what is written after an endless stagger is rejected', () => {
        const l = ani.list({ x: 0, y: 0 }, { count: 2, clock: bench().clock })
        code(
            () =>
                l.to(
                    ani.sequence([
                        ani.stagger(
                            () => ani.loop(ani.to({ x: 1 }, line(1))),
                            0.1
                        ),
                        { y: 1 },
                    ])
                ),
            'ANI_UNREACHABLE_NODE'
        )
    })
})
