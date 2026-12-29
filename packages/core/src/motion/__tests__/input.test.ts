import { describe, it } from 'vitest'
import { ani } from '..'
import {
    bench,
    box,
    is,
    later,
    line,
    near,
    settled,
    spring,
    springOf,
} from './kit'

describe('motions an input leads', () => {
    it('a drag let go of goes on with the speed of the finger', () => {
        const b = bench(),
            e = box(),
            row = ani.value(
                { translateX: 0 },
                {
                    transition: springOf({ duration: 0.35, bounce: 0.1 }),
                    clock: b.clock,
                }
            )
        row.bind(e)
        for (let x = 0; x >= -40; x -= 8) {
            row.set({ translateX: x })
            b.run(0.01)
        }
        is(e.style.transform, 'translateX(-40px)')
        row.to({ translateX: -80 }, { velocity: { translateX: -800 } })
        near(row.velocity.translateX, -800)
        b.run(3)
        is(row.value.translateX, -80)
    })

    it('a finger lets go at any time of a frame: the next one is a whole one', () => {
        const frame = 1000 / 60
        // px of the first frame, let go of `after` ms after the last `set`
        const first = (after: number, busy: boolean) => {
            const b = bench(),
                row = ani.value({ x: 0 }, { clock: b.clock })
            if (busy) b.clock.subscribe({ update: () => undefined })
            for (let i = 1; i <= 5; i++) {
                b.run(frame / 1000, frame)
                row.set({ x: i * frame })
            }
            const from = row.value.x
            b.wait(after)
            row.to({ x: 1000 }, { velocity: { x: 1000 } })
            b.run((frame - after) / 1000, frame - after)
            return row.value.x - from
        }
        const whole = first(0, true)
        is(whole > 15, true)
        for (const after of [0, 4, 8, 12, 16]) {
            near(first(after, true), whole, 1e-6)
            // nothing else is on the clock: it starts as the finger lets go
            near(first(after, false), whole, 1e-6)
        }
    })

    it('a finger catches what is in flight', async () => {
        const b = bench(),
            m = ani.value({ y: 0 }, { clock: b.clock })
        let r = ''
        void m.to({ y: 400 }).finished.then((x) => (r = x))
        await later()
        b.run(0.2)
        const at = m.value.y
        m.stop()
        await later()
        is(r, 'interrupted')
        is(m.value.y, at)
        is(m.status, 'IDLE')
        if (!b.idle) throw Error('clock kept')
    })

    it('one key sticks to the hand while another goes on', () => {
        const b = bench(),
            m = ani.value({ value: 0, activity: 0 }, { clock: b.clock })
        m.to({ activity: 1 })
        b.run(0.1)
        m.set({ value: 0.3 })
        b.run(0.1)
        near(m.value.activity, 1 + spring(0.2, -1))
        is(m.value.value, 0.3)
    })

    it('a value chases the finger, one to() an input', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        let last = -1
        for (let i = 1; i < 60; i++) {
            m.to({ x: i * 5 })
            b.run(0.016, 16)
            if (m.value.x < last) throw Error('back')
            last = m.value.x
        }
        if (last < 200) throw Error('lag')
    })

    it("a lift drawn on a CSS property beside the layout's", () => {
        const b = bench(),
            e = box(),
            lift = ani.value(
                { lift: 0 },
                { transition: springOf({ duration: 0.2 }), clock: b.clock }
            )
        lift.bind(e, (v) => ({ transform: `translateY(${-v.lift}px)` }))
        lift.to({ lift: 8 })
        b.run(2)
        is(e.style.transform, 'translateY(-8px)')
    })

    it('a sheet is let go of toward where it was going', () => {
        const b = bench(),
            sheet = ani.value(
                { y: 0 },
                {
                    transition: springOf({ duration: 0.35, bounce: 0.1 }),
                    clock: b.clock,
                }
            )
        sheet.to({ y: 240 })
        b.run(0.1)
        const target = sheet.target.y
        sheet.set({ y: 120 })
        sheet.to({ y: target }, { velocity: { y: 300 } })
        near(sheet.velocity.y, 300)
        b.run(3)
        is(sheet.value.y, 240)
    })

    it('a scroll scrubs a motion, and another goes on from there', () => {
        const b = bench(),
            e = box(),
            m = ani.value({ opacity: 0, translateY: 40 }, { clock: b.clock })
        m.bind(e)
        let p = 0
        const off = m.scrub({ opacity: 1, translateY: 0 }, () => p)
        p = 0.5
        b.run(0.02)
        near(m.value.opacity, 0.5)
        p = 0.25
        b.run(0.02)
        near(m.value.translateY, 30)
        off.pause()
        is(off.status, 'PAUSED')
        is(m.status, 'IDLE')
        m.to({ opacity: 0, translateY: 40 })
        b.run(3)
        is(m.value.translateY, 40)
    })

    it('a progress above 1 or not a number is safe', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        let p = 2
        m.scrub(ani.to({ x: 1 }, line(1)), () => p)
        b.run(0.02)
        is(m.value.x, 1)
        p = NaN
        b.run(0.02)
        is(m.value.x, 1)
    })

    it('a pinch lets go of several keys with their own speeds', () => {
        const b = bench(),
            m = ani.value(
                { x: 0, y: 0, scale: 1 },
                {
                    transition: springOf({ duration: 0.42, bounce: 0.1 }),
                    clock: b.clock,
                }
            )
        m.set({ x: 5, y: 6, scale: 2.4 })
        m.to({ x: 0, y: 0, scale: 2 }, { velocity: { scale: 3, x: 40 } })
        near(m.velocity.scale, 3)
        near(m.velocity.x, 40)
        near(m.velocity.y, 0)
    })

    it('a progress function may stop another motion', () => {
        const b = bench(),
            m = ani.value({ x: 0, y: 0 }, { clock: b.clock })
        let other: any = null
        m.scrub({ x: 1 }, () => {
            other?.pause()
            return 0.5
        })
        other = m.scrub({ y: 1 }, () => 0.5)
        b.run(0.05)
        near(m.value.x, 0.5)
        is(other.status, 'PAUSED')
    })

    it('let go of at its end it has ended and does not go back', async () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            t = m.scrub({ x: 1 }, () => 1)
        b.run(0.02)
        t.play()
        is(m.value.x, 1)
        is(t.status, 'ENDED')
        is(await settled(t.finished), 'ended')
        t.seek(9)
        t.play()
        is(m.value.x, 1)
        is(t.status, 'ENDED')
    })
})
