import { describe, it } from 'vitest'
import { ani } from '..'
import { bench, is, later, line, near, settled, turn } from './kit'

describe('reduced motion', () => {
    it('by default it is at its end at once, and finished says ended', async () => {
        const b = bench({ reducedMotion: true }),
            m = ani.value({ x: 0, y: 0 }, { clock: b.clock })
        const run = m.to(ani.sequence([{ x: 1 }, ani.delay(1), { y: 1 }]))
        is(m.value, { x: 1, y: 1 })
        b.run(0.02)
        is(await run.finished, 'ended')
    })

    it("'ignore' plays as usual", () => {
        const b = bench({ reducedMotion: true }),
            m = ani.value({ x: 0 }, { reducedMotion: 'ignore', clock: b.clock })
        m.to({ x: 1 }, line(1))
        b.run(0.5)
        near(m.value.x, 0.5)
    })

    it('{ maxDuration } plays it shorter', () => {
        const b = bench({ reducedMotion: true }),
            m = ani.value(
                { x: 0 },
                { reducedMotion: { maxDuration: 0.2 }, clock: b.clock }
            )
        m.to({ x: 1 }, line(1))
        b.run(0.1)
        near(m.value.x, 0.5)
    })

    it('an endless loop stops at the end of its first turn', () => {
        const b = bench({ reducedMotion: true }),
            m = ani.value({ r: 0 }, { clock: b.clock })
        m.to({ r: ani.loop(ani.sequence([ani.set(0), 360])) })
        is(m.value.r, 360)
        is(m.status, 'IDLE')
    })

    it('an endless loop that was sought is not stuck when it plays', () => {
        const b = bench({ reducedMotion: true }),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            t = m.timeline(turn())
        t.seek(0.3)
        t.play()
        is(m.value.x, 360)
        is(t.status, 'ENDED')
    })

    it('a page that awaits one motion after another is not held', async () => {
        const b = bench({ reducedMotion: true }),
            m = ani.value({ x: 0 }, { clock: b.clock })
        let n = 0
        void (async () => {
            while (n < 5000) {
                n++
                await m.to({ x: n % 2 }).finished
            }
        })()
        await later()
        b.run(0.02)
        await later()
        if (n > 5) throw Error(`${n} turns at once`)
        n = 5000
        m.dispose()
    })

    it('{ maxDuration } plays one that was sought as short', () => {
        const b = bench({ reducedMotion: true }),
            m = ani.value(
                { x: 0 },
                { clock: b.clock, reducedMotion: { maxDuration: 0.2 } }
            )
        m.timeline({ x: 1 }, line(2)).seek(0).play()
        b.run(0.1)
        near(m.value.x, 0.5)
    })

    it('one that ended at once is settled though something else is touched', async () => {
        const b = bench({ reducedMotion: true }),
            m = ani.value({ x: 0, y: 0 }, { clock: b.clock }),
            t = m.to({ x: 1 })
        m.timeline({ y: 1 }).seek(0)
        is(await settled(t.finished), 'ended')
        let n = 0
        void (async () => {
            while (n < 5000) {
                n++
                t.seek(0).play()
                await t.finished
            }
        })()
        await later()
        if (n > 5) throw Error(`${n} turns at once`)
        n = 5000
        m.dispose()
    })
})
