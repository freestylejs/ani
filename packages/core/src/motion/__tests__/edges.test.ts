/** What an application may do to a motion that nobody would write on purpose, and what the browser does to one. */
import { describe, expect, it, vi } from 'vitest'
import { ani } from '..'
import {
    bench,
    box,
    code,
    curve,
    drawn,
    host,
    is,
    later,
    line,
    live,
    near,
    settled,
    turn,
    uncaught,
} from './kit'

describe('functions of the application', () => {
    it('an ease that gives no number is told, and the step goes straight', async () => {
        const errors = uncaught()
        const b = bench()
        const element = box()
        const value = ani.value(
            { color: ani.color('#000'), x: 0 },
            { clock: b.clock }
        )
        const told = vi.fn()
        value.bind(element)
        value.onUpdate(told)
        const ease = (p: number) => Math.sqrt(p - 0.5)
        const run = value.to({ color: '#fff', x: 1 }, curve({ ease }))
        b.run(0.1)
        near(value.value.x, 0.2, 1e-9)
        value.to({ x: 5 }, line(0.1))
        b.run(1)
        is([value.status, run.status, value.value.x], ['IDLE', 'IDLE', 5])
        expect(told.mock.calls.at(-1)![0].status).toBe('IDLE')
        await later()
        expect(errors.length).toBeGreaterThan(0)
    })

    it('a style that cannot be written stops nobody else', async () => {
        const errors = uncaught()
        const b = bench()
        const element = box()
        const value = ani.value({ x: 0 }, { clock: b.clock })
        const style = Object.defineProperty({}, 'x', {
            set: () => {
                throw Error('no')
            },
        })
        value.bind({ style })
        value.bind(element)
        value.to({ x: 1 }, line(0.1))
        b.run(0.2)
        is([element.style.x, value.status, b.idle], ['1', 'IDLE', true])
        await later()
        expect(errors.length).toBeGreaterThan(0)
    })

    it('a render function that moves its own value is drawn last', () => {
        const b = bench()
        const element = box()
        const value = ani.value({ x: 0, y: 0 }, { clock: b.clock })
        value.bind(element, ({ x, y }) => {
            if (x > 100) value.set({ x: 100, y: 1 })
            return { left: `${x}/${y}` }
        })
        value.set({ x: 200 })
        is([element.style.left, value.value], ['100/1', { x: 100, y: 1 }])
    })

    it('a render function that moves another item is asked once more for it alone', () => {
        const b = bench()
        const boxes = [box(), box(), box()]
        const list = ani.list({ x: 0 }, { clock: b.clock })
        const render = vi.fn(({ x }: { x: number }, i: number) => {
            if (i === 0 && x > 50 && list.value[1]!.x !== -1)
                list.at(1).set({ x: -1 })
            return { left: x }
        })
        list.bind(boxes, render)
        list.to({ x: 100 }, line(0.1))
        b.run(0.2)
        is(
            boxes.map(({ style }) => style.left),
            ['100', '-1', '100']
        )
        expect(render.mock.calls.length).toBeLessThan(60)
    })

    it('a value thrown away while an input is read asks it no more', () => {
        const b = bench()
        const value = ani.value({ x: 0 }, { clock: b.clock })
        const progress = vi.fn(() => {
            value.dispose()
            return 0.5
        })
        value.scrub({ x: 1 }, progress)
        b.run(0.1)
        is([progress.mock.calls.length, b.idle], [1, true])
    })

    it('an input that holds its own timeline does not hide another', () => {
        const b = bench()
        const value = ani.value({ x: 0, y: 0 }, { clock: b.clock })
        let p = 0
        const x = value.scrub({ x: 1 }, () => {
            if (p > 0.2) x.pause()
            return p
        })
        value.scrub({ y: 1 }, () => p)
        for (p = 0; p < 1; p += 0.25) {
            b.run(0.01)
            near(value.value.y, p)
        }
    })

    it('one registration of a listener is undone alone', () => {
        const b = bench()
        const value = ani.value({ x: 0 }, { clock: b.clock })
        const told = vi.fn()
        value.onUpdate(told)
        const undo = value.onUpdate(told)
        undo()
        undo()
        value.set({ x: 1 })
        expect(told).toHaveBeenCalledTimes(1)
    })
})

