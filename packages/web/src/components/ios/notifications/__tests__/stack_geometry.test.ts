import { project } from '@freestylejs/ani-gesture'
import { describe, expect, it } from 'vitest'
import {
    type CardBox,
    CLEAR_AT,
    dragOffset,
    FLICK_SPEED,
    FLICK_TRAVEL,
    STACK,
    SWIPE_DECELERATION,
    stackLayout,
    swipeOutcome,
    uncoveredClip,
} from '../stack_geometry'

describe('stackLayout', () => {
    it('is empty for no cards', () => {
        expect(stackLayout([], false)).toEqual({ poses: [], height: 0 })
        expect(stackLayout([], true)).toEqual({ poses: [], height: 0 })
    })

    it('collapsed: two rear cards peek `peek` px below the one in front, the rest draw nothing', () => {
        const heights = [84, 64, 104, 84, 84]
        const { poses, height } = stackLayout(heights, false)
        expect(poses[0]).toEqual({
            y: 0,
            scale: 1,
            dim: 0,
            content: 1,
            glass: 1,
        })
        for (const [i, depth] of [
            [1, 1],
            [2, 2],
            [3, 2],
            [4, 2],
        ] as const) {
            const pose = poses[i]!
            // The bottom edge (scaled about the top) sits `peek` px per depth below the front.
            expect(pose.y + heights[i]! * pose.scale).toBeCloseTo(
                heights[0]! + STACK.peek * depth,
                9
            )
            expect(pose.scale).toBe(STACK.scale[depth])
            expect(pose.content).toBe(0)
        }
        expect(poses.map((pose) => pose.glass)).toEqual([1, 1, 1, 0, 0])
        // A card that draws no material draws no tint either.
        expect(poses.map((pose) => pose.dim)).toEqual([
            0,
            STACK.dim[1],
            STACK.dim[2],
            0,
            0,
        ])
        expect(height).toBe(84 + STACK.peek * STACK.rear)
    })

    it('collapsed with one or two cards peeks only what exists', () => {
        expect(stackLayout([80], false).height).toBe(80)
        expect(stackLayout([80, 60], false).height).toBe(80 + STACK.peek)
    })

    it('expanded: a list under the header row, `gap` apart, everything shown', () => {
        const heights = [84, 64, 104]
        const { poses, height } = stackLayout(heights, true)
        expect(poses.map((pose) => pose.y)).toEqual([
            STACK.header,
            STACK.header + 84 + STACK.gap,
            STACK.header + 84 + 64 + 2 * STACK.gap,
        ])
        for (const pose of poses)
            expect(pose).toMatchObject({
                scale: 1,
                dim: 0,
                content: 1,
                glass: 1,
            })
        expect(height).toBe(STACK.header + 84 + 64 + 104 + 2 * STACK.gap)
    })
})

describe('dragOffset', () => {
    it('follows the finger 1:1 to the left, from where the drag began', () => {
        expect(dragOffset(0, -40)).toBe(-40)
        expect(dragOffset(-STACK.actions, -30)).toBe(-STACK.actions - 30)
        expect(dragOffset(-STACK.actions, 100)).toBe(-STACK.actions + 100)
    })

    it('resists past the resting place to the right, never reaching the band', () => {
        const near = dragOffset(0, 10)
        const far = dragOffset(0, 400)
        expect(near).toBeGreaterThan(0)
        expect(near).toBeLessThan(10)
        expect(far).toBeGreaterThan(near)
        expect(far).toBeLessThan(STACK.band)
        // Continuous at the resting place.
        expect(dragOffset(-20, 20)).toBe(0)
        expect(dragOffset(-20, 20.001)).toBeGreaterThan(0)
    })
})

