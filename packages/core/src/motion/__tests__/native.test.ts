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

    /** The styles of each animation that draws an element now. */
    const layers = (element: ReturnType<typeof box>) => {
        live(element)
        return element.runs
            .filter((run) => run.live)
            .map(({ frames }) =>
                Object.keys(frames[0]!)
                    .filter((name) => name !== 'offset' && name !== 'easing')
                    .sort()
                    .join()
            )
            .sort()
    }

    it('keeps what a browser moves by itself apart from what the page draws', () => {
        const h = host(),
            keys = box(),
            drawing = box(),
            alone = box(),
            m = ani.value(
                { translateX: 0, scale: 1, opacity: 0, borderRadius: 0 },
                { engine: h.engine }
            )
        m.bind(keys)
        m.bind(drawing, (v) => ({
            transform: `translate3d(${v.translateX}px, 0, 0)`,
            clipPath: `inset(0 ${v.translateX}px 0 0)`,
            width: `${v.translateX}px`,
            '--p': v.opacity,
            // it stands, and is worn already: it needs no animation
            visibility: 'visible',
        }))
        m.bind(alone, (v) => ({
            transform: `translate3d(${v.translateX}px, 0, 0)`,
            visibility: 'visible',
        }))
        m.to({ translateX: 100, scale: 2, opacity: 1, borderRadius: 8 })
        expect(layers(keys)).toEqual(['borderRadius', 'opacity,transform'])
        expect(layers(drawing)).toEqual(['--p,width', 'clipPath', 'transform'])
        expect(layers(alone)).toEqual(['transform'])
        h.pass(200)
        const { translateX } = m.value
        for (const name of ['transform', 'clipPath', 'width'])
            near(
                drawn(drawing, name).find((x) => x !== 0 && x !== 3)!,
                translateX,
                0.1
            )
        h.pass(5000)
        is(live(keys) + live(drawing) + live(alone), 0)
        is(drawing.style.width, '100px')
    })

    it('holds a style that is worn only on the way, and leaves it off at rest', () => {
        const h = host(),
            e = box(),
            m = ani.value({ p: 0 }, { engine: h.engine })
        let hidden = 'visible'
        m.bind(e, ({ p }) => ({
            clipPath: p < 0.1 || p > 0.9 ? '' : `inset(${p}px)`,
            opacity: p < 1 ? p : undefined,
            visibility: hidden as 'visible' | 'hidden',
            filter: '',
        }))
        hidden = 'hidden'
        m.to({ p: 1 }, line(1))
        expect(layers(e)).toEqual(['clipPath', 'opacity'])
        // changed with no number of it: written as it leaves
        is(e.style.visibility, 'hidden')
        for (const { frames } of e.runs)
            for (const frame of frames)
                for (const name in frame) expect(frame[name]).not.toBe('')
        near(drawn(e, 'clipPath')[0]!, 0.1, 0.01)
        h.pass(5000)
        is(e.style.clipPath, '')
        is(e.style.opacity, '')
    })

    it('draws itself what a hand moves, and gives it back once the hand rests', () => {
        const h = host(),
            e = box(),
            m = ani.value({ x: 0, grow: 0 }, { engine: h.engine })
        m.bind(e, (v) => ({
            transform: `translate(${v.x}px) scale(${v.grow})`,
        }))
        m.to({ grow: 1 }, line(1))
        h.pass(8)
        is(live(e), 1)
        // the first time it is handed over as it is: it may be a single one
        m.set({ x: 1 })
        is(live(e), 1)
        const given = e.runs.length
        for (let i = 2; i <= 30; i++) {
            h.pass(8)
            m.set({ x: i })
            is(live(e), 0)
            is(e.style.transform, `translate(${i}px) scale(${m.value.grow})`)
        }
        is(e.runs.length, given)
        // no more of it for a while, and nothing jumps as it goes back
        for (let i = 0; i < 9; i++) h.pass(8)
        is(live(e), 1)
        is(e.runs.length, given + 1)
        near(drawn(e, 'transform')[1]!, m.value.grow, 1e-3)
        // a hand that lets go sends it somewhere: the browser has it at once
        for (let i = 0; i < 4; i++) {
            m.set({ x: 30 + i })
            h.pass(8)
        }
        is(live(e), 0)
        m.to({ x: 100 }, { velocity: { x: 500 } })
        is(live(e), 1)
        near(drawn(e, 'transform')[0]!, m.value.x, 0.1)
        h.pass(5000)
        is(live(e), 0)
        is(e.style.transform, 'translate(100px) scale(1)')
    })

    it('follows with no animation a call: a hand draws it while it is aimed, the browser the rest', () => {
        const h = host(),
            e = box(),
            m = ani.value({ translateX: 0 }, { engine: h.engine })
        m.bind(e)
        const way = ani.spring({ duration: 0.3, bounce: 0 })
        m.follow({ translateX: 10 }, way)
        h.pass(8)
        // a hand's from the first call: drawn by frames
        is(live(e), 0)
        // a pointer that moves every frame
        for (let i = 2; i <= 60; i++) {
            m.follow({ translateX: i * 10 }, way)
            h.pass(8)
        }
        // the hand drew all of it: no animation of the browser was started
        is(e.runs.length, 0)
        is(live(e), 0)
        near(
            Number(/translateX\(([-\d.e]+)px\)/.exec(e.style.transform)![1]),
            m.value.translateX,
            1e-3
        )
        // left alone, the browser has what is left, from where it is, at its speed
        const given = e.runs.length
        for (let i = 0; i < 9; i++) h.pass(8)
        is(live(e), 1)
        is(e.runs.length, given + 1)
        near(drawn(e, 'transform')[0]!, m.value.translateX, 0.5)
        h.pass(5000)
        is(m.status, 'IDLE')
        is(e.style.transform, 'translateX(600px)')
        is(live(e), 0)
        // one follow alone: drawn by frames a moment, then one animation for all of it
        m.follow({ translateX: 0 }, way)
        for (let i = 0; i < 9; i++) h.pass(8)
        is(live(e), 1)
        is(e.runs.length, given + 2)
        h.pass(5000)
        is(m.status, 'IDLE')
        is(e.style.transform, 'translateX(0px)')
        is(live(e), 0)
    })

    it('a hand draws a follow from its first frame, late or not, as of that frame, and nothing waits on it', () => {
        const way = ani.spring({ duration: 0.3, bounce: 0 })
        const x = (e: ReturnType<typeof box>) =>
            Number(/translateX\(([-\d.e]+)px\)/.exec(e.style.transform)?.[1])
        // the first frame comes a frame after the call: it draws a frame of the motion
        const h = host(),
            e = box(),
            m = ani.value({ translateX: 0 }, { engine: h.engine })
        m.bind(e)
        m.follow({ translateX: 100 }, way)
        h.block(1000 / 60)
        is(live(e), 0)
        expect(x(e)).toBeGreaterThan(1)
        near(x(e), m.value.translateX, 1e-3)
        // a first frame 80 ms late is still a hand's: nothing is baked to be cancelled
        const late = box(),
            n = ani.value({ translateX: 0 }, { engine: h.engine })
        n.bind(late)
        n.follow({ translateX: 100 }, way)
        h.block(80)
        n.follow({ translateX: 120 }, way)
        h.block(8)
        is(late.runs.length, 0)
        // a row in hand is drawn while another row waits for the browser to start it
        const els = [box(), box()],
            l = ani.list({ translateX: 0 }, { count: 2, engine: h.engine })
        l.bind(els)
        l.at(0).follow({ translateX: 100 }, way)
        l.at(1).to({ translateX: 100 }, way)
        const seen: number[] = []
        for (let i = 0; i < 4; i++) {
            h.step(1000 / 60)
            seen.push(x(els[0]!))
        }
        // drawn by hand while the other waits; then, left alone, given to the browser
        for (let i = 1; i < 3; i++)
            expect(seen[i]!).toBeGreaterThan(seen[i - 1]!)
        is(live(els[0]!), 1)
        is(live(els[1]!), 1)
        h.pass(5000)
        is(
            els.map((e) => e.style.transform),
            ['translateX(100px)', 'translateX(100px)']
        )
    })

    it('a hand on one row leaves the others as they would be, and starts them itself when it must', () => {
        const way = ani.spring({ duration: 0.3, bounce: 0 })
        const x = (e: ReturnType<typeof box>) =>
            Number(/translateX\(([-\d.e]+)px\)/.exec(e.style.transform)?.[1])
        const h = host()
        const rows = () => {
            const els = [box(), box()],
                l = ani.list({ translateX: 0 }, { count: 2, engine: h.engine })
            l.bind(els)
            return { els, l }
        }
        // a row over within the first frame's lag is not brought back by it
        {
            const { els, l } = rows()
            l.at(0).follow({ translateX: 100 }, way)
            l.at(1).to({ translateX: 100 }, curve({ duration: 0.01 }))
            h.step(1000 / 60)
            h.pass(100)
            l.at(1).to({ translateX: 0 }, curve({ duration: 0.01 }))
            h.pass(5000)
            is(
                els.map((e) => e.style.transform),
                ['translateX(100px)', 'translateX(0px)']
            )
            is(els.map(live), [0, 0])
        }
        // a stage that rests before its first frame keeps what a hand took
        {
            const { els, l } = rows()
            l.at(1).to({ translateX: 50 }, way)
            h.pass(100)
            l.at(0).follow({ translateX: 100 }, way)
            l.at(1).to({ translateX: 0 }, way)
            for (let i = 0; i < 3; i++) h.step(1000 / 60)
            is(els[0]!.runs.length, 0)
            h.pass(5000)
        }
        // a motion sent right after a follow is the browser's at once
        {
            const e = box(),
                m = ani.value({ translateX: 0 }, { engine: h.engine })
            m.bind(e)
            m.follow({ translateX: 100 }, way)
            m.to({ translateX: 50 }, way)
            h.step(1000 / 60)
            is(live(e), 1)
            h.pass(5000)
        }
        // with no hand drawing, what waits for the browser's start goes on waiting for it
        {
            const els = [box(), box()],
                l = ani.list(
                    { translateX: 0, translateY: 0 },
                    { count: 2, engine: h.engine }
                )
            l.bind(els)
            l.at(0).to({ translateY: 100 }, way)
            l.at(0).set({ translateX: 5 })
            h.step(1000 / 60)
            l.at(1).to({ translateY: 100 }, way)
            h.step(1000 / 60)
            is(els[1]!.runs.length, 0)
            h.pass(5000)
            is(
                els.map((e) => e.style.transform),
                [
                    'translateX(5px) translateY(100px)',
                    'translateX(0px) translateY(100px)',
                ]
            )
        }
        // a follow that starts while another row waits for the browser is drawn at once
        {
            const { els, l } = rows()
            l.at(1).to({ translateX: 100 }, way)
            h.step(1000 / 60)
            const seen: number[] = []
            for (let i = 1; i <= 3; i++) {
                l.at(0).follow({ translateX: 100 * i }, way)
                h.step(1000 / 60)
                seen.push(x(els[0]!))
            }
            expect(seen[0]!).toBeGreaterThan(0)
            for (let i = 1; i < 3; i++)
                expect(seen[i]!).toBeGreaterThan(seen[i - 1]!)
            near(seen[2]!, l.at(0).value.translateX, 1e-3)
            h.pass(5000)
            is(
                els.map((e) => e.style.transform),
                ['translateX(300px)', 'translateX(100px)']
            )
        }
    })

    it('samples a drawing for the frames to come, whatever turns come between', () => {
        const h = host(),
            e = box(),
            m = ani.value({ x: 0, y: 0 }, { engine: h.engine })
        m.bind(e, (v) => ({ transform: `translate(${v.x}px, ${v.y}px)` }))
        // y is over long before x, between two samples
        m.to({ x: 100, y: ani.to(10, line(0.0301)) }, line(0.1))
        // the first frame comes 3 ms after the call
        h.block(3)
        const run = e.runs[0]!
        const at = run.frames.map((f) => (f.offset! * run.duration) / 1000)
        is(at.length, 14)
        near(at[0]!, 0)
        for (let k = 0; k < 12; k++) near(at[k + 1]!, 0.003 + k / 120, 1e-9)
        near(at[13]!, 0.1)
    })

    it('a drawing jumps where a step does', () => {
        const h = host(),
            e = box(),
            m = ani.value({ x: 0 }, { engine: h.engine })
        m.bind(e, (v) => ({ transform: `translateX(${v.x}px)` }))
        m.to(ani.sequence([ani.delay(0.0301), ani.set({ x: 50 }), { x: 60 }]))
        live(e)
        const run = e.runs[0]!
        const at = run.frames.findIndex(
            (f) => f.transform === 'translateX(50px)'
        )
        near((run.frames[at]!.offset! * run.duration) / 1000, 0.0301, 1e-9)
        is(run.frames[at - 1]!.offset, run.frames[at]!.offset)
        is(run.frames[at - 1]!.transform, 'translateX(0px)')
    })

    it('a style that is worn on the way only goes back to what the page gives', () => {
        const h = host(),
            e = box(),
            m = ani.value({ x: 0 }, { engine: h.engine })
        const beneath: Record<string, string> = { opacity: '0.4' }
        vi.stubGlobal('getComputedStyle', () => {
            // its own style is out of the way
            is(e.style.opacity, '')
            return { ...beneath, getPropertyValue: () => '' }
        })
        m.bind(e, ({ x }) =>
            x === 0 || x === 100
                ? {}
                : { opacity: 0.9, filter: 'blur(1px)', '--lift': '1' }
        )
        m.to({ x: 100 }, line(0.1))
        live(e)
        const [own, others] = e.runs
        const [first, second] = own!.frames
        is([first!.opacity, second!.opacity], ['0.4', 0.9])
        // nobody says: as it is nearest
        is(first!.filter, 'blur(1px)')
        is(others!.frames[0]!['--lift'], 'initial')
        is(own!.frames.at(-1)!.opacity, '0.4')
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

    it.each([
        ['a spring that swings', ani.spring({ duration: 0.8, bounce: 0.6 })],
        [
            'an ease that swings',
            ani.curve({
                duration: 0.8,
                ease: (t) =>
                    t >= 1 ? 1 : 1 - Math.exp(-6 * t) * Math.cos(12 * t),
            }),
        ],
    ] as const)('an integer is drawn as the one it is at or the next, by %s', (_, how) => {
        for (const [from, to] of [
            [20, 0],
            [0, 3],
            [18.088, 0],
            [7.4, 2.6],
            [-3.3, 40.45],
        ] as const)
            for (const beside of [{}, { translateX: 200 }]) {
                const h = host()
                const b = bench()
                const e = box()
                const start = { zIndex: from, translateX: 0 }
                const real = ani.value(start, { clock: b.clock })
                const m = ani.value(start, { engine: h.engine })
                m.bind(e)
                m.to({ zIndex: to, ...beside }, how)
                real.to({ zIndex: to, ...beside }, how)
                for (let i = 0; i < 90; i++) {
                    b.run(0.01)
                    h.pass(10)
                    near(drawn(e, 'zIndex')[0]!, real.value.zIndex, 0.8)
                }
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

    it('plays the rows of a list from one reading of their keyframes, each at its own delay', () => {
        for (const copies of [false, true]) {
            const page = host({ copies })
            const b = bench()
            const rows = Array.from({ length: 6 }, () => box())
            const list = ani.list(
                { translateX: 0, opacity: 0 },
                { engine: page.engine, count: 6 }
            )
            const twin = ani.list(
                { translateX: 0, opacity: 0 },
                { clock: b.clock, count: 6 }
            )
            list.bind(rows)
            // the first waits longest: the others play its keyframes sooner than it
            const goal = ani.stagger(
                { translateX: 100, opacity: 1 },
                (i) => (5 - i) * 0.04
            )
            const way = ani.spring({ duration: 0.4, bounce: 0.3 })
            list.to(goal, way)
            twin.to(goal, way)
            live(rows[0]!)
            // read once: the rows' effects are copies of one
            if (copies)
                expect(rows[4]!.runs[0]!.frames).toBe(rows[1]!.runs[0]!.frames)
            for (let i = 0; i < 80; i++) {
                page.pass(10.013)
                b.run(0.010013, 10.013)
                rows.forEach((row, k) => {
                    near(
                        drawn(row, 'transform')[0]!,
                        twin.value[k]!.translateX,
                        0.101
                    )
                    near(
                        drawn(row, 'opacity')[0]!,
                        Math.min(1, twin.value[k]!.opacity),
                        0.0011
                    )
                })
            }
            list.dispose()
        }
    })
})
