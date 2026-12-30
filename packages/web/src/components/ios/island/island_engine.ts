import { ani, type Clock, type Transition } from '@freestylejs/ani-core'
import { eased, type SwiftSpring, swift } from '../motion'
import { IslandClock } from './island_clock'
import {
    type Box,
    followBox,
    type LayerKind,
    type Point,
    type Presentation,
    restShape,
    type ShapeTarget,
    type Size,
    type SlotName,
    type SlotSizes,
    shapeTransition,
    slotCentres,
} from './island_geometry'
import { bridgePath, continuousRectPath } from './island_path'
import {
    type ContentMotion,
    ISLAND_METRICS as M,
    ISLAND_MOTION as MOTION,
    type ShapeTransition,
} from './island_tables'

/**
 * The Dynamic Island's renderer.
 *
 * Its shape is one `ani.value`: the edges, top, height, corner, the detached
 * capsule's edges, the press swell and the shadow. A presentation change sends
 * them off per transition (islandcn's fitted choreography,
 * `island_tables.ts`): edges through the idle shape where the phone does,
 * height and corner on their own springs and delays. Content layers are laid
 * out for their own resting shape; while the shape morphs, each slot keeps its
 * centre at the same fraction of the current shape and scales with it, and
 * layers crossfade with overlapping presence springs (blur, scale, opacity; a
 * value a slot), so the island never shows an empty frame or reflows leaving
 * content. A reversed layer carries what it drew.
 *
 * The clock draws all of it, not the browser by itself: the outline is an SVG
 * path no browser moves on another thread, and the content, clipped by it and
 * following it, is drawn in the same frame or parts from it. It asks for
 * frames only while something moves, reads no layout in a frame, and writes in
 * the clock's commit phase: the outline, the content clip, the slot
 * transforms, opacity and blur (`none` at rest, its own layer while blurred,
 * WebKit's rule), and the shadow. React renders on presentation changes only.
 */

export interface IslandSurface {
    readonly svg: SVGSVGElement
    readonly pill: SVGPathElement
    readonly bubble: SVGPathElement
    readonly neck: SVGPathElement
    readonly content: HTMLElement
    readonly shadow: HTMLElement
    /** The status bar the opening island covers: it fades as the island opens. */
    readonly status?: HTMLElement | null
    /**
     * The status bar's items (time, signal, Wi-Fi, battery): each one the drawn
     * island (pill or capsule) comes near fades out under it, so the island
     * never draws over a glyph.
     */
    readonly statusItems?: readonly (HTMLElement | SVGElement)[]
    /** Hit areas that follow the drawn pill and capsule (focus ring included). */
    readonly hit?: HTMLElement | null
    readonly bubbleHit?: HTMLElement | null
}

export interface LayerInput {
    readonly key: string
    readonly kind: LayerKind
    readonly element: HTMLElement
}

export interface PresentInput {
    readonly presentation: Presentation
    readonly shape: ShapeTarget
    /** The layers on show after the change, already in the DOM. */
    readonly layers: readonly LayerInput[]
    /** The activity on show changed. */
    readonly swap: boolean
    /** The expanded view being left was an alert. */
    readonly alert: boolean
}

export interface IslandEngineOptions {
    readonly clock: Clock
    readonly screenWidth: number
    /** A leaving layer finished; its DOM may go. Called from a frame. */
    readonly onLayerGone: (key: string) => void
    /** A decided long press reached its expansion time. Called from a frame. */
    readonly onLongPress?: () => void
}

/** How content draws: with blur and scale, or reduced (a plain crossfade). */
type Mode = 'spring' | 'reduced'
/** How a change moves: `instant` lands at once (the first presentation). */
type Timing = Mode | 'instant'

/** The least content an island shows while one layer hands over to another. */
const COVERAGE = 0.3
/** A status item the drawn island comes nearer than this (px) fades out; one this far clear fades back. */
const STATUS_CLEAR = 2
/** How a status item fades (no overshoot: an opacity). */
const STATUS_FADE = { response: 0.2, dampingFraction: 1 }

interface Rect {
    readonly left: number
    readonly right: number
    readonly top: number
    readonly bottom: number
}

const PX = { position: 0.01, speed: 0.5 }
const UNIT = { position: 0.002, speed: 0.02 }
/** What takes the place of every spring under reduced motion. */
const REDUCED = eased(MOTION.reduced.duration)

const clamp = (v: number, min: number, max: number) =>
    Math.min(max, Math.max(min, v))

/** A number, and how fast it changes per second. */
interface State {
    readonly value: number
    readonly velocity: number
}

interface Rendered {
    readonly opacity: number
    readonly blur: number
    readonly scale: number
}

/** One number from 0 to 1 on the island's clock: a slot's presence, a glyph's opacity. */
const partOn = (clock: IslandClock, shown: number) =>
    ani.value({ shown }, { clock, reducedMotion: 'ignore', tolerance: UNIT })

/** A glyph of the status bar, and whether the island leaves it visible. */
class StatusBox implements Rect {
    /** 1 shown, 0 hidden: decided by the drawn island each frame, faded on its own. */
    private readonly fade

    constructor(
        element: HTMLElement | SVGElement,
        readonly left: number,
        readonly right: number,
        readonly top: number,
        readonly bottom: number,
        clock: IslandClock
    ) {
        this.fade = partOn(clock, 1)
        this.fade.bind(element, ({ shown }) => {
            const v = clamp(shown, 0, 1)
            return { opacity: v > 0.9995 ? undefined : v.toFixed(3) }
        })
    }

