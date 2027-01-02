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
