import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDefaultClock } from '~/loop'
import { defaultClock } from '../../loop'
import { ani } from '..'
import {
    type Box,
    bench,
    box,
    code,
    drawn,
    host,
    is,
    line,
    live,
    near,
    springOf,
} from './kit'

const soft = springOf({ duration: 0.4, bounce: 0.2 })

/** Every write an element gets, in order. */
function recorder(): Box & { writes: string[] } {
    const writes: string[] = []
    const style = new Proxy({} as Record<string, unknown>, {
        set(t, k, v) {
            writes.push(`${String(k)}=${v}`)
            t[k as string] = v
            return true
        },
        get(t, k) {
            if (k === 'setProperty')
                return (n: string, v: string) => {
                    writes.push(`${n}=${v}`)
                    t[n] = v
                }
            return t[k as string]
        },
    })
    return { style, writes } as unknown as Box & { writes: string[] }
}

describe('ani.css and ani.style', () => {
    it('writes what a render function of the same text writes, frame by frame', () => {
        const run = (draw: (v: ReturnType<typeof make>, e: Box) => void) => {
            const b = bench()
            const v = make(b)
            const e = recorder()
            draw(v, e)
            for (let f = 0; f < 60; f++) {
                if (f % 15 === 0)
                    v.to({
                        x: f * 3.3,
                        y: -f,
                        r: f * 7,
                        opacity: (f % 30) / 30,
                    })
                b.run(0.016, 16)
            }
            return e.writes
        }
        const make = (b: ReturnType<typeof bench>) =>
            ani.value(
                { x: 0, y: 0, r: 0, opacity: 1 },
                { transition: soft, clock: b.clock, engine: ani.frames }
            )
        const look = ani.style({
            transform: ani.css`translate3d(${'x'}px, ${'y'}px, 0) rotate(${'r'}deg)`,
        })
        const fromStyle = run((v, e) => v.bind(e, look))
        const fromRender = run((v, e) =>
            v.bind(e, ({ x, y, r, opacity }) => ({
                transform: `translate3d(${Math.round(x * 1e3) / 1e3}px, ${Math.round(y * 1e3) / 1e3}px, 0) rotate(${Math.round(r * 1e5) / 1e5}deg)`,
                opacity: Math.round(opacity * 1e4) / 1e4,
            }))
        )
        const final = (writes: string[], name: string) =>
            writes.filter((w) => w.startsWith(`${name}=`)).at(-1)
        expect(fromStyle.length).toBeGreaterThan(20)
        is(final(fromStyle, 'transform'), final(fromRender, 'transform'))
        is(final(fromStyle, 'opacity'), final(fromRender, 'opacity'))
    })

    it('draws the keys no text names as the styles of their names', () => {
        const b = bench(),
            e = box()
        const v = ani.value(
            { x: 0, opacity: 0 },
            { transition: line(1), clock: b.clock, engine: ani.frames }
        )
        v.bind(e, ani.style({ transform: ani.css`translateX(${'x'}px)` }))
        v.to({ x: 10, opacity: 1 })
        b.run(2)
        is(e.style.transform, 'translateX(10px)')
        is(e.style.opacity, '1')
    })

    it('leaves undrawn a key no text names that the page has no style for', () => {
        const page = globalThis as { document?: unknown }
        const had = 'document' in page
        const before = page.document
        page.document = {
            documentElement: { style: { opacity: '', transform: '' } },
        }
        try {
            const b = bench(),
                e = box()
            const v = ani.value(
                { x: 0, opacity: 0, progress: 0 },
                { transition: line(1), clock: b.clock, engine: ani.frames }
            )
            v.bind(e, ani.style({ transform: ani.css`translateX(${'x'}px)` }))
            v.to({ x: 10, opacity: 1, progress: 1 })
            b.run(2)
            is(e.style.transform, 'translateX(10px)')
            is(e.style.opacity, '1')
            expect('progress' in e.style).toBe(false)
            expect(v.value.progress).toBe(1)
        } finally {
            if (had) page.document = before
            else delete page.document
        }
    })

    it('writes one number with nothing around it as a number', () => {
        const b = bench(),
            e = box()
        const v = ani.value(
            { o: 0 },
            { transition: line(1), clock: b.clock, engine: ani.frames }
        )
        v.bind(e, ani.style({ opacity: ani.css`${'o'}` }))
        v.to({ o: 0.5 })
        b.run(2)
        is(e.style.opacity, '0.5')
    })

    it('puts colors in a text', () => {
        const b = bench(),
            e = box()
        const v = ani.value(
            { c: ani.color('#000000'), w: 0 },
            { transition: line(1), clock: b.clock, engine: ani.frames }
        )
        v.bind(e, ani.style({ boxShadow: ani.css`0 0 ${'w'}px ${'c'}` }))
        v.to({ c: '#ffffff', w: 8 })
        b.run(2)
        expect(String(e.style.boxShadow)).toMatch(/^0 0 8px /)
        expect(String(e.style.boxShadow)).toBe('0 0 8px oklab(1 0 0 / 1)')
    })

    it('turns away a key the value does not have, a key of several numbers, and a style that is not one', () => {
        const v = ani.value({ x: 0, p: [0, 0] })
        const other = ani.style({ transform: ani.css`translateX(${'z'}px)` })
        code(() => {
            // @ts-expect-error z is no key of this value
            v.bind(box(), other)
        }, 'ANI_INVALID_OPTIONS')
        code(
            () =>
                v.bind(
                    box(),
                    ani.style({ transform: ani.css`translate(${'p'}px)` })
                ),
            'ANI_INVALID_OPTIONS'
        )
        // a name that is no style is the types' to turn away
        const typed = () =>
            // @ts-expect-error not a style
            ani.style({ notAStyle: ani.css`${'x'}` })
        expect(typeof typed).toBe('function')
        code(() => {
            // @ts-expect-error a style is written from ani.css, not from text
            ani.style({ left: 'x' })
        }, 'ANI_INVALID_OPTIONS')
    })

    it('draws every item of a list, items that start alike sharing their texts', () => {
        const b = bench()
        const rows = ani.list(
            { y: 0 },
            {
                count: 3,
                transition: line(1),
                clock: b.clock,
                engine: ani.frames,
            }
        )
        const es = [box(), box(), box()]
        rows.bind(es, ani.style({ transform: ani.css`translateY(${'y'}px)` }))
        rows.to(ani.stagger(ani.to({ y: 30 }), 0.1))
        b.run(2)
        for (const e of es) is(e.style.transform, 'translateY(30px)')
    })
})

