// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../../core/src/testing/index'
import { fastestOf } from '../../__tests__/fastest'
import {
    CLOSE,
    FADE,
    type FolderElements,
    FolderEngine,
    OPEN,
} from '../folder_engine'
import {
    appSlot,
    type Box,
    fadesAt,
    ICON_RADIUS,
    OPEN_MAX,
    OPEN_MIN,
    OPEN_RADIUS,
    openLayout,
    PAGE,
    poseAt,
} from '../folder_geometry'

const PHONE = { width: 390, height: 844 }
const CELL: Box = { x: 316, y: 152, size: 60 }

describe('folder geometry', () => {
    it('opens a square folder: the stage less its margins, within [OPEN_MIN, OPEN_MAX]', () => {
        expect(openLayout(PHONE).box.size).toBe(342)
        expect(openLayout({ width: 1180, height: 820 }).box.size).toBe(OPEN_MAX)
        expect(openLayout({ width: 280, height: 600 }).box.size).toBe(OPEN_MIN)
        const { box } = openLayout(PHONE)
        expect(box.x).toBe((390 - 342) / 2)
        // a little above centre
        expect(box.y).toBeLessThan((844 - 342) / 2)
    })

    it('spaces the apps evenly both ways, so the icon’s mini grid is the open grid scaled', () => {
        const layout = openLayout(PHONE)
        const slots = Array.from({ length: PAGE }, (_, i) => appSlot(i, layout))
        for (let i = 0; i < PAGE; i++) {
            const right = slots[i + 1]
            if (right && i % 3 !== 2)
                expect(right.x - slots[i]!.x).toBeCloseTo(layout.pitch, 9)
            const below = slots[i + 3]
            if (below)
                expect(below.y - slots[i]!.y).toBeCloseTo(layout.pitch, 9)
        }
        // the grid is centred in the surface, left to right
        const left = slots[0]!.x
        const right = layout.box.size - (slots[2]!.x + layout.icon)
        expect(left).toBeCloseTo(right, 9)
    })

    it('draws the icon at 0 and the open folder at 1; the screen radius runs from the icon’s to the folder’s', () => {
        const open = openLayout(PHONE).box
        const closed = poseAt(0, CELL, open)
        expect(closed).toMatchObject({ x: CELL.x, y: CELL.y })
        expect(closed.scale).toBeCloseTo(CELL.size / open.size, 12)
        expect(closed.radius * closed.scale).toBeCloseTo(
            CELL.size * ICON_RADIUS,
            9
        )
        const full = poseAt(1, CELL, open)
        expect(full).toMatchObject({ x: open.x, y: open.y, scale: 1 })
        expect(full.radius).toBeCloseTo(open.size * OPEN_RADIUS, 9)
        // the spring's overshoot zooms a little past the open box
        expect(poseAt(1.02, CELL, open).scale).toBeGreaterThan(1)
    })

    it('fades the labels in last and the caption out first, all from the progress', () => {
        expect(fadesAt(0)).toEqual({ labels: 0, title: 0, caption: 1, dim: 0 })
        expect(fadesAt(1)).toEqual({ labels: 1, title: 1, caption: 0, dim: 1 })
        expect(fadesAt(0.5).labels).toBe(0)
        expect(fadesAt(0.3).caption).toBe(0)
        expect(fadesAt(1.1).dim).toBe(1)
        expect(fadesAt(-0.1).dim).toBe(0)
    })
})

function mount(reducedMotion = false) {
    const mc = createManualClock({ reducedMotion })
    const engine = new FolderEngine({ clock: mc.clock })
    const elements: FolderElements = {
        surface: document.createElement('div'),
        title: document.createElement('h2'),
        labels: [
            document.createElement('span'),
            document.createElement('span'),
        ],
        dim: document.createElement('div'),
        caption: document.createElement('span'),
    }
    engine.attach(elements)
    engine.resize({ stage: PHONE, cell: CELL })
    return { mc, engine, elements, open: openLayout(PHONE).box }
}

/** The zoom's place and speed now. */
const stateOf = ({ progress, velocity }: FolderEngine) => ({
    value: progress,
    velocity,
})

/** The drawn transform: translate (x, y) and scale. */
function drawn(surface: HTMLElement) {
    const m =
        /translate3d\(([-\d.e]+)px, ([-\d.e]+)px, 0(?:px)?\) scale\(([-\d.e]+)\)/.exec(
            surface.style.transform
        )
    if (!m) throw new Error(`no transform: ${surface.style.transform}`)
    return { x: Number(m[1]), y: Number(m[2]), scale: Number(m[3]) }
}

