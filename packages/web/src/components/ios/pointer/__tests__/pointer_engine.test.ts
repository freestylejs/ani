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
}
const TILE: PointerTarget = {
    id: 'light',
    effect: 'lift',
    box: { x: 200, y: 100, w: 90, h: 180 },
    radius: 12,
    line: 20,
}
const FIELD: PointerTarget = {
    id: 'name',
    effect: 'beam',
    box: { x: 300, y: 340, w: 200, h: 44 },
    radius: 0,
    line: 22,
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
        // 371 is on the second 22 px line of the field (from 340)
        expect(beam.y).toBe(340 + 1.5 * 22)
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
        engine.move(320, 360)
        mc.frames(40, 16)
        expect(drawn()).toMatchObject({ x: 320, w: BEAM.w, h: 22 })
        expect(drawn().y).toBeCloseTo(340 + 0.5 * 22, 6)
        engine.move(390, 375)
        expect(drawn().x).toBeCloseTo(390, 6)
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
