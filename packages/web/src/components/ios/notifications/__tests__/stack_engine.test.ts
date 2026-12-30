// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createManualClock } from '../../../../../../core/src/testing/index'
import { type CardElements, StackEngine } from '../stack_engine'
import { STACK, stackLayout } from '../stack_geometry'

const W = 340
const HEIGHTS = [84, 64, 104, 84, 84]
const IDS = ['a', 'b', 'c', 'd', 'e']

let manual: ReturnType<typeof createManualClock>
let host: HTMLDivElement
let engine: StackEngine
let cleared: string[][]
let scroller: HTMLDivElement
let space: HTMLDivElement
let header: HTMLDivElement
const elements = new Map<string, CardElements>()

/** A card's elements as the bed renders them; jsdom has no layout, so sizes ride on data-w/h. */
function card(id: string, height: number): CardElements {
    const make = () => document.createElement('div')
    const e = {
        card: make(),
        glass: make(),
        tint: make(),
        content: make(),
        actions: row(),
    }
    e.card.dataset.w = String(W)
    e.card.dataset.h = String(height)
    e.card.append(e.glass, e.tint, e.content)
    space.append(e.actions, e.card)
    elements.set(id, e)
    return e
}

function mount(ids = IDS, heights = HEIGHTS) {
    ids.forEach((id, i) => {
        engine.register(id, card(id, heights[i]!))
    })
}

const pose = (id: string) => engine.pose(id)!
/** The translate a card's transform was last written with. */
function drawn(id: string) {
    const m =
        /translate3d\((-?[\d.]+)px,(-?[\d.]+)px,0\) scale\(([\d.]+)\)/.exec(
            elements.get(id)!.card.style.transform
        )
    if (!m) throw new Error(`no transform on ${id}`)
    return { x: Number(m[1]), y: Number(m[2]), scale: Number(m[3]) }
}
const opacity = (el: HTMLElement) => Number(el.style.opacity || 0)
/** The fade of a row's materials: each has it by itself, the row has none. */
const fade = (el: HTMLElement) => {
    expect(el.style.opacity).toBe('')
    return opacity(el.children[0] as HTMLElement)
}
/** A row of one material. */
const row = () => {
    const el = document.createElement('div')
    el.append(document.createElement('button'))
    return el
}

/** Lets the promises that are due settle. */
async function told() {
    for (let i = 0; i < 8; i++) await Promise.resolve()
}

/** Steps 120 Hz frames for `seconds`, sampling after each. */
async function run<T>(
    seconds: number,
    sample: () => T = () => undefined as T
): Promise<T[]> {
    const out: T[] = []
    for (let i = 0; i < Math.round(seconds * 120); i++) {
        manual.frame(1000 / 120)
        // whoever waits for an end is told before the frame is shown
        await told()
        out.push(sample())
    }
    return out
}

beforeEach(() => {
    manual = createManualClock()
    host = document.createElement('div')
    scroller = document.createElement('div')
    space = document.createElement('div')
    header = row()
    space.append(header)
    scroller.append(space)
    host.append(scroller)
    document.body.append(host)
    elements.clear()
    cleared = []
    engine = new StackEngine({
        clock: manual.clock,
        onCleared: (ids) => cleared.push([...ids]),
    })
    engine.attach({ scroller, space, header })
})
afterEach(() => {
    engine.dispose()
    host.remove()
})