    /** Fades out under an island that comes nearer than `STATUS_CLEAR`, back once it is clear. */
    under(shapes: readonly Rect[], reduced: boolean) {
        let gap = Number.POSITIVE_INFINITY
        for (const shape of shapes) {
            if (shape.bottom <= this.top || shape.top >= this.bottom) continue
            gap = Math.min(
                gap,
                Math.max(this.left - shape.right, shape.left - this.right)
            )
        }
        const shown = gap < STATUS_CLEAR ? 0 : 1
        if (shown !== this.fade.target.shown)
            this.fade.to({ shown }, reduced ? REDUCED : swift(STATUS_FADE))
    }

    dispose() {
        this.fade.dispose()
    }
}

/** How presence is sent in or out. */
interface Entry {
    /** `null`: at once. */
    readonly by: Transition | null
    readonly delay: number
}

/** Moves nothing by itself: what is asked of a motion is where it would be. */
const STILL = { subscribe: () => undefined, unsubscribe: () => undefined }

/** One slot of a content layer: where it rests, and how present it is. */
class ContentSlot {
    private readonly presence
    direction: 'in' | 'out' = 'in'
    private motion: ContentMotion = MOTION.contentTiming.resize
    private carry: (Rendered & { readonly from: number }) | null = null
    /** Its last way in or out: from what state, on what it was doing, and since when. */
    private last: {
        readonly from: State
        readonly was: { readonly to: number; readonly by: Transition | null }
        readonly to: number
        readonly entry: Entry
        readonly since: number
    } | null = null

    constructor(
        readonly name: SlotName,
        readonly element: HTMLElement,
        public size: Size,
        private readonly clock: IslandClock,
        private readonly mode: () => Mode,
        /** Where the island's shape puts it now. */
        place: (slot: ContentSlot, scale: number) => string | undefined
    ) {
        this.presence = partOn(clock, 0)
        this.presence.bind(element, ({ shown }) => {
            const { opacity, blur, scale } = this.render(shown)
            const transform = place(this, scale)
            // nowhere for it in this kind of layer
            if (transform === undefined) return {}
            const blurred = blur > 0.01
            return {
                transform,
                opacity: opacity.toFixed(4),
                filter: blurred ? `blur(${blur.toFixed(2)}px)` : 'none',
                willChange: blurred
                    ? 'transform, opacity, filter'
                    : 'transform, opacity',
            }
        })
    }

    /**
     * Heads in or out on the transition's timing, carrying what it drew.
     * Tells how that ended.
     */
    go(
        direction: 'in' | 'out',
        motion: ContentMotion,
        entry: Entry
    ): Promise<string> {
        const { presence } = this
        const { shown } = presence.value
        if (direction !== this.direction)
            this.carry =
                presence.status === 'PLAYING'
                    ? { ...this.render(shown), from: shown }
                    : null
        this.direction = direction
        this.motion = motion
        const to = direction === 'in' ? 1 : 0
        this.last = {
            from: { value: shown, velocity: presence.velocity.shown },
            was: {
                to: presence.target.shown,
                by: this.last?.entry.by ?? null,
            },
            to,
            entry,
            since: this.clock.now,
        }
        const { by, delay } = entry
        if (by === null) {
            presence.set({ shown: to })
            return Promise.resolve('ended')
        }
        const { finished } = presence.to(
            delay > 0
                ? ani.delay(delay, ani.to({ shown: to }, by))
                : { shown: to },
            by
        )
        // how it looks is its direction's from now on
        presence.redraw()
        return finished
    }

    /** What it draws now. */
    get look(): Rendered {
        return this.render(this.presence.value.shown)
    }

    /** Where the island puts it, or how it draws, changed. */
    redraw() {
        this.presence.redraw()
    }

    /** What its opacity will be, `step` s apart from now on, if nothing sends it elsewhere. */
    forecast(step: number, count: number): number[] {
        const { last } = this
        if (!last) return new Array<number>(count).fill(this.look.opacity)
        const { from, was, to, entry, since } = last
        const passed = this.clock.now - since
        const path = pathOf(from, was, to, entry)
        return Array.from(
            { length: count },
            (_, i) => this.render(path(passed + i * step)).opacity
        )
    }

    /** opacity, blur, scale for presence `p` on this slot's way in or out. */
    private render(p: number): Rendered {
        const q = clamp(p, 0, 1)
        const base = this.map(q)
        const carry = this.carry
        if (!carry) return base
        const p0 = clamp(carry.from, 0, 1)
        const span = this.direction === 'in' ? 1 - p0 : p0
        const f =
            span <= 1e-6
                ? 0
                : clamp(
                      this.direction === 'in' ? (1 - q) / span : q / span,
                      0,
                      1
                  )
        const at0 = this.map(p0)
        return {
            opacity: base.opacity + (carry.opacity - at0.opacity) * f,
            blur: Math.max(0, base.blur + (carry.blur - at0.blur) * f),
            scale: base.scale + (carry.scale - at0.scale) * f,
        }
    }

    private map(p: number): Rendered {
        if (this.mode() === 'reduced') return { opacity: p, blur: 0, scale: 1 }
        const m = this.motion
        if (this.direction === 'in')
            return {
                opacity: p ** m.fade,
                blur: m.enterBlur * (1 - p) ** m.sharpen,
                scale: m.scale + (1 - m.scale) * p,
            }
        const exitScale = m.exitScale ?? m.scale
        return {
            opacity: p ** m.exitFade,
            blur: m.blur * (1 - p),
            scale: exitScale + (1 - exitScale) * p,
        }
    }

    dispose() {
        this.presence.dispose()
    }
}

