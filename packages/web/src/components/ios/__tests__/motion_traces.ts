/**
 * Scripted interactions of every bed's engine on a manual clock at 120 Hz,
 * and what each one writes: every declaration of every element, frame by
 * frame, as the exact text. `motion_parity.test.ts` holds them against the
 * recording made before the beds moved onto `ani.value`.
 */
import type { Clock } from '@freestylejs/ani-core'
import { createManualClock } from '../../../../../core/src/testing/index'
import { FolderEngine } from '../folder/folder_engine'
import {
    IslandEngine,
    type LayerInput,
    measureLayer,
} from '../island/island_engine'
import {
    type LayerKind,
    type Presentation,
    restShape,
} from '../island/island_geometry'
import { type CardElements, StackEngine } from '../notifications/stack_engine'
import { PointerEngine } from '../pointer/pointer_engine'
import type { PointerTarget } from '../pointer/pointer_geometry'
import { type ArticleSurface, StoreEngine } from '../store/store_engine'
import type { Photo } from '../store/store_geometry'
import { SwipeRowEngine } from '../swipe/swipe_engine'

/** Where a scenario plays: a clock whose frames are asked for one by one. */
export interface Page {
    readonly clock: Clock
    /** Lets `ms` pass, and draws a frame. */
    frame(ms: number): void | Promise<void>
    /** Draws what was asked for by now, where that waits for the next frame. */
    show?(): void
    /** What an element shows now that nobody wrote into its style. */
    over?(element: Element): Readonly<Record<string, string>>
}

let open: (reducedMotion: boolean) => Page = (reducedMotion) =>
    createManualClock({ reducedMotion })

/** From now on scenarios play on pages that `make` opens. */
export function playOn(make: typeof open) {
    open = make
}

/** What a scenario drew: per element and declaration, its text at every frame. */
export type Trace = Record<string, string[]>

export const HZ = 120

/** Records the inline styles of named elements as they are written. */
class Recorder {
    constructor(private readonly page: Page) {}

    readonly trace: Trace = {}
    private frames = 0
    private readonly read: { readonly name: string; note(): void }[] = []
    private readonly gone = new Set<string>()

    /** An element whose declarations are kept as they are written: no CSS parser between. */
    element(name: string, tag = 'div'): HTMLElement {
        const element = document.createElement(tag) as HTMLElement
        this.watch(name, element)
        return element
    }

    watch(name: string, element: Element, attribute?: string) {
        const written = new Map<string, string>()
        const own = {
            setProperty: (key: string, value: string) =>
                void written.set(key, String(value)),
            removeProperty: (key: string) => void written.set(key, ''),
            getPropertyValue: (key: string) => written.get(key) ?? '',
        }
        const style = new Proxy(own, {
            get: (_, key: string) =>
                key in own
                    ? own[key as keyof typeof own]
                    : (written.get(key) ?? ''),
            set: (_, key: string, value: unknown) => {
                written.set(key, String(value))
                return true
            },
        })
        Object.defineProperty(element, 'style', { value: style })
        const note = () => {
            const gone = [...this.gone].some((one) => name.startsWith(one))
            const shown = {
                ...Object.fromEntries(written),
                ...this.page.over?.(element),
            }
            for (const [key, value] of Object.entries(shown))
                this.note(`${name}.${key}`, gone ? '(gone)' : value)
            if (attribute)
                this.note(
                    `${name}@${attribute}`,
                    element.getAttribute(attribute) ?? ''
                )
        }
        this.read.push({ name, note })
    }

    /** The elements whose names start so leave the page: nobody sees them any more. */
    remove(prefix: string) {
        this.gone.add(prefix)
    }

    /** They are on the page again. */
    restore(prefix: string) {
        this.gone.delete(prefix)
    }

    private note(key: string, value: string) {
        const line = (this.trace[key] ??= [])
        // written first now: absent until here
        while (line.length < this.frames) line.push(line.at(-1) ?? '')
        line[this.frames] = value
    }

    /** Every element as it is drawn now. */
    frame() {
        for (const { note } of this.read) note()
        this.frames++
        for (const line of Object.values(this.trace))
            while (line.length < this.frames) line.push(line.at(-1) ?? '')
    }
}

