import type { Animatable, Clock } from '@freestylejs/ani-core'
import type { Clock as TimerClock } from '@freestylejs/ani-gesture'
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
import {
    type ChannelMotion,
    type ChannelState,
    INSTANT,
    SpringChannel,
    spring,
} from './spring_channel'

/**
 * The Dynamic Island's renderer, on Ani's clock and physical springs.
 *
 * Every animated property of the shape is one `SpringChannel` (closed form,
 * `physics.spring`): the edges, top, height, corner, the detached capsule's
 * edges, the press swell and the shadow. A presentation change retargets them
 * per transition (islandcn's fitted choreography, `island_tables.ts`): edges
 * through the idle shape where the phone does, height and corner on their own
 * springs and delays. Content layers are laid out for their own resting shape;
 * while the shape morphs, each slot keeps its centre at the same fraction of
 * the current shape and scales with it, and layers crossfade with overlapping
 * presence springs (blur, scale, opacity), so the island never shows an empty
 * frame or reflows leaving content. A reversed layer carries what it drew.
 *
 * The engine is the only writer of everything it moves. It subscribes to the
 * clock only while something moves, reads no layout in a frame, and writes in
 * the clock's commit phase: the SVG outline, the content clip, the slot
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

const PX = { position: 0.01, speed: 0.5 }
const UNIT = { position: 0.002, speed: 0.02 }

const clamp = (v: number, min: number, max: number) =>
    Math.min(max, Math.max(min, v))
const tween = (): ChannelMotion => ({
    kind: 'tween',
    duration: MOTION.reduced.duration,
})

interface Rendered {
    readonly opacity: number
    readonly blur: number
    readonly scale: number
}

/** One slot of a content layer: where it rests, and how present it is. */
class ContentSlot {
    readonly presence = new SpringChannel(0, UNIT)
    direction: 'in' | 'out' = 'in'
    motion: ContentMotion = MOTION.contentTiming.resize
    private carry: (Rendered & { readonly from: number }) | null = null
    private written = { transform: '', opacity: '', filter: '', will: '' }

    constructor(
        readonly name: SlotName,
        readonly element: HTMLElement,
        public size: Size
    ) {}

    /** Heads in or out on the transition's timing, carrying what it drew. */
    go(
        direction: 'in' | 'out',
        time: number,
        motion: ContentMotion,
        timing: ChannelMotion,
        mode: Mode
    ) {
        const p = this.presence.valueAt(time)
        const moving = !this.presence.settledAt(time)
        if (direction !== this.direction && moving)
            this.carry = { ...this.render(p, mode), from: p }
        else if (direction !== this.direction) this.carry = null
        this.direction = direction
        this.motion = motion
        this.presence.set(direction === 'in' ? 1 : 0, time, timing)
    }

    /** opacity, blur, scale for presence `p` on this slot's way in or out. */
    render(p: number, mode: Mode): Rendered {
        const q = clamp(p, 0, 1)
        const base = this.map(q, mode)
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
        const at0 = this.map(p0, mode)
        return {
            opacity: base.opacity + (carry.opacity - at0.opacity) * f,
            blur: Math.max(0, base.blur + (carry.blur - at0.blur) * f),
            scale: base.scale + (carry.scale - at0.scale) * f,
        }
    }

