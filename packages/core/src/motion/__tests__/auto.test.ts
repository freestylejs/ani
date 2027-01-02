/** Who draws a value that names no engine: the browser what it moves by itself, the clock everything else. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createClock, resetDefaultClock } from '~/loop'
import { defaultClock } from '../../loop'
import { ani } from '..'
import { CROWD } from '../auto'
import {
    type Box,
    box,
    drawn,
    host,
    is,
    later,
    line,
    live,
    near,
    springOf,
} from './kit'

const XHTML = 'http://www.w3.org/1999/xhtml'
let styles: Record<string, string> = {}

beforeEach(() => {
    resetDefaultClock()
    styles = {}
    vi.stubGlobal('getComputedStyle', () => styles)
})

/** An element of the page. */
function part(over: object = {}): Box {
    const element = box()
    Object.assign(element, {
        ownerDocument: document,
        namespaceURI: XHTML,
        ...over,
    })
    return element
}

/** A page that draws a frame every 10 ms. */
function page() {
    const h = host()
    return {
        ...h,
        run(ms: number) {
            for (let i = 0; i < Math.round(ms / 10); i++) h.pass(10)
            live(part())
        },
    }
}

/** Whether the clock draws anything. */
const clocked = () => defaultClock.size > 0

const soft = springOf({ duration: 0.4, bounce: 0.2 })
const x = (element: Box) => drawn(element, 'transform')[0]!

