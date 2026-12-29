import { describe, expect, it, vi } from 'vitest'
import { ani } from '..'
import {
    bench,
    box,
    code,
    curve,
    drawn,
    host,
    is,
    line,
    live,
    near,
    settled,
    spring,
    uncaught,
} from './kit'

describe('ani.browser', () => {
    it('the same target with another engine', () => {
        const h = host(),
            e = box(),
            m = ani.value({ translateY: 0 }, { engine: h.engine })
        m.bind(e)
        m.to({ translateY: 100 })
        is(live(e), 1)
        h.pass(200)
        near(m.value.translateY, 100 + spring(0.2, -100))
        h.pass(5000)
        is(m.status, 'IDLE')
        is(e.style.transform, 'translateY(100px)')
        is(live(e), 0)
    })

    it('a sequence, and a cut that keeps the velocity', () => {
        const h = host(),
            e = box(),
            m = ani.value({ translateX: 0, opacity: 0 }, { engine: h.engine })
        m.bind(e)
        m.to(
            ani.sequence([
                { translateX: 100 },
                ani.to({ opacity: 1 }, line(0.3)),
            ])
        )
        h.pass(150)
        const p = m.value.translateX,
            v = m.velocity.translateX
        if (v < 50) throw Error('no speed')
        m.to({ translateX: 0 })
        near(m.value.translateX, p, 1e-9)
        near(m.velocity.translateX, v)
        is(live(e), 1)
    })

    it('what the browser draws is the curve of the frame clock', () => {
        const h = host(),
            e = box(),
            m = ani.value({ translateX: 0 }, { engine: h.engine }),
            t = {
                translateX: ani.sequence([
                    300,
                    ani.to(50, curve({ duration: 0.4, ease: 'inOut' })),
                ]),
            }
        m.bind(e)
        m.to(t)
        const b = bench(),
            f = ani.value({ translateX: 0 }, { clock: b.clock })
        f.to(t)
        for (let i = 0; i < 90; i++) {
            b.run(0.01)
            h.pass(10)
            near(drawn(e, 'transform')[0]!, f.value.translateX, 0.11)
        }
    })

    it("an endless loop is the browser's", () => {
        const h = host(),
            e = box(),
            m = ani.value({ rotate: 0 }, { engine: h.engine })
        m.bind(e)
        m.to({
            rotate: ani.loop(ani.sequence([ani.set(0), ani.to(360, line(1))])),
        })
        h.pass(10000)
        is(live(e), 1)
        h.pass(250)
        near(m.value.rotate, 90)
    })

    it('only the frame clock follows an input', () => {
        const m = ani.value({ x: 0 }, { engine: host().engine })
        // @ts-expect-error: no input scrubs what the browser draws
        code(() => m.scrub({ x: 1 }, () => 0), 'ANI_INVALID_OPTIONS')
        const run = m.to({ x: 1 })
        // @ts-expect-error
        code(() => run.scrub(() => 0), 'ANI_INVALID_OPTIONS')
    })

    it('a list speaks the same grammar', () => {
        const h = host(),
            els = [box(), box()],
            l = ani.list({ opacity: 0 }, { engine: h.engine })
        l.bind(els)
        l.to(ani.stagger({ opacity: 1 }, 0.1))
        is(els.map(live), [1, 1])
        h.pass(9000)
        is(
            els.map((e) => e.style.opacity),
            ['1', '1']
        )
    })

    it('rows that wait draw what the first of them that waits does, each after its wait', () => {
        const spring = ani.spring({ duration: 0.4, bounce: 0.3 }),
            turn = curve({ duration: 0.3, ease: 'inOut' }),
            goals = [
                { translateX: 200, opacity: 1 },
                ani.sequence([
                    ani.set({ translateX: 40 }),
                    ani.to({ translateX: -90, opacity: 0.5 }, turn),
                    { translateX: 10 },
                ]),
                ani.to({
                    translateX: ani.sequence([ani.delay(0.07), 120]),
                    opacity: ani.to(1, turn),
                }),
                ani.loop(ani.to({ translateX: 60 }, turn), 2),
            ]
        for (const goal of goals) {
            const h = host(),
                b = bench(),
                els = [box(), box(), box(), box(), box()],
                from = { translateX: 0, opacity: 0 },
                options = { count: 5, transition: spring },
                l = ani.list(from, { ...options, engine: h.engine }),
                f = ani.list(from, { ...options, clock: b.clock })
            l.bind(els)
            for (const by of [0.13, 0.041]) {
                // the second finds the first on its way
                l.to(ani.stagger(goal, by))
                f.to(ani.stagger(goal, by))
                for (let i = 0; i < 45; i++) {
                    b.run(0.01)
                    h.pass(10)
                    els.forEach((e, k) => {
                        const { translateX, opacity } = f.value[k]!
                        near(drawn(e, 'transform')[0]!, translateX, 0.11)
                        near(
                            drawn(e, 'opacity')[0]!,
                            Math.min(1, Math.max(0, opacity)),
                            0.002
                        )
                    })
                }
            }
        }
    })

    it('WebKit is handed the keyframes one by one, others a list a style: the same ones', () => {
        const drawnBy = (vendor: string) => {
            vi.stubGlobal('navigator', { vendor })
            const h = host(),
                plain = box(),
                own = box(),
                from = { translateX: 0, opacity: 0 },
                goal = ani.sequence([
                    { translateX: 90, opacity: 1 },
                    ani.set({ translateX: 40 }),
                    ani.to({ translateX: 0 }, line(0.1)),
                ]),
                a = ani.value(from, { engine: h.engine }),
                b = ani.value(from, { engine: h.engine })
            a.bind(plain)
            // a style that comes and goes
            b.bind(own, ({ translateX }) => ({
                left: `${translateX}px`,
                ...(translateX > 50 && { color: 'red' }),
            }))
            a.to(goal)
            b.to(goal)
            h.pass(10)
            return [plain.runs, own.runs]
        }
        try {
            const one = drawnBy('Apple Computer, Inc.')
            if (one[0]![0]!.frames.length < 4) throw Error('nothing drawn')
            expect(drawnBy('Google Inc.')).toEqual(one)
        } finally {
            vi.unstubAllGlobals()
        }
    })

    it('one timeline is held and sought while the browser draws another', () => {
        const h = host(),
            e = box(),
            m = ani.value({ translateX: 0, opacity: 0 }, { engine: h.engine })
        m.bind(e)
        const x = m.to({ translateX: 100 }, line(1))
        m.to({ opacity: 1 }, line(1))
        h.pass(250)
        x.pause()
        near(m.value.translateX, 25)
        is(live(e), 1)
        h.pass(250)
        near(m.value.translateX, 25)
        near(m.value.opacity, 0.5)
        x.seek(0.75)
        near(m.value.translateX, 75)
        x.play()
        h.pass(100)
        near(m.value.translateX, 85)
        near(x.time, 0.85)
        h.pass(3000)
        is(m.value, { translateX: 100, opacity: 1 })
        is(live(e), 0)
        is(x.status, 'ENDED')
    })

    it('a timeline beside an endless loop ends on time', async () => {
        const h = host(),
            m = ani.value(
                { rotate: 0, opacity: 0, scale: 1 },
                { engine: h.engine }
            )
        m.bind(box())
        m.to({
            rotate: ani.loop(ani.sequence([ani.set(0), ani.to(360, line(1))])),
        })
        const a = m.to(ani.sequence([ani.set({ opacity: 1 }), ani.delay(0.5)])),
            c = m.to({ scale: 2 }, line(0.8))
        h.pass(500)
        is(await settled(a.finished), 'ended')
        is(await settled(c.finished), 'pending')
        h.pass(310)
        is(await settled(c.finished), 'ended')
    })

    it('an element that is unbound or disposed of keeps no animation, and stays where it is', () => {
        const h = host(),
            e = box(),
            f = box(),
            m = ani.value({ rotate: 0 }, { engine: h.engine }),
            off = m.bind(e)
        m.to({
            rotate: ani.loop(ani.sequence([ani.set(0), ani.to(360, line(1))])),
        })
        off()
        is(live(e), 0)
        const n = ani.value({ opacity: 0 }, { engine: h.engine })
        n.bind(f)
        n.to({ opacity: 1 }, line(1))
        h.pass(500)
        n.dispose()
        is(live(f), 0)
        near(+f.style.opacity, 0.5, 1e-3)
    })

    it('a list moves after it was resized', () => {
        const h = host(),
            es = [box(), box(), box()],
            l = ani.list({ opacity: 0 }, { engine: h.engine })
        l.bind(es)
        l.resize(2)
        const t = l.to({ opacity: 1 }, line(1))
        is(t.status, 'PLAYING')
        is(es.map(live), [1, 1, 0])
    })

    it('a duration asked for while items move alike leaves all of them on their way', () => {
        for (const cut of [false, true]) {
            const h = host(),
                es = [box(), box(), box()],
                l = ani.list({ translateX: 0 }, { engine: h.engine })
            l.bind(es)
            let other = l.timeline({ translateX: 0 }, line(1))
            if (cut) {
                other = l.to({ translateX: 50 }, line(1))
                h.pass(200)
            }
            l.to({ translateX: 100 }, line(1))
            h.pass(400)
            near(other.duration, 1)
            h.pass(5000)
            is(
                es.map((e) => e.style.transform),
                es.map(() => 'translateX(100px)')
            )
        }
    })

    it('a definition that ends with set()', async () => {
        for (const def of [
            ani.sequence([
                { opacity: 1 },
                ani.delay(0.5),
                ani.set({ opacity: 0 }),
            ]),
            ani.delay(0.5, ani.set({ opacity: 0 })),
            ani.loop(
                ani.sequence([
                    ani.to({ opacity: 1 }, line(0.2)),
                    ani.set({ opacity: 0 }),
                ]),
                3
            ),
        ]) {
            const h = host(),
                e = box(),
                m = ani.value({ opacity: 0.2 }, { engine: h.engine })
            m.bind(e)
            m.to({ opacity: 0.6 })
            h.pass(50)
            const t = m.to(def)
            for (let i = 0; i < 200; i++) h.pass(10)
            is(m.value.opacity, 0)
            is(e.style.opacity, '0')
            is(await settled(t.finished), 'ended')
            if (e.runs.length > 8) throw Error(`${e.runs.length} animations`)
        }
    })

    it('a curve longer than ten seconds', () => {
        const h = host(),
            e = box(),
            m = ani.value({ opacity: 0 }, { engine: h.engine })
        m.bind(e)
        m.to({ opacity: 1 }, line(20))
        is(live(e), 1)
        near(e.runs[0]!.duration, 20000)
        h.pass(10000)
        near(drawn(e, 'opacity')[0]!, 0.5, 1e-3)
        h.pass(10000)
        is(m.value.opacity, 1)
    })

    it("an endless loop that waits first is the browser's too", () => {
        const h = host(),
            es = [box(), box(), box()],
            l = ani.list({ scale: 1 }, { engine: h.engine })
        l.bind(es)
        l.to(
            ani.stagger(
                ani.loop(
                    ani.sequence([
                        ani.to({ scale: 2 }, line(0.5)),
                        ani.to({ scale: 1 }, line(0.5)),
                    ])
                ),
                0.2
            )
        )
        is(es.map(live), [1, 2, 2])
        is(
            es.map(
                (e) =>
                    e.runs.filter(
                        (r: any) => r.live && r.iterations === Infinity
                    ).length
            ),
            [1, 1, 1]
        )
        const n = es[2]!.runs.length
        for (let i = 0; i < 40; i++) h.pass(1000)
        is(es[2]!.runs.length, n)
        is(h.waiting, 0)
        near(l.value[2]!.scale, 1 + 0.4 * 2 - (0.8 - 0.4) * 0, 1)
    })

    it("an endless loop beside another motion is the browser's again after it", () => {
        const h = host(),
            e = box(),
            m = ani.value({ rotate: 0, opacity: 0 }, { engine: h.engine })
        m.bind(e)
        m.to({
            rotate: ani.loop(ani.sequence([ani.set(0), ani.to(360, line(1))])),
        })
        h.pass(300)
        m.to({ opacity: 1 }, line(0.4))
        is(live(e), 2)
        const own = e.runs.filter((r: any) => r.live)
        is(
            own.map((r: any) => r.iterations ?? 1),
            [1, null]
        )
        near(own[0]!.duration, 700)
        const k = own[1]!.frames.filter((f: any) => f.transform)
        is(k[0]!.transform, 'rotate(0deg)')
        is(k.at(-1)!.transform, 'rotate(360deg)')
    })

    it('errors do not stop it, and what cannot be drawn is told by bind()', () => {
        uncaught()
        const h = host(),
            e = box(),
            m = ani.value({ opacity: 0 }, { engine: h.engine })
        m.bind(e)
        let bad = true
        m.onUpdate(() => {
            if (bad) throw Error('app')
        })
        m.to({ opacity: 1 }, line(1))
        bad = false
        is(live(e), 1)
        h.pass(500)
        near(m.value.opacity, 0.5)
        code(() => m.bind({ style: {} } as any), 'ANI_INVALID_OPTIONS')
    })

    it('an item that ended first is in its place', () => {
        const h = host(),
            es = [box(), box()],
            l = ani.list({ opacity: 0 }, { engine: h.engine })
        l.bind(es)
        l.to(ani.stagger(ani.to({ opacity: 1 }, line(0.2)), 1))
        h.pass(500)
        l.at(1).to({ opacity: 0.5 }, line(9))
        is(es[0]!.style.opacity, '1')
        is(live(es[0]!), 0)
    })

    it('a set() at the last instant is drawn', () => {
        const h = host(),
            e = box(),
            m = ani.value({ opacity: 0 }, { engine: h.engine })
        m.bind(e)
        m.to(
            ani.sequence([
                ani.to({ opacity: 1 }, line(0.5)),
                ani.set({ opacity: 0 }),
                ani.delay(2),
            ])
        )
        is(live(e), 1)
        is(e.runs.at(-1)!.frames.at(-1)!.opacity, 0)
        h.pass(600)
        is(m.value.opacity, 0)
    })

    it('a render function that throws leaves to() alone, and no animation behind', () => {
        uncaught()
        const h = host(),
            e = box(),
            f = box(),
            m = ani.value({ x: 0 }, { engine: h.engine })
        let bad = false
        m.bind(e, (v) => ({ left: v.x }))
        m.bind(f, (v) => {
            if (bad) throw Error('app')
            return { left: v.x }
        })
        bad = true
        m.to({ x: 1 }, line(1))
        is(live(e), 1)
        bad = false
        h.pass(500)
        near(m.value.x, 0.5)
        m.to({ x: 5 }, line(1))
        h.pass(1000)
        is(m.value.x, 5)
        is([live(e), live(f)], [0, 0])
        is([e.style.left, f.style.left], ['5px', '5px'])
    })

    it('an item taken away in flight stays where it is', () => {
        const h = host(),
            es = [box(), box()],
            l = ani.list({ opacity: 0 }, { engine: h.engine })
        l.bind(es)
        l.to({ opacity: 1 }, line(1))
        h.pass(500)
        l.resize(1)
        near(+es[1]!.style.opacity, 0.5, 1e-3)
        is(live(es[1]!), 0)
    })
})
