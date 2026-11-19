// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createManualClock } from '../../../../../../core/src/testing/index'
import { stateOf } from '../../motion'
import { type SwipeRowElements, SwipeRowEngine } from '../swipe_engine'
import {
    ACTION_WIDTH,
    armAt,
    armed,
    dragOffset,
    FULL_SWIPE,
    openOffset,
    releaseOf,
    type SwipeSpec,
    slotsOf,
} from '../swipe_geometry'

const WIDTH = 390
const SPEC: SwipeSpec = {
    width: WIDTH,
    leading: { count: 1, fullSwipe: true },
    trailing: { count: 3, fullSwipe: true },
}

describe('swipe geometry', () => {
    it('drags 1:1, never toward a side without actions, and bands past a side that cannot be full-swiped', () => {
        expect(dragOffset(SPEC, 0, -120)).toBe(-120)
        expect(dragOffset(SPEC, -100, 30)).toBe(-70)
        expect(dragOffset(SPEC, 0, -1000)).toBe(-WIDTH)
        const noLeading = { ...SPEC, leading: { count: 0, fullSwipe: false } }
        expect(dragOffset(noLeading, 0, 80)).toBe(0)
        const noFull = { ...SPEC, trailing: { count: 2, fullSwipe: false } }
        const open = -2 * ACTION_WIDTH
        const past = dragOffset(noFull, 0, open - 100)
        expect(past).toBeLessThan(open)
        expect(past).toBeGreaterThan(open - 48)
    })

    it('opens each side at its actions’ width, and arms past FULL_SWIPE with hysteresis', () => {
        expect(openOffset(SPEC, 'trailing')).toBe(-3 * ACTION_WIDTH)
        expect(openOffset(SPEC, 'leading')).toBe(ACTION_WIDTH)
        const at = armAt(SPEC, 'trailing')
        // past 60 % of the width and past the open width by 3/4 of an action
        expect(at).toBe(
            Math.max(WIDTH * FULL_SWIPE, 3 * ACTION_WIDTH + 0.75 * ACTION_WIDTH)
        )
        // a narrow row still rests open without arming
        const narrow = { ...SPEC, width: 353 }
        expect(armAt(narrow, 'trailing')).toBeGreaterThan(3 * ACTION_WIDTH)
        expect(armed(narrow, -3 * ACTION_WIDTH, false)).toBe(false)
        expect(armed(SPEC, -(at - 1), false)).toBe(false)
        expect(armed(SPEC, -(at + 1), false)).toBe(true)
        // back inside by less than the hysteresis: still armed
        expect(armed(SPEC, -(at - 8), true)).toBe(true)
        expect(armed(SPEC, -(at - 13), true)).toBe(false)
    })

    it('a lift performs when armed, else opens where the projected rest passes half the open width', () => {
        expect(releaseOf(SPEC, -300, 0, true)).toEqual({
            kind: 'perform',
            side: 'trailing',
        })
        expect(releaseOf(SPEC, -60, 0, false)).toEqual({ kind: 'close' })
        expect(releaseOf(SPEC, -120, 0, false)).toEqual({
            kind: 'open',
            side: 'trailing',
        })
        // 60 px and a flick of 1000 px/s coasts 100 px further (0.99 per ms)
        expect(releaseOf(SPEC, -60, -1000, false)).toEqual({
            kind: 'open',
            side: 'trailing',
        })
        // a flick back from open closes
        expect(releaseOf(SPEC, -200, 1500, false)).toEqual({ kind: 'close' })
    })

    it('shares the reveal evenly; the armed outermost action grows over the others to cover it', () => {
        const even = slotsOf(3, 222, 0)
        expect(even.map((s) => s.start)).toEqual([0, 74, 148])
        expect(even.map((s) => s.width)).toEqual([74, 74, 74])
        const full = slotsOf(3, 300, 1)
        expect(full[2]).toEqual({ start: 0, width: 300, label: 0 })
        const half = slotsOf(3, 300, 0.5)
        expect(half[2]!.start).toBeCloseTo(100)
        expect(half[0]!.width).toBeCloseTo(100)
    })
})