/**
 * Where a presence is some seconds after it was sent to `to`, for a look
 * ahead: until its delay is over it goes on as it did.
 */
function pathOf(
    from: State,
    was: { readonly to: number; readonly by: Transition | null },
    to: number,
    { by, delay }: Entry
): (seconds: number) => number {
    if (by === null) return () => to
    const probe = ani.value(
        { shown: from.value },
        { clock: STILL, reducedMotion: 'ignore', tolerance: UNIT }
    )
    if (was.by !== null)
        probe.to(
            { shown: was.to },
            { transition: was.by, velocity: { shown: from.velocity } }
        )
    const way = probe.to(ani.delay(delay, ani.to({ shown: to }, by)))
    return (seconds) => {
        way.seek(seconds)
        return probe.value.shown
    }
}

/** A layer of content: one activity in one presentation, laid out at rest. */
class ContentLayer {
    direction: 'in' | 'out' = 'in'

    constructor(
        readonly key: string,
        readonly kind: LayerKind,
        public element: HTMLElement,
        public rest: ShapeTarget,
        public slots: Map<SlotName, ContentSlot>,
        public centres: Partial<Record<SlotName, Point>>
    ) {}
}

export interface MeasuredLayer {
    readonly slots: Map<SlotName, HTMLElement>
    readonly sizes: SlotSizes
}

/**
 * The slots of a layer element (`[data-slot]` children) and their sizes. A
 * read: call it outside frames (a layout effect). A slot that measures 0
 * (no layout engine) falls back to its `data-w` / `data-h`.
 */
export function measureLayer(element: HTMLElement): MeasuredLayer {
    const slots = new Map<SlotName, HTMLElement>()
    const sizes: Partial<Record<SlotName, Size>> = {}
    for (const node of element.querySelectorAll<HTMLElement>('[data-slot]')) {
        const name = node.dataset.slot as SlotName
        slots.set(name, node)
        sizes[name] = {
            w: node.offsetWidth || Number(node.dataset.w) || 0,
            h: node.offsetHeight || Number(node.dataset.h) || 0,
        }
    }
    return { slots, sizes }
}

/** Which lobe a press is on: the pill, or the split's detached capsule. */
export type Lobe = 'pill' | 'bubble'

interface Press {
    readonly down: number
    readonly expandable: boolean
    readonly lobe: Lobe
    decided: boolean
}

/** Where the shape starts: the sensor, with the capsule inside its trailing end. */
const IDLE = {
    left: -M.idle.width / 2,
    right: M.idle.width / 2,
    top: M.top as number,
    height: M.idle.height as number,
    radius: M.idle.height / 2,
    bubbleLeft: M.idle.width / 2 - M.idle.height,
    bubbleRight: M.idle.width / 2,
    bubbleHeight: 0,
    squish: 0,
    /** The capsule's own swell (a press on the split's detached lobe). */
    bubbleSquish: 0,
    shadow: 0,
}
type Shape = Readonly<typeof IDLE>
type ShapeKey = keyof Shape
const EDGES = [
    'left',
    'right',
    'top',
    'height',
    'radius',
    'bubbleLeft',
    'bubbleRight',
    'bubbleHeight',
] as const satisfies readonly ShapeKey[]

const shapeOn = (clock: IslandClock) =>
    ani.value(
        { ...IDLE },
        {
            clock,
            // it eases then
            reducedMotion: 'ignore',
            tolerance: Object.fromEntries(
                (Object.keys(IDLE) as ShapeKey[]).map((key) => [
                    key,
                    /squish|shadow/i.test(key) ? UNIT : PX,
                ])
            ),
        }
    )

export class IslandEngine {
    private readonly clock: IslandClock
    private readonly shape
    private readonly layers = new Map<string, ContentLayer>()
    private presented: Presentation = 'idle'
    private target: ShapeTarget = restShape('idle', { main: {} }, 0)
    private surface: IslandSurface | null = null
    /** Undoes what was bound to the surface. */
    private bound: (() => void)[] = []
    private screenWidth: number
    private disposed = false
    private press: Press | null = null
    /** Every timer the current press set: a new press or a cancel drops them. */
    private pressTimers: number[] = []
    private lastTransition: ShapeTransition | null = null
    /** The status items' boxes in the outline's coordinates, measured at attach and on a width change. */
    private statusBoxes: StatusBox[] = []
    private written = { pill: '', bubble: '', neck: '' }

    constructor(private readonly options: IslandEngineOptions) {
        this.clock = new IslandClock(options.clock)
        this.shape = shapeOn(this.clock)
        this.shape.onUpdate(() => this.draw())
        this.screenWidth = options.screenWidth
    }

    /** The shape's numbers are about the screen's middle; this is where that is. */
    private get middle(): number {
        return this.screenWidth / 2
    }

    /** The presentation the shape is heading for. */
    get presentation(): Presentation {
        return this.presented
    }

    /** The transition the last change took (for tests and the HUD). */
    get transition(): ShapeTransition | null {
        return this.lastTransition
    }

    /** Gesture-shaped timers on the island's time. */
    get timers() {
        return this.clock.timers
    }

    private readonly mode = (): Mode =>
        this.clock.reducedMotion ? 'reduced' : 'spring'