describe('StackEngine layout', () => {
    it('lands the first layout at once, collapsed, and sleeps', () => {
        mount()
        engine.arrange(IDS, false, { instant: true })
        const layout = stackLayout(HEIGHTS, false)
        IDS.forEach((id, i) => {
            expect(pose(id)).toMatchObject({ ...layout.poses[i], x: 0 })
            expect(drawn(id).y).toBeCloseTo(layout.poses[i]!.y, 2)
        })
        expect(space.style.height).toBe(`${layout.height}px`)
        // Only the front card takes input; the header is hidden and out of the way.
        expect(
            IDS.map((id) => elements.get(id)!.card.hasAttribute('inert'))
        ).toEqual([false, true, true, true, true])
        expect(
            IDS.map((id) => Number(elements.get(id)!.card.style.zIndex))
        ).toEqual([5, 4, 3, 2, 1])
        expect(header.style.pointerEvents).toBe('none')
        expect(header.hasAttribute('inert')).toBe(true)
        manual.frame(16)
        expect(manual.clock.size).toBe(0)
    })

    it('expands with a short cascade on the layout spring, the header following', async () => {
        mount()
        engine.arrange(IDS, false, { instant: true })
        engine.arrange(IDS, true)
        const to = stackLayout(HEIGHTS, true).poses
        const from = stackLayout(HEIGHTS, false).poses
        manual.frame(1000 / 120)
        const progress = (id: string, i: number) =>
            (pose(id).y - from[i]!.y) / (to[i]!.y - from[i]!.y)
        // The front card leaves first; each card behind starts a little later.
        expect(progress('a', 0)).toBeGreaterThan(0)
        expect(progress('e', 4)).toBe(0)
        const ys = await run(1.2, () => pose('c').y)
        expect(Math.max(...ys)).toBeGreaterThan(to[2]!.y) // the spring's small overshoot
        IDS.forEach((id, i) => {
            expect(pose(id).y).toBeCloseTo(to[i]!.y, 1)
            expect(pose(id)).toMatchObject({ scale: 1, content: 1, glass: 1 })
            expect(elements.get(id)!.card.hasAttribute('inert')).toBe(false)
        })
        expect(fade(header)).toBe(1)
        expect(header.style.opacity).toBe('')
        expect(header.style.pointerEvents).toBe('auto')
        expect(manual.clock.size).toBe(0)
    })

    it('collapsing a scrolled list scrolls to the top without moving a card on screen', () => {
        mount()
        engine.arrange(IDS, true, { instant: true })
        scroller.scrollTop = 120
        // jsdom keeps scrollTop as written.
        expect(scroller.scrollTop).toBe(120)
        const before = IDS.map((id) => pose(id).y - 120)
        engine.arrange(IDS, false)
        expect(scroller.scrollTop).toBe(0)
        IDS.forEach((id, i) => {
            expect(pose(id).y).toBeCloseTo(before[i]!, 6)
        })
    })

    it('a remounted card keeps its state; a card that leaves the order leaves the engine', () => {
        mount()
        engine.arrange(IDS, true, { instant: true })
        const y = pose('c').y
        // StrictMode re-runs the card's effect with new or the same elements.
        engine.register('c', elements.get('c')!)
        expect(pose('c').y).toBe(y)
        engine.arrange(['a', 'b', 'd', 'e'], true)
        expect(engine.pose('c')).toBeNull()
    })

    it('a new card drops in from above with a little overshoot and fades in', async () => {
        mount(IDS.slice(1), HEIGHTS.slice(1))
        engine.arrange(IDS.slice(1), true, { instant: true })
        engine.register('a', card('a', HEIGHTS[0]!))
        engine.arrange(IDS, true, { arriving: ['a'] })
        const rest = stackLayout(HEIGHTS, true).poses[0]!.y
        expect(pose('a').y).toBeCloseTo(rest - 34, 6)
        expect(pose('a').glass).toBe(0)
        const ys = await run(1.5, () => pose('a').y)
        expect(Math.max(...ys)).toBeGreaterThan(rest)
        expect(pose('a')).toMatchObject({ scale: 1, glass: 1, content: 1 })
        expect(pose('a').y).toBeCloseTo(rest, 1)
    })
})

