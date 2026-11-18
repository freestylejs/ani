// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../../core/src/testing/index'
import { physicalSpring } from '../../kit/spring_channel'
import { MORPH, PointerEngine } from '../pointer_engine'
import {
    BEAM,
    driftOf,
    FREE_ALPHA,
    FREE_SIZE,
    hitTest,
    LIFT_SCALE,
    PLATTER_ALPHA,
    PLATTER_PAD,
    type PointerTarget,
    PRESSED_SCALE,
    REACH,
    shapeOf,
} from '../pointer_geometry'

const BACK: PointerTarget = {
    id: 'back',
    effect: 'highlight',
    box: { x: 20, y: 10, w: 110, h: 34 },
    radius: 10,
    line: 20,
    text: { x: 22, y: 10, w: 102, h: 34 },
}
const TILE: PointerTarget = {
    id: 'light',
    effect: 'lift',
    box: { x: 200, y: 100, w: 90, h: 180 },
    radius: 12,
    line: 20,
    text: { x: 212, y: 108, w: 66, h: 164 },
}
const FIELD: PointerTarget = {
    id: 'name',
    effect: 'beam',
    box: { x: 300, y: 340, w: 200, h: 44 },
    radius: 0,
    line: 22,
    // a single-line input: 11 px of padding above and below its one line
    text: { x: 300, y: 351, w: 200, h: 22 },
}
const TARGETS = [BACK, TILE, FIELD]

describe('pointer geometry', () => {
    it('free, the pointer is a 19 pt circle at the cursor', () => {
        expect(shapeOf(null, 50, 60, false)).toEqual({
            x: 50,
            y: 60,
            w: FREE_SIZE,
            h: FREE_SIZE,
            r: FREE_SIZE / 2,
            alpha: FREE_ALPHA,
        })
    })

    it('a highlight is a platter behind the control, drifting a little toward the cursor, clamped', () => {
        const centre = shapeOf(BACK, 75, 27, false)
        expect(centre).toMatchObject({
            x: 75,
            y: 27,
            w: 110 + 2 * PLATTER_PAD.x,
            h: 34 + 2 * PLATTER_PAD.y,
            r: 10,
            alpha: PLATTER_ALPHA,
        })
        expect(driftOf(BACK, 85, 27, false).x).toBeCloseTo(1, 9)
        expect(driftOf(BACK, 500, 27, false).x).toBe(4)
        expect(driftOf(BACK, 85, 27, true)).toEqual({ x: 0, y: 0 })
    })

    it('a lift takes the control’s box and fades the pointer into it; a beam sits on the line under the cursor', () => {
        expect(shapeOf(TILE, 245, 190, false)).toMatchObject({
            w: 90,
            h: 180,
            r: 12,
            alpha: 0,
        })
        const beam = shapeOf(FIELD, 333, 371, false)
        expect(beam).toMatchObject({ x: 333, w: BEAM.w, h: 22 })
        // the field's one line is centred at 351 + 11
        expect(beam.y).toBe(362)
    })

    it('a single-line field has one beam line through its whole padded box; a taller text box has its lines', () => {
        // upper padding, the line, its middle either side, lower padding
        for (const y of [340, 349, 352, 361, 363, 373, 383.9])
            expect(shapeOf(FIELD, 400, y, false).y, `at ${y}`).toBe(362)
        const area: PointerTarget = {
            ...FIELD,
            box: { x: 300, y: 340, w: 200, h: 88 },
            text: { x: 300, y: 351, w: 200, h: 66 },
        }
        const rows = [345, 360, 374, 390, 410, 426].map(
            (y) => shapeOf(area, 400, y, false).y
        )
        expect(rows).toEqual([362, 362, 384, 384, 406, 406])
    })

    it('a control takes the pointer a little outside its box; the last listed wins', () => {
        expect(hitTest(TARGETS, 20 - REACH, 10)?.id).toBe('back')
        expect(hitTest(TARGETS, 20 - REACH - 0.5, 10)).toBeNull()
        const over = { ...BACK, id: 'over' }
        expect(hitTest([BACK, over], 30, 20)?.id).toBe('over')
    })
})