    attach(surface: IslandSurface | null) {
        for (const undo of this.bound) undo()
        this.bound = []
        this.surface = surface
        this.written = { pill: '', bubble: '', neck: '' }
        this.measureStatus()
        if (!surface) return
        const { shape } = this
        const { content, shadow, status, hit, bubbleHit } = surface
        /** The capsule's hit area stays where the capsule was last. */
        let lobe: Partial<ReturnType<typeof hitBox>> = {}
        this.bound = [
            shape.bind(content, (at) => ({ clipPath: this.clipOf(at) })),
            shape.bind(shadow, (at) => {
                const { left, top, width, height } = this.outlineOf(at)
                // The expanded shadow follows the opening and fades with it.
                const w = Math.max(
                    1,
                    this.screenWidth - 2 * M.expanded.sideInset
                )
                return {
                    transform: `translate3d(${(left + this.middle).toFixed(2)}px,${top.toFixed(2)}px,0) scale(${(width / w).toFixed(4)},${(height / 100).toFixed(4)})`,
                    opacity: (at.shadow * openness(height)).toFixed(4),
                }
            }),
        ]
        if (status)
            this.bound.push(
                shape.bind(status, (at) => ({
                    opacity: (1 - openness(this.outlineOf(at).height)).toFixed(
                        3
                    ),
                }))
            )
        if (hit)
            this.bound.push(
                shape.bind(hit, (at) => hitBox(this.outlineOf(at), this.middle))
            )
        if (bubbleHit)
            this.bound.push(
                shape.bind(bubbleHit, (at) => {
                    const { bubble } = this.outlineOf(at)
                    if (bubble) lobe = hitBox(bubble, this.middle)
                    return lobe
                })
            )
        this.draw()
    }

    setScreenWidth(width: number) {
        this.screenWidth = width
        this.measureStatus()
        this.redraw()
    }

    /** Reads where the status items sit, in the outline's coordinates (not in a frame). */
    private measureStatus() {
        for (const box of this.statusBoxes) box.dispose()
        this.statusBoxes = []
        const surface = this.surface
        if (!surface?.statusItems?.length) return
        const frame = surface.svg.getBoundingClientRect()
        if (!(frame.width > 0) || !(this.screenWidth > 0)) return
        const k = this.screenWidth / frame.width
        for (const element of surface.statusItems) {
            const r = element.getBoundingClientRect()
            this.statusBoxes.push(
                new StatusBox(
                    element,
                    (r.left - frame.left) * k,
                    (r.right - frame.left) * k,
                    (r.top - frame.top) * k,
                    (r.bottom - frame.top) * k,
                    this.clock
                )
            )
        }
    }

    /** One number of the shape now, and how fast it changes. */
    private state(key: ShapeKey): State {
        return {
            value: this.shape.value[key],
            velocity: this.shape.velocity[key],
        }
    }

    /** The outline drawn now, swell included: value and velocity per edge. */
    pose() {
        return poseOf(this.shape.value, this.shape.velocity)
    }

    /** The capsule drawn now, its own swell included, or null when there is none. */
    bubbleAt(): Box | null {
        return bubbleOf(this.shape.value)
    }

    /** Opacity, blur and scale a layer's slot draws now (tests, HUD). */
    look(key: string, slot: SlotName): Rendered | null {
        return this.layers.get(key)?.slots.get(slot)?.look ?? null
    }

    layerDirection(key: string): 'in' | 'out' | null {
        return this.layers.get(key)?.direction ?? null
    }

    /**
     * Moves to a new presentation: picks the transition, sends the shape off
     * and crossfades the content. Call it once the incoming layers are in the
     * DOM (a layout effect); it draws the first frame at once.
     */
    present(input: PresentInput, options: { instant?: boolean } = {}) {
        if (this.disposed) return
        const mode: Timing = options.instant ? 'instant' : this.mode()
        const transition = shapeTransition(this.presented, input.presentation, {
            swap: input.swap,
            swelling: this.press?.decided === true,
            alert: input.alert,
        })
        if (this.press?.decided) this.press = null
        if (
            this.presented !== input.presentation ||
            input.swap ||
            !sameShape(this.target, input.shape)
        )
            this.retarget(transition, input.shape, mode)
        this.crossfade(transition, input, mode)
        this.presented = input.presentation
        this.target = input.shape
        this.lastTransition = transition
        this.redraw()
    }

    /** Touch-down on the island: it swells from here. */
    pressDown(expandable: boolean, lobe: Lobe = 'pill') {
        if (this.disposed) return
        const down = this.clock.now
        // A new press owns the swell: whatever the last one scheduled is void.
        this.dropPressTimers()
        const last = this.press
        if (last && last.lobe !== lobe) this.swell(last.lobe, 0)
        this.press = { down, expandable, decided: false, lobe }
        if (this.mode() === 'reduced') return
        this.swell(lobe, 1)
        if (!expandable)
            this.pressTimers.push(
                this.clock.at(down + MOTION.press.holdReturn, () =>
                    this.swell(lobe, 0)
                )
            )
    }

    /**
     * The press is still held at `press.decide`: a long press. An expandable
     * island expands at `longPress` from touch-down, even if the finger lifts.
     */
    pressDecided() {
        const press = this.press
        if (!press || press.decided || this.disposed) return
        press.decided = true
        if (!press.expandable) return
        this.pressTimers.push(
            // Its press owns this timer: a cancel or a new press drops it.
            this.clock.at(press.down + MOTION.longPress, () =>
                this.options.onLongPress?.()
            )
        )
    }

    /** The finger lifted: before the decision a tap (the swell turns back at `tapReturn`); after it, the expansion stands. */
    pressEnded() {
        const press = this.press
        if (!press || this.disposed) return
        if (press.decided && press.expandable) return
        this.press = null
        if (this.mode() === 'reduced') return
        this.pressTimers.push(
            this.clock.at(
                Math.max(this.clock.now, press.down + MOTION.press.tapReturn),
                () => this.swell(press.lobe, 0)
            )
        )
    }