interface Bench {
    readonly manual: Page
    readonly rec: Recorder
    /** Records what is drawn now, then `seconds` of frames. */
    run(seconds: number): Promise<void>
}

/** Whoever waits for a motion's end is told before the frame is shown, as in a page. */
export async function told() {
    for (let i = 0; i < 8; i++) await Promise.resolve()
}

function bench(reducedMotion = false): Bench {
    const page = open(reducedMotion)
    const rec = new Recorder(page)
    return {
        manual: page,
        rec,
        async run(seconds) {
            await told()
            page.show?.()
            rec.frame()
            for (let i = 0; i < Math.round(seconds * HZ); i++) {
                await page.frame(1000 / HZ)
                await told()
                rec.frame()
            }
        },
    }
}

/* ───────────────────────── swipe ───────────────────────── */

async function swipe(
    script: (e: SwipeRowEngine, b: Bench) => Promise<void>,
    reduced = false
) {
    const b = bench(reduced)
    const { rec, manual } = b
    const action = (name: string) => {
        const button = rec.element(name)
        const label = rec.element(`${name}-label`)
        label.dataset.swipeLabel = ''
        button.append(label)
        return button
    }
    const engine = new SwipeRowEngine({ clock: manual.clock })
    engine.configure(
        { count: 1, fullSwipe: true, destructive: false },
        { count: 3, fullSwipe: true, destructive: true }
    )
    engine.resize(390)
    engine.attach({
        root: rec.element('root'),
        content: rec.element('content'),
        leading: rec.element('leading'),
        trailing: rec.element('trailing'),
        leadingActions: [action('l0')],
        trailingActions: [action('t0'), action('t1'), action('t2')],
    })
    await script(engine, b)
    engine.dispose()
    return rec.trace
}

async function dragRow(e: SwipeRowEngine, b: Bench, to: number, steps = 10) {
    e.grab()
    for (let i = 1; i <= steps; i++) {
        e.drag((to * i) / steps)
        await b.run(1 / HZ)
    }
}

/* ───────────────────────── folder ───────────────────────── */

async function folder(
    script: (e: FolderEngine, b: Bench) => Promise<void>,
    reduced = false
) {
    const b = bench(reduced)
    const { rec, manual } = b
    const engine = new FolderEngine({ clock: manual.clock })
    engine.attach({
        surface: rec.element('surface'),
        title: rec.element('title', 'h2'),
        labels: [rec.element('label0'), rec.element('label1')],
        dim: rec.element('dim'),
        caption: rec.element('caption'),
    })
    engine.resize({
        stage: { width: 390, height: 844 },
        cell: { x: 316, y: 152, size: 60 },
    })
    await script(engine, b)
    engine.dispose()
    return rec.trace
}

/* ───────────────────────── pointer ───────────────────────── */

const TARGETS: PointerTarget[] = [
    {
        id: 'back',
        effect: 'highlight',
        box: { x: 20, y: 10, w: 110, h: 34 },
        radius: 10,
        line: 20,
        text: { x: 22, y: 10, w: 102, h: 34 },
    },
    {
        id: 'light',
        effect: 'lift',
        box: { x: 200, y: 100, w: 90, h: 180 },
        radius: 12,
        line: 20,
        text: { x: 212, y: 108, w: 66, h: 164 },
    },
    {
        id: 'name',
        effect: 'beam',
        box: { x: 300, y: 340, w: 200, h: 44 },
        radius: 0,
        line: 22,
        text: { x: 300, y: 351, w: 200, h: 22 },
    },
]

async function pointer(
    script: (e: PointerEngine, b: Bench) => Promise<void>,
    reduced = false
) {
    const b = bench(reduced)
    const { rec, manual } = b
    const engine = new PointerEngine({ clock: manual.clock })
    engine.attach({
        surface: document.createElement('div'),
        pointer: rec.element('pointer'),
        controls: new Map(
            TARGETS.map((t) => [t.id, rec.element(t.id, 'button')] as const)
        ),
    })
    engine.measure(TARGETS)
    await script(engine, b)
    engine.dispose()
    return rec.trace
}

