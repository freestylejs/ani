// @vitest-environment jsdom

import { ani } from '@freestylejs/ani-core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../core/src/testing/index'
import type { Box } from '../geometry'
import { createLayoutGroup } from '../index'
import { createRectModel } from './rect_model'

/**
 * §5.10: what is drawn goes on from where it is when an element that is held,
 * or on its way home, is given another size: itself, its child and the child of
 * that, whatever was in flight as it was taken.
 */

const SPEEDS = {
    spring: ani.spring({ duration: 0.4, bounce: 0.1 }),
    curve: ani.curve({ duration: 0.4, ease: 'linear' }),
}
const FLIGHTS = ['grow', 'shrink', 'move', 'child', 'rest'] as const
const ENDS = ['held', 'thrown', 'released', 'cancelled'] as const
/** The width the parent is given next, and how far it goes. */
const CHANGES = [
    [40, 0],
    [240, 0],
    [100, 30],
    [60, -20],
] as const

afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

interface Case {
    readonly flight: (typeof FLIGHTS)[number]
    readonly framesBefore: number
    readonly end: (typeof ENDS)[number]
    readonly framesHeld: number
    readonly change: (typeof CHANGES)[number]
    readonly pulled: boolean
}

/** The most that one of the three jumps in the change, and ends off its layout. */
function play(
    transition: (typeof SPEEDS)[keyof typeof SPEEDS],
    { flight, framesBefore, end, framesHeld, change, pulled }: Case
): readonly [jump: number, rest: number] {
    const model = createRectModel()
    const { clock, frame } = createManualClock()
    const parent = document.createElement('div')
    const child = document.createElement('div')
    const inner = document.createElement('div')
    const all = [parent, child, inner]
    document.body.append(parent)
    parent.append(child)
    child.append(inner)
    for (const e of all) e.style.transformOrigin = '50% 50%'
    const lay = (width: number, x: number, inset: number) => {
        model.place(parent, { x: 100 + x, y: 100, w: width, h: 80 })
        model.place(child, { x: 100 + x + inset, y: 100, w: 60, h: 40 })
        model.place(inner, { x: 105 + x + inset, y: 105, w: 20, h: 10 })
    }
    lay(100, 0, 8)
    const group = createLayoutGroup({
        clock,
        transition,
        reducedMotion: 'ignore',
    })
    for (const e of all) group.add(e, { radius: false })
    const frames = (count: number) => {
        for (let i = 0; i < count; i++) frame(1000 / 60)
    }
    const update = (to: () => void) => {
        group.capture()
        to()
        void group.flush()
    }
    const drawn = (): Box[] => all.map((e) => model.rect(e))

    const x = flight === 'move' ? 70 : 0
    const inset = flight === 'child' ? 48 : 8
    const width = flight === 'grow' ? 160 : flight === 'shrink' ? 50 : 100
    if (flight !== 'rest') update(() => lay(width, x, inset))
    frames(framesBefore)
    const hold = group.take(parent)
    if (pulled) hold.move({ x: 11, y: 3 })
    frames(framesHeld)
    if (end === 'thrown') hold.release({ x: 200, y: 0 })
    if (end === 'released') hold.release({ x: 0, y: 0 })
    if (end === 'cancelled') hold.cancel()
    if (end !== 'held') frames(1)

    // a pull no frame has drawn is drawn by the change
    const pending = pulled && framesHeld === 0 && end === 'held'
    const before = drawn()
    update(() => lay(change[0], x + change[1], inset))
    const jump = Math.max(
        ...drawn().flatMap((box, i) => {
            const was = before[i]!
            return [
                Math.abs(box.x - was.x - (pending ? 11 : 0)),
                Math.abs(box.y - was.y - (pending ? 3 : 0)),
                Math.abs(box.w - was.w),
            ]
        })
    )
    let rest = 0
    if (end !== 'held') {
        frames(400)
        rest = Math.max(
            ...all.flatMap((e) => {
                const box = model.rect(e)
                const home = model.layout(e)
                return [Math.abs(box.x - home.x), Math.abs(box.w - home.w)]
            })
        )
    }
    group.dispose()
    parent.remove()
    vi.restoreAllMocks()
    return [jump, rest]
}

describe('an element taken in flight and given another size', () => {
    for (const speed of ['spring', 'curve'] as const)
        it.each(
            FLIGHTS
        )(`${speed}: nothing jumps and all come home, taken at %s`, (flight) => {
            const wrong: string[] = []
            for (const framesBefore of [0, 2])
                for (const end of ENDS)
                    for (const framesHeld of [0, 1])
                        for (const change of CHANGES)
                            for (const pulled of [false, true]) {
                                const one = {
                                    flight,
                                    framesBefore,
                                    end,
                                    framesHeld,
                                    change,
                                    pulled,
                                }
                                const [jump, rest] = play(SPEEDS[speed], one)
                                if (jump > 0.05 || rest > 0.05)
                                    wrong.push(
                                        `${JSON.stringify(one)}: jumps ${jump.toFixed(2)} px, ends ${rest.toFixed(2)} px off`
                                    )
                            }
            expect(wrong).toEqual([])
        })
})