    /**
     * The press was cancelled (the browser took the pointer, or the press
     * failed): no primary action. A pending expansion is dropped and the
     * swell comes back at once.
     */
    pressCancelled() {
        const press = this.press
        if (!press || this.disposed) return
        this.press = null
        this.dropPressTimers()
        if (this.mode() === 'reduced') return
        this.swell(press.lobe, 0)
    }

    /** Swells a lobe under the finger, or lets it back. */
    private swell(lobe: Lobe, to: 0 | 1) {
        this.shape.to(
            { [lobe === 'bubble' ? 'bubbleSquish' : 'squish']: to },
            swift(to === 1 ? MOTION.press.swell : MOTION.press.release)
        )
    }

    private dropPressTimers() {
        for (const id of this.pressTimers) this.clock.off(id)
        this.pressTimers = []
    }

    /** Nothing moves after it: the island stays as it is drawn. */
    dispose() {
        this.disposed = true
        this.shape.dispose()
        for (const layer of this.layers.values())
            for (const slot of layer.slots.values()) slot.dispose()
        this.layers.clear()
        for (const box of this.statusBoxes) box.dispose()
        this.statusBoxes = []
        this.clock.dispose()
        this.bound = []
        this.surface = null
    }

    /* ───────────────────────── choreography ───────────────────────── */

    /** Sends one number of the shape to `to`, after `delay` s, from where and how it moves then. */
    private go(key: ShapeKey, to: number, spring: SwiftSpring, delay = 0) {
        const by = swift(spring)
        this.shape.to(
            delay > 0
                ? ani.delay(delay, ani.to({ [key]: to }, by))
                : { [key]: to },
            by
        )
    }

    /**
     * The same from a state a change folds in (a swell, a merging capsule):
     * until its delay is over it carries on from there, toward where it was
     * heading.
     */
    private leave(
        key: ShapeKey,
        to: number,
        spring: SwiftSpring,
        delay: number,
        { value, velocity }: State
    ) {
        const heading = this.shape.target[key]
        this.shape.set({ [key]: value })
        this.shape.to(
            { [key]: delay > 0 ? heading : to },
            { transition: swift(spring), velocity: { [key]: velocity } }
        )
        if (delay > 0) this.go(key, to, spring, delay)
    }

    private head(
        key: ShapeKey,
        to: number,
        spring: SwiftSpring,
        delay: number,
        from: State | undefined
    ) {
        if (from) this.leave(key, to, spring, delay, from)
        else this.go(key, to, spring, delay)
    }

