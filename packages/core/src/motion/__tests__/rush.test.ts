/**
 * A value sent somewhere again and again, as an input would, on `ani.browser`:
 * drawn by hand as the frame clock would, with no animation for every call,
 * and handed back to the browser once the calls rest.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ani } from '..'
import { bench, box, curve, drawn, host, is, live, near } from './kit'

const withLinear = () =>
    vi.stubGlobal('CSS', {
        supports: (_: string, v: string) => v.startsWith('linear('),
    })
afterEach(() => vi.unstubAllGlobals())

const way = () => ani.spring({ duration: 0.4, bounce: 0.2 })

describe('a value sent somewhere again and again', () => {
    it('is drawn by hand while it is, as the clock draws it, and ends as it did', () => {
        withLinear()
        const page = host(),
            b = bench(),
            e = box(),
            v = ani.value({ translateX: 0 }, { engine: page.engine }),
            twin = ani.value({ translateX: 0 }, { clock: b.clock })
        v.bind(e)
        let byHand = 0
        for (let i = 1; i <= 30; i++) {
            v.to({ translateX: i * 10 }, way())
            twin.to({ translateX: i * 10 }, way())
            page.pass(8)
            b.run(0.008, 8)
            if (live(e) === 0) byHand++
            near(drawn(e, 'transform')[0]!, twin.value.translateX, 0.101)
        }
        // the first two are baked; from the third on, a hand
        expect(byHand).toBeGreaterThanOrEqual(27)
        const during = e.runs.length
        expect(during).toBeLessThanOrEqual(3)
        for (let i = 0; i < 300; i++) {
            page.pass(8)
            b.run(0.008, 8)
            near(drawn(e, 'transform')[0]!, twin.value.translateX, 0.101)
        }
        // baked once more as the hand rests, and where it comes to rest, the same text
        is(e.runs.length, during + 1)
        is(live(e), 0)
        is(e.style.transform, 'translateX(300px)')
    })

    it('twice alone is baked twice, and drawn by no hand', () => {
        for (const gap of [16, 33, 48]) {
            const page = host(),
                e = box(),
                v = ani.value({ translateX: 0 }, { engine: page.engine })
            v.bind(e)
            v.to({ translateX: 100 }, way())
            page.pass(gap)
            v.to({ translateX: 200 }, way())
            for (let i = 0; i < 20; i++) {
                page.pass(8)
                is(live(e), 1)
            }
            is(e.runs.length, 2)
        }
    })

    it('the same goal again and again is no hand', () => {
        const page = host(),
            e = box(),
            v = ani.value({ translateX: 0 }, { engine: page.engine })
        v.bind(e)
        for (let i = 1; i <= 20; i++) {
            v.to({ translateX: 100 }, way())
            page.pass(8)
            is(live(e), 1)
        }
        is(e.runs.length, 1)
    })

    it('rows that wait, sent again and again, are drawn as the clock draws them', () => {
        withLinear()
        const page = host(),
            b = bench(),
            rows = Array.from({ length: 5 }, () => box()),
            list = ani.list(
                { translateX: 0 },
                { engine: page.engine, count: 5 }
            ),
            twin = ani.list({ translateX: 0 }, { clock: b.clock, count: 5 })
        list.bind(rows)
        let byHand = 0
        for (let i = 1; i <= 400; i++) {
            if (i <= 20) {
                const goal = ani.stagger(
                    { translateX: i * 10 },
                    (k) => k * 0.05
                )
                list.to(goal, way())
                twin.to(goal, way())
            }
            page.pass(8)
            b.run(0.008, 8)
            if (i <= 20 && rows.every((row) => live(row) === 0)) byHand++
            rows.forEach((row, k) =>
                near(
                    drawn(row, 'transform')[0]!,
                    twin.value[k]!.translateX,
                    0.101
                )
            )
        }
        // from the third send on, a hand
        expect(byHand).toBeGreaterThanOrEqual(17)
        for (const row of rows) {
            is(live(row), 0)
            is(row.style.transform, 'translateX(200px)')
        }
    })

    it('a piece of another item goes on while a hand draws one', () => {
        const page = host(),
            rows = [box(), box()],
            list = ani.list(
                { translateX: 0 },
                { engine: page.engine, count: 2 }
            )
        list.bind(rows, ({ translateX }) => ({
            transform: `translateX(${translateX}px)`,
        }))
        const slow = ani.spring({ duration: 40 })
        for (let i = 0; i < 1600; i++) {
            list.at(0).follow({ translateX: i }, slow)
            if (i === 10)
                list.at(1).to(
                    { translateX: 1000 },
                    curve({ duration: 30, ease: 'linear' })
                )
            page.pass(8)
        }
        near(drawn(rows[1]!, 'transform')[0]!, list.value[1]!.translateX, 0.101)
        list.dispose()
    })

    it('leaves nothing behind when it is disposed of in a hand', () => {
        const page = host(),
            e = box(),
            v = ani.value({ translateX: 0 }, { engine: page.engine })
        v.bind(e)
        for (let i = 1; i <= 5; i++) {
            v.to({ translateX: i * 10 }, way())
            page.pass(8)
        }
        is(live(e), 0)
        v.dispose()
        page.pass(500)
        is(live(e), 0)
        is(page.waiting, 0)
    })
    it('gives the speed of a hand to the item it moves, not to one that moves like it', () => {
        const page = host(),
            list = ani.list({ x: 0, y: 0 }, { count: 4, engine: page.engine })
        list.bind([box(), box(), box(), box()], ({ x, y }) => ({
            transform: `translate(${x}px, ${y}px)`,
        }))
        list.to({ y: 100 }, ani.curve({ duration: 1, ease: 'linear' }))
        page.pass(16)
        list.at(1).set({ x: 20 })
        list.at(3).set({ x: 20 })
        // put where the two others are, it moves like them again
        list.at(2).follow({ x: 10 }, ani.instant)
        page.pass(20)
        list.at(2).follow({ x: 20 }, ani.instant)
        list.at(0).set({ y: 50 })
        is(list.at(3).velocity.x, 0)
        near(list.at(2).velocity.x, 500, 1e-6)
        list.dispose()
    })

    it('twins that land with one a hand put in place come to rest, and move again', () => {
        const page = host(),
            list = ani.list({ x: 0, y: 0 }, { count: 5, engine: page.engine })
        list.bind([box(), box(), box(), box(), box()], ({ x, y }) => ({
            transform: `translate(${x}px, ${y}px)`,
        }))
        const way = ani.curve({ duration: 0.5 })
        list.to({ y: 100 }, way)
        page.pass(50)
        list.at(1).follow({ x: 0 }, ani.instant)
        page.pass(1000)
        is(list.status, 'IDLE')
        list.at(0).to({ x: 10 }, way)
        page.pass(1000)
        is(list.at(0).value.x, 10)
        list.dispose()
    })
})

describe('effects', () => {
    it('one element is one effect; rows that play one reading share a copy', () => {
        for (const count of [1, 2, 5]) {
            const page = host({ copies: true }),
                rows = Array.from({ length: count }, () => box()),
                list = ani.list(
                    { translateX: 0 },
                    { engine: page.engine, count }
                )
            list.bind(rows)
            // a goal of its own: no reading of another test's is at hand
            list.to({ translateX: 100 + count }, way())
            for (const row of rows) live(row)
            is(page.effects, count === 1 ? 1 : count + 1)
        }
    })
})