describe('StackEngine swipe', () => {
    beforeEach(() => {
        mount()
        engine.arrange(IDS, true, { instant: true })
    })

    it('follows the finger 1:1 from where the drag began, drawn at once', () => {
        engine.grab('b')
        engine.drag('b', -40)
        expect(pose('b').x).toBe(-40)
        expect(drawn('b').x).toBe(-40)
        // The neighbours do not move.
        expect(pose('a').x).toBe(0)
        expect(pose('c').x).toBe(0)
        engine.drag('b', 30)
        expect(pose('b').x).toBeGreaterThan(0)
        expect(pose('b').x).toBeLessThan(30)
    })

    it('opens on the actions past half of them, and the actions grow in with the card', async () => {
        engine.grab('b')
        engine.drag('b', -100)
        const actions = elements.get('b')!.actions
        expect(fade(actions)).toBeCloseTo(100 / STACK.actions, 2)
        engine.release('b', 0)
        await run(1)
        expect(pose('b').x).toBeCloseTo(-STACK.actions, 1)
        expect(engine.isOpen('b')).toBe(true)
        expect(fade(actions)).toBe(1)
        // Taking another card closes the open one.
        engine.grab('c')
        engine.release('c', 0)
        await run(1)
        expect(engine.isOpen('b')).toBe(false)
        expect(pose('b').x).toBeCloseTo(0, 1)
        expect(manual.clock.size).toBe(0)
    })

    it('taking an open card again drags on from where it rests, not from rest', async () => {
        engine.reveal('b')
        await run(1)
        expect(pose('b').x).toBeCloseTo(-STACK.actions, 1)
        engine.grab('b')
        engine.drag('b', 20)
        expect(pose('b').x).toBeCloseTo(-STACK.actions + 20, 1)
        engine.drag('b', -30)
        expect(pose('b').x).toBeCloseTo(-STACK.actions - 30, 1)
    })

    it('a command retarget keeps each card’s value and velocity (mutation: command-zero-velocity)', async () => {
        engine.reveal('b')
        await run(4 / 120)
        const before = pose('b')
        expect(before.vx).toBeLessThan(-100)
        engine.close('b')
        const after = pose('b')
        expect(after.x).toBeCloseTo(before.x, 9)
        expect(after.vx).toBeCloseTo(before.vx, 6)
        // still heading left for a moment, then home on the spring
        manual.frame(1000 / 120)
        expect(pose('b').x).toBeLessThan(before.x)
        await run(1)
        expect(pose('b').x).toBeCloseTo(0, 1)
        // and the other way: a reveal over a closing card
        engine.reveal('b')
        await run(1)
        engine.close('b')
        await run(3 / 120)
        const closing = pose('b')
        engine.reveal('b')
        expect(pose('b').vx).toBeCloseTo(closing.vx, 6)
    })

    it('a release carries the release velocity into the settle', () => {
        engine.grab('b')
        engine.drag('b', -60)
        engine.release('b', 300)
        manual.frame(1000 / 120)
        // Moving right at once, from where the finger lifted.
        expect(pose('b').x).toBeGreaterThan(-60 + 300 / 120 / 2)
    })

    it('clears with the release velocity; the cards below close up at once; the DOM may go when it lands', async () => {
        const expanded = stackLayout(HEIGHTS, true)
        const after = stackLayout([84, 104, 84, 84], true)
        engine.grab('b')
        engine.drag('b', -120)
        engine.release('b', -1600)
        // Below: retargeted now, not after the flight.
        manual.frame(1000 / 120)
        expect(pose('c').y).toBeLessThan(expanded.poses[2]!.y)
        // The content box keeps its height while the card flies.
        expect(space.style.height).toBe(`${expanded.height}px`)
        expect(elements.get('b')!.card.hasAttribute('inert')).toBe(true)
        const xs = await run(1.2, () => pose('b').x)
        expect(xs[0]!).toBeLessThan(-120 - 1600 / 120 / 2)
        // Monotone to the left (critically damped: no swing back).
        for (let i = 1; i < xs.length; i++)
            expect(xs[i]!).toBeLessThanOrEqual(xs[i - 1]! + 1e-9)
        expect(cleared).toEqual([['b']])
        expect(pose('c').y).toBeCloseTo(after.poses[1]!.y, 1)
        // The bed drops the card from the order: the content box shrinks.
        engine.arrange(['a', 'c', 'd', 'e'], true)
        expect(space.style.height).toBe(`${after.height}px`)
        // Nothing left to move: the next frame lets go of the clock.
        manual.frame(16)
        expect(manual.clock.size).toBe(0)
    })

    it('Clear All sweeps every card off to the right, one after another', async () => {
        engine.clearAll()
        manual.frame(1000 / 120)
        await run(0.05)
        expect(pose('a').x).toBeGreaterThan(pose('e').x)
        expect(pose('e').x).toBeGreaterThanOrEqual(0)
        await run(2)
        expect(cleared.flat().sort()).toEqual(IDS)
        expect(fade(header)).toBe(0)
        expect(header.style.opacity).toBe('')
        expect(header.hasAttribute('inert')).toBe(true)
    })
})

