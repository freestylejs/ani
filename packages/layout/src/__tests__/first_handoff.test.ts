// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core/adapter'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../core/src/testing/index'
import type { Box } from '../geometry'
import { createLayoutGroup } from '../scope'
import { createRectModel, type RectModel } from './rect_model'

/**
 * §5.8: the lead of an id is who is drawn with it, whether or not a flush has
 * recorded it: a group that no framework flushes after the mount has its
 * first one in the commit that replaces a lead.
 */

const WAS: Box = { x: 100, y: 500, w: 120, h: 120 }
const IS: Box = { x: 0, y: 300, w: 390, h: 390 }
let model: RectModel

beforeEach(() => {
    model = createRectModel()
    window.requestAnimationFrame = () => 0
    window.cancelAnimationFrame = () => undefined
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

function element(at: Box): HTMLElement {
    const e = document.createElement('div')
    document.body.append(e)
    model.place(e, at)
    return e
}

const group = () =>
    createLayoutGroup({
        clock: createManualClock().clock,
        motion: { duration: 3, timing: timing.linear() },
        reducedMotion: 'ignore',
    })
/** Drawn there, to what a scale is written with. */
function expectBox(box: Box, want: Box): void {
    for (const side of ['x', 'y', 'w', 'h'] as const)
        expect(box[side]).toBeCloseTo(want[side], 3)
}
const shared = { layoutId: 'card', radius: false } as const

describe('the first change of a group', () => {
    it('hands a lead over to what takes its place', () => {
        const layout = group()
        const old = element(WAS)
        const remove = layout.add(old, shared)
        layout.capture()
        remove()
        old.remove()
        const next = element(IS)
        layout.add(next, shared)
        void layout.flush()
        expectBox(model.rect(next), WAS)
        layout.dispose()
    })

    it('from the newest of two that share its id', () => {
        const layout = group()
        layout.add(element({ x: 700, y: 0, w: 120, h: 120 }), shared)
        const old = element(WAS)
        const remove = layout.add(old, shared)
        layout.capture()
        remove()
        old.remove()
        const next = element(IS)
        layout.add(next, shared)
        void layout.flush()
        expectBox(model.rect(next), WAS)
        layout.dispose()
    })

    it('but from nothing that had no size', () => {
        const layout = group()
        const old = element({ x: 0, y: 0, w: 0, h: 0 })
        const remove = layout.add(old, shared)
        layout.capture()
        remove()
        old.remove()
        const next = element(IS)
        layout.add(next, shared)
        void layout.flush()
        expect(model.rect(next)).toEqual(IS)
        layout.dispose()
    })
})