    private retarget(kind: ShapeTransition, target: ShapeTarget, mode: Timing) {
        const { shape } = this
        const edgesOf = (keys: readonly (typeof EDGES)[number][]) =>
            Object.fromEntries(keys.map((key) => [key, target[key]]))
        if (mode === 'instant') {
            shape.set({
                ...edgesOf(EDGES),
                squish: 0,
                bubbleSquish: 0,
                shadow: 1,
            })
            return
        }
        const idle = restShape('idle', { main: {} }, this.screenWidth)
        const heightNow = shape.value.height
        const opening =
            target.height > idle.height + 1 &&
            heightNow < idle.height + 0.05 * (target.height - idle.height)
        if (mode === 'spring' && opening) {
            shape.set({ shadow: 0 })
            this.go(
                'shadow',
                1,
                kind === 'pressExpand'
                    ? MOTION.shadowRampPress
                    : MOTION.shadowRamp
            )
        } else shape.set({ shadow: 1 })

        if (mode === 'reduced') {
            shape.set({ bubbleHeight: target.bubbleHeight })
            shape.to(
                {
                    ...edgesOf(EDGES.filter((key) => key !== 'bubbleHeight')),
                    squish: 0,
                    bubbleSquish: 0,
                },
                REDUCED
            )
            return
        }

        const edges = MOTION.shape[kind]
        const via = MOTION.viaIdle[kind]
        const second =
            kind === 'collapse' || kind === 'alertCollapse'
                ? MOTION.retarget[kind]
                : edges
        const body = MOTION.body[kind]
        const corner = MOTION.corner[kind]

        // A swell folds into the change: it starts from the swollen outline
        // and its speed.
        const start: Partial<
            Record<'left' | 'right' | 'top' | 'height' | 'radius', State>
        > = {}
        if (swells(this.state('squish'))) {
            Object.assign(start, this.pose())
            shape.set({ squish: 0 })
        }
        // The capsule's own swell folds in the same way (its edges and height).
        const bubbleFolded = swells(this.state('bubbleSquish'))
            ? bubblePose(shape.value, shape.velocity)
            : null
        if (bubbleFolded) shape.set({ bubbleSquish: 0 })
        const rightNow = start.right ?? this.state('right')
        const bubbleShown = shape.value.bubbleHeight >= 0.5
        const h = target.bubbleHeight || M.split.height

        // A split shows its capsule whether it comes from the compact pill
        // ('split') or from idle ('appear'): the capsule grows out of the
        // pill's trailing end either way.
        const parting =
            kind === 'split' || (kind === 'appear' && target.bubbleHeight > 0)
        if (parting || (kind === 'collapseSplit' && target.bubbleHeight > 0)) {
            // The capsule grows out of the pill's trailing end: its right edge
            // rides the shape's spring, its left edge parts and the neck pinches.
            shape.set({ bubbleHeight: target.bubbleHeight })
            this.leave('bubbleRight', idle.right, edges, 0, rightNow)
            this.leave('bubbleLeft', idle.right - h, edges, 0, {
                value: rightNow.value - h,
                velocity: rightNow.velocity,
            })
            const { split, collapseSplit: out } = MOTION.bubble
            if (parting) {
                this.go('bubbleRight', target.bubbleRight, edges, via)
                this.go('bubbleLeft', target.bubbleLeft, split, split.delay)
            } else {
                this.go('bubbleRight', target.bubbleRight, out, out.delay)
                this.go('bubbleLeft', target.bubbleLeft, out, out.delay)
            }
        } else if (kind === 'unsplit' && bubbleShown) {
            // The capsule closes its gap and slides in under the sensor as its own lobe.
            const bh = shape.value.bubbleHeight
            const { unsplit, unsplitSlide, unsplitAbsorb } = MOTION.bubble
            this.head(
                'bubbleLeft',
                target.right - bh,
                unsplit,
                0,
                bubbleFolded?.left
            )
            this.head(
                'bubbleRight',
                target.right,
                unsplitSlide,
                0,
                bubbleFolded?.right
            )
            if (bubbleFolded)
                shape.set({ bubbleHeight: bubbleFolded.height.value })
            shape.to(ani.delay(unsplitAbsorb, ani.set({ bubbleHeight: 0 })))
        } else if (bubbleShown && target.bubbleHeight === 0) {
            // Anything else that ends the split merges the capsule within a tick.
            const bubbleRight = bubbleFolded?.right ?? this.state('bubbleRight')
            if (bubbleRight.value > rightNow.value) start.right = bubbleRight
            // A pressed capsule is taller than the pill: it stays the
            // outline's trailing lobe (below) and settles its swell under it,
            // never dropping out in a tick.
            if (bubbleFolded)
                this.leave('bubbleHeight', 0, edges, 0, bubbleFolded.height)
            else shape.set({ bubbleHeight: 0 })
        } else if (!bubbleShown)
            shape.set({
                bubbleHeight: 0,
                bubbleRight: target.right,
                bubbleLeft: target.right - h,
            })

        const edge = (
            key: ShapeKey,
            to: number,
            idleTo: number,
            from?: State
        ) => {
            this.head(key, via > 0 ? idleTo : to, edges, 0, from)
            if (via > 0) this.go(key, to, second, via)
        }
        edge('left', target.left, idle.left, start.left)
        edge('right', target.right, idle.right, start.right)
        if (bubbleFolded && kind !== 'unsplit' && target.bubbleHeight === 0) {
            // the merging lobe rides the outline's trailing edge on its springs
            const width = bubbleFolded.right.value - bubbleFolded.left.value
            edge('bubbleRight', target.right, idle.right, bubbleFolded.right)
            edge(
                'bubbleLeft',
                target.right - width,
                idle.right - width,
                bubbleFolded.left
            )
        }
        this.head('height', target.height, body, body.delay, start.height)
        this.head('radius', target.radius, corner, corner.delay, start.radius)
        if ((kind === 'collapse' || kind === 'alertCollapse') && via > 0) {
            const lifted = target.top - MOTION.collapseLift
            this.head('top', lifted, body, 0, start.top)
            this.go('top', target.top, second, via)
        } else this.head('top', target.top, body, body.delay, start.top)
    }

    private crossfade(
        transition: ShapeTransition,
        input: PresentInput,
        timingMode: Timing
    ) {
        const motion: ContentMotion = MOTION.contentTiming[transition]
        const timing = (
            base: SwiftSpring & { readonly delay: number },
            extra = 0,
            latest = Number.POSITIVE_INFINITY
        ): Entry =>
            timingMode === 'instant'
                ? { by: null, delay: 0 }
                : timingMode === 'reduced'
                  ? { by: REDUCED, delay: 0 }
                  : {
                        by: swift(base),
                        delay: Math.max(
                            0,
                            Math.min(base.delay + extra, latest)
                        ),
                    }
        const incoming = new Set(input.layers.map((layer) => layer.key))
        for (const layer of this.layers.values()) {
            if (incoming.has(layer.key) || layer.direction === 'out') continue
            layer.direction = 'out'
            layer.element.style.pointerEvents = 'none'
            this.goneAfter(
                layer,
                [...layer.slots.values()].map((slot) =>
                    slot.go('out', motion, timing(motion.exit))
                )
            )
        }
        // The handoff: content never empties between layers (see `handoff`).
        const handoff =
            timingMode === 'spring'
                ? this.handoff(motion)
                : Number.POSITIVE_INFINITY
        for (const layerInput of input.layers) {
            const measured = measureLayer(layerInput.element)
            const centres = slotCentres(
                layerInput.kind,
                input.shape,
                measured.sizes
            )
            let layer = this.layers.get(layerInput.key)
            const fresh = !layer
            if (layer) {
                layer.element = layerInput.element
                layer.rest = input.shape
                layer.centres = centres
                for (const [name, slot] of layer.slots) {
                    const size = measured.sizes[name]
                    if (size) slot.size = size
                }
            } else {
                layer = new ContentLayer(
                    layerInput.key,
                    layerInput.kind,
                    layerInput.element,
                    input.shape,
                    new Map(),
                    centres
                )
                const own = layer
                for (const [name, element] of measured.slots)
                    layer.slots.set(
                        name,
                        new ContentSlot(
                            name,
                            element,
                            measured.sizes[name] ?? { w: 0, h: 0 },
                            this.clock,
                            this.mode,
                            (slot, scale) => this.place(own, slot, scale)
                        )
                    )
                this.layers.set(layer.key, layer)
            }
            layer.element.style.pointerEvents =
                input.presentation === 'expanded' ? 'auto' : 'none'
            if (!fresh && layer.direction === 'in') continue
            layer.direction = 'in'
            for (const slot of layer.slots.values()) {
                const trailing =
                    slot.name === 'trailing' ? motion.trailingEnter : undefined
                const bubble =
                    layer.kind === 'bubble' ? (motion.bubbleDelay ?? 0) : 0
                slot.go(
                    'in',
                    motion,
                    timing(trailing ?? motion.enter, bubble, handoff)
                )
            }
        }
    }

