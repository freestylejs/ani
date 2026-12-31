import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDefaultClock } from '~/loop'
import { ani } from '..'
import { type Box, box, drawn, host, is, line, live, near } from './kit'

const XHTML = 'http://www.w3.org/1999/xhtml'
/** An element of the page. */
const part = (): Box =>
    Object.assign(box(), { ownerDocument: document, namespaceURI: XHTML })

/** A page whose frames the clock and the browser both keep. */
function page() {
    const h = host()
    return {
        run(ms: number) {
            for (let i = 0; i < Math.round(ms / 10); i++) h.pass(10)
        },
    }
}

beforeEach(() => {
    resetDefaultClock()
    vi.stubGlobal('getComputedStyle', () => ({}))
})

describe('ani.animate', () => {
    it('moves an element, and writes only what it was asked to move', async () => {
        const p = page()
        const e = part()
        const done = ani.animate(e, { translateX: 100 }, line(0.5))
        p.run(600)
        is(e.style.transform, 'translateX(100px)')
        is(e.style.opacity ?? '', '')
        expect(await done).toBe('ended')
    })

    it('is drawn by the browser where it moves what the browser moves by itself', () => {
        page()
        const e = part()
        ani.animate(e, { translateX: 100, opacity: 0.5 }, line(1))
        is(live(e), 1)
        expect(ani.clock.size).toBe(0)
    })

    it('a second call goes on from where the first one is, and keeps both keys in one transform', () => {
        const p = page()
        const e = part()
        ani.animate(e, { translateX: 100 }, line(1))
        p.run(500)
        ani.animate(e, { rotate: 90 }, line(0.5))
        p.run(100)
        // translateX is still on its way, rotate has started
        near(drawn(e, 'transform')[0]!, 60, 2)
        p.run(1000)
        is(e.style.transform, 'translateX(100px) rotate(90deg)')
    })

    it('a key the element had no room for gives it a value that has, and what moved goes on', () => {
        const p = page()
        const e = part()
        ani.animate(e, { translateX: 100 }, line(1))
        p.run(300)
        ani.animate(e, { width: 50 }, line(0.2))
        p.run(1500)
        is(e.style.transform, 'translateX(100px)')
        is(e.style.width, '50px')
    })

    it('starts a style from where the element has it', () => {
        const p = page()
        const e = part()
        e.style.opacity = '0.2'
        ani.animate(e, { opacity: 1 }, { transition: line(1) })
        p.run(500)
        // a browser animation from 0.2: halfway is 0.6
        near(drawn(e, 'opacity')[0]!, 0.6, 0.05)
    })

    it('starts from what `from` says', () => {
        const p = page()
        const e = part()
        ani.animate(
            e,
            { translateX: 0 },
            { transition: line(1), from: { translateX: -100 } }
        )
        p.run(500)
        near(drawn(e, 'transform')[0]!, -50, 2)
    })

    it('moves a list one after another, and is awaited once every element is there', async () => {
        const p = page()
        const es = [part(), part(), part()]
        const done = ani.animate(
            es,
            { translateY: 10 },
            { transition: line(0.3), stagger: 0.1 }
        )
        p.run(150)
        near(drawn(es[0]!, 'transform')[0]!, 5, 1)
        p.run(500)
        for (const e of es) is(e.style.transform, 'translateY(10px)')
        expect(await done).toBe('ended')
    })

    it('stop leaves every element where it is', () => {
        const p = page()
        const e = part()
        const a = ani.animate(e, { translateX: 100 }, line(1))
        p.run(500)
        a.stop()
        const x = Number(
            /translateX\((.*)px\)/.exec(String(e.style.transform))![1]
        )
        near(x, 50, 2)
        p.run(500)
        is(e.style.transform, `translateX(${x}px)`)
    })
})