describe('a value that names no engine', () => {
    it('is drawn by the browser where it moves transforms, opacities and filters of elements', async () => {
        const h = page()
        const element = part()
        const value = ani.value({ translateX: 0, opacity: 0, width: 10 })
        value.bind(element)
        const run = value.to({ translateX: 100, opacity: 1 }, line(1))
        is([live(element), clocked()], [1, false])
        // what stands is worn, not animated: with a width among them the page would draw it all
        const [first] = element.runs
        is(Object.keys(first!.frames[0]!).sort(), [
            'easing',
            'offset',
            'opacity',
            'transform',
        ])
        h.run(500)
        near(x(element), 50, 1)
        near(value.value.translateX, x(element), 0.2)
        // it is not written on its way
        is(element.style.transform, 'translateX(0px)')
        h.run(600)
        is([live(element), clocked()], [0, false])
        is(element.style.transform, 'translateX(100px)')
        is(await run.finished, 'ended')
        value.dispose()
    })

    it('is drawn by its clock where only that can', () => {
        const h = page()
        const cases: [string, () => void][] = []
        const drawnByClock = (name: string, start: () => Box) =>
            cases.push([
                name,
                () => {
                    const element = start()
                    is([name, live(element)], [name, 0])
                    is([name, element.runs.length], [name, 0])
                    is([name, clocked()], [name, true])
                    resetDefaultClock()
                },
            ])
        drawnByClock('a width', () => {
            const e = part()
            const value = ani.value({ translateX: 0, width: 0 })
            value.bind(e)
            value.to({ translateX: 100, width: 100 })
            return e
        })
        drawnByClock('a color', () => {
            const e = part()
            const value = ani.value({ backgroundColor: ani.color('#000') })
            value.bind(e)
            value.to({ backgroundColor: '#fff' })
            return e
        })
        drawnByClock('a property of the application', () => {
            const e = part()
            const value = ani.value({ '--p': 0 })
            value.bind(e)
            value.to({ '--p': 1 })
            return e
        })
        drawnByClock('a function that draws', () => {
            const e = part()
            const value = ani.value({ p: 0 })
            value.bind(e, ({ p }) => ({ opacity: p }))
            value.to({ p: 1 })
            return e
        })
        drawnByClock('someone who is told every frame', () => {
            const e = part()
            const value = ani.value({ translateX: 0 })
            value.bind(e)
            value.onUpdate(() => undefined)
            value.to({ translateX: 1 })
            return e
        })
        drawnByClock('an input that drives it', () => {
            const e = part()
            const value = ani.value({ translateX: 0 })
            value.bind(e)
            value.scrub({ translateX: 100 }, () => 0.5)
            return e
        })
        drawnByClock('something that is no element', () => {
            const e = part({ animate: undefined })
            const value = ani.value({ translateX: 0 })
            value.bind(e)
            value.to({ translateX: 1 })
            return e
        })
        drawnByClock('a shape', () => {
            const e = part({ namespaceURI: 'http://www.w3.org/2000/svg' })
            const value = ani.value({ translateX: 0 })
            value.bind(e)
            value.to({ translateX: 1 })
            return e
        })
        drawnByClock('an element of another document', () => {
            const e = part({ ownerDocument: {} })
            const value = ani.value({ translateX: 0 })
            value.bind(e)
            value.to({ translateX: 1 })
            return e
        })
        drawnByClock('one of its elements is none', () => {
            const e = part()
            const value = ani.value({ translateX: 0 })
            value.bind(e)
            value.bind(part({ animate: undefined }))
            value.to({ translateX: 1 })
            return e
        })
        drawnByClock('nobody sees it', () => {
            ani.value({ translateX: 0 }).to({ translateX: 1 })
            return part()
        })
        drawnByClock('a clock that is slowed', () => {
            defaultClock.timeScale = 0.5
            const e = part()
            const value = ani.value({ translateX: 0 })
            value.bind(e)
            value.to({ translateX: 1 })
            return e
        })
        drawnByClock('the application says so', () => {
            const e = part()
            const value = ani.value({ translateX: 0 }, { engine: ani.frames })
            value.bind(e)
            // its type still has `scrub`
            value.scrub({ translateX: 1 }, () => 0).play()
            return e
        })
        for (const [, run] of cases) run()
        h.run(10)
    })

    it('is drawn by a clock of its own', () => {
        const h = page()
        let now = 0
        const clock = createClock({ now: () => now, requestFrame: () => 1 })
        const element = part()
        const value = ani.value({ translateX: 0 }, { clock })
        value.bind(element)
        value.to({ translateX: 100 }, line(1))
        now += 500
        h.run(500)
        is([live(element), clock.size], [0, 1])
        value.dispose()
    })

    it('is left to the clock where the page moves the same style by itself', () => {
        const h = page()
        const element = part()
        const value = ani.value({ translateX: 0 })
        value.bind(element)
        styles = {
            transitionDuration: '0.2s',
            transitionDelay: '0s',
            transitionProperty: 'color, transform',
        }
        value.to({ translateX: 100 }, line(1))
        h.run(500)
        is([element.runs.length, clocked()], [0, true])
        near(x(element), 50, 2)
        h.run(700)
        // and is not asked again
        value.to({ translateX: 0 }, line(1))
        is([live(element), clocked()], [0, true])

        const other = part()
        const free = ani.value({ translateX: 0 })
        free.bind(other)
        styles.transitionProperty = 'color'
        free.to({ translateX: 100 }, line(1))
        is(live(other), 1)
        h.run(100)
        styles.transitionProperty = 'all'
        styles.transitionDuration = '0s, 0s'
        free.to({ translateX: 0 }, line(1))
        is(live(other), 1)
    })

    it('goes back to the clock, from where it is, once somebody asks for its frames', () => {
        const h = page()
        const cases: [string, (value: any, element: Box) => void][] = [
            ['onUpdate', (value) => value.onUpdate(() => undefined)],
            ['timeScale', () => (defaultClock.timeScale = 2)],
            ['maxDeltaTime', () => defaultClock.configure({ maxDeltaTime: 1 })],
            ['set', (value) => value.set({ opacity: 0.5 })],
            ['bind', (value) => value.bind(part({ animate: undefined }))],
            ['scrub', (value) => value.scrub({ opacity: 0 }, () => 0.5)],
            [
                'render',
                (value, element) =>
                    value.bind(element, (now: { translateX: number }) => ({
                        left: now.translateX,
                    })),
            ],
        ]
        for (const [name, ask] of cases) {
            resetDefaultClock()
            defaultClock.configure({ maxDeltaTime: Infinity })
            const element = part()
            const value = ani.value({ translateX: 0, opacity: 1 })
            value.bind(element)
            const run = value.to({ translateX: 100 }, line(1))
            h.run(300)
            is([name, live(element), clocked()], [name, 1, false])
            const before = x(element)
            ask(value, element)
            is([name, live(element), clocked()], [name, 0, true])
            // written at once
            near(x(element), before, 1.5)
            h.run(100)
            const by = name === 'timeScale' ? 20 : 10
            near(x(element), before + by, 2)
            is(run.status, 'PLAYING')
            h.run(700)
            is([name, run.status, x(element)], [name, 'ENDED', 100])
            value.dispose()
        }
    })

    it('stands where it is when its clock does', () => {
        const h = page()
        const element = part()
        const value = ani.value({ translateX: 0 })
        value.bind(element)
        const run = value.to({ translateX: 100 }, line(1))
        h.run(300)
        defaultClock.pause()
        const held = x(element)
        near(held, 30, 1.5)
        h.run(300)
        is([x(element), run.status], [held, 'PLAYING'])
        defaultClock.resume()
        h.run(300)
        near(x(element), held + 30, 2)
        // let go of, like all it runs
        const other = part()
        const second = ani.value({ translateX: 0 })
        second.bind(other)
        second.to({ translateX: 100 }, line(1))
        h.run(300)
        defaultClock.dispose()
        const left = x(other)
        h.run(300)
        is([live(other), x(other)], [0, left])
    })

    it('is held, sought and played by the browser', async () => {
        const h = page()
        const element = part()
        const value = ani.value({ translateX: 0 })
        value.bind(element)
        const run = value.to({ translateX: 100 }, line(1))
        h.run(300)
        run.pause()
        is([live(element), clocked()], [0, false])
        const held = x(element)
        near(held, 30, 1.5)
        h.run(100)
        is(x(element), held)
        run.play()
        is([live(element), clocked()], [1, false])
        h.run(100)
        near(x(element), held + 10, 1.5)
        run.seek(0.8)
        h.run(100)
        near(x(element), 90, 1.5)
        value.stop()
        is([live(element), clocked()], [0, false])
        near(x(element), 90, 1.5)
        is(await run.finished, 'interrupted')
    })

    it('goes on by the clock while it follows a pointer, and with the browser after', () => {
        const h = page()
        const element = part()
        const value = ani.value({ translateX: 0 })
        value.bind(element)
        // more than one in a frame is one
        value.to({ translateX: 10 }, soft)
        value.to({ translateX: 20 }, soft)
        is(live(element), 1)
        let made = element.runs.length
        for (let i = 0; i < 20; i++) {
            h.run(10)
            value.to({ translateX: 30 + i * 10 }, soft)
            is([live(element), clocked()], [0, true])
        }
        is(element.runs.length, made)
        h.run(100)
        const speed = value.velocity.translateX
        const from = x(element)
        value.to({ translateX: 0 }, soft)
        // the hand rests: the browser has it from there, as fast as it was
        near(value.velocity.translateX, speed, 20)
        is([live(element), clocked()], [1, false])
        made = element.runs.length
        near(x(element), from, 6)
        h.run(1500)
        is([x(element), element.runs.length], [0, made])
    })

    it('stays with the browser however soon it is played after it was held', () => {
        const h = page()
        const element = part()
        const value = ani.value({ translateX: 0, opacity: 0 })
        value.bind(element)
        const loop = value.to(
            ani.loop(
                ani.sequence([
                    ani.to({ translateX: 60 }, line(0.2)),
                    ani.to({ translateX: 0 }, line(0.2)),
                ])
            )
        )
        h.run(100)
        // another motion goes on while this one is held
        value.to({ opacity: 1 }, line(1))
        for (let i = 0; i < 4; i++) {
            h.run(70)
            loop.pause()
            is([live(element), clocked()], [1, false])
            h.run(20)
            loop.play()
            // one for each of the two
            is([live(element), clocked()], [2, false])
        }
        // nothing else moves: it is the browser's again too
        h.run(1000)
        loop.pause()
        is([live(element), clocked()], [0, false])
        h.run(10)
        loop.play()
        expect(live(element)).toBeGreaterThan(0)
        is(clocked(), false)
        // a time it is put at again and again is one that follows a hand
        for (let i = 0; i < 5; i++) {
            h.run(10)
            loop.seek(0.3 - i * 0.02)
        }
        is([live(element), clocked()], [0, true])
        value.dispose()
    })

    it('has a loop go on with no frame of the clock', () => {
        const h = page()
        const element = part()
        const value = ani.value({ rotate: 0 })
        value.bind(element)
        value.to(
            ani.loop(
                ani.sequence([
                    ani.set({ rotate: 0 }),
                    ani.to({ rotate: 360 }, line(1)),
                ])
            )
        )
        is([live(element), clocked()], [1, false])
        h.run(3250)
        near(x(element), 90, 5)
        value.dispose()
        is([live(element), clocked()], [0, false])
    })

    it('gives the browser no more than it starts in time, and the rest in the frames after', () => {
        const h = page()
        const start = (count: number) =>
            Array.from({ length: count }, () => {
                const element = part()
                const value = ani.value({ translateX: 0 })
                value.bind(element)
                value.to({ translateX: 100 }, line(1))
                return element
            })
        const some = start(CROWD)
        expect(some.every((element) => live(element) === 1)).toBe(true)
        is(clocked(), false)
        h.run(10)
        const many = start(CROWD + 50)
        // the first that fit are the browser's, the others start with the clock
        is(defaultClock.size, 50)
        const asked = () => many.filter((element) => element.runs.length > 0)
        h.frame()
        expect(asked().length).toBeLessThanOrEqual(2 * CROWD)
        // and are given to it in the frames after, as many a frame, from where they are
        h.run(20)
        is(many.filter((element) => live(element) === 1).length, CROWD + 50)
        is(clocked(), false)
        h.run(100)
        near(x(many[0]!), 12, 1.5)
        near(x(many[CROWD + 49]!), x(many[0]!), 1.5)
        // a frame with room takes one at once
        h.run(20)
        const next = start(1)
        is(live(next[0]!), 1)

        const list = ani.list({ opacity: 0 })
        const rows = Array.from({ length: CROWD + 1 }, () => part())
        list.bind(rows)
        list.to({ opacity: 1 }, line(1))
        is(live(rows[0]!), 0)
        list.dispose()
    })

    it('draws a list with the browser, item by item', () => {
        const h = page()
        const list = ani.list({ translateX: 0 })
        const rows = [part(), part(), part()]
        list.bind(rows)
        list.to(ani.stagger({ translateX: 100 }, 0.1), line(1))
        is([rows.map(live), clocked()], [[1, 1, 1], false])
        h.run(500)
        near(x(rows[0]!), 50, 1.5)
        near(x(rows[2]!), 30, 1.5)
        const stop = list.onUpdate(() => undefined)
        is([rows.map(live), clocked()], [[0, 0, 0], true])
        near(x(rows[2]!), 30, 1.5)
        h.run(100)
        near(x(rows[2]!), 40, 1.5)
        stop()
        list.at(1).to({ translateX: 0 }, line(1))
        is([rows.map(live), clocked()], [[1, 1, 1], false])
        h.run(200)
        near(x(rows[2]!), 60, 3)
        list.resize(1)
        is(rows.map(live), [1, 0, 0])
        list.dispose()
        is([rows.map(live), clocked()], [[0, 0, 0], false])
    })

    it('finds elements that come and go on its way', () => {
        const h = page()
        const value = ani.value({ translateX: 0 })
        value.to({ translateX: 100 }, line(1))
        is(clocked(), true)
        h.run(200)
        const first = part()
        const undo = value.bind(first)
        is([live(first), clocked()], [1, false])
        near(x(first), 20, 1.5)
        const second = part()
        value.bind(second)
        is([live(first), live(second)], [1, 1])
        h.run(200)
        near(x(second), 40, 1.5)
        undo()
        is([live(first), live(second), clocked()], [0, 1, false])
        near(x(first), 40, 1.5)
        value.dispose()
    })

    it('jumps where motion is reduced, and asks the browser for nothing', () => {
        const h = page()
        vi.stubGlobal('matchMedia', () => ({ matches: true }))
        const clock = createClock({ reducedMotion: true })
        const element = part()
        const value = ani.value({ translateX: 0 }, { clock })
        value.bind(element)
        value.to({ translateX: 100 })
        is([live(element), x(element), clock.size], [0, 100, 0])
        h.run(10)
        is(element.runs.length, 0)
    })

    it('follows a function that goes on being told after it was drawn by the browser', () => {
        const h = page()
        const element = part()
        const value = ani.value({ translateX: 0 })
        value.bind(element)
        const seen: number[] = []
        value.to({ translateX: 100 }, line(1))
        h.run(100)
        value.onUpdate(({ value: now }) => seen.push(now.translateX))
        h.run(50)
        expect(seen.length).toBeGreaterThanOrEqual(4)
        expect([...seen].sort((a, b) => a - b)).toEqual(seen)
    })

    it('forgets what it was about to draw once it is gone', async () => {
        const h = page()
        const element = part()
        const value = ani.value({ translateX: 0 })
        value.bind(element)
        const run = value.to({ translateX: 100 }, line(1))
        value.dispose()
        h.run(50)
        is([element.runs.length, clocked(), h.waiting], [0, false, 0])
        is(await run.finished, 'disposed')
        await later()
    })
})