function elements(): SwipeRowElements {
    const make = () => document.createElement('div')
    const action = () => {
        const button = make()
        const label = make()
        label.dataset.swipeLabel = ''
        button.append(label)
        return button
    }
    return {
        root: make(),
        content: make(),
        leading: make(),
        trailing: make(),
        leadingActions: [action()],
        trailingActions: [action(), action(), action()],
    }
}

function setup(destructive = true) {
    const mc = createManualClock()
    const shown: (string | null)[] = []
    const engine = new SwipeRowEngine({
        clock: mc.clock,
        onShown: (side) => shown.push(side),
    })
    const el = elements()
    engine.configure(
        { count: 1, fullSwipe: true, destructive: false },
        { count: 3, fullSwipe: true, destructive }
    )
    engine.resize(WIDTH)
    engine.attach(el)
    const drawn = () =>
        Number(/translate3d\(([-\d.e]+)px/.exec(el.content.style.transform)![1])
    return { mc, engine, el, drawn, shown }
}

afterEach(() => vi.restoreAllMocks())

describe('SwipeRowEngine', () => {
    it('follows the finger 1:1 and draws each frame from the clock, reading no layout', () => {
        const { mc, engine, drawn } = setup()
        const reads = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
        engine.grab()
        for (let i = 1; i <= 10; i++) {
            engine.drag(-10 * i)
            mc.frame(16)
            expect(drawn()).toBe(-10 * i)
        }
        expect(reads).not.toHaveBeenCalled()
    })

    it('a release carries its velocity into the spring and rests open on the trailing actions', () => {
        const { mc, engine, drawn, el } = setup()
        engine.grab()
        engine.drag(-120)
        const decision = engine.release(-400)
        expect(decision).toEqual({ kind: 'open', side: 'trailing' })
        // at the release instant the content moves on at the finger's speed
        expect(engine.x.velocityAt(engine.now)).toBe(-400)
        mc.frame(16)
        expect(drawn()).toBeLessThan(-120)
        mc.frames(90, 16)
        expect(drawn()).toBeCloseTo(-3 * ACTION_WIDTH, 1)
        expect(el.root.dataset.open).toBe('right')
        // the side's box is clipped to the reveal
        expect(el.trailing.style.clipPath).toBe(
            `inset(0 0 0 ${WIDTH - 3 * ACTION_WIDTH}px)`
        )
    })

    it('a touch on a moving row catches it where it is drawn: no jump, the drag goes on from there', () => {
        const { mc, engine, drawn } = setup()
        engine.open('trailing')
        mc.frames(4, 16)
        const moving = drawn()
        expect(moving).toBeLessThan(0)
        expect(moving).toBeGreaterThan(-3 * ACTION_WIDTH)
        engine.grab()
        mc.frame(16)
        expect(drawn()).toBe(moving)
        engine.drag(20)
        mc.frame(16)
        expect(drawn()).toBe(moving + 20)
    })

    it('past FULL_SWIPE the outermost action covers the reveal; the lift performs it and a destructive one stays off the row', () => {
        const { mc, engine, drawn, el } = setup(true)
        engine.grab()
        engine.drag(-(armAt(SPEC, 'trailing') + 20))
        mc.frames(30, 16)
        const outer = el.trailingActions[2]!
        // its slot starts at the inner edge: the row's left + the hidden part
        const hidden = WIDTH - (armAt(SPEC, 'trailing') + 20)
        expect(outer.style.transform).toBe(`translate3d(${hidden}px, 0, 0)`)
        expect(engine.release(-800)).toEqual({
            kind: 'perform',
            side: 'trailing',
        })
        mc.frames(90, 16)
        expect(drawn()).toBeCloseTo(-WIDTH, 1)
        mc.frames(30, 16)
        expect(drawn()).toBeCloseTo(-WIDTH, 1)
    })

    it('a command retarget keeps the content’s value and velocity: a key, a tap on an action, the group (mutation: row-command-zero-velocity)', () => {
        const { mc, engine } = setup()
        engine.open('trailing')
        mc.frames(4, 16)
        const before = stateOf(engine.x, engine.now)
        expect(before.velocity).toBeLessThan(-100)
        engine.close()
        const after = stateOf(engine.x, engine.now)
        expect(after.value).toBeCloseTo(before.value, 9)
        expect(after.velocity).toBeCloseTo(before.velocity, 6)
        mc.frame(16)
        expect(engine.offset).toBeLessThan(before.value)
        // the opposite side, and a performed action, from a moving row
        mc.frames(3, 16)
        const moving = stateOf(engine.x, engine.now)
        engine.open('leading')
        expect(engine.x.velocityAt(engine.now)).toBeCloseTo(moving.velocity, 6)
        mc.frames(3, 16)
        const opening = stateOf(engine.x, engine.now)
        engine.perform('leading')
        expect(engine.x.velocityAt(engine.now)).toBeCloseTo(opening.velocity, 6)
        // a release keeps the finger's velocity, zero included
        engine.grab()
        engine.drag(-40)
        engine.release(0)
        expect(engine.x.velocityAt(engine.now)).toBe(0)
        engine.dispose()
    })

    it('a performed non-destructive action returns the content to rest', () => {
        const { mc, engine, drawn } = setup(false)
        engine.grab()
        engine.drag(-(armAt(SPEC, 'trailing') + 20))
        engine.release(0)
        mc.frames(120, 16)
        expect(drawn()).toBeCloseTo(0, 1)
    })

    it('reports the shown side when it changes, not every frame', () => {
        const { mc, engine, shown } = setup()
        engine.grab()
        engine.drag(-30)
        engine.drag(-60)
        engine.drag(20)
        mc.frame(16)
        engine.release(0)
        mc.frames(60, 16)
        expect(shown).toEqual(['trailing', 'leading', null])
    })

    it('reduced motion: the content moves on a 0.2 s tween and the expansion is instant', () => {
        const { mc, engine, drawn } = setup()
        mc.setReducedMotion(true)
        engine.open('trailing')
        mc.frames(13, 16)
        expect(drawn()).toBeCloseTo(-3 * ACTION_WIDTH, 5)
    })
})

describe('SwipeRowEngine destructive departures (N4-J-003)', () => {
    it('Trash while the row closes keeps its value and velocity, even heading the other way, then leaves the row', () => {
        const { mc, engine, drawn } = setup()
        engine.open('trailing')
        mc.frames(60, 16)
        engine.close()
        mc.frames(4, 16)
        const before = stateOf(engine.x, engine.now)
        expect(before.velocity).toBeGreaterThan(100)
        engine.perform('trailing')
        const after = stateOf(engine.x, engine.now)
        expect(after.value).toBeCloseTo(before.value, 9)
        expect(after.velocity).toBeCloseTo(before.velocity, 6)
        // a frame on it is still moving right, then the spring takes it off
        mc.frame(16)
        expect(drawn()).toBeGreaterThan(before.value)
        mc.frames(120, 16)
        expect(drawn()).toBeCloseTo(-WIDTH, 3)
        expect(engine.isPerforming).toBe(true)
        engine.dispose()
    })

    it('a destructive leading action over a closing row keeps its velocity the same way', () => {
        const { mc, engine, drawn } = setup()
        engine.configure(
            { count: 1, fullSwipe: true, destructive: true },
            { count: 3, fullSwipe: true, destructive: false }
        )
        engine.open('leading')
        mc.frames(60, 16)
        engine.close()
        mc.frames(4, 16)
        const before = stateOf(engine.x, engine.now)
        expect(before.velocity).toBeLessThan(-100)
        engine.perform('leading')
        const after = stateOf(engine.x, engine.now)
        expect(after.value).toBeCloseTo(before.value, 9)
        expect(after.velocity).toBeCloseTo(before.velocity, 6)
        mc.frames(120, 16)
        expect(drawn()).toBeCloseTo(WIDTH, 3)
        engine.dispose()
    })

    it.each([
        0, -900, 400,
    ])('a full-swipe lift performs Trash with the finger’s velocity as given (%s px/s)', (velocity) => {
        const { engine } = setup()
        engine.grab()
        engine.drag(-WIDTH * 0.9)
        expect(engine.release(velocity)).toEqual({
            kind: 'perform',
            side: 'trailing',
        })
        expect(stateOf(engine.x, engine.now)).toEqual({
            value: -WIDTH * 0.9,
            velocity,
        })
        engine.dispose()
    })
})
