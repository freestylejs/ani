// @vitest-environment jsdom

import { timing } from '@freestylejs/ani-core/adapter'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../core/src/testing/index'
import type { Box } from '../geometry'
import { createLayoutGroup } from '../scope'
import { createRectModel, type RectModel } from './rect_model'

/**
 * H18-B on every axis (5.A ruling "R9 re-ruled"): a running nested node whose
 * A did not move, under a participant parent re-planned in the flush, keeps
 * its own view-space track at its own view size, whatever its positioning
 * and its parent's transform-origin. The scene is the sequence tier's K2
 * (K2 2673): the parent moves right and narrows, a left-aligned and a
 * centred child ride the re-layout with their own tracks, then the parent's
 * height alone changes. With a centred origin the parent's last written
 * scale draws the children elsewhere at that flush (its origin moved with its
 * layout): that is the parent's re-plan, not a jump of the children (§5.7).
 */

const motion = { duration: 0.3, timing: timing.linear() }
const FRAMES = 40
const TOL = 0.02

let model: RectModel

beforeEach(() => {
    model = createRectModel()
    window.requestAnimationFrame = () => 0
    window.cancelAnimationFrame = () => {
        // the frame marker's window half never runs in these scenes
    }
    vi.spyOn(console, 'warn').mockImplementation(() => {
        // the rows assert geometry, not warnings
    })
})

afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

/** Inline styles of every participant (the rect model's origin default is `0 0`). */
const CENTRED = 'transform-origin:50% 50%'
const ABSOLUTE = 'position:absolute'
const SEQUENCE =
    'position:absolute;box-sizing:border-box;transform-origin:50% 50%'

function element(
    at: Box,
    css: string,
    parent: HTMLElement = document.body
): HTMLElement {
    const e = document.createElement('div')
    parent.append(e)
    if (css) e.style.cssText = css
    model.place(e, at)
    return e
}

const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

interface Frame {
    readonly parent: Box
    readonly left: Box
    readonly centred: Box
}

async function scene(css: string, replan: boolean): Promise<Frame[]> {
    const mc = createManualClock()
    const group = createLayoutGroup({ clock: mc.clock, motion })
    const parent = element({ x: 0, y: 0, w: 320, h: 160 }, css)
    const left = element({ x: 0, y: 0, w: 120, h: 40 }, css, parent)
    const centred = element({ x: 100, y: 50, w: 120, h: 40 }, css, parent)
    const sibling = element({ x: 0, y: 170, w: 200, h: 40 }, css)
    for (const e of [parent, left, centred, sibling])
        group.add(e, { radius: false })
    group.capture()
    await group.flush()
    // c.centred P: the parent re-lays out centred and narrower; the children
    // ride it, each with its own track
    group.capture()
    model.place(parent, { x: 304, y: 0, w: 192, h: 180 })
    model.place(left, { x: 304, y: 0, w: 120, h: 40 })
    model.place(centred, { x: 340, y: 50, w: 120, h: 40 })
    model.place(sibling, { x: 0, y: 190, w: 200, h: 40 })
    void group.flush()
    mc.frame(1000 / 60)
    await nextTask()
    if (replan) {
        // c.class P: only the parent's height; the children's A is unchanged
        group.capture()
        model.place(parent, { x: 304, y: 0, w: 192, h: 210 })
        model.place(sibling, { x: 0, y: 220, w: 200, h: 40 })
        void group.flush()
    }
    const frames: Frame[] = []
    for (let f = 0; f < FRAMES; f++) {
        // the first frame is a 120 ms jank, as in K2 2673
        mc.frame(f === 0 ? 120 : 1000 / 60)
        frames.push({
            parent: model.rect(parent),
            left: model.rect(left),
            centred: model.rect(centred),
        })
    }
    group.dispose()
    document.body.innerHTML = ''
    return frames
}

