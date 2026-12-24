import { describe, it } from 'vitest'
import { ani } from '..'
import {
    bench,
    box,
    curve,
    is,
    later,
    line,
    near,
    spring,
    springOf,
} from './kit'

describe('ani.value', () => {
    it('a hover and a press write a value, and the target changes', () => {
        const b = bench(),
            e = box(),
            m = ani.value({ scale: 1, opacity: 0.7 }, { clock: b.clock })
        m.bind(e)
        m.to({ scale: 1.25, opacity: 1 })
        b.run(0.1)
        near(m.value.scale, 1.25 + spring(0.1, -0.25))
        m.to({ scale: 1, opacity: 0.7 })
        b.run(3)
        is([e.style.transform, e.style.opacity], ['scale(1)', '0.7'])
    })

    it('a written time and curve', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        m.to({ x: 100 }, line(0.5))
        b.run(0.25)
        near(m.value.x, 50)
    })

    it('a first appearance: several keys, one spring', () => {
        const b = bench(),
            e = box(),
            m = ani.value(
                { opacity: 0, skew: 2, translateX: -10, scale: 0.975 },
                { transition: springOf({ duration: 1.364 }), clock: b.clock }
            )
        m.bind(e)
        m.to({ opacity: 1, skew: 0, translateX: 0, scale: 1 })
        b.run(8)
        is(m.value, { opacity: 1, skew: 0, translateX: 0, scale: 1 })
    })

    it('one spring for the whole value, said once', () => {
        const b = bench(),
            s = { duration: 0.4443, bounce: -0.5286 },
            m = ani.value({ v: 0 }, { transition: springOf(s), clock: b.clock })
        m.to({ v: 1 })
        b.run(0.2)
        near(m.value.v, 1 + spring(0.2, -1, 0, s))
    })

    it('a spring of its own for each key, written where the key is', () => {
        const b = bench(),
            m = ani.value({ w: 20, alpha: 0 }, { clock: b.clock })
        m.to({
            w: ani.to(80, springOf({ duration: 0.3, bounce: 0.18 })),
            alpha: ani.to(1, springOf({ duration: 0.18 })),
        })
        b.run(0.1)
        near(
            m.value.w,
            80 + spring(0.1, -60, 0, { duration: 0.3, bounce: 0.18 })
        )
        near(
            m.value.alpha,
            1 + spring(0.1, -1, 0, { duration: 0.18, bounce: 0 })
        )
    })

    it("a curve of the app's own is a function", () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        m.to({ x: 1 }, curve({ duration: 1, ease: (p) => p ** 3 }))
        b.run(0.5)
        near(m.value.x, 0.125)
    })

    it('a curve of its own for each key', () => {
        const b = bench(),
            m = ani.value({ x: 0, y: 0 }, { clock: b.clock })
        m.to({
            x: ani.to(1, line(1)),
            y: ani.to(1, curve({ duration: 1, ease: (p) => p * p })),
        })
        b.run(0.5)
        near(m.value.x, 0.5)
        near(m.value.y, 0.25)
    })

    it('one key jumps while another moves', () => {
        const b = bench(),
            m = ani.value({ z: 0, x: 0 }, { clock: b.clock })
        m.to({ z: ani.set(9), x: 1 })
        is(m.value.z, 9)
        b.run(0.1)
        near(m.value.x, 1 + spring(0.1, -1))
    })

    it('a color and a number together', () => {
        const b = bench(),
            e = box(),
            m = ani.value(
                { backgroundColor: ani.color('#3355ff'), translateX: 0 },
                { clock: b.clock }
            )
        m.bind(e)
        m.to({ backgroundColor: '#ff3366' })
        m.to({ translateX: 10 })
        b.run(3)
        is(m.value.translateX, 10)
        is(m.value.backgroundColor, e.style.backgroundColor)
        if (!/^(#|rgb|oklab)/.test(e.style.backgroundColor))
            throw Error(e.style.backgroundColor)
    })

    it('a new target in flight goes on from the position and the velocity', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        m.to({ x: 100 })
        b.run(0.19)
        const p = m.value.x,
            v = m.velocity.x
        m.to({ x: 160 })
        near(m.value.x, p, 1e-9)
        near(m.velocity.x, v)
        if (v < 50) throw Error('not moving')
    })

    it('stop() and go again starts from rest', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        m.to({ x: 100 })
        b.run(0.1)
        m.stop()
        m.to({ x: 0 })
        near(m.velocity.x, 0)
    })

    it('adding to the target: three presses are +300', () => {
        const b = bench(),
            m = ani.value({ y: 0 }, { clock: b.clock })
        for (let i = 0; i < 3; i++) {
            m.to({ y: m.target.y + 100 })
            b.run(0.05)
        }
        b.run(3)
        is(m.value.y, 300)
    })

    it('a key nobody named goes on with its curve and the rest of its sequence', async () => {
        const b = bench(),
            m = ani.value({ x: 0, o: 0 }, { clock: b.clock }),
            r: string[] = []
        void m
            .to({
                o: ani.sequence([ani.to(1, line(0.4)), ani.to(0, line(0.4))]),
            })
            .finished.then((x) => r.push(x))
        b.run(0.2)
        m.to({ x: 50 })
        b.run(0.2)
        near(m.value.o, 1, 1e-9)
        b.run(0.2)
        near(m.value.o, 0.5)
        b.run(3)
        await later()
        is(r, ['ended'])
    })

    it('finished is told by key: only the motion that lost one is interrupted', async () => {
        const b = bench(),
            m = ani.value({ x: 0, y: 0 }, { clock: b.clock }),
            r: string[] = []
        void m.to({ x: 1 }).finished.then((q) => r.push('x ' + q))
        void m.to({ y: 1 }).finished.then((q) => r.push('y ' + q))
        await later()
        b.run(0.05)
        void m.to({ x: 2 }).finished.then((q) => r.push('x2 ' + q))
        await later()
        b.run(4)
        await later()
        is(r.sort(), ['x interrupted', 'x2 ended', 'y ended'])
    })

    it('a short value cuts a long sequence', () => {
        const b = bench(),
            m = ani.value({ x: 0, s: 1 }, { clock: b.clock })
        m.to(
            ani.sequence([
                { x: 100 },
                { x: 0, s: ani.to(2, curve({ duration: 0.3, ease: 'out' })) },
            ])
        )
        b.run(0.62)
        const p = m.value.x,
            v = m.velocity.x
        m.to({ x: -50 })
        near(m.value.x, p, 1e-9)
        near(m.velocity.x, v)
        b.run(4)
        is(m.value, { x: -50, s: 2 })
    })

    it('input is ignored while something moves', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        const tap = () => {
            if (m.status !== 'PLAYING') m.to({ x: m.target.x + 1 })
        }
        tap()
        b.run(0.05)
        tap()
        is(m.target.x, 1)
    })

    it('the same target sent again does not start over', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            t = () => m.to({ x: 100 }, line(1))
        t()
        b.run(0.5)
        t()
        b.run(0.25)
        near(m.value.x, 75)
    })

    it('a sequence that begins with a delay leaves the motion under way alone', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        m.to({ x: 100 })
        b.run(0.1)
        m.to(ani.delay(0.1, { x: 0 }))
        b.run(0.05)
        if (!(m.velocity.x > 0)) throw Error('stalled')
    })

    it('the same target is the same timeline, though a key settled first or a speed was given', () => {
        const b = bench(),
            m = ani.value({ x: 0, y: 0 }, { clock: b.clock }),
            t = m.to({ x: 0, y: 100 })
        b.run(0.1)
        is(m.to({ x: 0, y: 100 }) === t, true)
        const u = m.to({ y: 0 }, { velocity: { y: 500 } })
        b.run(0.05)
        is(m.to({ y: 0 }) === u, true)
    })
})