describe('an element given another size that no capture saw, and taken', () => {
    it.each(FLIGHTS)('goes on from the size drawn: %s', (flight) => {
        const wrong: string[] = []
        for (const again of [false, true])
            for (const width of [40, 90, 240]) {
                const model = createRectModel()
                const { clock, frame } = createManualClock()
                const e = document.createElement('div')
                document.body.append(e)
                e.style.transformOrigin = '50% 50%'
                model.place(e, { x: 100, y: 100, w: 100, h: 80 })
                const group = createLayoutGroup({
                    clock,
                    transition: SPEEDS.curve,
                    reducedMotion: 'ignore',
                })
                group.add(e, { radius: false })
                const x = flight === 'move' ? 170 : 100
                const w =
                    flight === 'grow' ? 160 : flight === 'shrink' ? 50 : 100
                group.capture()
                model.place(e, { x, y: 100, w, h: 80 })
                void group.flush()
                frame(1000 / 60)
                if (again) {
                    const first = group.take(e)
                    first.move({ x: 20, y: 0 })
                    frame(1000 / 60)
                    first.release({ x: 0, y: 0 })
                    frame(1000 / 60)
                }
                model.place(e, { x, y: 100, w: width, h: 80 })
                const sizes = [model.rect(e).w]
                group.take(e)
                for (let i = 0; i < 30; i++) {
                    sizes.push(model.rect(e).w)
                    frame(1000 / 60)
                }
                sizes.push(model.rect(e).w)
                const name = `${again ? 'again, ' : ''}to ${width}`
                // an even share of the way for each of some 20 frames, and
                // the speed it came with
                const most = Math.abs(sizes[0]! - width) / 15 + 2
                sizes.forEach((size, i) => {
                    const was = sizes[i - 1] ?? size
                    if (Math.abs(size - was) > most)
                        wrong.push(
                            `${name}: ${was.toFixed(2)} to ${size.toFixed(2)} in frame ${i}`
                        )
                })
                if (Math.abs(sizes.at(-1)! - width) > 0.05)
                    wrong.push(`${name}: stays ${sizes.at(-1)!.toFixed(2)}`)
                group.dispose()
                e.remove()
                vi.restoreAllMocks()
            }
        expect(wrong).toEqual([])
    })
})

describe('an element that changes its size while it is held', () => {
    /** The widths it is drawn with, a frame each, held from `taken` on or not. */
    function widths(
        transition: (typeof SPEEDS)[keyof typeof SPEEDS],
        taken: number | null,
        changed: number | null
    ): number[] {
        const model = createRectModel()
        const { clock, frame } = createManualClock()
        const e = document.createElement('div')
        document.body.append(e)
        e.style.transformOrigin = '50% 50%'
        const group = createLayoutGroup({
            clock,
            transition,
            reducedMotion: 'ignore',
        })
        group.add(e, { radius: false })
        const resize = (w: number, h: number) => {
            group.capture()
            model.place(e, { x: 100, y: 100, w, h })
            void group.flush()
        }
        model.place(e, { x: 100, y: 100, w: 100, h: 80 })
        resize(200, 120)
        const out: number[] = []
        for (let i = 0; i < 70; i++) {
            if (i === taken) group.take(e).move({ x: 9, y: 4 })
            if (i === changed) resize(140, 60)
            const { w, h } = model.rect(e)
            out.push(w, h)
            frame(1000 / 60)
        }
        group.dispose()
        e.remove()
        vi.restoreAllMocks()
        return out
    }

    for (const speed of ['spring', 'curve'] as const)
        it.each([
            [0, null],
            [5, null],
            [22, null],
            [5, 5],
            [5, 9],
            [5, 40],
        ])(`${speed}: goes as it would if let be, taken in frame %s and changed in frame %s`, (taken, changed) => {
            const free = widths(SPEEDS[speed], null, changed)
            const held = widths(SPEEDS[speed], taken, changed)
            const off = held.map((size, i) => Math.abs(size - free[i]!))
            // a held size within half a pixel of home is home (§5.10), which
            // is the spring's little way past it
            const most = speed === 'spring' ? 0.7 : 0.05
            expect(Math.max(...off)).toBeLessThan(most)
        })
})

describe('the size of an element resized with no capture, and taken', () => {
    it.each([
        [160, 40],
        [160, 90],
        [160, 240],
        [50, 40],
        [50, 90],
        [50, 240],
    ])('on its way from 100 to %s and given %s: keeps its speed and its time', (to, given) => {
        const model = createRectModel()
        const { clock, frame } = createManualClock()
        const e = document.createElement('div')
        document.body.append(e)
        e.style.transformOrigin = '50% 50%'
        const group = createLayoutGroup({
            clock,
            transition: SPEEDS.curve,
            reducedMotion: 'ignore',
        })
        group.add(e, { radius: false })
        const place = (w: number) =>
            model.place(e, { x: 100, y: 100, w, h: 80 })
        place(100)
        group.capture()
        place(to)
        void group.flush()
        for (let i = 0; i < 6; i++) frame(1000 / 60)
        place(given)
        const from = model.rect(e).w
        group.take(e)
        frame(1000 / 60)
        // a 24th of its way in each frame of 0.4 s
        const step = model.rect(e).w - from
        expect(Math.abs(step - (to - 100) / 24)).toBeLessThan(0.9)
        for (let i = 7; i < 23; i++) frame(1000 / 60)
        const last = model.rect(e).w
        expect(Math.abs(last - given)).toBeGreaterThan(0.3)
        frame(1000 / 60)
        expect(model.rect(e).w).toBeCloseTo(given, 3)
        group.dispose()
    })
})