/** The mouse along a line, one move a frame. */
async function glide(
    e: PointerEngine,
    b: Bench,
    from: readonly [number, number],
    to: readonly [number, number],
    frames: number
) {
    for (let i = 0; i <= frames; i++) {
        const u = i / frames
        e.move(from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u)
        await b.run(1 / HZ)
    }
}

/* ───────────────────────── notifications ───────────────────────── */

interface StackBench extends Bench {
    readonly scroller: HTMLElement
    add(id: string, height: number): void
}

async function stack(
    script: (e: StackEngine, b: StackBench) => Promise<void>,
    reduced = false
) {
    const b = bench(reduced)
    const { rec, manual } = b
    const scroller = rec.element('scroller')
    const space = rec.element('space')
    const engine: StackEngine = new StackEngine({
        clock: manual.clock,
        onCleared: (ids) => {
            // the bed drops a cleared card and lays the others out again
            const cleared = new Set(ids)
            order = order.filter((id) => !cleared.has(id))
            for (const id of ids) rec.remove(`${id}-`)
            engine.arrange(order, expanded)
        },
    })
    let order = ['a', 'b', 'c', 'd', 'e']
    let expanded = false
    const arrange = engine.arrange.bind(engine)
    engine.arrange = (next, open, options) => {
        order = [...next]
        expanded = open
        arrange(next, open, options)
    }
    const add = (id: string, height: number) => {
        const part = (name: string) => rec.element(`${id}-${name}`)
        const e: CardElements = {
            card: part('card'),
            glass: part('glass'),
            tint: part('tint'),
            content: part('content'),
            actions: part('actions'),
        }
        // a material of the row
        e.actions.append(part('action'))
        e.card.dataset.w = '340'
        e.card.dataset.h = String(height)
        engine.register(id, e)
    }
    const header = rec.element('header')
    header.append(rec.element('title'))
    engine.attach({ scroller, space, header })
    for (const [i, id] of order.entries()) add(id, [84, 64, 104, 84, 84][i]!)
    await script(engine, { ...b, scroller, add })
    engine.dispose()
    return rec.trace
}

const ALL = ['a', 'b', 'c', 'd', 'e']

/* ───────────────────────── store ───────────────────────── */

const CARD = { x: 145, y: 214, w: 574, h: 420 }
const ARTICLE = { x: 240, y: 40, w: 700, h: 1100 }
const VIEW = { x: 0, y: 0, w: 1180, h: 820 }
const PHOTO: Photo = { width: 750, height: 1200, focus: { x: 0.5, y: 0.6 } }

/** A scripted layout box: no layout engine is asked. */
function place(
    element: Element,
    box: () => { x: number; y: number; w: number; h: number }
) {
    element.getBoundingClientRect = () => {
        const { x, y, w, h } = box()
        return {
            x,
            y,
            left: x,
            top: y,
            width: w,
            height: h,
            right: x + w,
            bottom: y + h,
        } as DOMRect
    }
}

async function store(
    script: (
        e: StoreEngine,
        surface: ArticleSurface,
        b: Bench
    ) => Promise<void>,
    reduced = false
) {
    const b = bench(reduced)
    const { rec, manual } = b
    const engine = new StoreEngine({
        clock: manual.clock,
        onClosed: () => {
            // its overlay goes
            for (const name of ['scrim', 'surface', 'photo', 'chrome', 'title'])
                rec.remove(name)
        },
        onDismiss: () => undefined,
        onReopen: () => undefined,
    })
    const card = rec.element('card', 'button')
    place(card, () => {
        const { transform = card.style.transform } = manual.over?.(card) ?? {}
        const k = Number(/scale\(([\d.]+)\)/.exec(transform)?.[1] ?? 1)
        return {
            x: CARD.x + (CARD.w * (1 - k)) / 2,
            y: CARD.y + (CARD.h * (1 - k)) / 2,
            w: CARD.w * k,
            h: CARD.h * k,
        }
    })
    engine.card('a', card)
    engine.card('b', rec.element('other', 'button'))
    const surface: ArticleSurface = {
        scroller: document.createElement('div'),
        scrim: rec.element('scrim'),
        surface: rec.element('surface'),
        photo: rec.element('photo'),
        chrome: rec.element('chrome'),
        title: rec.element('title'),
    }
    place(surface.surface, () => ({
        ...ARTICLE,
        y: ARTICLE.y - surface.scroller.scrollTop,
    }))
    place(surface.scroller, () => VIEW)
    await script(engine, surface, b)
    engine.dispose()
    return rec.trace
}