    /** Lets a leaving layer go once every slot of it is gone, unless it came back. */
    private async goneAfter(
        layer: ContentLayer,
        exits: readonly Promise<string>[]
    ) {
        const ends = await Promise.all(exits)
        if (this.disposed || ends.some((end) => end !== 'ended')) return
        for (const slot of layer.slots.values()) slot.dispose()
        this.layers.delete(layer.key)
        this.options.onLayerGone(layer.key)
    }

    /**
     * The handoff (no empty island between two content layers): the latest
     * start, no later than the reference's (the transition's own delay), at
     * which the incoming layer keeps the most visible content at `COVERAGE` or
     * above while the leaving layers fade on their own springs. The order
     * stays the reference's: out first, then in. Worked out once, at the
     * change, from where the motions will be.
     */
    private handoff({ enter, fade }: ContentMotion): number {
        const { delay } = enter
        const leaving: ContentSlot[] = []
        for (const layer of this.layers.values())
            if (layer.direction === 'out') leaving.push(...layer.slots.values())
        if (!leaving.length) return delay
        const STEP = 1 / 240
        const count = Math.ceil(1.5 / STEP) + 1
        const out = new Array<number>(count).fill(0)
        for (const slot of leaving)
            slot.forecast(STEP, count).forEach((opacity, i) => {
                out[i] = Math.max(out[i]!, opacity)
            })
        const enters = pathOf(
            { value: 0, velocity: 0 },
            { to: 0, by: null },
            1,
            { by: swift(enter), delay: 0 }
        )
        const known = new Map<number, number>()
        const shownAt = (seconds: number) => {
            if (seconds <= 0) return 0
            let shown = known.get(seconds)
            if (shown === undefined) {
                const p = clamp(enters(seconds), 0, 1)
                shown = this.mode() === 'reduced' ? p : p ** fade
                known.set(seconds, shown)
            }
            return shown
        }
        const covers = (start: number) => {
            for (let i = 0; i < count; i++) {
                const shown = shownAt(i * STEP - start)
                if (Math.max(out[i]!, shown) < COVERAGE) return false
                if (out[i]! < 1e-3 && shown >= COVERAGE) return true
            }
            return true
        }
        for (let start = delay; start > 0; start -= STEP)
            if (covers(start)) return start
        return 0
    }

    /* ───────────────────────── drawing ───────────────────────── */

    /** The outline's geometry for `at`, about the screen's middle; worked out once a frame. */
    private outlineOf(at: Shape): Outline {
        const known = this.outline
        if (known?.at === at) return known
        const pose = poseOf(at, NO_SPEED)
        const left = pose.left.value
        this.outline = {
            at,
            left,
            top: pose.top.value,
            width: Math.max(0, pose.right.value - left),
            height: Math.max(0, pose.height.value),
            radius: pose.radius.value,
            bubble: bubbleOf(at),
        }
        return this.outline
    }
    private outline: Outline | null = null

    /** Content is clipped concentric with the outline, its corner capped. */
    private clipOf(at: Shape): string {
        const { left, top, width, height, radius, bubble } = this.outlineOf(at)
        const inset = Math.max(0, radius - M.contentClip.radius)
        let clip = continuousRectPath(
            left + inset + this.middle,
            top + inset,
            width - 2 * inset,
            height - 2 * inset,
            Math.min(radius, M.contentClip.radius),
            M.corner.smoothing
        )
        if (bubble) clip += ` ${lobePath(bubble, this.middle)}`
        return clip ? `path('${clip}')` : 'inset(50%)'
    }

    /** Where the shape puts a slot now: its centre keeps its share of the shape, and it scales with it. */
    private place(layer: ContentLayer, slot: ContentSlot, scale: number) {
        const at = this.shape.value
        const { left, top, width, height, radius, bubble } = this.outlineOf(at)
        const shape: ShapeTarget = {
            left,
            right: left + width,
            top,
            height,
            radius,
            bubbleLeft: bubble?.left ?? left + width - height,
            bubbleRight: bubble ? bubble.left + bubble.width : left + width,
            bubbleHeight: bubble?.height ?? 0,
        }
        const from = followBox(layer.kind, layer.rest)
        const to = followBox(layer.kind, shape)
        const sx = from.width > 0 ? to.width / from.width : 1
        const sy = from.height > 0 ? to.height / from.height : 1
        const k = clamp(
            (Math.max(0, sx) * Math.max(0, sy)) ** (M.content.follow / 2),
            M.content.followMin,
            M.content.followMax
        )
        const c = layer.centres[slot.name]
        if (!c) return undefined
        const fx = from.width > 0 ? (c.x - from.left) / from.width : 0.5
        const fy = from.height > 0 ? (c.y - from.top) / from.height : 0.5
        const x = to.left + fx * to.width + this.middle
        const y = to.top + fy * to.height
        return `translate3d(${(x - slot.size.w / 2).toFixed(2)}px,${(y - slot.size.h / 2).toFixed(2)}px,0) scale(${(k * scale).toFixed(4)})`
    }

