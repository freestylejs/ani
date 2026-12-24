import { describe, it } from 'vitest'
import { ani } from '..'
import { bench, code, is, later, line, near, settled, spring } from './kit'

describe('timelines', () => {
    it('pause() and play() go on from where it was held', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        const go = m.to({ x: 1 }, line(1))
        b.run(0.3)
        go.pause()
        b.run(1)
        near(m.value.x, 0.3)
        if (!b.idle) throw Error('clock kept')
        go.play()
        b.run(0.2)
        near(m.value.x, 0.5)
    })

    it('seek() shows a time', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { transition: line(1), clock: b.clock })
        const go = m.to({ x: ani.sequence([1, 0]) })
        go.seek(1.5)
        near(m.value.x, 0.5)
        go.seek(0.5)
        near(m.value.x, 0.5)
        is(go.pause().status, 'PAUSED')
        go.play()
        b.run(0.5)
        near(m.value.x, 1)
    })

    it('finish() skips to the end', async () => {
        const b = bench(),
            m = ani.value({ x: 0, y: 0 }, { clock: b.clock }),
            run = m.to(ani.sequence([{ x: 1 }, { y: 1 }]))
        b.run(0.1)
        run.finish()
        is(m.value, { x: 1, y: 1 })
        is(await run.finished, 'ended')
    })

    it('a definition that starts with set() plays again from its start', () => {
        const b = bench(),
            from = { x: 0 },
            m = ani.value(from, { clock: b.clock })
        m.to({ x: 1 })
        b.run(3)
        m.set(from)
        m.to({ x: 1 })
        b.run(0.1)
        near(m.value.x, 1 + spring(0.1, -1))
    })

    it('a loop of a few turns', () => {
        const m = ani.value({ x: 0 }, { clock: bench().clock })
        near(
            m.to(
                ani.loop(
                    ani.sequence([
                        ani.set({ x: 0 }),
                        ani.to({ x: 1 }, line(0.5)),
                    ]),
                    3
                )
            ).duration,
            1.5
        )
    })

    it('a slow clock plays slowly', () => {
        const b = bench({ timeScale: 0.1 }),
            m = ani.value({ x: 0 }, { clock: b.clock })
        m.to({ x: 1 }, line(1))
        b.run(1)
        near(m.value.x, 0.1)
    })

    it('duration is known before it plays', () => {
        const m = ani.value({ x: 0, o: 0 }, { clock: bench().clock }),
            t = m.timeline(
                ani.sequence([
                    ani.to({ x: 1 }, line(0.3)),
                    ani.delay(0.1),
                    ani.to({ o: 1 }, line(0.2)),
                ])
            )
        near(t.duration, 0.6)
        is(t.status, 'IDLE')
        is(t.time, 0)
        is(m.value, { x: 0, o: 0 })
    })

    it('it is made first and played later', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            t = m.timeline({ x: 1 }, line(1))
        b.run(1)
        is(m.value.x, 0)
        t.play()
        b.run(0.25)
        near(m.value.x, 0.25)
        near(t.time, 0.25)
        is(t.status, 'PLAYING')
    })

    it('to() is timeline().play()', () => {
        const b = bench(),
            p = ani.value({ x: 0, y: 0 }, { clock: b.clock }),
            q = ani.value({ x: 0, y: 0 }, { clock: b.clock }),
            def = ani.sequence([{ x: 1 }, ani.parallel([{ y: 2 }, { x: 0 }])])
        p.to(def)
        q.timeline(def).play()
        for (let i = 0; i < 20; i++) {
            b.run(0.05)
            is(p.value, q.value)
        }
    })

    it('pause() holds its own keys and the others go on', () => {
        const b = bench(),
            m = ani.value({ x: 0, y: 0 }, { clock: b.clock }),
            x = m.to({ x: 1 }, line(1)),
            y = m.to({ y: 1 }, line(1))
        b.run(0.25)
        x.pause()
        b.run(0.25)
        near(m.value.x, 0.25)
        near(m.value.y, 0.5)
        is(m.velocity.x, 0)
        is(x.status, 'PAUSED')
        is(y.status, 'PLAYING')
        x.play()
        b.run(0.25)
        near(m.value.x, 0.5)
        near(m.value.y, 0.75)
    })

    it('0 seconds are 0 seconds while another key moves', () => {
        const b = bench(),
            m = ani.value({ x: 0, o: 0 }, { clock: b.clock }),
            intro = m.to({
                x: ani.sequence([ani.to(100, line(1)), ani.to(0, line(1))]),
            })
        b.run(0.5)
        m.to({ o: 1 }, line(1))
        b.run(0.1)
        near(intro.duration, 2)
        intro.pause().seek(0)
        near(m.value.x, 0)
        intro.seek(1)
        near(m.value.x, 100)
        near(m.value.o, 0.1)
        intro.seek(1.5)
        near(m.value.x, 50)
    })

    it('seek() before it plays shows a time and does not start it', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            t = m.timeline({
                x: ani.sequence([ani.to(1, line(1)), ani.to(0, line(1))]),
            })
        t.seek(1.5)
        near(m.value.x, 0.5)
        is(t.status, 'PAUSED')
        b.run(1)
        near(m.value.x, 0.5)
        if (!b.idle) throw Error('clock kept')
        t.play()
        b.run(0.25)
        near(m.value.x, 0.25)
    })

    it('seek() while it plays goes on from there', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            t = m.to({ x: 1 }, line(1))
        b.run(0.1)
        t.seek(0.5)
        is(t.status, 'PLAYING')
        near(m.value.x, 0.5)
        b.run(0.25)
        near(m.value.x, 0.75)
        near(t.time, 0.75)
    })

    it('seek() after its end goes back', async () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            t = m.to({ x: 1 })
        b.run(3)
        is(t.status, 'ENDED')
        is(await t.finished, 'ended')
        t.seek(0)
        near(m.value.x, 0)
        is(t.status, 'PAUSED')
        t.play()
        b.run(3)
        is(m.value.x, 1)
        is(await t.finished, 'ended')
    })

    it('seek() stops at the start and the end, and rejects what is no number', () => {
        const m = ani.value({ x: 0 }, { clock: bench().clock }),
            t = m.timeline({ x: 1 }, line(1))
        t.seek(9)
        is(m.value.x, 1)
        near(t.time, 1)
        t.seek(-3)
        is(m.value.x, 0)
        code(() => t.seek(NaN), 'ANI_INVALID_CONFIG')
    })

    it('played again it starts from the state now, or from the set() it begins with', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            again = m.timeline(
                ani.sequence([ani.set({ x: 0 }), ani.to({ x: 1 }, line(1))])
            ),
            on = m.timeline({ x: 1 }, line(1))
        for (let i = 0; i < 3; i++) {
            again.play()
            b.run(0.5)
            near(m.value.x, 0.5)
            b.run(1)
            is(m.value.x, 1)
        }
        m.set({ x: 0.5 })
        on.play()
        b.run(0.5)
        near(m.value.x, 0.75)
    })

    it('one definition from other starting values', () => {
        const b = bench(),
            def = ani.to({ x: 100 }, line(1)),
            m = ani.value({ x: 0 }, { clock: b.clock })
        for (const from of [0, 50]) {
            m.set({ x: from })
            m.to(def)
            b.run(0.5)
            near(m.value.x, (from + 100) / 2)
        }
    })

    it('two timelines cut each other and keep position and velocity', async () => {
        const b = bench(),
            m = ani.value({ y: 400 }, { clock: b.clock }),
            open = m.timeline({ y: 0 }),
            close = m.timeline({ y: 400 })
        let last = 400
        const smooth = () => {
            for (let i = 0; i < 5; i++) {
                b.run(0.01)
                if (Math.abs(m.value.y - last) > 60)
                    throw Error(`jump ${last} ${m.value.y}`)
                last = m.value.y
            }
        }
        const r: string[] = []
        for (let i = 0; i < 4; i++) {
            open.play()
            void open.finished.then((x) => r.push(x))
            smooth()
            close.play()
            smooth()
        }
        await later()
        is(open.status, 'IDLE')
        is(close.status, 'PLAYING')
        is(r, ['interrupted', 'interrupted', 'interrupted', 'interrupted'])
        b.run(3)
        is(m.value.y, 400)
        is(close.status, 'ENDED')
    })

    it('one that lost a key goes on with the others', async () => {
        const b = bench(),
            m = ani.value({ x: 0, y: 0 }, { clock: b.clock }),
            t = m.to({ x: 1, y: 1 }, line(1))
        let r = ''
        void t.finished.then((x) => (r = x))
        b.run(0.25)
        m.to({ x: 0 }, line(1))
        await later()
        is(r, 'interrupted')
        is(t.status, 'IDLE')
        is(m.status, 'PLAYING')
        b.run(0.25)
        near(m.value.y, 0.5)
        b.run(1)
        is(t.status, 'IDLE')
        is(m.value, { x: 0, y: 1 })
    })

    it('one that was cut starts from the state now when it plays again', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            t = m.to({ x: 1 }, line(1))
        b.run(0.5)
        m.set({ x: 0.2 })
        is(t.status, 'IDLE')
        t.play()
        near(m.value.x, 0.2)
        b.run(0.5)
        near(m.value.x, 0.6)
    })

    it('a progress moves its time; pause() holds it there, play() goes on', () => {
        const b = bench(),
            m = ani.value({ x: 0, y: 0 }, { clock: b.clock }),
            t = m.timeline(
                ani.sequence([
                    ani.to({ x: 1 }, line(1)),
                    ani.to({ y: 1 }, line(1)),
                ])
            )
        let p = 0.25
        t.scrub(() => p)
        near(m.value.x, 0.5)
        p = 0.75
        b.run(0.02)
        near(m.value.x, 1)
        near(m.value.y, 0.5)
        near(t.time, 1.5)
        is(t.status, 'PLAYING')
        t.play()
        p = 0
        b.run(0.25)
        near(m.value.y, 0.75)
        t.scrub(() => p)
        b.run(0.02)
        is(m.value, { x: 0, y: 0 })
        t.pause()
        p = 1
        b.run(0.1)
        is(m.value, { x: 0, y: 0 })
        if (!b.idle) throw Error('clock kept')
    })

    it('one is scrubbed while another plays on the same value', () => {
        const b = bench(),
            m = ani.value({ x: 0, o: 0 }, { clock: b.clock })
        let p = 0
        const s = m.scrub({ x: 100 }, () => p)
        m.to({ o: 1 }, line(1))
        p = 0.3
        b.run(0.5)
        near(m.value.x, 30)
        near(m.value.o, 0.5)
        m.to({ x: 0 }, line(1))
        is(s.status, 'IDLE')
        p = 0.9
        b.run(1)
        is(m.value, { x: 0, o: 1 })
        if (!b.idle) throw Error('clock kept')
    })

    it('finish() ends an endless loop with its first turn', async () => {
        const b = bench(),
            m = ani.value({ r: 0, x: 0 }, { clock: b.clock }),
            t = m.to({
                r: ani.loop(ani.sequence([ani.set(0), ani.to(360, line(1))])),
            })
        is(t.duration, Infinity)
        b.run(2.5)
        near(m.value.r, 180, 1e-3)
        t.finish()
        is(m.value.r, 360)
        is(await t.finished, 'ended')
        is(m.timeline({ x: 5 }).finish().status, 'ENDED')
        is(m.value.x, 5)
    })

    it('an endless loop is held and sought', () => {
        const b = bench(),
            m = ani.value({ r: 0 }, { clock: b.clock }),
            t = m.to({
                r: ani.loop(ani.sequence([ani.set(0), ani.to(360, line(1))])),
            })
        b.run(10.25)
        near(m.value.r, 90, 1e-3)
        t.pause()
        b.run(1)
        near(m.value.r, 90, 1e-3)
        t.seek(3.5)
        near(m.value.r, 180, 1e-6)
        t.play()
        b.run(0.25)
        near(m.value.r, 270, 1e-3)
        code(() => t.scrub(() => 0), 'ANI_INVALID_CONFIG')
    })

    it('a staggered list is held and sought', () => {
        const b = bench(),
            l = ani.list({ x: 0 }, { count: 3, clock: b.clock }),
            t = l.timeline(ani.stagger(ani.to({ x: 1 }, line(0.2)), 0.1))
        near(t.duration, 0.4)
        t.seek(0.2)
        near(l.value[0]!.x, 1)
        near(l.value[1]!.x, 0.5)
        near(l.value[2]!.x, 0)
        l.at(0).set({ x: 9 })
        is(t.status, 'IDLE')
        t.play()
        b.run(0.1)
        near(l.value[0]!.x, 5)
        b.run(1)
        is(
            l.value.map((v) => v.x),
            [1, 1, 1]
        )
    })

    it('one item of a list has a timeline of its own', () => {
        const b = bench(),
            l = ani.list({ x: 0 }, { count: 3, clock: b.clock }),
            t = l.at(1).timeline({ x: 1 }, line(1))
        t.seek(0.5)
        is(
            l.value.map((v) => v.x),
            [0, 0.5, 0]
        )
    })

    it('a held key has no velocity, and has it again when it goes on', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            t = m.to({ x: 100 })
        b.run(0.1)
        const v = m.velocity.x
        t.pause()
        is(m.velocity.x, 0)
        b.run(1)
        t.play()
        near(m.velocity.x, v, 1e-6)
    })

    it('under reduced motion play() is at the end, and seek() shows a time', () => {
        const b = bench({ reducedMotion: true }),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            t = m.to({ x: 1 }, line(1))
        is(m.value.x, 1)
        is(t.status, 'ENDED')
        near(t.duration, 1)
        t.seek(0.5)
        near(m.value.x, 0.5)
        t.play()
        is(m.value.x, 1)
        const n = ani.value(
                { x: 0 },
                { clock: b.clock, reducedMotion: { maxDuration: 0.5 } }
            ),
            u = n.to({ x: 1 }, line(2))
        near(u.duration, 2)
        b.run(0.25)
        near(n.value.x, 0.5)
        near(u.time, 1)
        u.seek(1.5)
        near(n.value.x, 0.75)
        b.run(0.05)
        near(n.value.x, 0.85)
    })

    it('disposing of the value ends it', async () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            t = m.to({ x: 1 }),
            u = m.timeline({ x: 2 })
        m.dispose()
        is(await t.finished, 'disposed')
        u.play()
        is(await u.finished, 'disposed')
        t.seek(1).pause().play().finish()
        is(m.value.x, 0)
    })

    it('play() while it plays does not start it over', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            t = m.timeline(
                ani.sequence([ani.set({ x: 0 }), ani.to({ x: 1 }, line(1))])
            )
        t.play()
        b.run(0.5)
        t.play()
        b.run(0.25)
        near(m.value.x, 0.75)
    })

    it('a typo is told before it plays', () => {
        const m = ani.value({ x: 0 }, { clock: bench().clock })
        code(() => m.timeline({ z: 1 } as any), 'ANI_INVALID_CONFIG')
        code(
            () => m.timeline({ x: 1 }, { velocity: { y: 1 } } as any),
            'ANI_INVALID_CONFIG'
        )
    })

    it('two values that play one definition are held apart', () => {
        const b = bench(),
            def = ani.to({ x: 1 }, line(1)),
            p = ani.value({ x: 0 }, { clock: b.clock }),
            q = ani.value({ x: 0 }, { clock: b.clock }),
            t = p.to(def)
        q.to(def)
        b.run(0.5)
        t.seek(0).pause()
        b.run(0.25)
        is(p.value.x, 0)
        near(q.value.x, 0.75)
    })

    it('one that only waits lets go of the clock when it is cut', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        m.to(ani.sequence([ani.set({ x: 1 }), ani.delay(0.3)]))
        b.run(0.05)
        m.set({ x: 0 })
        is(m.status, 'IDLE')
        b.run(0.02)
        is(b.idle, true)
        m.to(ani.sequence([ani.set({ x: 1 }), ani.delay(0.3)]))
        b.run(0.05)
        m.to({ x: 1 })
        b.run(0.02)
        is(m.status, 'IDLE')
        is(b.idle, true)
    })

    it('a promise asked for before it plays settles on dispose()', async () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            f = m.timeline({ x: 1 }).finished
        m.dispose()
        is(await settled(f), 'disposed')
        const l = ani.list({ x: 0 }, { clock: b.clock }),
            t = l.scrub({ x: 1 }, () => 0)
        is(await settled(t.finished), 'ended')
        is(l.status, 'IDLE')
    })

    it('stop() cuts one that only waits', async () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            t = m.to(ani.delay(0.3))
        m.stop()
        is(t.status, 'IDLE')
        is(await settled(t.finished), 'interrupted')
        b.run(0.02)
        is(b.idle, true)
    })
})