function mount(reducedMotion = false) {
    const mc = createManualClock({ reducedMotion })
    const engine = new PointerEngine({ clock: mc.clock })
    const surface = document.createElement('div')
    const pointer = document.createElement('div')
    const controls = new Map(
        TARGETS.map((t) => [t.id, document.createElement('button')] as const)
    )
    engine.attach({ surface, pointer, controls })
    engine.measure(TARGETS)
    const drawn = () => {
        const m = /translate3d\(([-\d.e]+)px, ([-\d.e]+)px/.exec(
            pointer.style.transform
        )!
        const w = Number.parseFloat(pointer.style.width)
        const h = Number.parseFloat(pointer.style.height)
        return {
            x: Number(m[1]) + w / 2,
            y: Number(m[2]) + h / 2,
            w,
            h,
            alpha: Number(pointer.style.opacity),
        }
    }
    const scale = (id: string) =>
        Number(
            /scale\(([-\d.e]+)\)/.exec(
                controls.get(id)!.style.transform
            )?.[1] ?? 1
        )
    return { mc, engine, surface, pointer, controls, drawn, scale }
}

describe('pointer engine', () => {
    it('free, it is drawn exactly at the cursor at every move, with no frame of lag, reading no layout', () => {
        const { mc, engine, surface, drawn } = mount()
        const read = vi.spyOn(Element.prototype, 'getBoundingClientRect')
        engine.move(400, 40)
        expect(surface.hasAttribute('data-custom-pointer')).toBe(true)
        for (let i = 1; i <= 20; i++) {
            engine.move(400 + 7 * i, 40 + 3 * i)
            // at the move itself, before any frame
            expect(drawn()).toMatchObject({
                x: 400 + 7 * i,
                y: 40 + 3 * i,
                w: FREE_SIZE,
            })
            mc.frame(16)
            expect(drawn()).toMatchObject({ x: 400 + 7 * i, y: 40 + 3 * i })
        }
        expect(read).not.toHaveBeenCalled()
        read.mockRestore()
        engine.dispose()
    })

    it('into a highlight: the circle morphs into the platter from where it was drawn, without a step, and rests on it', () => {
        const { mc, engine, drawn } = mount()
        engine.move(160, 27)
        mc.frames(30, 16)
        engine.move(128, 27)
        // the morph starts where the free pointer is: at the cursor
        expect(drawn()).toMatchObject({ x: 128, y: 27, w: FREE_SIZE })
        let fastest = 0
        const s = physicalSpring(MORPH)
        for (let t = 0; t <= 1; t += 0.001)
            fastest = Math.max(fastest, Math.abs(s.velocity(t, 1, 0)))
        // no frame steps more than the morph spring can move its span
        const bound = (span: number) => fastest * span * 0.016 * 1.25 + 0.5
        let last = drawn()
        for (let i = 0; i < 60; i++) {
            mc.frame(16)
            const now = drawn()
            expect(Math.abs(now.w - last.w)).toBeLessThanOrEqual(
                bound(130 - FREE_SIZE)
            )
            expect(Math.abs(now.x - last.x)).toBeLessThanOrEqual(
                bound(128 - 75)
            )
            last = now
        }
        const rest = shapeOf(BACK, 128, 27, false)
        expect(drawn().w).toBeCloseTo(rest.w, 1)
        expect(drawn().h).toBeCloseTo(rest.h, 1)
        expect(drawn().x).toBeCloseTo(rest.x, 1)
        expect(drawn().alpha).toBeCloseTo(PLATTER_ALPHA, 2)
        // out again: back to the cursor exactly once settled
        engine.move(170, 60)
        mc.frames(60, 16)
        expect(drawn()).toMatchObject({ x: 170, y: 60, w: FREE_SIZE })
        expect(mc.clock.size).toBe(0)
        engine.dispose()
    })

    it('a lifted control rises and the pointer fades into it; left, it settles back', () => {
        const { mc, engine, drawn, scale } = mount()
        engine.move(180, 300)
        mc.frames(30, 16)
        engine.move(245, 190)
        mc.frames(60, 16)
        expect(scale('light')).toBeCloseTo(LIFT_SCALE, 3)
        expect(drawn().alpha).toBe(0)
        engine.move(180, 300)
        mc.frames(60, 16)
        expect(scale('light')).toBeCloseTo(1, 3)
        expect(drawn().alpha).toBeCloseTo(FREE_ALPHA, 2)
        engine.dispose()
    })

    it('a beam over the text field, at the cursor across and on the line down', () => {
        const { mc, engine, drawn } = mount()
        engine.move(320, 345)
        mc.frames(40, 16)
        expect(drawn()).toMatchObject({ x: 320, w: BEAM.w, h: 22 })
        expect(drawn().y).toBeCloseTo(362, 6)
        // anywhere down the field it stays on its one line
        engine.move(390, 381)
        expect(drawn().x).toBeCloseTo(390, 6)
        expect(drawn().y).toBeCloseTo(362, 6)
        engine.dispose()
    })

    it('every change of shape keeps the drawn centre’s value and velocity, the drift still moving included', () => {
        const { mc, engine, drawn } = mount()
        // the drawn centre's velocity, from the transforms written either
        // side of 0.001 ms
        const DT = 0.001
        const velocity = () => {
            const a = drawn()
            mc.frame(DT)
            const b = drawn()
            return {
                x: ((b.x - a.x) / DT) * 1000,
                y: ((b.y - a.y) / DT) * 1000,
            }
        }
        /**
         * A move that changes the shape: the drawn centre's value goes on
         * and so does its velocity. Leaving a shape the input drives (the
         * free pointer, a beam), the input itself first moves it by its own
         * step, a morph still settling included.
         */
        const boundary = (
            to: readonly [number, number],
            label: string,
            from: PointerTarget | null | undefined = undefined
        ) => {
            const before = velocity()
            const was = drawn()
            const step =
                from === undefined
                    ? { x: 0, y: 0 }
                    : {
                          x:
                              shapeOf(from, to[0], to[1], false).x -
                              shapeOf(from, cursor[0], cursor[1], false).x,
                          y:
                              shapeOf(from, to[0], to[1], false).y -
                              shapeOf(from, cursor[0], cursor[1], false).y,
                      }
            const at = { x: was.x + step.x, y: was.y + step.y }
            engine.move(to[0], to[1])
            cursor = to
            const caught = drawn()
            const after = velocity()
            expect(caught.x, `${label}: x`).toBeCloseTo(at.x, 6)
            expect(caught.y, `${label}: y`).toBeCloseTo(at.y, 6)
            expect(Math.abs(after.x - before.x), `${label}: vx`).toBeLessThan(
                0.5
            )
            expect(Math.abs(after.y - before.y), `${label}: vy`).toBeLessThan(
                0.5
            )
        }
        let cursor: readonly [number, number] = [160, 27]
        engine.move(...cursor)
        mc.frames(30, 16)
        // into the highlight, then out before its drift settles
        boundary([128, 27], 'free → highlight', null)
        mc.frames(4, 16)
        boundary([160, 27], 'highlight → free')
        mc.frames(3, 16)
        // back in at once, the drift still springing home
        boundary([36, 40], 'free → highlight again', null)
        mc.frames(3, 16)
        // across to the tile and the field, each before anything settles
        boundary([280, 250], 'highlight → lift')
        mc.frames(3, 16)
        boundary([450, 360], 'lift → beam')
        mc.frames(3, 16)
        boundary([220, 150], 'beam → lift', FIELD)
        mc.frames(80, 16)
        engine.dispose()
    })

    it('a press sinks the control for the whole press and back at its end; a touch hides the pointer at once', () => {
        const { mc, engine, drawn, scale } = mount()
        engine.move(60, 27)
        mc.frames(30, 16)
        engine.press('back')
        mc.frames(30, 16)
        expect(scale('back')).toBeCloseTo(PRESSED_SCALE, 3)
        expect(drawn().alpha).toBeGreaterThan(PLATTER_ALPHA)
        engine.unpress('back')
        mc.frames(30, 16)
        expect(scale('back')).toBeCloseTo(1, 3)
        engine.leave(true)
        expect(drawn().alpha).toBe(0)
        mc.frames(30, 16)
        expect(mc.clock.size).toBe(0)
        engine.dispose()
    })

    it('under reduced motion nothing drifts or rises; shapes change on a short tween', () => {
        const { mc, engine, scale, controls } = mount(true)
        engine.move(180, 300)
        engine.move(280, 190)
        mc.frames(30, 16)
        expect(scale('light')).toBe(1)
        expect(controls.get('light')!.style.transform).toContain(
            'translate3d(0px, 0px'
        )
        expect(controls.get('light')!.style.boxShadow).not.toBe('')
        engine.dispose()
    })

    it('dispose stops for good', () => {
        const { mc, engine } = mount()
        engine.move(60, 27)
        mc.frame(16)
        engine.dispose()
        expect(mc.clock.size).toBe(0)
    })
})