describe('StackEngine collapsed stack', () => {
    beforeEach(() => {
        mount()
        engine.arrange(IDS, false, { instant: true })
    })

    it('swipes as one: the front card moves every card of the stack', async () => {
        engine.grab('a')
        engine.drag('a', -50)
        for (const id of IDS) expect(pose(id).x).toBe(-50)
        engine.release('a', -1600)
        await run(1.5)
        expect(cleared.flat().sort()).toEqual(IDS)
    })

    it('clips the rear cards to what the card in front leaves uncovered; the list clips nothing', async () => {
        const rear = elements.get('b')!
        expect(rear.glass.style.clipPath).toMatch(/^path\('M0 [\d.]+/)
        expect(rear.tint.style.clipPath).toBe(rear.glass.style.clipPath)
        expect(rear.content.style.clipPath).toBe(rear.glass.style.clipPath)
        expect(elements.get('a')!.glass.style.clipPath).toBe('')
        engine.arrange(IDS, true)
        await run(1.5)
        for (const id of IDS)
            expect(elements.get(id)!.glass.style.clipPath).toBe('')
    })

    it('never writes opacity on the card that holds the material', async () => {
        engine.arrange(IDS, true)
        await run(0.2)
        engine.grab('c')
        engine.drag('c', -90)
        engine.release('c', -2000)
        await run(1.5)
        for (const id of IDS) {
            expect(elements.get(id)!.card.style.opacity).toBe('')
        }
    })
})

describe('StackEngine reduced motion and lifetime', () => {
    it('reduced motion: everything lands in a 0.2 s fade, a new card does not drop', async () => {
        manual.setReducedMotion(true)
        mount()
        engine.arrange(IDS, false, { instant: true })
        engine.arrange(IDS, true)
        await run(0.21)
        const to = stackLayout(HEIGHTS, true).poses
        IDS.forEach((id, i) => {
            expect(pose(id).y).toBeCloseTo(to[i]!.y, 6)
        })
        manual.frame(16)
        expect(manual.clock.size).toBe(0)
    })

    it('dispose leaves no subscription and draws nothing after', () => {
        mount()
        engine.arrange(IDS, false, { instant: true })
        engine.arrange(IDS, true)
        manual.frame(16)
        expect(manual.clock.size).toBeGreaterThan(0)
        const before = elements.get('c')!.card.style.transform
        engine.dispose()
        expect(manual.clock.size).toBe(0)
        manual.frames(10)
        expect(elements.get('c')!.card.style.transform).toBe(before)
    })
})

describe('StackEngine departures (A-RJ-003)', () => {
    it.each([
        true,
        false,
    ])('a Clear command over a moving card keeps its value and velocity (expanded: %s), and the next frame goes on from there', async (expanded) => {
        mount()
        engine.arrange(IDS, expanded, { instant: true })
        const id = expanded ? 'b' : 'a'
        engine.reveal(id)
        await run(4 / 120)
        const before = pose(id)
        expect(before.vx).toBeLessThan(-100)
        engine.clear(id)
        const after = pose(id)
        expect(after.x).toBeCloseTo(before.x, 9)
        expect(after.vx).toBeCloseTo(before.vx, 6)
        // still heading left as it was: a frame on, past where it was
        manual.frame(1000 / 120)
        expect(pose(id).x).toBeLessThan(before.x)
        await run(2)
        expect(cleared.flat()).toContain(id)
    })

    it('Clear All over moving cards: every card, the first leg and the delayed ones, goes on from its value and velocity', async () => {
        mount()
        engine.arrange(IDS, true, { instant: true })
        engine.reveal('a')
        await run(2 / 120)
        engine.reveal('d')
        await run(3 / 120)
        const before = new Map(IDS.map((id) => [id, pose(id)]))
        // 'a' leads the sweep (no delay), 'd' waits for its turn
        expect(before.get('a')!.vx).toBeLessThan(-50)
        expect(before.get('d')!.vx).toBeLessThan(-50)
        engine.clearAll()
        for (const id of IDS) {
            const after = pose(id)
            expect(after.x, id).toBeCloseTo(before.get(id)!.x, 9)
            expect(after.vx, id).toBeCloseTo(before.get(id)!.vx, 6)
        }
        // both sweep right but first carry their leftward speed
        manual.frame(1000 / 120)
        expect(pose('a').x).toBeLessThan(before.get('a')!.x)
        expect(pose('d').x).toBeLessThan(before.get('d')!.x)
        await run(3)
        expect(cleared.flat().sort()).toEqual(IDS)
    })

    it.each([
        -900, 0, 200,
    ])('a release that clears starts the flight with the finger’s velocity as given (%s px/s)', async (velocity) => {
        mount()
        engine.arrange(IDS, true, { instant: true })
        engine.grab('b')
        engine.drag('b', -300)
        engine.release('b', velocity)
        expect(pose('b').vx).toBeCloseTo(velocity, 9)
        await run(2)
        expect(cleared).toEqual([['b']])
    })
})