describe('ani.style and the browser', () => {
    const XHTML = 'http://www.w3.org/1999/xhtml'
    beforeEach(() => {
        resetDefaultClock()
        vi.stubGlobal('getComputedStyle', () => ({}))
    })
    const part = (): Box =>
        Object.assign(box(), { ownerDocument: document, namespaceURI: XHTML })

    it('is given to the browser where it writes only what the browser moves by itself', () => {
        const h = host()
        const e = part()
        const v = ani.value({ x: 0 })
        v.bind(e, ani.style({ transform: ani.css`translateX(${'x'}px)` }))
        v.to({ x: 100 }, line(1))
        is(live(e), 1)
        expect(defaultClock.size).toBe(0)
        for (let i = 0; i < 50; i++) h.pass(10)
        near(drawn(e, 'transform')[0]!, 50, 1)
        for (let i = 0; i < 60; i++) h.pass(10)
        is(e.style.transform, 'translateX(100px)')
    })

    it('stays with the clock where it writes what the browser does not move by itself', () => {
        host()
        const e = part()
        const v = ani.value({ w: 0 })
        v.bind(e, ani.style({ width: ani.css`calc(${'w'}px + 1em)` }))
        v.to({ w: 100 }, line(1))
        is(live(e), 0)
        expect(defaultClock.size).toBe(1)
    })
})

describe('one key in two styles', () => {
    it('writes both, every frame', () => {
        const b = bench(),
            e = box()
        const v = ani.value(
            { x: 0, y: 0 },
            { transition: line(1), clock: b.clock, engine: ani.frames }
        )
        v.bind(
            e,
            ani.style({
                transform: ani.css`translate(${'x'}px, ${'y'}px)`,
                boxShadow: ani.css`${'x'}px ${'y'}px 4px black`,
                '--x': ani.css`${'x'}`,
            })
        )
        v.to({ x: 100, y: 50 })
        b.run(0.5)
        expect(String(e.style.boxShadow)).toBe(
            String(e.style.transform).replace(
                /translate\((.*)px, (.*)px\)/,
                '$1px $2px 4px black'
            )
        )
        b.run(1)
        is(e.style.transform, 'translate(100px, 50px)')
        is(e.style.boxShadow, '100px 50px 4px black')
    })
})

describe('the browser takes a number only where every style that writes it is its own', () => {
    const XHTML = 'http://www.w3.org/1999/xhtml'
    beforeEach(() => {
        resetDefaultClock()
        vi.stubGlobal('getComputedStyle', () => ({}))
    })
    it('a key in a transform and a width stays with the clock', () => {
        host()
        const e = Object.assign(box(), {
            ownerDocument: document,
            namespaceURI: XHTML,
        })
        const v = ani.value({ x: 0 })
        v.bind(
            e,
            ani.style({
                transform: ani.css`translateX(${'x'}px)`,
                width: ani.css`${'x'}px`,
            })
        )
        v.to({ x: 100 }, line(1))
        is(live(e), 0)
        expect(defaultClock.size).toBe(1)
    })
})

describe('a value that followed', () => {
    const XHTML = 'http://www.w3.org/1999/xhtml'
    beforeEach(() => {
        resetDefaultClock()
        vi.stubGlobal('getComputedStyle', () => ({}))
    })
    it('is given to the browser again once the chase is over', () => {
        const h = host()
        const e = Object.assign(box(), {
            ownerDocument: document,
            namespaceURI: XHTML,
        })
        const v = ani.value({ translateX: 0 })
        v.bind(e)
        v.follow({ translateX: 10 })
        is(live(e), 0)
        for (let i = 0; i < 300; i++) h.pass(10)
        v.timeline({ translateX: 100 }, line(1)).play()
        is(live(e), 1)
        v.dispose()
    })
})