describe('swipeOutcome', () => {
    const W = 340
    it('decides from the projected rest, not from where the finger lifted', () => {
        // Slow: where it is decides.
        expect(swipeOutcome(-20, 0, W)).toBe('close')
        expect(swipeOutcome(-STACK.actions / 2 - 1, 0, W)).toBe('open')
        expect(swipeOutcome(-W * CLEAR_AT - 1, 0, W)).toBe('clear')
        // A short drag with a moderate flick left projects onto the actions.
        const v = -700
        const x = -STACK.actions / 2 - project(v, SWIPE_DECELERATION) - 5
        expect(x).toBeGreaterThan(-STACK.actions / 2)
        expect(swipeOutcome(x, v, W)).toBe('open')
        // The same drag lifted without speed closes.
        expect(swipeOutcome(x, 0, W)).toBe('close')
        // Open, flicked back right: closes.
        expect(swipeOutcome(-STACK.actions, 900, W)).toBe('close')
    })

    it('a light flick does not clear; a fast one does once the card has moved', () => {
        expect(swipeOutcome(-5, -400, W)).toBe('close')
        const fast = -FLICK_SPEED - 50
        expect(swipeOutcome(-FLICK_TRAVEL - 6, fast, W)).toBe('clear')
        expect(swipeOutcome(-FLICK_TRAVEL + 14, fast, W)).not.toBe('clear')
        expect(swipeOutcome(-FLICK_TRAVEL - 6, -FLICK_SPEED + 50, W)).not.toBe(
            'clear'
        )
    })
})

describe('uncoveredClip', () => {
    const W = 340
    const box = (over: Partial<CardBox>): CardBox => ({
        x: 0,
        y: 0,
        scale: 1,
        width: W,
        height: 84,
        ...over,
    })
    const numbers = (path: string) =>
        [...path.matchAll(/-?\d+(\.\d+)?/g)].map((m) => Number(m[0]))

    /** The path's commands: one shape for every answer, so it interpolates. */
    const SHAPE = 'MAHAVHZ'
    const shapeOf = (path: string) => path.replace(/[^A-Z]/g, '')

    it('is the whole card when the front card covers nothing of the rear card', () => {
        const whole = uncoveredClip(box({ y: 100 }), box({}))
        expect(whole.covered).toBe(false)
        expect(whole.path).toBe(
            `M0 0A0 0 0 0 0 0 0H${W}A0 0 0 0 0 ${W} 0V84H0Z`
        )
        expect(uncoveredClip(box({}), box({ y: 100 })).covered).toBe(false)
    })

    it('is the whole card when the front card does not span the rear card side to side', () => {
        // Swiped aside, or still growing in narrower than the card behind.
        expect(uncoveredClip(box({ y: 20 }), box({ x: -60 })).covered).toBe(
            false
        )
        expect(
            uncoveredClip(box({ y: 20 }), box({ scale: 0.9, y: -10 })).covered
        ).toBe(false)
    })

    it('hides all of a rear card the front card covers completely', () => {
        const all = uncoveredClip(box({ y: 4, height: 60 }), box({}))
        expect(all.covered).toBe(true)
        // nothing but the bottom line: no area
        expect(all.path).toBe(
            `M0 60A0 0 0 0 0 0 60H${W}A0 0 0 0 0 ${W} 60V60H0Z`
        )
    })

    it('keeps exactly the band below the front card, in the rear card’s unscaled coordinates', () => {
        const front = box({})
        const pose = stackLayout([84, 84], false).poses[1]!
        const rear = box({ y: pose.y, scale: pose.scale })
        const { path, covered } = uncoveredClip(rear, front)
        expect(covered).toBe(true)
        expect(path.startsWith('M0 ')).toBe(true)
        expect(path.endsWith(`V84H0Z`)).toBe(true)
        // The straight part of the front card's bottom edge, in rear-local units.
        const bottom = (84 - pose.y) / pose.scale
        expect(path).toContain(` ${Number(bottom.toFixed(2))}H`)
        // Every coordinate stays inside the rear card.
        for (const n of numbers(path)) {
            expect(n).toBeGreaterThanOrEqual(0)
            expect(n).toBeLessThanOrEqual(W)
        }
        expect(shapeOf(path)).toBe(SHAPE)
    })

    it('draws straight across when the rear card is narrower than the front card’s straight edge', () => {
        const front = box({})
        const rear = box({ y: 40, scale: 0.8 })
        const { path } = uncoveredClip(rear, front)
        const bottom = (84 - 40) / 0.8
        expect(path.startsWith(`M0 ${bottom}A`)).toBe(true)
        expect(path).toContain(`H${W}A`)
        expect(shapeOf(path)).toBe(SHAPE)
    })

    it('has one shape whatever it answers, so two frames interpolate', () => {
        const front = box({})
        for (const rear of [
            box({ y: 100 }),
            box({ y: 4, height: 60 }),
            box({ y: 40, scale: 0.8 }),
            box({ y: 10, scale: 0.94 }),
            box({ y: 20 }),
        ])
            expect(shapeOf(uncoveredClip(rear, front).path)).toBe(SHAPE)
    })
})