describe('definitions', () => {
    it('an endless motion repeated some times is that motion', () => {
        for (const times of [1, 3]) {
            const b = bench()
            const value = ani.value({ x: 0 }, { clock: b.clock })
            const run = value.to(ani.loop(turn(), times))
            b.run(1.25)
            near(value.value.x, 90)
            expect(run.duration).toBe(Number.POSITIVE_INFINITY)
        }
    })

    it('an endless loop of no time takes none, and the rest is as long as it says', () => {
        const b = bench()
        const value = ani.value({ x: 0, y: 0 }, { clock: b.clock })
        const run = value.to(
            ani.parallel([
                ani.loop(ani.to({ x: 1 }, line(0))),
                ani.to({ y: 1 }, line(0.1)),
                ani.delay(5),
            ])
        )
        near(run.duration, 5)
        b.run(1)
        is([run.status, value.value], ['PLAYING', { x: 1, y: 1 }])
    })

    it('what it was written with may change', () => {
        const b = bench()
        const value = ani.value({ p: [0, 0], x: 0 }, { clock: b.clock })
        const p = [1, 1]
        const goal = { x: 1 }
        const motion = ani.to({ p }, line(0.1))
        const run = value.timeline(goal, line(0.1))
        p[0] = 100
        goal.x = 100
        value.to(ani.delay(0.1, motion))
        run.play()
        b.run(0.3)
        is(value.value, { p: [1, 1], x: 1 })
    })

    it('a key that is undefined names nothing', () => {
        const b = bench()
        const value = ani.value({ x: 0, y: 0 }, { clock: b.clock })
        const none = { x: undefined } as object
        const some: { x?: number; y?: number } = { ...none, y: 1 }
        value.to(some, { velocity: none })
        value.to(ani.sequence([some, ani.set(some)]))
        b.run(2)
        is(value.value, { x: 0, y: 1 })
        value.set({ ...none, y: 2 })
        is(value.value, { x: 0, y: 2 })
    })

    it('a stagger over a list does not go to one thing', () => {
        const b = bench()
        const value = ani.value({ x: 0 }, { clock: b.clock })
        const list = ani.list({ x: 0 }, { clock: b.clock, count: 2 })
        const each: any = ani.stagger(ani.to(1), 0.1)
        const all: any = ani.stagger({ x: 1 }, 0.1)
        code(() => value.to({ x: each }), 'ANI_INVALID_CONFIG')
        code(() => ani.to({ x: each }), 'ANI_INVALID_CONFIG')
        code(() => list.at(1).to(all), 'ANI_INVALID_CONFIG')
    })

    it('tolerance is told apart from keys called position and speed', () => {
        const b = bench()
        const { clock } = b
        const one = ani.value(
            { position: 0, other: 0 },
            { clock, tolerance: { position: { position: 0.5 } } }
        )
        const other = ani.value({ other: 0 }, { clock })
        near(
            one.timeline({ other: 1 }).duration,
            other.timeline({ other: 1 }).duration
        )
        const tolerance = { position: 1, speed: 50 }
        near(
            ani.value({ speed: 0 }, { clock, tolerance }).timeline({ speed: 9 })
                .duration,
            ani.value({ x: 0 }, { clock, tolerance }).timeline({ x: 9 })
                .duration
        )
    })

    it('keyframes() starts wherever every key is put first', () => {
        const step = ani.to({ x: 1 }, line(0.1))
        const put = ani.set({ x: 0 })
        for (const motion of [
            ani.to(ani.sequence([put, { x: 1 }]), line(0.1)),
            ani.loop(ani.sequence([put, step]), 1),
            ani.sequence([ani.parallel([put, ani.set({ y: 3 })]), step]),
            ani.sequence([put, ani.set({ y: 3 }), step]),
        ]) {
            const { keyframes } = ani.keyframes(motion as typeof step)
            is([keyframes[0]!.x, keyframes.at(-1)!.x], [0, 1])
        }
        code(
            () => ani.keyframes(ani.sequence([put, { y: 1 }])),
            'ANI_INVALID_CONFIG'
        )
        code(() => ani.keyframes(ani.set({ p: [0, 0] })), 'ANI_INVALID_OPTIONS')
    })
})

describe('state', () => {
    it('one that waits stands still, and leaves with the speed it was given', () => {
        const b = bench()
        const value = ani.value({ x: 0 }, { clock: b.clock })
        value.to(ani.delay(0.1, { x: 0 }), { velocity: { x: 500 } })
        b.run(0.05)
        is([value.velocity.x, value.value.x], [0, 0])
        b.run(0.06)
        expect(value.velocity.x).toBeGreaterThan(300)
    })

    it('a timeline that only waits is over with its value', () => {
        const b = bench()
        const value = ani.value({ x: 0 }, { clock: b.clock })
        const [a, c] = [value.to(ani.delay(5)), value.to(ani.delay(5)).pause()]
        value.dispose()
        is([a.status, c.status], ['IDLE', 'IDLE'])
    })

    it('a timeline of an item that is gone takes no time', () => {
        const b = bench()
        const list = ani.list({ x: 0 }, { clock: b.clock, count: 3 })
        const run = list.at(2).to({ x: 1 })
        list.resize(1)
        is([run.status, run.duration], ['IDLE', 0])
    })
})