describe('folder engine', () => {
    it('places the folder at rest without a subscription, and draws nothing before a measure', () => {
        const mc = createManualClock()
        const engine = new FolderEngine({ clock: mc.clock })
        const surface = document.createElement('div')
        engine.attach({
            surface,
            title: document.createElement('h2'),
            labels: [],
            dim: document.createElement('div'),
            caption: document.createElement('span'),
        })
        expect(surface.style.transform).toBe('')
        engine.place(true)
        expect(mc.clock.size).toBe(0)
        engine.resize({ stage: PHONE, cell: CELL })
        const open = openLayout(PHONE).box
        expect(drawn(surface)).toEqual({ x: open.x, y: open.y, scale: 1 })
        expect(surface.style.visibility).toBe('visible')
        expect(mc.clock.size).toBe(0)
        engine.dispose()
    })

    it('opens as one zoom from the icon to the open box, moving from the first frame, with no layout read in a frame', () => {
        const { mc, engine, elements, open } = mount()
        const read = vi.spyOn(Element.prototype, 'getBoundingClientRect')
        engine.show()
        expect(drawn(elements.surface).scale).toBeCloseTo(
            CELL.size / open.size,
            9
        )
        mc.frame(16)
        const first = drawn(elements.surface)
        expect(first.scale).toBeGreaterThan(CELL.size / open.size)
        mc.frames(80, 16)
        expect(drawn(elements.surface)).toEqual({
            x: open.x,
            y: open.y,
            scale: 1,
        })
        for (const label of elements.labels)
            expect(Number(label.style.opacity)).toBe(1)
        expect(Number(elements.title.style.opacity)).toBe(1)
        expect(Number(elements.dim.style.opacity)).toBe(1)
        expect(Number(elements.caption.style.opacity)).toBe(0)
        expect(read).not.toHaveBeenCalled()
        expect(mc.clock.size).toBe(0)
        read.mockRestore()
        engine.dispose()
    })

    it('no drawn step exceeds what the springs can move in a frame, through an open turned around mid-flight', () => {
        const { mc, engine, elements, open } = mount()
        // the steepest the two springs move a unit progress, per 16 ms
        const fastest = Math.max(fastestOf(OPEN), fastestOf(CLOSE))
        // a reversal adds the velocity it keeps: at most twice the fastest
        const bound = 2 * fastest * 0.016
        const span = {
            x: Math.abs(open.x - CELL.x),
            y: Math.abs(open.y - CELL.y),
            scale: 1 - CELL.size / open.size,
        }
        const poses = [drawn(elements.surface)]
        engine.show()
        for (let i = 0; i < 8; i++) {
            mc.frame(16)
            poses.push(drawn(elements.surface))
        }
        const before = stateOf(engine)
        engine.hide()
        const after = stateOf(engine)
        // the turn keeps value and velocity
        expect(after.value).toBeCloseTo(before.value, 12)
        expect(after.velocity).toBeCloseTo(before.velocity, 9)
        for (let i = 0; i < 60; i++) {
            mc.frame(16)
            poses.push(drawn(elements.surface))
        }
        for (let i = 1; i < poses.length; i++)
            for (const k of ['x', 'y', 'scale'] as const)
                expect(
                    Math.abs(poses[i]![k] - poses[i - 1]![k]),
                    `${k} step ${i}`
                ).toBeLessThanOrEqual(span[k] * bound + 1e-9)
        expect(drawn(elements.surface)).toEqual({
            x: CELL.x,
            y: CELL.y,
            scale: CELL.size / open.size,
        })
        engine.dispose()
    })

    it('closes onto the icon without passing it (critically damped)', () => {
        const { mc, engine } = mount()
        engine.place(true)
        engine.hide()
        let lowest = 1
        for (let i = 0; i < 60; i++) {
            mc.frame(16)
            lowest = Math.min(lowest, engine.progress)
        }
        expect(lowest).toBeGreaterThanOrEqual(0)
        expect(engine.progress).toBe(0)
        engine.dispose()
    })

    it('under reduced motion it never zooms: the open folder fades in where it opens and out there, then the icon is back', async () => {
        const { mc, engine, elements, open } = mount(true)
        engine.show()
        expect(drawn(elements.surface)).toEqual({
            x: open.x,
            y: open.y,
            scale: 1,
        })
        // '' is fully shown: the fade starts from a written 0
        expect(elements.surface.style.opacity).not.toBe('')
        expect(Number(elements.surface.style.opacity)).toBe(0)
        const opacities: number[] = []
        for (let t = 0; t < FADE * 1000 + 32; t += 16) {
            mc.frame(16)
            const o = elements.surface.style.opacity
            opacities.push(o === '' ? 1 : Number(o))
            expect(drawn(elements.surface).scale).toBe(1)
        }
        expect(opacities.at(-1)).toBe(1)
        for (let i = 1; i < opacities.length; i++)
            expect(opacities[i]).toBeGreaterThanOrEqual(opacities[i - 1]!)
        engine.hide()
        mc.frame(16)
        expect(drawn(elements.surface).scale).toBe(1)
        expect(elements.surface.style.opacity).not.toBe('')
        expect(Number(elements.surface.style.opacity)).toBeLessThan(1)
        mc.frames(Math.ceil((FADE * 1000) / 16) + 2, 16)
        // whoever waits for the end is told after the frame
        await vi.waitFor(() =>
            expect(drawn(elements.surface).scale).toBeLessThan(1)
        )
        expect(drawn(elements.surface)).toEqual({
            x: CELL.x,
            y: CELL.y,
            scale: CELL.size / open.size,
        })
        expect(elements.surface.style.opacity).toBe('')
        expect(elements.dim.style.visibility).toBe('hidden')
        expect(mc.clock.size).toBe(0)
        engine.dispose()
    })

    it('a reduced-motion open while it fades out fades back from where it is', () => {
        const { mc, engine, elements } = mount(true)
        engine.place(true)
        engine.hide()
        mc.frames(5, 16)
        expect(elements.surface.style.opacity).not.toBe('')
        const fading = Number(elements.surface.style.opacity)
        expect(fading).toBeGreaterThan(0)
        expect(fading).toBeLessThan(1)
        engine.show()
        expect(Number(elements.surface.style.opacity)).toBeCloseTo(fading, 3)
        mc.frames(30, 16)
        expect(elements.surface.style.opacity).toBe('')
        expect(drawn(elements.surface).scale).toBe(1)
        engine.dispose()
    })

    it('dispose stops for good', () => {
        const { mc, engine } = mount()
        engine.show()
        mc.frame(16)
        engine.dispose()
        expect(mc.clock.size).toBe(0)
    })
})
