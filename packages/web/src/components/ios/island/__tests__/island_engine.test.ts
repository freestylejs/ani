// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createManualClock } from '../../../../../../core/src/testing/index'
import { IslandEngine, type LayerInput, measureLayer } from '../island_engine'
import {
    type LayerKind,
    type Presentation,
    restShape,
} from '../island_geometry'
import { ISLAND_MOTION, ISLAND_METRICS as M } from '../island_tables'

const W = 353
const NS = 'http://www.w3.org/2000/svg'

let manual: ReturnType<typeof createManualClock>
let host: HTMLDivElement
let engine: IslandEngine
let gone: string[]
let longPresses: number

function surface() {
    const svg = document.createElementNS(NS, 'svg') as SVGSVGElement
    const path = () => {
        const p = document.createElementNS(NS, 'path') as SVGPathElement
        svg.append(p)
        return p
    }
    const content = document.createElement('div')
    const shadow = document.createElement('div')
    host.append(svg, content, shadow)
    return { svg, pill: path(), bubble: path(), neck: path(), content, shadow }
}

/** A layer element with sized slots, as the bed renders it. */
function layer(
    key: string,
    kind: LayerKind,
    slots: Record<string, [number, number]>
): LayerInput {
    const element = document.createElement('div')
    element.dataset.layer = key
    for (const [name, [w, h]] of Object.entries(slots)) {
        const slot = document.createElement('span')
        slot.dataset.slot = name
        slot.dataset.w = String(w)
        slot.dataset.h = String(h)
        element.append(slot)
    }
    host.querySelector('div')!.append(element)
    return { key, kind, element }
}

const TIMER = { leading: [23, 23], trailing: [42, 22] } as Record<
    string,
    [number, number]
>
const MUSIC = { leading: [23, 23], trailing: [18, 18] } as Record<
    string,
    [number, number]
>
const CARD = {
    leading: [200, 52],
    trailing: [26, 24],
    bottom: [280, 72],
} as Record<string, [number, number]>

function present(
    presentation: Presentation,
    layers: LayerInput[],
    o: { swap?: boolean; alert?: boolean; instant?: boolean } = {}
) {
    const main = layers.find((l) => l.kind !== 'bubble')
    const bubble = layers.find((l) => l.kind === 'bubble')
    const shape = restShape(
        presentation,
        {
            main: main ? measureLayer(main.element).sizes : {},
            ...(bubble ? { bubble: measureLayer(bubble.element).sizes } : {}),
        },
        W
    )
    engine.present(
        {
            presentation,
            shape,
            layers,
            swap: o.swap ?? false,
            alert: o.alert ?? false,
        },
        { instant: o.instant ?? false }
    )
    return shape
}

/** The clock's time, in seconds. */
const now = () => manual.clock.now() / 1000

/** Lets the promises that are due settle. */
async function told() {
    for (let i = 0; i < 8; i++) await Promise.resolve()
}

/** Steps 120 Hz frames for `seconds`, sampling after each. */
async function run<T>(seconds: number, sample: () => T): Promise<T[]> {
    const out: T[] = []
    const frames = Math.round(seconds * 120)
    for (let i = 0; i < frames; i++) {
        manual.frame(1000 / 120)
        // whoever waits for an end is told before the frame is shown
        await told()
        out.push(sample())
    }
    return out
}

const slotOf = (l: LayerInput, name: string) =>
    l.element.querySelector<HTMLElement>(`[data-slot="${name}"]`)!
const opacity = (el: HTMLElement) => Number(el.style.opacity || 0)

beforeEach(() => {
    manual = createManualClock()
    host = document.createElement('div')
    host.append(document.createElement('div'))
    document.body.append(host)
    gone = []
    longPresses = 0
    engine = new IslandEngine({
        clock: manual.clock,
        screenWidth: W,
        onLayerGone: (key) => gone.push(key),
        onLongPress: () => {
            longPresses += 1
        },
    })
    engine.attach(surface())
    manual.frame(16)
})
afterEach(() => {
    engine.dispose()
    host.remove()
})