/** The largest per-edge distance between two boxes. */
function off(a: Box, b: Box): number {
    return Math.max(
        Math.abs(a.x - b.x),
        Math.abs(a.y - b.y),
        Math.abs(a.w - b.w),
        Math.abs(a.h - b.h)
    )
}

/** Each frame: both children at their own track's box, every edge. */
async function keepsOwnTrack(css: string): Promise<void> {
    const control = await scene(css, false)
    const actual = await scene(css, true)
    let parentMoved = 0
    actual.forEach((a, f) => {
        const c = control[f]!
        parentMoved = Math.max(parentMoved, off(a.parent, c.parent))
        expect(off(a.left, c.left)).toBeLessThanOrEqual(TOL)
        expect(off(a.centred, c.centred)).toBeLessThanOrEqual(TOL)
    })
    // the parent's re-plan really changed its drawn map
    expect(parentMoved).toBeGreaterThan(5)
}

describe('H18-B on every axis: a kept nested track under a re-planned parent (5.A R9)', () => {
    it('R9-K: left-aligned and centred children keep their own view-space track at their own view size (unpositioned, origin 0 0)', () =>
        keepsOwnTrack(''))
    it('R9-K: left-aligned and centred children keep their own view-space track at their own view size (unpositioned, origin 50% 50%)', () =>
        keepsOwnTrack(CENTRED))
    it('R9-K: left-aligned and centred children keep their own view-space track at their own view size (absolute, origin 0 0)', () =>
        keepsOwnTrack(ABSOLUTE))
    it('R9-K: left-aligned and centred children keep their own view-space track at their own view size (absolute, origin 50% 50% (the sequence tier))', () =>
        keepsOwnTrack(SEQUENCE))
})

/**
 * The counter-case (browser case layout:J32B, CP8 J-032, §5.7 path 3): the
 * parent's own box moves (an unpresented commit move, under a layer changed
 * since its track was planned), and the child's CSS offset in it changes so
 * that the child's A in its own flush's space stays. J = D − B is the
 * parent's 100 px move: a real jump of the child, so it retargets from
 * exactly what the user saw. The parent's drawn frame must not explain it.
 */
describe('a parent move is not explained by the parent’s drawn frame (5.A R9 regression, J32B)', () => {
    it('J32B-R: the child of a parent moved under a changed layer starts where the user saw it (path 3)', async () => {
        model.precision({ transform: 'matrix' })
        const mc = createManualClock()
        const group = createLayoutGroup({
            clock: mc.clock,
            motion: { duration: 1, timing: timing.linear() },
        })
        const parent = document.createElement('div')
        document.body.append(parent)
        parent.style.transform = 'matrix(0.8, 0, 0, 1, 0, 0)'
        model.place(parent, { x: 0, y: 0, w: 200, h: 40 })
        const child = document.createElement('div')
        parent.append(child)
        model.place(child, { x: 0, y: 0, w: 40, h: 40 })
        group.add(parent)
        group.add(child)
        group.capture()
        // parent left 200, child left 100 (under scaleX 0.8: drawn at 280)
        model.place(parent, { x: 200, y: 0, w: 200, h: 40 })
        model.place(child, { x: 300, y: 0, w: 40, h: 40 })
        void group.flush()
        mc.frame(16)
        mc.frame(200 - 16)
        await nextTask()
        parent.style.transform = 'none'
        const seen = model.rect(child)
        expect(Math.abs(seen.x - 60)).toBeLessThanOrEqual(0.01)
        group.capture()
        // parent left 300, child left -25: the child's A stays (275 at scale 1)
        model.place(parent, { x: 300, y: 0, w: 200, h: 40 })
        model.place(child, { x: 275, y: 0, w: 40, h: 40 })
        void group.flush()
        expect(off(model.rect(child), seen)).toBeLessThanOrEqual(0.5)
        // and it moves on continuously from there
        mc.frame(16)
        expect(Math.abs(model.rect(child).x - seen.x)).toBeLessThan(10)
        group.dispose()
    })
})