    private map(p: number, mode: Mode): Rendered {
        if (mode === 'reduced') return { opacity: p, blur: 0, scale: 1 }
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

    write(transform: string, look: Rendered) {
        const style = this.element.style
        const opacity = look.opacity.toFixed(4)
        const blurred = look.blur > 0.01
        const filter = blurred ? `blur(${look.blur.toFixed(2)}px)` : 'none'
        const will = blurred
            ? 'transform, opacity, filter'
            : 'transform, opacity'
        if (transform !== this.written.transform)
            style.transform = this.written.transform = transform
        if (opacity !== this.written.opacity)
            style.opacity = this.written.opacity = opacity
        if (filter !== this.written.filter)
            style.filter = this.written.filter = filter
        if (will !== this.written.will)
            style.willChange = this.written.will = will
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

    settledOut(time: number): boolean {
        if (this.direction !== 'out') return false
        for (const slot of this.slots.values())
            if (!slot.presence.settledAt(time) || slot.presence.target !== 0)
                return false
        return true
    }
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

interface Press {
    readonly down: number
    readonly expandable: boolean
    decided: boolean
}

export class IslandEngine implements Animatable {
    private readonly channels = {
        left: new SpringChannel(-M.idle.width / 2, PX),
        right: new SpringChannel(M.idle.width / 2, PX),
        top: new SpringChannel(M.top, PX),
        height: new SpringChannel(M.idle.height, PX),
        radius: new SpringChannel(M.idle.height / 2, PX),
        bubbleLeft: new SpringChannel(M.idle.width / 2 - M.idle.height, PX),
        bubbleRight: new SpringChannel(M.idle.width / 2, PX),
        bubbleHeight: new SpringChannel(0, PX),
        squish: new SpringChannel(0, UNIT),
        shadow: new SpringChannel(0, UNIT),
    }
    private readonly layers = new Map<string, ContentLayer>()
    private timers: { id: number; at: number; run: (at: number) => void }[] = []
    private timerId = 0
    private presented: Presentation = 'idle'
    private target: ShapeTarget = restShape('idle', { main: {} }, 0)
    private surface: IslandSurface | null = null
    private screenWidth: number
    private time = 0
    private frameAt: number | null = null
    private subscribed = false
    private press: Press | null = null
    private expandAt: number | null = null
    private lastTransition: ShapeTransition | null = null
    private disposed = false
    private written = {
        pill: '',
        bubble: '',
        neck: '',
        clip: '',
        shadow: '',
        shadowOpacity: '',
        status: '',
        hit: '',
        bubbleHit: '',
    }

    constructor(private readonly options: IslandEngineOptions) {
        this.screenWidth = options.screenWidth
    }

    /**
     * A recognizer clock on the island's time: the press decision fires on the
     * same frames as the swell it decides, so a long press expands exactly
     * `longPress` after touch-down, under a manual clock too. `now()` is the
     * Ani clock's (the pointer events' time base in a browser).
     */
    readonly timerClock: TimerClock = {
        now: () => this.options.clock.now(),
        setTimeout: (callback: () => void, ms: number): unknown => {
            const id = ++this.timerId
            this.timers.push({
                id,
                at: this.now + ms / 1000,
                run: () => callback(),
            })
            this.wake()
            return id
        },
        clearTimeout: (handle: unknown): void => {
            this.timers = this.timers.filter((timer) => timer.id !== handle)
        },
    }

    /** The presentation the shape is heading for. */
    get presentation(): Presentation {
        return this.presented
    }

    /** The transition the last change took (for tests and the HUD). */
    get transition(): ShapeTransition | null {
        return this.lastTransition
    }

    /** The engine's clock time in seconds (frames advance it). */
    get now(): number {
        const at = this.frameAt
        if (at === null || this.options.clock.inFrame) return this.time
        return this.time + this.options.clock.startDelta(at)
    }

    private get mode(): Mode {
        return this.options.clock.reducedMotion ? 'reduced' : 'spring'
    }

    attach(surface: IslandSurface | null) {
        this.surface = surface
        if (surface) this.write(this.now)
    }

    setScreenWidth(width: number) {
        this.screenWidth = width
        this.write(this.now)
    }

    /** The outline drawn at `time`, swell included: value and velocity per edge. */
    pose(time: number) {
        const c = this.channels
        const L = c.left.stateAt(time)
        const R = c.right.stateAt(time)
        const T = c.top.stateAt(time)
        const H = c.height.stateAt(time)
        const Rad = c.radius.stateAt(time)
        const S = c.squish.stateAt(time)
        const g = 1 + S.value * M.press.swell
        const vg = S.velocity * M.press.swell
        const cx = (L.value + R.value) / 2
        const vcx = (L.velocity + R.velocity) / 2
        const w = R.value - L.value
        const vw = R.velocity - L.velocity
        const cy = T.value + H.value / 2
        const vcy = T.velocity + H.velocity / 2
        const half = (w * g) / 2
        const vhalf = (vw * g + w * vg) / 2
        const hh = (H.value * g) / 2
        const vhh = (H.velocity * g + H.value * vg) / 2
        const st = (value: number, velocity: number): ChannelState => ({
            value,
            velocity,
        })
        return {
            left: st(cx - half, vcx - vhalf),
            right: st(cx + half, vcx + vhalf),
            top: st(cy - hh, vcy - vhh),
            height: st(2 * hh, 2 * vhh),
            radius: st(Rad.value * g, Rad.velocity * g + Rad.value * vg),
        }
    }

    /** The capsule drawn at `time`, or null when there is none. */
    bubbleAt(time: number): Box | null {
        const c = this.channels
        const h = c.bubbleHeight.valueAt(time)
        if (h < 0.5) return null
        const left = c.bubbleLeft.valueAt(time)
        const right = c.bubbleRight.valueAt(time)
        return {
            left,
            top: c.top.valueAt(time) + (c.height.valueAt(time) - h) / 2,
            width: Math.max(h, right - left),
            height: h,
        }
    }

    /** Opacity, blur and scale a layer's slot draws at `time` (tests, HUD). */
    look(key: string, slot: SlotName, time = this.now): Rendered | null {
        const found = this.layers.get(key)?.slots.get(slot)
        return found
            ? found.render(found.presence.valueAt(time), this.mode)
            : null
    }

    layerDirection(key: string): 'in' | 'out' | null {
        return this.layers.get(key)?.direction ?? null
    }

    /**
     * Moves to a new presentation: picks the transition, retargets the shape
     * and crossfades the content. Call it once the incoming layers are in the
     * DOM (a layout effect); it draws the first frame at once.
     */
    present(input: PresentInput, options: { instant?: boolean } = {}) {
        if (this.disposed) return
        const time = this.expandAt ?? this.now
        this.expandAt = null
        const mode: Timing = options.instant ? 'instant' : this.mode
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
            this.retarget(time, transition, input.shape, mode)
        this.crossfade(time, transition, input, mode)
        this.presented = input.presentation
        this.target = input.shape
        this.lastTransition = transition
        this.write(time)
        this.wake()
    }

    /** Touch-down on the island: it swells from here. */
    pressDown(expandable: boolean) {
        if (this.disposed) return
        const time = this.now
        this.press = { down: time, expandable, decided: false }
        if (this.mode === 'reduced') return
        this.channels.squish.set(1, time, spring(MOTION.press.swell))
        if (!expandable)
            this.schedule(time + MOTION.press.holdReturn, (at) =>
                this.channels.squish.set(0, at, spring(MOTION.press.release))
            )
        this.wake()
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
        this.schedule(press.down + MOTION.longPress, (at) => {
            this.expandAt = at
            this.options.onLongPress?.()
            this.expandAt = null
        })
        this.wake()
    }

    /** The finger lifted before the decision (a tap), or the press was cancelled. */
    pressEnded() {
        const press = this.press
        if (!press || this.disposed) return
        if (press.decided && press.expandable) return
        this.press = null
        const time = this.now
        const at = Math.max(time, press.down + MOTION.press.tapReturn)
        if (this.mode === 'reduced') return
        this.schedule(at, (when) =>
            this.channels.squish.set(0, when, spring(MOTION.press.release))
        )
        this.wake()
    }

    dispose() {
        this.disposed = true
        this.timers = []
        this.sleep()
        this.surface = null
        this.layers.clear()
    }

    /* ───────────────────────── frame ───────────────────────── */

    update(dt: number) {
        if (this.disposed) return
        this.frameAt = this.options.clock.now()
        this.time += dt
        const due = this.timers.filter((t) => t.at <= this.time)
        if (due.length) {
            this.timers = this.timers.filter((t) => t.at > this.time)
            due.sort((a, b) => a.at - b.at)
            for (const timer of due) timer.run(timer.at)
        }
        for (const layer of [...this.layers.values()])
            if (layer.settledOut(this.time)) {
                this.layers.delete(layer.key)
                this.options.onLayerGone(layer.key)
            }
        if (!this.moving(this.time)) this.sleep()
    }

    commit() {
        if (!this.disposed) this.write(this.time)
    }

    private moving(time: number): boolean {
        if (this.timers.length) return true
        for (const channel of Object.values(this.channels))
            if (!channel.settledAt(time)) return true
        for (const layer of this.layers.values()) {
            if (layer.direction === 'out') return true
            for (const slot of layer.slots.values())
                if (!slot.presence.settledAt(time)) return true
        }
        return false
    }

    private wake() {
        if (this.subscribed || this.disposed) return
        this.subscribed = true
        this.options.clock.subscribe(this)
    }

    private sleep() {
        if (!this.subscribed) return
        this.subscribed = false
        this.options.clock.unsubscribe(this)
    }

    private schedule(at: number, run: (at: number) => void) {
        this.timers.push({ id: ++this.timerId, at, run })
    }

    /* ───────────────────────── choreography ───────────────────────── */

    private retarget(
        time: number,
        kind: ShapeTransition,
        target: ShapeTarget,
        mode: Timing
    ) {
        const c = this.channels
        if (mode === 'instant') {
            for (const key of [
                'left',
                'right',
                'top',
                'height',
                'radius',
                'bubbleLeft',
                'bubbleRight',
                'bubbleHeight',
            ] as const)
                c[key].jump(target[key])
            c.squish.jump(0)
            c.shadow.jump(1)
            return
        }
        const idle = restShape('idle', { main: {} }, this.screenWidth)
        const heightNow = c.height.valueAt(time)
        const opening =
            target.height > idle.height + 1 &&
            heightNow < idle.height + 0.05 * (target.height - idle.height)
        if (mode === 'spring' && opening) {
            c.shadow.set(0, time, INSTANT)
            c.shadow.set(
                1,
                time,
                spring(
                    kind === 'pressExpand'
                        ? MOTION.shadowRampPress
                        : MOTION.shadowRamp
                )
            )
        } else c.shadow.set(1, time, INSTANT)

        if (mode === 'reduced') {
            for (const key of [
                'left',
                'right',
                'top',
                'height',
                'radius',
                'bubbleLeft',
                'bubbleRight',
                'bubbleHeight',
            ] as const)
                c[key].set(
                    target[key],
                    time,
                    key === 'bubbleHeight' ? INSTANT : tween()
                )
            c.squish.set(0, time, tween())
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
            Record<'left' | 'right' | 'top' | 'height' | 'radius', ChannelState>
        > = {}
        const sq = c.squish.stateAt(time)
        if (Math.abs(sq.value) > 1e-4 || Math.abs(sq.velocity) > 1e-3) {
            Object.assign(start, this.pose(time))
            c.squish.jump(0)
        }
        const rightNow = start.right ?? c.right.stateAt(time)
        const bubbleShown = c.bubbleHeight.valueAt(time) >= 0.5
        const h = target.bubbleHeight || M.split.height

        if (
            kind === 'split' ||
            (kind === 'collapseSplit' && target.bubbleHeight > 0)
        ) {
            // The capsule grows out of the pill's trailing end: its right edge
            // rides the shape's spring, its left edge parts and the neck pinches.
            c.bubbleHeight.set(target.bubbleHeight, time, INSTANT)
            c.bubbleRight.set(idle.right, time, spring(edges), rightNow)
            c.bubbleLeft.set(idle.right - h, time, spring(edges), {
                value: rightNow.value - h,
                velocity: rightNow.velocity,
            })
            if (kind === 'split') {
                c.bubbleRight.set(target.bubbleRight, time, spring(edges, via))
                c.bubbleLeft.set(
                    target.bubbleLeft,
                    time,
                    spring(MOTION.bubble.split, MOTION.bubble.split.delay)
                )
            } else {
                const out = MOTION.bubble.collapseSplit
                c.bubbleRight.set(
                    target.bubbleRight,
                    time,
                    spring(out, out.delay)
                )
                c.bubbleLeft.set(
                    target.bubbleLeft,
                    time,
                    spring(out, out.delay)
                )
            }
        } else if (kind === 'unsplit' && bubbleShown) {
            // The capsule closes its gap and slides in under the sensor as its own lobe.
            const bh = c.bubbleHeight.valueAt(time)
            c.bubbleLeft.set(
                target.right - bh,
                time,
                spring(MOTION.bubble.unsplit)
            )
            c.bubbleRight.set(
                target.right,
                time,
                spring(MOTION.bubble.unsplitSlide)
            )
            c.bubbleHeight.set(0, time, {
                kind: 'spring',
                spring: { response: 0, dampingFraction: 1 },
                delay: MOTION.bubble.unsplitAbsorb,
            })
        } else if (bubbleShown && target.bubbleHeight === 0) {
            // Anything else that ends the split merges the capsule within a tick.
            const bubbleRight = c.bubbleRight.stateAt(time)
            if (bubbleRight.value > rightNow.value) start.right = bubbleRight
            c.bubbleHeight.set(0, time, INSTANT)
        } else if (!bubbleShown) {
            c.bubbleHeight.jump(0)
            c.bubbleRight.jump(target.right)
            c.bubbleLeft.jump(target.right - h)
        }

        const edge = (
            channel: SpringChannel,
            to: number,
            idleTo: number,
            from?: ChannelState
        ) => {
            if (via > 0) {
                channel.set(idleTo, time, spring(edges), from)
                channel.set(to, time, spring(second, via))
            } else channel.set(to, time, spring(edges), from)
        }
        edge(c.left, target.left, idle.left, start.left)
        edge(c.right, target.right, idle.right, start.right)
        c.height.set(
            target.height,
            time,
            spring(body, body.delay),
            start.height
        )
        c.radius.set(
            target.radius,
            time,
            spring(corner, corner.delay),
            start.radius
        )
        if ((kind === 'collapse' || kind === 'alertCollapse') && via > 0) {
            c.top.set(
                target.top - MOTION.collapseLift,
                time,
                spring(body),
                start.top
            )
            c.top.set(target.top, time, spring(second, via))
        } else c.top.set(target.top, time, spring(body, body.delay), start.top)
    }

    private crossfade(
        time: number,
        transition: ShapeTransition,
        input: PresentInput,
        timingMode: Timing
    ) {
        const motion: ContentMotion = MOTION.contentTiming[transition]
        const mode = this.mode
        const timing = (
            base: { response: number; dampingFraction: number; delay: number },
            extra = 0
        ): ChannelMotion =>
            timingMode === 'instant'
                ? INSTANT
                : timingMode === 'reduced'
                  ? tween()
                  : spring(base, Math.max(0, base.delay + extra))
        const incoming = new Set(input.layers.map((layer) => layer.key))
        for (const layer of this.layers.values()) {
            if (incoming.has(layer.key) || layer.direction === 'out') continue
            layer.direction = 'out'
            layer.element.style.pointerEvents = 'none'
            for (const slot of layer.slots.values())
                slot.go('out', time, motion, timing(motion.exit), mode)
        }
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
                const slots = new Map<SlotName, ContentSlot>()
                for (const [name, element] of measured.slots)
                    slots.set(
                        name,
                        new ContentSlot(
                            name,
                            element,
                            measured.sizes[name] ?? { w: 0, h: 0 }
                        )
                    )
                layer = new ContentLayer(
                    layerInput.key,
                    layerInput.kind,
                    layerInput.element,
                    input.shape,
                    slots,
                    centres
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
                    time,
                    motion,
                    timing(trailing ?? motion.enter, bubble),
                    mode
                )
            }
        }
    }

    /* ───────────────────────── drawing ───────────────────────── */

    private write(time: number) {
        const surface = this.surface
        if (!surface) return
        const W = this.screenWidth
        const ox = W / 2
        const pose = this.pose(time)
        const left = pose.left.value
        const top = pose.top.value
        const width = Math.max(0, pose.right.value - left)
        const height = Math.max(0, pose.height.value)
        const radius = pose.radius.value
        const smoothing = M.corner.smoothing
        const bubble = this.bubbleAt(time)

        const pill = continuousRectPath(
            left + ox,
            top,
            width,
            height,
            radius,
            smoothing
        )
        let bubblePath = ''
        let neck = ''
        if (bubble) {
            bubblePath = continuousRectPath(
                bubble.left + ox,
                bubble.top,
                bubble.width,
                bubble.height,
                bubble.height / 2,
                smoothing
            )
            const r = Math.min(height, width) / 2
            neck = bridgePath(
                { x: left + width - r + ox, y: top + height / 2, r },
                {
                    x: bubble.left + bubble.height / 2 + ox,
                    y: bubble.top + bubble.height / 2,
                    r: bubble.height / 2,
                },
                M.bridge
            )
        }
        // Content is clipped concentric with the outline, its corner capped.
        const inset = Math.max(0, radius - M.contentClip.radius)
        const clipRadius = Math.min(radius, M.contentClip.radius)
        let clip = continuousRectPath(
            left + inset + ox,
            top + inset,
            width - 2 * inset,
            height - 2 * inset,
            clipRadius,
            smoothing
        )
        if (bubblePath) clip += ` ${bubblePath}`
        this.setAttr(surface.pill, 'pill', pill)
        this.setAttr(surface.bubble, 'bubble', bubblePath)
        this.setAttr(surface.neck, 'neck', neck)
        const clipCss = clip ? `path('${clip}')` : 'inset(50%)'
        if (clipCss !== this.written.clip) {
            surface.content.style.clipPath = clipCss
            surface.content.style.setProperty('-webkit-clip-path', clipCss)
            this.written.clip = clipCss
        }

        // The expanded shadow follows the opening and fades with it.
        const idleH = M.idle.height
        const open = clamp(
            (height - idleH) / (M.expanded.minHeight - idleH),
            0,
            1
        )
        const shadowOpacity = (
            this.channels.shadow.valueAt(time) * open
        ).toFixed(4)
        const base = this.shadowBase()
        const shadowTransform = `translate3d(${(left + ox).toFixed(2)}px,${top.toFixed(2)}px,0) scale(${(width / base.w).toFixed(4)},${(height / base.h).toFixed(4)})`
        if (shadowTransform !== this.written.shadow) {
            surface.shadow.style.transform = this.written.shadow =
                shadowTransform
        }
        if (shadowOpacity !== this.written.shadowOpacity)
            surface.shadow.style.opacity = this.written.shadowOpacity =
                shadowOpacity
        if (surface.status) {
            const status = (1 - open).toFixed(3)
            if (status !== this.written.status)
                surface.status.style.opacity = this.written.status = status
        }
        this.placeHit(surface.hit, 'hit', left + ox, top, width, height)
        if (bubble)
            this.placeHit(
                surface.bubbleHit,
                'bubbleHit',
                bubble.left + ox,
                bubble.top,
                bubble.width,
                bubble.height
            )

        const mode = this.mode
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
        for (const layer of this.layers.values()) {
            const from = followBox(layer.kind, layer.rest)
            const to = followBox(layer.kind, shape)
            const sx = from.width > 0 ? to.width / from.width : 1
            const sy = from.height > 0 ? to.height / from.height : 1
            const k = clamp(
                (Math.max(0, sx) * Math.max(0, sy)) ** (M.content.follow / 2),
                M.content.followMin,
                M.content.followMax
            )
            for (const slot of layer.slots.values()) {
                const c = layer.centres[slot.name]
                if (!c) continue
                const fx = from.width > 0 ? (c.x - from.left) / from.width : 0.5
                const fy =
                    from.height > 0 ? (c.y - from.top) / from.height : 0.5
                const x = to.left + fx * to.width + ox
                const y = to.top + fy * to.height
                const look = slot.render(slot.presence.valueAt(time), mode)
                const transform = `translate3d(${(x - slot.size.w / 2).toFixed(2)}px,${(y - slot.size.h / 2).toFixed(2)}px,0) scale(${(k * look.scale).toFixed(4)})`
                slot.write(transform, look)
            }
        }
    }

    private placeHit(
        element: HTMLElement | null | undefined,
        key: 'hit' | 'bubbleHit',
        x: number,
        y: number,
        width: number,
        height: number
    ) {
        if (!element) return
        const box = `${x.toFixed(1)},${y.toFixed(1)},${width.toFixed(1)},${height.toFixed(1)}`
        if (box === this.written[key]) return
        this.written[key] = box
        const s = element.style
        s.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`
        s.width = `${width.toFixed(1)}px`
        s.height = `${height.toFixed(1)}px`
    }

    private shadowBase(): Size {
        return {
            w: Math.max(1, this.screenWidth - 2 * M.expanded.sideInset),
            h: 100,
        }
    }

    private setAttr(
        path: SVGPathElement,
        key: 'pill' | 'bubble' | 'neck',
        d: string
    ) {
        if (this.written[key] === d) return
        this.written[key] = d
        path.setAttribute('d', d)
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