describe('IslandEngine', () => {
    it('appears from idle: the outline grows on the fitted spring and the content fades in', async () => {
        const timer = layer('timer', 'compact', TIMER)
        const shape = present('compact', [timer])
        expect(engine.transition).toBe('appear')
        expect(opacity(slotOf(timer, 'leading'))).toBe(0)
        await run(1.5, () => 0)
        const pose = engine.pose()
        expect(pose.left.value).toBeCloseTo(shape.left, 1)
        expect(pose.right.value).toBeCloseTo(shape.right, 1)
        expect(opacity(slotOf(timer, 'leading'))).toBeCloseTo(1, 3)
        expect(host.querySelector('path')!.getAttribute('d')).toMatch(/^M /)
    })

    it('content is clipped concentric with the outline and draws filter none at rest', async () => {
        const card = layer('card', 'expanded', CARD)
        present('expanded', [card])
        await run(2, () => 0)
        for (const el of card.element.querySelectorAll<HTMLElement>(
            '[data-slot]'
        )) {
            expect(el.style.filter).toBe('none')
            expect(el.style.willChange).toBe('transform, opacity')
        }
    })

    it('a collapse heads for the idle shape, turns, and lifts its top on the way', async () => {
        const card = layer('card', 'expanded', CARD)
        present('expanded', [card], { instant: true })
        const timer = layer('timer', 'compact', TIMER)
        const shape = present('compact', [timer])
        expect(engine.transition).toBe('collapse')
        const turn = ISLAND_MOTION.viaIdle.collapse
        const sent = now()
        const samples = await run(1.2, () => ({
            t: now() - sent,
            pose: engine.pose(),
        }))
        const before = samples.filter((s) => s.t < turn + 1e-6)
        // until the turn the edges aim at idle (inside the compact target)
        const narrowest = Math.min(
            ...before.map((s) => s.pose.right.value - s.pose.left.value)
        )
        expect(narrowest).toBeLessThan(shape.right - shape.left)
        // the top lifted above its rest at some frame
        expect(Math.min(...samples.map((s) => s.pose.top.value))).toBeLessThan(
            M.top - 0.5
        )
        const last = samples[samples.length - 1]!.pose
        expect(last.right.value).toBeCloseTo(shape.right, 0)
    })

    it('the corner never pops: its change per 120 Hz frame stays bounded through expand and collapse', async () => {
        const music = layer('music', 'compact', MUSIC)
        present('compact', [music], { instant: true })
        const card = layer('card', 'expanded', CARD)
        present('expanded', [card])
        const radii = [
            engine.pose().radius.value,
            ...(await run(1, () => engine.pose().radius.value)),
        ]
        present('compact', [layer('music2', 'compact', MUSIC)])
        radii.push(...(await run(1, () => engine.pose().radius.value)))
        let worst = 0
        for (let i = 1; i < radii.length; i++)
            worst = Math.max(worst, Math.abs(radii[i]! - radii[i - 1]!))
        // the corner spans 18.4 to 47.9: a pop would be one frame of ~30 px
        expect(worst).toBeLessThan(2.5)
    })

    it('never shows an empty island: while the content changes some slot stays visible each frame', async () => {
        const timer = layer('timer', 'compact', TIMER)
        present('compact', [timer], { instant: true })
        const music = layer('music', 'compact', MUSIC)
        present('compact', [music])
        expect(engine.transition).toBe('resize')
        const shown = await run(0.8, () =>
            Math.max(
                ...[timer, music].flatMap((l) =>
                    ['leading', 'trailing'].map((n) => opacity(slotOf(l, n)))
                )
            )
        )
        expect(Math.min(...shown)).toBeGreaterThan(0.05)
    })

    it('a leaving layer is reported gone once settled, never while it can come back', async () => {
        const timer = layer('timer', 'compact', TIMER)
        present('compact', [timer], { instant: true })
        present('compact', [layer('music', 'compact', MUSIC)])
        await run(0.05, () => 0)
        expect(gone).toEqual([])
        await run(1.5, () => 0)
        expect(gone).toEqual(['timer'])
        expect(engine.layerDirection('timer')).toBeNull()
    })

    it('a reversed layer carries what it drew: no opacity or blur jump between frames', async () => {
        const timer = layer('timer', 'compact', TIMER)
        present('compact', [timer], { instant: true })
        const music = layer('music', 'compact', MUSIC)
        present('compact', [music])
        const before = await run(0.06, () => engine.look('timer', 'leading')!)
        present('compact', [timer])
        const after = await run(0.6, () => engine.look('timer', 'leading')!)
        const seq = [...before, ...after]
        for (let i = 1; i < seq.length; i++) {
            expect(
                Math.abs(seq[i]!.opacity - seq[i - 1]!.opacity)
            ).toBeLessThan(0.2)
            expect(Math.abs(seq[i]!.blur - seq[i - 1]!.blur)).toBeLessThan(1.5)
        }
        expect(engine.layerDirection('timer')).toBe('in')
        expect(seq[seq.length - 1]!.opacity).toBeGreaterThan(0.95)
    })

    it('a press swells from touch-down; a tap turns back at tapReturn', async () => {
        const music = layer('music', 'compact', MUSIC)
        present('compact', [music], { instant: true })
        const width0 = (p = engine.pose()) => p.right.value - p.left.value
        const rest = width0()
        engine.pressDown(true)
        await run(0.05, () => 0)
        engine.pressEnded()
        const widths = await run(1.2, () => ({ t: now(), w: width0() }))
        const peak = widths.reduce((a, b) => (b.w > a.w ? b : a))
        expect(peak.w).toBeGreaterThan(rest)
        // the swell turns back at 0.22 s after touch-down, not at the lift
        expect(peak.t).toBeGreaterThan(ISLAND_MOTION.press.tapReturn - 0.06)
        expect(widths[widths.length - 1]!.w).toBeCloseTo(rest, 1)
        expect(longPresses).toBe(0)
    })

    it('a decided long press expands at longPress after touch-down, even if the finger lifted', async () => {
        const music = layer('music', 'compact', MUSIC)
        present('compact', [music], { instant: true })
        const down = now()
        engine.pressDown(true)
        await run(0.1, () => 0)
        engine.pressDecided()
        engine.pressEnded()
        let at = Number.NaN
        for (let i = 0; i < 60 && longPresses === 0; i++) {
            manual.frame(1000 / 120)
            if (longPresses) at = now()
        }
        expect(longPresses).toBe(1)
        expect(at - down).toBeGreaterThanOrEqual(ISLAND_MOTION.longPress - 1e-9)
        expect(at - down).toBeLessThan(ISLAND_MOTION.longPress + 1 / 120 + 1e-9)
    })

    it('a swell folds into the press expansion: every outline channel keeps value and velocity', async () => {
        const music = layer('music', 'compact', MUSIC)
        present('compact', [music], { instant: true })
        engine.pressDown(true)
        await run(0.1, () => 0)
        engine.pressDecided()
        for (let i = 0; i < 60 && longPresses === 0; i++)
            manual.frame(1000 / 120)
        expect(longPresses).toBe(1)
        const expanded = layer('music.expanded', 'expanded', CARD)
        const before = engine.pose()
        present('expanded', [expanded])
        const after = engine.pose()
        for (const key of [
            'left',
            'right',
            'top',
            'height',
            'radius',
        ] as const) {
            expect(after[key].value, key).toBeCloseTo(before[key].value, 6)
            expect(after[key].velocity, key).toBeCloseTo(
                before[key].velocity,
                3
            )
        }
        // And through each channel's delay: no step on the next frames.
        let last = engine.pose().radius.value
        for (let i = 0; i < 12; i++) {
            manual.frame(1000 / 480)
            const r = engine.pose().radius.value
            expect(Math.abs(r - last)).toBeLessThan(0.5)
            last = r
        }
    })

    it('a pressed capsule merges into the expansion as its trailing lobe: the drawn shape never steps (mutation: merge-drop, merge-stay)', async () => {
        const timer = layer('timer', 'compact', TIMER)
        present('compact', [timer], { instant: true })
        present('minimal', [
            layer('timer-a', 'attached', TIMER),
            layer('music-b', 'bubble', MUSIC),
        ])
        await run(1.5, () => 0)
        engine.pressDown(true, 'bubble')
        await run(0.1, () => 0)
        engine.pressDecided()
        for (let i = 0; i < 60 && longPresses === 0; i++)
            manual.frame(1000 / 120)
        expect(longPresses).toBe(1)
        // the swollen capsule is taller than the pill
        const swollen = engine.bubbleAt()!
        expect(swollen.height).toBeGreaterThan(engine.pose().height.value)
        // what is drawn: the outline and the merging capsule, at 2 ms
        const drawn = () => {
            const p = engine.pose()
            const top = p.top.value
            const box = {
                l: p.left.value,
                r: p.right.value,
                t: top,
                b: top + p.height.value,
            }
            const c = engine.bubbleAt()
            if (c) {
                box.l = Math.min(box.l, c.left)
                box.r = Math.max(box.r, c.left + c.width)
                box.t = Math.min(box.t, c.top)
                box.b = Math.max(box.b, c.top + c.height)
            }
            return box
        }
        // from the frame drawn before the change
        let last = drawn()
        present('expanded', [layer('music.expanded', 'expanded', CARD)])
        let worst = 0
        for (let i = 0; i < 600; i++) {
            manual.frame(2)
            const now = drawn()
            // its width and height (a lobe dropping out shrinks them in a tick)
            worst = Math.max(
                worst,
                Math.abs(now.r - now.l - (last.r - last.l)),
                Math.abs(now.b - now.t - (last.b - last.t))
            )
            last = now
        }
        expect(worst).toBeLessThan(2.5)
        expect(engine.bubbleAt()).toBeNull()
    })

    it('a swell interrupted by a tap expansion folds in too', async () => {
        const music = layer('music', 'compact', MUSIC)
        present('compact', [music], { instant: true })
        engine.pressDown(true)
        await run(0.05, () => 0)
        const expanded = layer('music.expanded', 'expanded', CARD)
        const before = engine.pose()
        present('expanded', [expanded])
        const after = engine.pose()
        for (const key of [
            'left',
            'right',
            'top',
            'height',
            'radius',
        ] as const) {
            expect(after[key].value, key).toBeCloseTo(before[key].value, 6)
            expect(after[key].velocity, key).toBeCloseTo(
                before[key].velocity,
                3
            )
        }
    })

    it('an island with nothing to expand springs back even while held', async () => {
        engine.pressDown(false)
        const widths = await run(
            1.2,
            () => engine.pose().right.value - engine.pose().left.value
        )
        expect(Math.max(...widths)).toBeGreaterThan(M.idle.width)
        expect(widths[widths.length - 1]).toBeCloseTo(M.idle.width, 1)
    })

    it('the timer clock runs recognizer timers on the island time', async () => {
        let fired = 0
        const handle = engine.timers.setTimeout(() => {
            fired += 1
        }, 100)
        await run(0.09, () => 0)
        expect(fired).toBe(0)
        await run(0.03, () => 0)
        expect(fired).toBe(1)
        engine.timers.setTimeout(() => {
            fired += 10
        }, 50)
        const cancel = engine.timers.setTimeout(() => {
            fired += 100
        }, 50)
        engine.timers.clearTimeout(cancel)
        await run(0.1, () => 0)
        expect(fired).toBe(11)
        expect(handle).not.toBe(cancel)
    })

    it('the split parts a capsule with a neck that pinches off; unsplit absorbs it', async () => {
        const timer = layer('timer', 'compact', TIMER)
        present('compact', [timer], { instant: true })
        const attached = layer('timer-a', 'attached', TIMER)
        const bubble = layer('music-b', 'bubble', MUSIC)
        const shape = present('minimal', [attached, bubble])
        expect(engine.transition).toBe('split')
        const necks = await run(
            1.5,
            () => host.querySelectorAll('path')[2]!.getAttribute('d') ?? ''
        )
        expect(necks.some((d) => d !== '')).toBe(true)
        expect(necks[necks.length - 1]).toBe('')
        const b = engine.bubbleAt()!
        expect(b.left).toBeCloseTo(shape.bubbleLeft, 0)
        present('compact', [layer('timer-c', 'compact', TIMER)])
        expect(engine.transition).toBe('unsplit')
        await run(1, () => 0)
        expect(engine.bubbleAt()).toBeNull()
    })

    it('a split from idle parts its capsule too: it is drawn and its box grows to the rest place (mutation: appear-no-capsule)', async () => {
        present('idle', [], { instant: true })
        const attached = layer('timer-a', 'attached', TIMER)
        const bubble = layer('music-b', 'bubble', MUSIC)
        const shape = present('minimal', [attached, bubble])
        expect(engine.transition).toBe('appear')
        expect(shape.bubbleHeight).toBeGreaterThan(0)
        const drawn = await run(1.5, () => ({
            d: host.querySelectorAll('path')[1]!.getAttribute('d') ?? '',
            box: engine.bubbleAt(),
        }))
        // drawn from the first frames on, never empty once apart
        expect(drawn.slice(12).every((f) => f.d !== '' && f.box)).toBe(true)
        const b = engine.bubbleAt()!
        expect(b.left).toBeCloseTo(shape.bubbleLeft, 0)
        expect(b.left + b.width).toBeCloseTo(shape.bubbleRight, 0)
        expect(b.height).toBeCloseTo(shape.bubbleHeight, 0)
    })

    it('a status glyph the island comes within 2 px of fades out under it, one clear of it is drawn, none rests half drawn (mutation: status-over-glyph)', async () => {
        // the device's status bar, 353 px: time on the left, signal, Wi-Fi
        // and battery on the right, all at 19..31 px
        const at = (left: number, width: number) => {
            const el = document.createElement('span')
            el.getBoundingClientRect = () =>
                ({
                    left,
                    right: left + width,
                    top: 19,
                    bottom: 31,
                    width,
                    height: 12,
                    x: left,
                    y: 19,
                }) as DOMRect
            host.append(el)
            return el
        }
        const items = {
            time: at(38, 37),
            signal: at(252, 18),
            wifi: at(276, 16),
            battery: at(298, 27),
        }
        const s = surface()
        s.svg.getBoundingClientRect = () =>
            ({
                left: 0,
                top: 0,
                right: W,
                bottom: 200,
                width: W,
                height: 200,
                x: 0,
                y: 0,
            }) as DOMRect
        engine.attach({ ...s, statusItems: Object.values(items) })
        const shown = () =>
            Object.fromEntries(
                Object.entries(items).map(([k, el]) => [
                    k,
                    el.style.opacity === '' ? 1 : Number(el.style.opacity),
                ])
            )
        // every drawn shape against every glyph, at rest
        const drawnClear = () => {
            const p = engine.pose()
            const shapes = [
                { l: p.left.value + W / 2, r: p.right.value + W / 2 },
            ]
            const b = engine.bubbleAt()
            if (b)
                shapes.push({ l: b.left + W / 2, r: b.left + b.width + W / 2 })
            const boxes = {
                time: [38, 75],
                signal: [252, 270],
                wifi: [276, 292],
                battery: [298, 325],
            }
            const now = shown()
            for (const v of Object.values(now)) expect([0, 1]).toContain(v)
            for (const [k, [l, r]] of Object.entries(boxes)) {
                const gap = Math.min(
                    ...shapes.map((sh) => Math.max(l! - sh.r, sh.l - r!))
                )
                if (gap < 2) expect(now[k], `${k} near the island`).toBe(0)
                if (gap >= 2) expect(now[k], `${k} clear of the island`).toBe(1)
            }
            return now
        }
        const timer = layer('timer', 'compact', TIMER)
        present('compact', [timer], { instant: true })
        await run(1.5, () => 0)
        const compact = drawnClear()
        expect(compact.time).toBe(1)
        expect(compact.battery).toBe(1)
        present('minimal', [
            layer('timer-a', 'attached', TIMER),
            layer('music-b', 'bubble', MUSIC),
        ])
        await run(1.5, () => 0)
        const split = drawnClear()
        expect(split.signal).toBe(0)
        expect(split.battery).toBe(1)
        present('expanded', [layer('timer.expanded', 'expanded', CARD)])
        await run(1.5, () => 0)
        drawnClear()
    })

    it('reduced motion: the shape eases over 0.2 s without overshoot and nothing blurs', async () => {
        manual.setReducedMotion(true)
        const card = layer('card', 'expanded', CARD)
        const shape = present('expanded', [card])
        const samples = await run(0.4, () => ({
            h: engine.pose().height.value,
            blur: engine.look('card', 'leading')!.blur,
        }))
        for (const s of samples) {
            expect(s.h).toBeLessThanOrEqual(shape.height + 1e-6)
            expect(s.blur).toBe(0)
        }
        expect(samples[samples.length - 1]!.h).toBeCloseTo(shape.height, 6)
    })

    it('dispose stops every write and leaves the clock', async () => {
        const music = layer('music', 'compact', MUSIC)
        present('compact', [music])
        manual.frame(8)
        const d = host.querySelector('path')!.getAttribute('d')
        engine.dispose()
        await run(0.3, () => 0)
        expect(host.querySelector('path')!.getAttribute('d')).toBe(d)
        expect(manual.clock.size).toBe(0)
    })
})