    /** Draws everything anew: something no number of the shape says has changed. */
    private redraw() {
        this.outline = null
        this.shape.redraw()
        this.draw()
    }

    /** Draws what is no style of an element: the outline, and all that goes by it. */
    private draw() {
        const { surface, middle } = this
        if (!surface) return
        const { left, top, width, height, radius, bubble } = this.outlineOf(
            this.shape.value
        )
        this.write(
            'pill',
            continuousRectPath(
                left + middle,
                top,
                width,
                height,
                radius,
                M.corner.smoothing
            )
        )
        const r = Math.min(height, width) / 2
        this.write('bubble', bubble ? lobePath(bubble, this.middle) : '')
        this.write(
            'neck',
            bubble
                ? bridgePath(
                      { x: left + width - r + middle, y: top + height / 2, r },
                      {
                          x: bubble.left + bubble.height / 2 + middle,
                          y: bubble.top + bubble.height / 2,
                          r: bubble.height / 2,
                      },
                      M.bridge
                  )
                : ''
        )
        // the island is drawn above the status bar: never over a glyph of it
        const boxes = [
            { left, top, width, height },
            ...(bubble ? [bubble] : []),
        ]
        const shapes = boxes.map((box) => ({
            left: box.left + middle,
            right: box.left + middle + box.width,
            top: box.top,
            bottom: box.top + box.height,
        }))
        for (const box of this.statusBoxes)
            box.under(shapes, this.clock.reducedMotion)
        for (const layer of this.layers.values())
            for (const slot of layer.slots.values()) slot.redraw()
    }

    private write(key: 'pill' | 'bubble' | 'neck', d: string) {
        if (this.written[key] === d) return
        this.written[key] = d
        this.surface![key].setAttribute('d', d)
    }
}

/** The drawn pill and capsule, about the screen's middle. */
interface Outline extends Box {
    /** What it was worked out from. */
    readonly at: Shape
    readonly radius: number
    readonly bubble: Box | null
}

const NO_SPEED: Shape = Object.fromEntries(
    Object.keys(IDLE).map((key) => [key, 0])
) as Shape

/** How open the island is, by its height: 0 the sensor's, 1 the least expanded one's. */
const openness = (height: number) =>
    clamp(
        (height - M.idle.height) / (M.expanded.minHeight - M.idle.height),
        0,
        1
    )

/** Whether a press still shows in a swell. */
const swells = ({ value, velocity }: State) =>
    Math.abs(value) > 1e-4 || Math.abs(velocity) > 1e-3

const lobePath = ({ left, top, width, height }: Box, middle: number) =>
    continuousRectPath(
        left + middle,
        top,
        width,
        height,
        height / 2,
        M.corner.smoothing
    )

const hitBox = ({ left, top, width, height }: Box, middle: number) => ({
    transform: `translate(${(left + middle).toFixed(1)}px,${top.toFixed(1)}px)`,
    width: `${width.toFixed(1)}px`,
    height: `${height.toFixed(1)}px`,
})

const state = (value: number, velocity: number): State => ({ value, velocity })

/** The outline for the numbers `v` that change by `d`, swollen about its centre. */
function poseOf(v: Shape, d: Shape) {
    const g = 1 + v.squish * M.press.swell
    const vg = d.squish * M.press.swell
    const cx = (v.left + v.right) / 2
    const vcx = (d.left + d.right) / 2
    const w = v.right - v.left
    const vw = d.right - d.left
    const cy = v.top + v.height / 2
    const vcy = d.top + d.height / 2
    const half = (w * g) / 2
    const vhalf = (vw * g + w * vg) / 2
    const hh = (v.height * g) / 2
    const vhh = (d.height * g + v.height * vg) / 2
    return {
        left: state(cx - half, vcx - vhalf),
        right: state(cx + half, vcx + vhalf),
        top: state(cy - hh, vcy - vhh),
        height: state(2 * hh, 2 * vhh),
        radius: state(v.radius * g, d.radius * g + v.radius * vg),
    }
}

/** The capsule's edges and height, swollen about its centre (value and velocity). */
function bubblePose(v: Shape, d: Shape) {
    const g = 1 + v.bubbleSquish * M.press.swell
    const vg = d.bubbleSquish * M.press.swell
    const cx = (v.bubbleLeft + v.bubbleRight) / 2
    const vcx = (d.bubbleLeft + d.bubbleRight) / 2
    const w = v.bubbleRight - v.bubbleLeft
    const half = (w * g) / 2
    const vhalf = ((d.bubbleRight - d.bubbleLeft) * g + w * vg) / 2
    return {
        left: state(cx - half, vcx - vhalf),
        right: state(cx + half, vcx + vhalf),
        height: state(
            v.bubbleHeight * g,
            d.bubbleHeight * g + v.bubbleHeight * vg
        ),
    }
}

/** The capsule for the numbers `v`, or null when there is none. */
function bubbleOf(v: Shape): Box | null {
    if (v.bubbleHeight < 0.5) return null
    const { left, right, height } = bubblePose(v, NO_SPEED)
    return {
        left: left.value,
        top: v.top + (v.height - height.value) / 2,
        width: Math.max(height.value, right.value - left.value),
        height: height.value,
    }
}

function sameShape(a: ShapeTarget, b: ShapeTarget): boolean {
    return (
        a.left === b.left &&
        a.right === b.right &&
        a.top === b.top &&
        a.height === b.height &&
        a.radius === b.radius &&
        a.bubbleLeft === b.bubbleLeft &&
        a.bubbleRight === b.bubbleRight &&
        a.bubbleHeight === b.bubbleHeight
    )
}