/* ───────────────────────── island ───────────────────────── */

const NS = 'http://www.w3.org/2000/svg'
const WIDTH = 353

interface IslandBench extends Bench {
    layer(
        key: string,
        kind: LayerKind,
        slots: Record<string, readonly [number, number]>
    ): LayerInput
    present(
        presentation: Presentation,
        layers: readonly LayerInput[],
        options?: { swap?: boolean; alert?: boolean; instant?: boolean }
    ): void
}

async function island(
    script: (e: IslandEngine, b: IslandBench) => Promise<void>,
    reduced = false
) {
    const b = bench(reduced)
    const { rec, manual } = b
    let held: () => void = () => undefined
    const engine = new IslandEngine({
        clock: manual.clock,
        screenWidth: WIDTH,
        onLayerGone: (key) => rec.remove(`${key}-`),
        onLongPress: () => held(),
    })
    const svg = document.createElementNS(NS, 'svg') as SVGSVGElement
    place(svg, () => ({ x: 0, y: 0, w: WIDTH, h: 220 }))
    const path = (name: string) => {
        const p = document.createElementNS(NS, 'path') as SVGPathElement
        rec.watch(name, p, 'd')
        return p
    }
    const glyph = (name: string, x: number, w: number) => {
        const e = rec.element(name)
        place(e, () => ({ x, y: 22, w, h: 18 }))
        return e
    }
    engine.attach({
        svg,
        pill: path('pill'),
        bubble: path('bubble'),
        neck: path('neck'),
        content: rec.element('content'),
        shadow: rec.element('shadow'),
        status: rec.element('status'),
        statusItems: [glyph('time', 38, 44), glyph('signal', 262, 18)],
        hit: rec.element('hit'),
        bubbleHit: rec.element('bubbleHit'),
    })
    await manual.frame(16)
    const layer: IslandBench['layer'] = (key, kind, slots) => {
        const element = document.createElement('div')
        for (const [name, [w, h]] of Object.entries(slots)) {
            const slot = rec.element(`${key}-${name}`, 'span')
            slot.dataset.slot = name
            slot.dataset.w = String(w)
            slot.dataset.h = String(h)
            element.append(slot)
        }
        return { key, kind, element }
    }
    const present: IslandBench['present'] = (presentation, layers, o = {}) => {
        for (const { key } of layers) rec.restore(`${key}-`)
        const main = layers.find((l) => l.kind !== 'bubble')
        const bubble = layers.find((l) => l.kind === 'bubble')
        engine.present(
            {
                presentation,
                shape: restShape(
                    presentation,
                    {
                        main: main ? measureLayer(main.element).sizes : {},
                        ...(bubble
                            ? { bubble: measureLayer(bubble.element).sizes }
                            : {}),
                    },
                    WIDTH
                ),
                layers,
                swap: o.swap ?? false,
                alert: o.alert ?? false,
            },
            { instant: o.instant ?? false }
        )
    }
    await script(engine, {
        ...b,
        layer,
        present,
        set held(run: () => void) {
            held = run
        },
    } as IslandBench & { held: () => void })
    engine.dispose()
    return rec.trace
}

const TIMER = { leading: [23, 23], trailing: [42, 22] } as const
const MUSIC = { leading: [23, 23], trailing: [18, 18] } as const
const EXPANDED = {
    leading: [200, 52],
    trailing: [26, 24],
    bottom: [280, 72],
} as const
const BUBBLE = { leading: [23, 23] } as const

/* ───────────────────────── the scenarios ───────────────────────── */

