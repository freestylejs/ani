import { describe, it } from 'vitest'
import { ani, type Transition } from '..'
import { same } from '../node'
import {
    bench,
    box,
    code,
    curve,
    is,
    later,
    line,
    near,
    presence,
    settled,
    springOf,
    uncaught,
} from './kit'

describe('errors, promises and lifetimes', () => {
    it('dispose() stops everything, and later calls are quietly disposed', async () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            run = m.to({ x: 1 })
        await later()
        m.dispose()
        is(await run.finished, 'disposed')
        is(await m.to({ x: 2 }).finished, 'disposed')
        if (!b.idle) throw Error('leak')
    })

    it('an unknown key says which there are', () => {
        const m = ani.value({ opacity: 0 }, { clock: bench().clock })
        if (
            !code(
                () => m.to({ opactiy: 1 } as any),
                'ANI_INVALID_CONFIG'
            ).includes('keys: opacity')
        )
            throw Error('no hint')
    })

    it('a rejected input changes nothing', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        m.to({ x: 1 })
        b.run(0.1)
        const v = m.value.x
        code(
            () => m.to(ani.sequence([{ x: 5 }, { q: 1 }]) as any),
            'ANI_INVALID_CONFIG'
        )
        code(() => ani.to({ x: NaN }), 'ANI_INVALID_NODE')
        code(() => m.to({ x: NaN }), 'ANI_INVALID_NODE')
        is(m.value.x, v)
        is(m.target.x, 1)
        b.run(3)
        is(m.value.x, 1)
    })

    it('a step after an endless loop is rejected where it is written', () => {
        code(
            () => ani.sequence([ani.loop({ x: 1 }), { x: 0 }]),
            'ANI_UNREACHABLE_NODE'
        )
    })

    it('an array of numbers drawn as a style says how to draw it', () => {
        const value = ani.value({ c: [1, 2] }, { clock: bench().clock })
        // @ts-expect-error: an array is no style
        code(() => value.bind(box()), 'ANI_INVALID_OPTIONS')
    })

    it('a definition written again on every render is the same target', () => {
        const t = () => ({
            x: ani.sequence([
                1,
                ani.to(0, curve({ duration: 0.2, ease: [0.2, 0, 0, 1] })),
            ]),
        })
        is(same(t(), t()), true)
        is(same({ x: 1 }, { x: 2 }), false)
        // as many keys, and not the same ones
        is(same({ a: undefined, c: 1 }, { c: 1, w: 2 }), false)
    })

    it('a value at rest leaves the clock', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        m.to({ x: 1 })
        b.run(4)
        if (!b.idle) throw Error('kept')
    })

    it('a value whose clock was reset moves again when it is sent somewhere', () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        for (const again of [{ x: 1 }, { x: 2 }]) {
            m.to({ x: 1 }, line(1))
            b.run(0.5)
            b.clock.dispose()
            is(b.idle, true)
            // the same target, and another one
            m.to(again, line(1))
            b.run(2)
            is(m.value.x, again.x)
            is([m.status, b.idle], ['IDLE', true])
            m.set({ x: 0 })
        }
    })

    it('a transition is a plain value other packages can read', () => {
        const all: Transition[] = [
            springOf({ duration: 0.4, bounce: 0.1 }),
            curve({ duration: 0.3, ease: 'out' }),
            springOf(),
        ]
        for (const transition of all) ani.value({ x: 0 }, { transition })
    })

    it('two definitions make an entrance and an exit', () => {
        const b = bench(),
            p = { enter: { opacity: 1 }, exit: { opacity: 0 } },
            m = presence(p, b.clock)
        is(m.value, { opacity: 0 })
        m.to(p.enter)
        b.run(3)
        is(m.value, { opacity: 1 })
        m.to(p.exit)
        b.run(3)
        is(m.value, { opacity: 0 })
    })

    it('another way in than out, and out halfway in', () => {
        const b = bench(),
            p = {
                initial: { translateY: 14 },
                enter: ani.delay(0.12, { opacity: 1, translateY: 0 }),
                exit: ani.to(
                    { opacity: 0, translateY: 10 },
                    curve({ duration: 0.2, ease: 'in' })
                ),
            },
            m = presence(p, b.clock)
        is(m.value, { opacity: 0, translateY: 14 })
        m.to(p.enter)
        b.run(0.3)
        const o = m.value.opacity
        m.to(p.exit)
        near(m.value.opacity, o, 1e-9)
        b.run(0.2)
        is(m.value, { opacity: 0, translateY: 10 })
    })

    it('a listener that throws stops neither the promise nor the next motion', async () => {
        const errors: any[] = uncaught(),
            b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        let bad = true
        m.onUpdate(({ status }) => {
            if (bad && status === 'IDLE') throw Error('app')
        })
        const t = m.to({ x: 1 }, line(0.1))
        b.run(0.2)
        is(await settled(t.finished), 'ended')
        if (errors.length === 0) throw Error('told nobody')
        bad = false
        let boom = true
        m.onUpdate(() => {
            if (boom) throw Error('app')
        })
        try {
            m.to({ x: 0 }, line(1))
        } catch {
            // the listener's own
        }
        b.run(0.1)
        boom = false
        m.to({ x: 5 }, line(0.1))
        b.run(0.2)
        is(m.value.x, 5)
    })

    it('played again from onUpdate at its end, the old promise ended and the new one is new', async () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            t = m.timeline(
                ani.sequence([ani.set({ x: 0 }), ani.to({ x: 1 }, line(0.1))])
            )
        let once = true
        m.onUpdate(() => {
            if (t.status === 'ENDED' && once) {
                once = false
                t.play()
            }
        })
        t.play()
        const f = t.finished
        b.run(0.12)
        is(await settled(f), 'ended')
        is(t.status, 'PLAYING')
        is(await settled(t.finished), 'pending')
        b.run(0.2)
        is(await settled(t.finished), 'ended')
    })

    it('another motion started from onUpdate at its end leaves the old promise ended', async () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        let next: any = null
        m.onUpdate(({ status }) => {
            if (status === 'IDLE' && !next) next = m.to({ x: 0 }, line(1))
        })
        const t = m.to({ x: 1 }, line(0.1))
        b.run(0.2)
        is(await settled(t.finished), 'ended')
    })

    it('a value changed from its own onUpdate does not call it for ever', () => {
        const b = bench(),
            e = box(),
            m = ani.value({ x: 0, y: 0 }, { clock: b.clock })
        m.bind(e, (v) => ({ left: v.y }))
        m.onUpdate(({ value }) => m.set({ y: value.x * 2 }))
        m.to({ x: 10 }, line(0.1))
        b.run(0.2)
        is(m.value, { x: 10, y: 20 })
        is(e.style.left, '20px')
    })

    it('awaiting a target it already has does not hold the page', async () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        let n = 0
        void (async () => {
            while (n < 5000) {
                n++
                await m.to({ x: 0 }).finished
            }
        })()
        await later()
        if (n > 5) throw Error(`${n} turns at once`)
        n = 5000
        await later()
        m.dispose()
    })

    it('one function that throws stops no other', () => {
        const seen: any[] = uncaught(),
            b = bench(),
            e = box(),
            f = box(),
            m = ani.value({ x: 0 }, { clock: b.clock })
        let n = 0
        m.bind(e, () => {
            throw Error('app')
        })
        m.bind(f, (v) => ({ left: v.x }))
        m.onUpdate(() => {
            throw Error('app')
        })
        m.onUpdate(() => n++)
        const p = m.scrub({ x: 1 }, () => {
            if (n > 3) throw Error('app')
            return 0.5
        })
        b.run(0.2)
        is(p.status, 'PLAYING')
        m.to({ x: 10 }, line(0.1))
        b.run(0.2)
        is(m.value.x, 10)
        is(f.style.left, '10px')
        if (n < 10) throw Error(`${n} updates`)
        void later().then(() => {
            if (seen.length === 0) throw Error('told nobody')
        })
    })

    it('a wrong option is rejected where it is written', () => {
        for (const o of [
            { reducedMotion: { maxDuration: 0 } },
            { tolerance: { position: 0 } },
            { tolerance: { x: { speed: -1 } } },
        ])
            code(() => ani.value({ x: 0 }, o as any), 'ANI_INVALID_OPTIONS')
        const m = ani.value({ p: [0, 0] })
        code(() => m.set({ p: [NaN, 1] }), 'ANI_INVALID_CONFIG')
    })

    it('a curve that throws goes on to its end', async () => {
        uncaught()
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            t = m.to(
                { x: 1 },
                curve({
                    duration: 0.2,
                    ease: (p) => {
                        if (p > 0.3 && p < 0.9) throw Error('ease')
                        return p
                    },
                })
            )
        b.run(0.3)
        is(m.value.x, 1)
        is(await settled(t.finished), 'ended')
    })

    it('awaiting finish() again and again does not hold the page', async () => {
        const b = bench(),
            m = ani.value({ x: 0 }, { clock: b.clock }),
            t = m.timeline({ x: 1 })
        let n = 0
        void (async () => {
            while (n < 5000) {
                n++
                await t.seek(0).finish().finished
            }
        })()
        await later()
        if (n > 5) throw Error(`${n} turns at once`)
        n = 5000
        await later()
        m.dispose()
    })
})