describe('by the clock or by the browser', () => {
    // a seeded generator: a failure is played again by its number
    const random = (seed: number) => () => {
        seed = (seed * 1664525 + 1013904223) >>> 0
        return seed / 2 ** 32
    }

    it.each(
        Array.from({ length: 40 }, (_, i) => i)
    )('a value is where it is by frames, whatever is asked of it: %i', (seed) => {
        const h = page()
        const next = random(seed * 7919 + 1)
        const pick = <T>(of: readonly T[]): T =>
            of[Math.floor(next() * of.length)]!
        const initial = { translateX: 0, scale: 1, opacity: 1 }
        const elements = [part(), part()]
        const both = [
            ani.value(initial),
            ani.value(initial, { engine: ani.frames }),
        ] as const
        both.forEach((value, i) => value.bind(elements[i]!))
        let runs: readonly any[] = []
        const undo: (() => void)[] = []
        let given = 0
        const same = (when: string) => {
            const [a, b] = both.map(({ value }) => value) as [any, any]
            for (const key in initial)
                near(a[key], b[key], 1e-6 * Math.max(1, Math.abs(b[key])))
            expect(both[0].status, `${seed} ${when}`).toBe(both[1].status)
            // and so is its picture
            const [p, q] = elements.map((element) => [
                ...drawn(element, 'transform'),
                ...drawn(element, 'opacity'),
            ]) as [number[], number[]]
            p.forEach((n, i) => near(n, q[i]!, i === 0 ? 0.25 : 0.005))
        }
        for (let step = 0; step < 40; step++) {
            const way = pick([line(0.3), soft, springOf({ duration: 0.2 })])
            const goal: Partial<typeof initial> = pick([
                { translateX: Math.round(next() * 200) },
                { scale: 1 + next() },
                { opacity: next(), translateX: Math.round(next() * 99) },
            ])
            const what = next()
            if (what < 0.45) runs = both.map((value) => value.to(goal, way))
            else if (what < 0.55)
                runs = both.map((value) =>
                    value.to(
                        ani.sequence([
                            goal as { translateX: number },
                            ani.delay(0.05),
                            initial,
                        ])
                    )
                )
            else if (what < 0.62) for (const one of both) one.set(goal)
            else if (what < 0.7) for (const run of runs) run.pause()
            else if (what < 0.78) for (const run of runs) run.play()
            else if (what < 0.83) for (const run of runs) run.seek(0.1)
            else if (what < 0.86) for (const value of both) value.stop()
            else if (what < 0.92)
                undo.push(...both.map((v) => v.onUpdate(() => undefined)))
            else for (const one of undo.splice(0)) one()
            same(`asked at ${step}`)
            h.run(pick([10, 30, 60, 200, 500]))
            same(`after ${step}`)
            given = elements[0]!.runs.length
        }
        expect(given).toBeGreaterThan(0)
        is(elements[1]!.runs.length, 0)
        for (const value of both) value.dispose()
        is(elements[0]!.style, elements[1]!.style)
    })

    it.each(
        Array.from({ length: 20 }, (_, i) => i)
    )('so is every item of a list: %i', (seed) => {
        const h = page()
        const next = random(seed * 104729 + 7)
        const pick = <T>(of: readonly T[]): T =>
            of[Math.floor(next() * of.length)]!
        const initial = { translateX: 0, opacity: 1 }
        const rows = [0, 1].map(() => Array.from({ length: 5 }, () => part()))
        const both = [
            ani.list(initial),
            ani.list(initial, { engine: ani.frames }),
        ] as const
        both.forEach((list, i) => list.bind(rows[i]!))
        let runs: readonly any[] = []
        const same = () => {
            const [a, b] = both.map((list) => list.value) as [any[], any[]]
            expect(a.length).toBe(b.length)
            a.forEach((item, i) => {
                near(item.translateX, b[i].translateX, 1e-4)
                near(item.opacity, b[i].opacity, 1e-6)
                const shown = rows.map((of) => x(of[i]!)) as [number, number]
                near(shown[0], shown[1], 0.25)
            })
            is(both[0].status, both[1].status)
        }
        for (let step = 0; step < 40; step++) {
            const way = pick([line(0.3), soft])
            const at = Math.floor(next() * both[0].count)
            const to = Math.round(next() * 200)
            const what = next()
            if (what < 0.3)
                runs = both.map((list) => list.to({ translateX: to }, way))
            else if (what < 0.5)
                runs = both.map((list) =>
                    list.to(
                        ani.stagger({ translateX: to, opacity: 0.5 }, 0.05),
                        way
                    )
                )
            else if (what < 0.65)
                runs = both.map((list) =>
                    list.at(at).to({ translateX: to }, way)
                )
            else if (what < 0.72)
                for (const list of both) list.at(at).set({ opacity: 1 })
            else if (what < 0.8) for (const run of runs) run.pause()
            else if (what < 0.88) for (const run of runs) run.play()
            else if (what < 0.94)
                for (const list of both) list.resize(3 + (to % 3))
            else for (const list of both) list.redraw()
            same()
            h.run(pick([10, 60, 200, 400]))
            same()
        }
        expect(rows[0]!.some((row) => row.runs.length > 0)).toBe(true)
        is(rows[1]!.filter((row) => row.runs.length > 0).length, 0)
        for (const list of both) list.dispose()
        is(
            rows[0]!.map(({ style }) => style),
            rows[1]!.map(({ style }) => style)
        )
    })
})