export const SCENARIOS: Readonly<Record<string, () => Promise<Trace>>> = {
    'swipe: a drag opens the actions, a command turns it closed mid-run': () =>
        swipe(async (e, b) => {
            await dragRow(e, b, -120)
            e.release(-400)
            await b.run(0.15)
            e.close()
            await b.run(0.8)
        }),
    'swipe: caught mid-run, dragged on, released closed': () =>
        swipe(async (e, b) => {
            e.open('trailing')
            await b.run(0.1)
            await dragRow(e, b, 90)
            e.release(700)
            await b.run(0.8)
        }),
    'swipe: a full swipe arms, disarms, arms and leaves': () =>
        swipe(async (e, b) => {
            await dragRow(e, b, -300, 24)
            e.drag(-200)
            await b.run(0.05)
            e.drag(-320)
            await b.run(0.05)
            e.release(-300)
            await b.run(0.8)
        }),
    'swipe: a leading action performed returns': () =>
        swipe(async (e, b) => {
            e.open('leading')
            await b.run(0.5)
            e.perform('leading')
            await b.run(0.9)
        }),
    'swipe: a row resting open is resized': () =>
        swipe(async (e, b) => {
            e.open('trailing')
            await b.run(0.9)
            e.resize(320)
            await b.run(0.05)
            e.close()
            await b.run(0.8)
        }),
    'swipe: reduced motion': () =>
        swipe(async (e, b) => {
            e.open('trailing')
            await b.run(0.1)
            e.close()
            await b.run(0.3)
            await dragRow(e, b, -320, 20)
            e.release(0)
            await b.run(0.3)
        }, true),

    'folder: opens and closes': () =>
        folder(async (e, b) => {
            e.show()
            await b.run(1)
            e.hide()
            await b.run(1)
        }),
    'folder: turned around twice, its origin and stage changed on the way':
        () =>
            folder(async (e, b) => {
                e.show()
                await b.run(0.1)
                e.hide()
                await b.run(0.06)
                e.show()
                await b.run(0.05)
                e.setOrigin(12, 30)
                await b.run(0.05)
                e.resize({
                    stage: { width: 600, height: 700 },
                    cell: { x: 100, y: 90, size: 60 },
                })
                await b.run(1)
                e.place(false)
                await b.run(0.02)
            }),
    'folder: reduced motion, turned around while it fades': () =>
        folder(async (e, b) => {
            e.show()
            await b.run(0.3)
            e.hide()
            await b.run(0.1)
            e.show()
            await b.run(0.3)
            e.hide()
            // a fade of whole frames would end on one: before or after it is a matter of rounding
            await b.manual.frame(5)
            await b.run(0.4)
        }, true),

    'pointer: into a highlight, onto a lifted control, a beam, away': () =>
        pointer(async (e, b) => {
            await glide(e, b, [160, 80], [75, 27], 24)
            await b.run(0.1)
            await glide(e, b, [75, 27], [245, 190], 40)
            await b.run(0.4)
            await glide(e, b, [245, 190], [400, 362], 40)
            await b.run(0.3)
            await glide(e, b, [400, 362], [560, 300], 20)
            await b.run(0.3)
            e.leave()
            await b.run(0.4)
        }),
    'pointer: a press on a control, and off it before it settled': () =>
        pointer(async (e, b) => {
            e.move(245, 190)
            await b.run(0.08)
            e.press('light')
            await b.run(0.06)
            e.unpress('light')
            e.move(75, 27)
            await b.run(0.05)
            e.press('back')
            await b.run(0.3)
            e.unpress('back')
            await b.run(0.5)
            e.leave(true)
            await b.run(0.6)
        }),
    'pointer: reduced motion': () =>
        pointer(async (e, b) => {
            await glide(e, b, [160, 80], [75, 27], 12)
            await b.run(0.2)
            e.move(245, 190)
            await b.run(0.2)
            e.leave()
            await b.run(0.3)
        }, true),

    'stack: expands in a cascade and collapses mid-way': () =>
        stack(async (e, b) => {
            e.arrange(ALL, false, { instant: true })
            await b.run(0.05)
            e.arrange(ALL, true)
            await b.run(0.2)
            e.arrange(ALL, false)
            await b.run(1.2)
        }),
    'stack: a scrolled list collapses': () =>
        stack(async (e, b) => {
            e.arrange(ALL, true, { instant: true })
            await b.run(0.02)
            b.scroller.scrollTop = 120
            e.arrange(ALL, false)
            await b.run(1.2)
        }),
    'stack: a card opens, is caught and thrown away; the others close up': () =>
        stack(async (e, b) => {
            e.arrange(ALL, true, { instant: true })
            e.grab('b')
            for (let i = 1; i <= 8; i++) {
                e.drag('b', -12 * i)
                await b.run(1 / HZ)
            }
            e.release('b', -200)
            await b.run(0.12)
            e.grab('b')
            for (let i = 1; i <= 8; i++) {
                e.drag('b', -20 * i)
                await b.run(1 / HZ)
            }
            e.release('b', -1500)
            await b.run(1.2)
        }),
    'stack: Clear All sweeps over moving cards': () =>
        stack(async (e, b) => {
            e.arrange(ALL, true, { instant: true })
            e.reveal('c')
            await b.run(0.1)
            e.clearAll()
            await b.run(1.4)
        }),
    'stack: a card arrives while another one leaves': () =>
        stack(async (e, b) => {
            e.arrange(ALL, true, { instant: true })
            await b.run(0.02)
            e.clear('d')
            await b.run(0.05)
            b.add('n', 72)
            e.arrange(['n', ...ALL], true, { arriving: ['n'] })
            await b.run(1.4)
        }),
    'stack: the collapsed stack swipes as one and springs back': () =>
        stack(async (e, b) => {
            e.arrange(ALL, false, { instant: true })
            e.grab('a')
            for (let i = 1; i <= 8; i++) {
                e.drag('a', -5 * i)
                await b.run(1 / HZ)
            }
            e.release('a', 100)
            await b.run(0.8)
        }),
    'stack: reduced motion': () =>
        stack(async (e, b) => {
            e.arrange(ALL, false, { instant: true })
            // an ease of whole frames would end on one: before or after it is a matter of rounding
            const between = () => b.manual.frame(3)
            e.arrange(ALL, true)
            await between()
            await b.run(0.3)
            e.reveal('a')
            await between()
            await b.run(0.1)
            e.clearAll()
            await between()
            await b.run(0.8)
        }, true),

    'store: a pressed card opens and closes': () =>
        store(async (e, surface, b) => {
            e.press('a')
            await b.run(0.1)
            e.release('a')
            e.open('a', surface, PHOTO)
            await b.run(1.2)
            e.close()
            await b.run(1.2)
        }),
    'store: turned around on its way, both ways': () =>
        store(async (e, surface, b) => {
            e.open('a', surface, PHOTO)
            await b.run(0.12)
            e.close()
            await b.run(0.1)
            e.open('a', surface, PHOTO)
            await b.run(1.2)
            surface.scroller.scrollTop = 200
            e.close()
            await b.run(1.2)
        }),
    'store: a short pull springs back, a long one dismisses': () =>
        store(async (e, surface, b) => {
            e.open('a', surface, PHOTO)
            await b.run(1.2)
            const short = e.hold()!.hold!
            for (let i = 1; i <= 8; i++) {
                short.move(5 * i)
                await b.run(1 / HZ)
            }
            short.land(0, 200, 40)
            await b.run(0.1)
            const long = e.hold()!.hold!
            for (let i = 1; i <= 12; i++) {
                long.move(14 * i)
                await b.run(1 / HZ)
            }
            long.land(1, 900, 168)
            await b.run(1.2)
        }),
    'store: caught while it closes and landed open': () =>
        store(async (e, surface, b) => {
            e.open('a', surface, PHOTO)
            await b.run(1)
            e.close()
            await b.run(0.1)
            const press = e.hold()!.hold!
            press.move(10)
            await b.run(0.05)
            press.land(0, 50, 10)
            await b.run(1)
        }),
    'store: a touch press waits, another card is pressed': () =>
        store(async (e, _surface, b) => {
            e.press('a', true)
            await b.run(0.1)
            e.press('b')
            await b.run(0.15)
            e.release('a')
            e.release('b')
            await b.run(0.8)
        }),
    'store: reduced motion': () =>
        store(async (e, surface, b) => {
            e.open('a', surface, PHOTO)
            await b.run(0.1)
            e.close()
            await b.run(0.05)
            e.open('a', surface, PHOTO)
            await b.run(0.3)
            e.close()
            // an ease of whole frames would end on one: before or after it is a matter of rounding
            await b.manual.frame(5)
            await b.run(0.4)
        }, true),

    'island: appears, expands, collapses, goes': () =>
        island(async (_e, b) => {
            const timer = b.layer('timer', 'compact', TIMER)
            const card = b.layer('card', 'expanded', EXPANDED)
            b.present('compact', [timer])
            await b.run(1.2)
            b.present('expanded', [card])
            await b.run(1.4)
            b.present('compact', [timer])
            await b.run(1.6)
            b.present('idle', [])
            await b.run(1.2)
        }),
    'island: a reversal mid-way carries what it drew': () =>
        island(async (_e, b) => {
            const timer = b.layer('timer', 'compact', TIMER)
            const card = b.layer('card', 'expanded', EXPANDED)
            b.present('compact', [timer], { instant: true })
            b.present('expanded', [card])
            await b.run(0.15)
            b.present('compact', [timer])
            await b.run(0.2)
            b.present('expanded', [card])
            await b.run(1.4)
        }),
    'island: another activity takes over, then splits and joins': () =>
        island(async (_e, b) => {
            const timer = b.layer('timer', 'compact', TIMER)
            const music = b.layer('music', 'compact', MUSIC)
            const attached = b.layer('music-split', 'attached', MUSIC)
            const bubble = b.layer('bubble', 'bubble', BUBBLE)
            b.present('compact', [timer], { instant: true })
            b.present('compact', [music], { swap: true })
            await b.run(1.4)
            b.present('minimal', [attached, bubble])
            await b.run(1.4)
            b.present('compact', [music])
            await b.run(1.4)
        }),
    'island: a tap swells and turns back; a long press expands': () =>
        island(async (e, b) => {
            const timer = b.layer('timer', 'compact', TIMER)
            const card = b.layer('card', 'expanded', EXPANDED)
            ;(b as unknown as { held: () => void }).held = () =>
                b.present('expanded', [card])
            b.present('compact', [timer], { instant: true })
            await b.run(0.05)
            e.pressDown(true)
            await b.run(0.05)
            e.pressEnded()
            await b.run(0.9)
            e.pressDown(true)
            await b.run(0.1)
            e.pressDecided()
            await b.run(1.6)
        }),
    'island: a pressed capsule merges into the expansion': () =>
        island(async (e, b) => {
            const main = b.layer('main', 'attached', MUSIC)
            const bubble = b.layer('bubble', 'bubble', BUBBLE)
            const card = b.layer('card', 'expanded', EXPANDED)
            b.present('minimal', [main, bubble], { instant: true })
            await b.run(0.02)
            e.pressDown(true, 'bubble')
            await b.run(0.1)
            b.present('expanded', [card])
            await b.run(1.4)
        }),
    'island: a press that opens nothing, and one that is cancelled': () =>
        island(async (e, b) => {
            const timer = b.layer('timer', 'compact', TIMER)
            b.present('compact', [timer], { instant: true })
            e.pressDown(false)
            await b.run(0.6)
            e.pressDown(true)
            await b.run(0.08)
            e.pressCancelled()
            await b.run(0.6)
        }),
    'island: reduced motion': () =>
        island(async (_e, b) => {
            const timer = b.layer('timer', 'compact', TIMER)
            const card = b.layer('card', 'expanded', EXPANDED)
            // an ease of whole frames would end on one: before or after it is a matter of rounding
            const between = () => b.manual.frame(3)
            b.present('compact', [timer])
            await between()
            await b.run(0.1)
            b.present('expanded', [card])
            await between()
            await b.run(0.4)
            b.present('idle', [])
            await between()
            await b.run(0.4)
        }, true),
}
