import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDefaultClock } from '~/loop'
import { defaultClock } from '../../loop'
import { ani } from '..'
import { type Box, box, code, drawn, host, is, line, live, near } from './kit'

const XHTML = 'http://www.w3.org/1999/xhtml'
/** An element of the page. */
const part = (): Box & Element =>
    Object.assign(box(), {
        ownerDocument: document,
        namespaceURI: XHTML,
    }) as unknown as Box & Element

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
        expect(defaultClock.size).toBe(0)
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

describe('ani.animate, called again on an element', () => {
    const tx = (e: Box) => drawn(e, 'transform')[0]!

    it('a key it had no room for leaves what moves on its way, and the first call ends', async () => {
        const p = page()
        const e = part()
        const a = ani.animate(e, { translateX: 100 }, line(1))
        let result = 'pending'
        a.then((r) => {
            result = r
        })
        p.run(300)
        ani.animate(e, { width: 50 }, line(0.2))
        p.run(400)
        near(tx(e), 70, 1.5)
        p.run(1300)
        is(e.style.transform, 'translateX(100px)')
        await new Promise((r) => setTimeout(r))
        is(result, 'ended')
    })

    it('a key that waits for its delay goes on waiting', () => {
        const p = page()
        const e = part()
        ani.animate(e, { translateX: 100 }, { delay: 1, transition: line(1) })
        p.run(200)
        ani.animate(e, { width: 50 }, line(0.2))
        p.run(300)
        near(
            Number(
                /translateX\((.*)px\)/.exec(String(e.style.transform))?.[1] ?? 0
            ),
            0,
            1e-9
        )
    })

    it('every transform function goes into the one transform', () => {
        const p = page()
        const e = part()
        ani.animate(e, { rotate: 10 }, line(0.1))
        ani.animate(e, { skew: 5, translate: 3, scaleZ: 2 }, line(0.1))
        p.run(500)
        is(
            e.style.transform,
            'translate(3px) scaleZ(2) rotate(10deg) skew(5deg)'
        )
    })

    it('stop stops what this call moves, and nothing another call moves', () => {
        const p = page()
        const e = part()
        const a = ani.animate(e, { translateX: 100 }, line(1))
        ani.animate(e, { rotate: 90 }, line(1))
        p.run(300)
        a.stop()
        p.run(1000)
        expect(String(e.style.transform)).toMatch(/rotate\(90deg\)$/)
        near(tx(e), 30, 2)
    })

    it('a call still waiting for its delay is stopped too, and moves nothing', async () => {
        const p = page()
        const e = part()
        const a = ani.animate(
            e,
            { translateX: 100 },
            { delay: 0.5, transition: line(0.5) }
        )
        p.run(100)
        a.stop()
        p.run(1500)
        near(
            Number(
                /translateX\((.*)px\)/.exec(String(e.style.transform))?.[1] ?? 0
            ),
            0,
            1e-9
        )
        expect(await a).toBe('interrupted')
    })

    it('reads every element before it writes any', () => {
        const p = page()
        const order: string[] = []
        vi.stubGlobal('getComputedStyle', () => {
            order.push('R')
            return {}
        })
        const es = Array.from({ length: 4 }, () => {
            const e = part()
            const s = e.style as unknown as Record<string | symbol, unknown>
            ;(e as { style: unknown }).style = new Proxy(s, {
                set(t, n, v) {
                    order.push('W')
                    t[n] = v
                    return true
                },
            })
            return e
        })
        ani.animate(es, { opacity: 0.5, width: 10 }, line(1))
        p.run(10)
        const firstWrite = order.indexOf('W')
        expect(order.lastIndexOf('R')).toBeLessThan(
            firstWrite === -1 ? Infinity : firstWrite
        )
    })
})

describe('ani.animate keys', () => {
    it('turns away x and y, which are no styles, naming the ones that are', () => {
        // the types let x by: it is the style of an SVG shape's place
        const message = code(
            () => ani.animate(box() as unknown as Element, { x: 100 }),
            'ANI_INVALID_OPTIONS'
        )
        expect(message).toMatch(/translateX/)
    })
})