describe('the browser', () => {
    it('lands what a cut timeline still moved', () => {
        const page = host()
        const element = box()
        const value = ani.value(
            { translateX: 0, opacity: 0 },
            { engine: page.engine }
        )
        const told: string[] = []
        value.bind(element)
        value.onUpdate(({ status }) => told.push(status))
        value.to({ translateX: 100, opacity: 1 }, line(0.4))
        page.pass(100)
        value.to({ translateX: 50 }, line(0.1))
        page.pass(500)
        is(
            [element.style.transform, element.style.opacity, live(element)],
            ['translateX(50px)', '1', 0]
        )
        expect(told.at(-1)).toBe('IDLE')
    })

    it('an item that ends as it is drawn again stays where it ended', () => {
        const page = host()
        const boxes = [box(), box()]
        const list = ani.list(
            { translateX: 0, opacity: 0 },
            { engine: page.engine }
        )
        list.bind(boxes)
        list.to(ani.stagger(ani.to({ translateX: 100 }, line(0.3)), 1))
        page.pass(250)
        list.at(0).set({ opacity: 1 })
        page.block(80)
        near(drawn(boxes[0]!, 'transform')[0]!, 100)
        is(
            [boxes[0]!.style.transform, live(boxes[0]!)],
            ['translateX(100px)', 0]
        )
    })

    it('goes on when what drew its first frame is taken away at once', async () => {
        const page = host()
        const element = box()
        const value = ani.value({ opacity: 0 }, { engine: page.engine })
        const undo = value.bind(element)
        const run = value.to({ opacity: 1 }, line(0.2))
        // its frame came, and the browser has not started it
        page.frame()
        undo()
        page.pass(300)
        is([run.status, await settled(run.finished)], ['ENDED', 'ended'])
    })

    it('a key that goes on loses no time to another that starts', () => {
        const page = host()
        const element = box()
        const value = ani.value(
            { translateX: 0, opacity: 0 },
            { engine: page.engine }
        )
        value.bind(element)
        value.to({ translateX: 1000 }, line(1))
        page.pass(200)
        near(value.value.translateX, 200)
        value.to({ opacity: 1 }, line(0.2))
        page.block(300)
        near(value.value.translateX, 500)
        near(drawn(element, 'transform')[0]!, 500, 0.01)
    })

    it('draws numbers it does not take as the ones it does', () => {
        const page = host()
        const element = box()
        const value = ani.value(
            { opacity: 0, width: 100 },
            { engine: page.engine }
        )
        value.bind(element)
        value.to({ opacity: 1, width: 0 }, ani.spring({ bounce: 0.4 }))
        for (let i = 0; i < 100; i++) {
            page.pass(8)
            const { opacity, width } = value.value
            const taken = Math.min(1, Math.max(0, opacity))
            near(drawn(element, 'opacity')[0]!, taken, 0.0015)
            near(drawn(element, 'width')[0]!, Math.max(0, width), 0.15)
        }
        for (const { frames } of element.runs)
            for (const frame of frames) {
                expect(
                    Number.parseFloat(frame.width as string)
                ).toBeGreaterThanOrEqual(0)
                expect(frame.opacity).toBeLessThanOrEqual(1)
            }
    })

    it('draws a curve that comes back to where it began', () => {
        const page = host()
        const element = box()
        const value = ani.value({ opacity: 0 }, { engine: page.engine })
        value.bind(element)
        const ease = (p: number) => Math.floor(p * 10) % 2
        value.to({ opacity: 1 }, curve({ duration: 1, ease }))
        for (let i = 0; i < 9; i++) {
            page.pass(i === 0 ? 50 : 100)
            near(drawn(element, 'opacity')[0]!, i % 2)
        }
    })

    it('samples a custom property, which no browser draws between two keyframes', () => {
        const page = host()
        const element = box()
        const value = ani.value({ '--p': 0 }, { engine: page.engine })
        value.bind(element)
        value.to({ '--p': 100 }, line(1))
        page.pass(10)
        expect(element.runs[0]!.frames.length).toBeGreaterThan(100)
    })

    it('knows styles by the names Web Animations does', () => {
        const page = host()
        const element = box()
        const value = ani.value({ x: 0 }, { engine: page.engine })
        value.bind(element, ({ x }) => ({ 'margin-left': `${x}px`, '--x': x }))
        value.to({ x: 100 }, line(0.1))
        page.pass(10)
        const frame = element.runs[0]!.frames.at(-1) as Record<string, unknown>
        is([frame.marginLeft, frame['--x']], ['100px', 100])
    })

    it('repeats a loop by itself however long it waits', () => {
        const page = host()
        const element = box()
        const value = ani.value({ translateX: 0 }, { engine: page.engine })
        value.bind(element)
        value.to(
            ani.delay(
                12,
                ani.loop(
                    ani.sequence([
                        ani.set({ translateX: 0 }),
                        ani.to({ translateX: 9 }, line(1)),
                    ])
                )
            )
        )
        page.pass(10)
        expect(element.runs.at(-1)!.iterations).toBe(Number.POSITIVE_INFINITY)
    })

    it('tells the end of a movement in pieces though no frame comes', async () => {
        const page = host()
        const element = box()
        const value = ani.value(
            { color: ani.color('#000') },
            { engine: page.engine }
        )
        value.bind(element)
        const run = value.to({ color: '#fff' }, line(12))
        page.pass(5000)
        page.hide()
        page.pass(10_000)
        is([run.status, await settled(run.finished)], ['ENDED', 'ended'])
    })
})
