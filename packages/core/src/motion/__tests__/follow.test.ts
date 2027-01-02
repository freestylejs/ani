import { describe, expect, it } from 'vitest'
import { ani } from '..'
import { bench, box, code, is, near, springOf } from './kit'

const soft = springOf({ duration: 0.4, bounce: 0.1 })

describe('follow', () => {
    it('goes where a timeline of the same goal goes, frame by frame', () => {
        const b1 = bench(),
            b2 = bench()
        const a = ani.value(
            { x: 0, y: 0 },
            { transition: soft, clock: b1.clock }
        )
        const t = ani.value(
            { x: 0, y: 0 },
            { transition: soft, clock: b2.clock }
        )
        const pa: number[] = [],
            pt: number[] = []
        for (let f = 0; f < 40; f++) {
            const goal = { x: 100 * Math.sin(f / 7), y: f * 3 }
            a.follow(goal)
            t.to(goal)
            b1.run(0.016, 16)
            b2.run(0.016, 16)
            pa.push(a.value.x, a.value.y)
            pt.push(t.value.x, t.value.y)
        }
        for (let i = 0; i < pa.length; i++) near(pa[i]!, pt[i]!, 1e-9)
        b1.run(3)
        b2.run(3)
        near(a.value.x, t.value.x, 1e-9)
    })

    it('makes one timeline while it is on its way, and none for each call', () => {
        const b = bench()
        const v = ani.value({ x: 0 }, { transition: soft, clock: b.clock })
        const seen: unknown[] = []
        const to = v.to.bind(v)
        v.to = ((...args: Parameters<typeof to>) => {
            seen.push(args)
            return to(...args)
        }) as typeof v.to
        for (let f = 0; f < 30; f++) {
            v.follow({ x: f * 5 })
            b.run(0.016, 16)
        }
        expect(seen.length).toBe(0)
        expect(v.status).toBe('PLAYING')
        b.run(3)
        expect(v.status).toBe('IDLE')
        near(v.value.x, 145, 1e-3)
    })

    it('keeps the speed it has when it is aimed anew', () => {
        const b = bench()
        const v = ani.value({ x: 0 }, { transition: soft, clock: b.clock })
        v.follow({ x: 100 })
        b.run(0.1)
        const speed = v.velocity.x
        v.follow({ x: 200 })
        near(v.velocity.x, speed, 1e-9)
    })

    it('a timeline that takes its keys ends the chase, and the chase takes keys from a timeline', async () => {
        const b = bench()
        const v = ani.value(
            { x: 0, y: 0 },
            { transition: soft, clock: b.clock }
        )
        const t = v.to({ x: 50, y: 50 })
        b.run(0.05)
        v.follow({ x: 10 })
        b.run(0.016, 16)
        // the timeline lost x: it is interrupted, and y goes on where it went
        expect(await t.finished).toBe('interrupted')
        v.to({ x: 300 })
        b.run(3)
        is(v.value.x, 300)
        is(v.value.y, 50)
    })

    it('stop and set end it where it is', () => {
        const b = bench()
        const v = ani.value({ x: 0 }, { transition: soft, clock: b.clock })
        v.follow({ x: 100 })
        b.run(0.1)
        v.stop()
        const x = v.value.x
        b.run(1)
        is(v.value.x, x)
        v.follow({ x: 100 })
        b.run(0.1)
        v.set({ x: 5 })
        b.run(1)
        is(v.value.x, 5)
    })

    it('ani.instant puts it there, and a timeline after it leaves with the speed of the hand', () => {
        const b = bench()
        const v = ani.value({ x: 0 }, { transition: soft, clock: b.clock })
        for (let x = 0; x <= 40; x += 8) {
            v.follow({ x }, ani.instant)
            b.run(0.01)
        }
        is(v.value.x, 40)
        v.to({ x: 0 })
        near(v.velocity.x, 800, 1e-6)
    })

    it('the speed of a hand that stood still is gone', () => {
        const b = bench()
        const v = ani.value({ x: 0 }, { transition: soft, clock: b.clock })
        for (let x = 0; x <= 40; x += 8) {
            v.follow({ x }, ani.instant)
            b.run(0.01)
        }
        b.wait(300)
        v.to({ x: 0 })
        is(v.velocity.x, 0)
    })

    it('a curve is not a way to follow', () => {
        const v = ani.value({ x: 0 })
        code(
            // @ts-expect-error a curve never gets there
            () => v.follow({ x: 1 }, ani.curve({ duration: 0.3 })),
            'ANI_INVALID_OPTIONS'
        )
    })

    it('settled resolves once it rests, one promise until then', async () => {
        const b = bench()
        const v = ani.value({ x: 0 }, { transition: soft, clock: b.clock })
        let done = false
        await v.settled()
        v.follow({ x: 100 })
        const p = v.settled()
        expect(v.settled()).toBe(p)
        p.then(() => {
            done = true
        })
        b.run(0.2)
        await Promise.resolve()
        expect(done).toBe(false)
        b.run(3)
        await p
        expect(done).toBe(true)
    })

    it('one item of a list follows by itself, and at(i) is the same object', () => {
        const b = bench()
        const rows = ani.list(
            { x: 0 },
            { count: 3, transition: soft, clock: b.clock }
        )
        expect(rows.at(1)).toBe(rows.at(1))
        for (let f = 0; f < 10; f++) {
            rows.at(1).follow({ x: f * 10 })
            b.run(0.016, 16)
        }
        b.run(3)
        near(rows.value[1]!.x, 90, 1e-3)
        is(rows.value[0]!.x, 0)
    })

    it('draws what it follows on its element', () => {
        const b = bench(),
            e = box()
        const v = ani.value(
            { translateX: 0 },
            { transition: soft, clock: b.clock }
        )
        v.bind(e)
        v.follow({ translateX: 20 })
        b.run(3)
        is(e.style.transform, 'translateX(20px)')
    })
})

