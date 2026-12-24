import { describe, it } from 'vitest'
import { ani } from '..'
import { bench, box, is, line, near } from './kit'

describe('drawing', () => {
    it('a render function draws all keys at once', () => {
        const b = bench(),
            e = box(),
            m = ani.value({ p: 0 }, { clock: b.clock })
        m.bind(e, (v) => ({
            clipPath: `inset(0 ${100 - v.p * 100}% 0 0)`,
            '--p': v.p,
        }))
        m.to({ p: 1 })
        b.run(3)
        is([e.style.clipPath, e.style['--p']], ['inset(0 0% 0 0)', '1'])
    })

    it('onUpdate draws text, SVG or a canvas', () => {
        const b = bench(),
            m = ani.value({ n: 0 }, { clock: b.clock })
        let text = ''
        m.onUpdate(({ value }) => (text = String(Math.round(value.n))))
        m.to({ n: 100 }, line(1))
        b.run(0.5)
        is(text, '50')
    })

    it('the first style is there before anything moves', () => {
        const e = box()
        ani.value(
            { opacity: 0, translateY: 20 },
            { clock: bench().clock }
        ).bind(e)
        is([e.style.opacity, e.style.transform], ['0', 'translateY(20px)'])
    })

    it('redraw() draws the same values after a resize', () => {
        const e = box(),
            m = ani.value({ p: 0.5 }, { clock: bench().clock })
        let w = 100
        m.bind(e, (v) => ({ width: `${v.p * w}px` }))
        w = 300
        m.redraw()
        is(e.style.width, '150px')
    })

    it('an element bound in flight starts from the values now', () => {
        const b = bench(),
            e = box(),
            m = ani.value({ opacity: 0 }, { clock: b.clock })
        m.to({ opacity: 1 }, line(1))
        b.run(0.5)
        m.bind(e)
        near(+e.style.opacity, 0.5)
    })

    it('an element is no longer written once unbound', () => {
        const b = bench(),
            e = box(),
            m = ani.value({ opacity: 0 }, { clock: b.clock }),
            off = m.bind(e)
        off()
        m.to({ opacity: 1 })
        b.run(1)
        is(e.style.opacity, '0')
    })
})