describe('follow keeps to its own timelines', () => {
    it('neither takes a timeline the application holds, nor hands its own to it', async () => {
        const b = bench()
        const v = ani.value({ x: 0 }, { transition: soft, clock: b.clock })
        const t = v.to({ x: 100 })
        v.follow({ x: 100 })
        v.follow({ x: 150 })
        b.run(3)
        expect(await t.finished).toBe('interrupted')
        near(v.value.x, 150, 1e-3)
        const w = ani.value({ x: 0 }, { transition: soft, clock: b.clock })
        w.follow({ x: 150 })
        const u = w.to({ x: 150 })
        w.follow({ x: 10 })
        b.run(3)
        expect(await u.finished).toBe('interrupted')
        near(w.value.x, 10, 1e-3)
    })

    it('ani.instant measures a hand over events a frame brings together', () => {
        const b = bench()
        const v = ani.value({ x: 0 }, { transition: soft, clock: b.clock })
        let x = 0
        for (let f = 0; f < 6; f++) {
            x += 5
            v.follow({ x }, ani.instant)
            b.wait(0.5)
            x += 5
            v.follow({ x }, ani.instant)
            b.run(0.0165, 16.5)
        }
        v.to({ x: 0 })
        // ten px a frame of 17 ms: some 600 px/s
        expect(v.velocity.x).toBeGreaterThan(450)
        expect(v.velocity.x).toBeLessThan(750)
    })

    it('two hands on two items of a list each give their own speed', () => {
        const b = bench()
        const rows = ani.list(
            { x: 0 },
            { count: 2, transition: soft, clock: b.clock }
        )
        for (let i = 1; i <= 5; i++) {
            rows.at(0).follow({ x: i * 8 }, ani.instant)
            rows.at(1).follow({ x: i * 2 }, ani.instant)
            b.run(0.01)
        }
        rows.at(0).to({ x: 0 })
        rows.at(1).to({ x: 0 })
        near(rows.velocity[0]!.x, 800, 1e-6)
        near(rows.velocity[1]!.x, 200, 1e-6)
    })

    it('a value that moves by a curve follows by a spring', () => {
        const b = bench()
        const v = ani.value(
            { x: 0 },
            { transition: ani.curve({ duration: 0.3 }), clock: b.clock }
        )
        v.follow({ x: 10 })
        b.run(3)
        near(v.value.x, 10, 1e-3)
    })
})

describe('follow: what the judgement left open', () => {
    it('aims a color in place, as it aims a number', () => {
        const b = bench()
        const v = ani.value(
            { fill: ani.color('#000000') },
            { transition: soft, clock: b.clock }
        )
        const runs = () => (v as unknown as { runs: unknown[] }).runs.length
        for (let f = 0; f < 10; f++) {
            v.follow({ fill: f % 2 === 0 ? '#ff0000' : '#ffffff' })
            b.run(0.016, 16)
            expect(runs()).toBe(1)
        }
        b.run(3)
        expect(v.status).toBe('IDLE')
    })

    it('reads the speed of the hand while ani.instant holds it, and none at rest', () => {
        const b = bench()
        const v = ani.value({ x: 0 }, { transition: soft, clock: b.clock })
        for (let i = 0; i < 5; i++) {
            if (i > 0) b.wait(16)
            v.follow({ x: i * 10 }, ani.instant)
        }
        near(v.velocity.x, 625, 1e-6)
        const out = [0]
        v.readInto(out, 0, 'velocity')
        near(out[0]!, 625, 1e-6)
        v.set({ x: 3 })
        expect(v.velocity.x).toBe(0)
        v.to({ x: 10 }, ani.curve({ duration: 0.1 }))
        b.run(1)
        expect(v.velocity.x).toBe(0)
    })
})
