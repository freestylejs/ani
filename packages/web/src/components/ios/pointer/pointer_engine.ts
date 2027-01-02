import {
    ani,
    type Clock,
    defaultClock,
    type Transition,
} from '@freestylejs/ani-core'
import { eased, type SwiftSpring, swift } from '../motion'
import {
    driftOf,
    FREE_SIZE,
    hitTest,
    LIFT_SCALE,
    type PointerTarget,
    PRESSED_ALPHA,
    PRESSED_SCALE,
    shapeOf,
} from './pointer_geometry'

/**
 * The iPadOS pointer. Free, the pointer is drawn exactly at the cursor: a
 * move never turns a spring that the pointer must catch up with. Over a
 * control it takes the control's effect (see `pointer_geometry`). A change of
 * shape is a morph: the size, corner and opacity spring to the new shape, and
 * the centre carries an offset (where it was drawn, less where the new shape
 * wants it) that springs to zero, so the pointer flows out of a control and
 * into the next with its velocity, and is exactly at the cursor again once
 * the offset has settled. The pointer is one `ani.value` and each control
 * (its drift toward the cursor, lift and press) one of its own, so a control
 * left behind settles while the next one rises. The clock draws them, not
 * the browser by itself: the pointer sits under a live cursor, and its size
 * is layout. It is drawn at an input (no frame of latency) and in the clock's
 * commit phase, and reads no layout: the owner measures the controls on
 * entry, resize and scroll.
 */

export interface PointerElements {
    /** The surface: `data-custom-pointer` while a mouse is over it. */
    readonly surface: HTMLElement
    /** The drawn pointer. */
    readonly pointer: HTMLElement
    /** Each control by target id: its transform (drift, lift, press) and shadow. */
    readonly controls: ReadonlyMap<string, HTMLElement>
}

export interface PointerEngineOptions {
    /** Default `defaultClock`. */
    readonly clock?: Clock | undefined
}

/** A shape morph and the centre's offset: quick, a touch of overshoot. */
export const MORPH: SwiftSpring = { response: 0.3, dampingFraction: 0.82 }
/** A control's drift toward the cursor. */
export const DRIFTING: SwiftSpring = { response: 0.22, dampingFraction: 0.9 }
/** A control rising under the pointer (and settling back). */
export const LIFTING: SwiftSpring = { response: 0.34, dampingFraction: 0.72 }
/** The pointer's opacity. */
export const FADING: SwiftSpring = { response: 0.18, dampingFraction: 1 }
/** A press and its end. */
export const PRESSING: SwiftSpring = { response: 0.2, dampingFraction: 1 }
const REDUCED = eased(0.15)

const PX = { position: 0.01, speed: 0.5 }

/** A control's drift toward the cursor, its lift and its press. */
const controlOn = (clock: Clock) =>
    ani.value(
        { dx: 0, dy: 0, lift: 0, press: 1 },
        {
            clock,
            reducedMotion: 'ignore',
            tolerance: {
                dx: PX,
                dy: PX,
                lift: { position: 0.001, speed: 0.01 },
                press: { position: 0.0005, speed: 0.005 },
            },
        }
    )

export class PointerEngine {
    private readonly clock: Clock
    /** The centre's offset from where the shape wants it, the shape's size and corner, and its opacity. */
    private readonly dot
    private readonly controls = new Map<string, ReturnType<typeof controlOn>>()
    private elements: PointerElements | null = null
    /** Undoes what was bound to the elements. */
    private bound: (() => void)[] = []
    private targets: readonly PointerTarget[] = []
    private current: PointerTarget | null = null
    private pressed: string | null = null
    private inside = false
    private cursor = { x: 0, y: 0 }

    constructor(options: PointerEngineOptions) {
        this.clock = options.clock ?? defaultClock
        this.dot = ani.value(
            {
                ox: 0,
                oy: 0,
                w: FREE_SIZE,
                h: FREE_SIZE,
                r: FREE_SIZE / 2,
                alpha: 0,
            },
            {
                clock: this.clock,
                reducedMotion: 'ignore',
                tolerance: {
                    ox: PX,
                    oy: PX,
                    w: PX,
                    h: PX,
                    r: PX,
                    alpha: { position: 0.002, speed: 0.02 },
                },
            }
        )
    }

    /** The control the pointer is over (`null`: free, or not over the surface). */
    get over(): string | null {
        return this.current?.id ?? null
    }

    attach(elements: PointerElements) {
        this.detach()
        this.elements = elements
        this.bound = [
            this.dot.bind(elements.pointer, ({ w, h, r, alpha }) => {
                const { x, y } = this.centre
                const width = Math.max(0, w)
                const height = Math.max(0, h)
                const opacity = Math.min(1, Math.max(0, alpha))
                return {
                    transform: `translate3d(${x - width / 2}px, ${y - height / 2}px, 0)`,
                    width: `${width}px`,
                    height: `${height}px`,
                    borderRadius: `${Math.max(0, r)}px`,
                    opacity: opacity.toFixed(3),
                    visibility: opacity > 0.001 ? 'visible' : 'hidden',
                }
            }),
        ]
        for (const id of this.controls.keys()) this.bindControl(id)
        this.writeSurface()
    }

    detach() {
        for (const undo of this.bound) undo()
        this.bound = []
        this.elements = null
    }

    /** The controls in the surface's coordinates, measured by the owner (entry, resize, scroll). */
    measure(targets: readonly PointerTarget[]) {
        this.targets = targets
        const { current } = this
        if (current)
            this.current = targets.find((t) => t.id === current.id) ?? null
        if (this.inside) this.move(this.cursor.x, this.cursor.y)
    }

    /** The mouse at (x, y) in the surface's coordinates. */
    move(x: number, y: number) {
        this.cursor = { x, y }
        const next = hitTest(this.targets, x, y)
        if (!this.inside) {
            // entering: the pointer appears where the cursor is
            this.inside = true
            this.current = next
            const { w, h, r } = shapeOf(next, x, y, this.reduced)
            this.dot.set({ ox: 0, oy: 0, w, h, r })
            if (next) this.engage(next)
            this.fade()
        } else if (next?.id !== this.current?.id) this.morph(next)
        else if (next && next.effect !== 'beam') this.drift(next)
        this.draw()
    }

    /** The mouse left the surface, or a touch took it: the pointer goes. */
    leave(at = false) {
        this.inside = false
        if (this.current) this.disengage(this.current)
        this.current = null
        if (at) this.dot.set({ alpha: 0 })
        else this.dot.to({ alpha: 0 }, this.way(FADING))
        this.draw()
    }

    /** A press on control `id` (any input): it sinks for the whole press. */
    press(id: string) {
        this.pressed = id
        this.sink(id, PRESSED_SCALE)
    }

    /** The press on `id` ended (any terminal). */
    unpress(id: string) {
        if (this.pressed === id) this.pressed = null
        this.sink(id, 1)
    }

    private sink(id: string, press: number) {
        this.control(id).to({ press }, this.way(PRESSING))
        if (this.current?.id === id) this.fade()
        this.draw()
    }

    /** Nothing moves after it: the pointer and the controls stay as they are drawn. */
    dispose() {
        this.dot.dispose()
        for (const control of this.controls.values()) control.dispose()
        this.bound = []
        this.elements = null
    }

    /* ───────────────────────── shapes ───────────────────────── */

    private get reduced(): boolean {
        return this.clock.reducedMotion
    }

    private way(spring: SwiftSpring): Transition {
        return this.reduced ? REDUCED : swift(spring)
    }

    /** The opacity of the shape the pointer has now, or is on its way to. */
    private fade() {
        const { current, cursor } = this
        const { alpha } = shapeOf(current, cursor.x, cursor.y, false)
        const pressed = current && this.pressed === current.id && alpha > 0
        this.dot.to(
            { alpha: pressed ? alpha + PRESSED_ALPHA : alpha },
            this.way(FADING)
        )
    }

    private control(id: string) {
        let found = this.controls.get(id)
        if (!found) {
            found = controlOn(this.clock)
            this.controls.set(id, found)
            // the pointer sits on the control it is over, wherever that drifts
            found.onUpdate(() => {
                if (this.current?.id === id) this.dot.redraw()
            })
            this.bindControl(id)
        }
        return found
    }

    /** Where the shape wants the pointer's centre now (before the offset). */
    private get desired(): { x: number; y: number } {
        const target = this.current
        const { x, y } = this.cursor
        if (!target) return { x, y }
        if (target.effect === 'beam') {
            const shape = shapeOf(target, x, y, this.reduced)
            return { x: shape.x, y: shape.y }
        }
        const { dx, dy } = this.control(target.id).value
        return {
            x: target.box.x + target.box.w / 2 + dx,
            y: target.box.y + target.box.h / 2 + dy,
        }
    }

    /**
     * How fast the desired centre moves: a control's drift. The free pointer
     * and the beam follow the input itself (no motion of their own between
     * moves).
     */
    private get desiredVelocity(): { x: number; y: number } {
        const target = this.current
        if (!target || target.effect === 'beam') return { x: 0, y: 0 }
        const { dx, dy } = this.control(target.id).velocity
        return { x: dx, y: dy }
    }

    /** The pointer's centre as it is drawn. */
    private get centre(): { x: number; y: number } {
        const { x, y } = this.desired
        const { ox, oy } = this.dot.value
        return { x: x + ox, y: y + oy }
    }

    /**
     * A new shape: drawn from where the old one is, with its velocity. The
     * offset takes up the difference between the drawn centre and the new
     * desired one, in value and in velocity (the old control's drift stops
     * counting, the new one's starts).
     */
    private morph(next: PointerTarget | null) {
        const { dot } = this
        const drawn = this.centre
        const drifting = this.desiredVelocity
        const { ox: vx, oy: vy } = dot.velocity
        if (this.current) this.disengage(this.current)
        this.current = next
        if (next) this.engage(next)
        const wanted = this.desired
        const now = this.desiredVelocity
        const transition = this.way(MORPH)
        dot.set({ ox: drawn.x - wanted.x, oy: drawn.y - wanted.y })
        dot.to(
            { ox: 0, oy: 0 },
            {
                transition,
                velocity: {
                    ox: drifting.x + vx - now.x,
                    oy: drifting.y + vy - now.y,
                },
            }
        )
        const { x, y } = this.cursor
        const { w, h, r } = shapeOf(next, x, y, this.reduced)
        dot.to({ w, h, r }, transition)
        this.fade()
    }

    private engage(target: PointerTarget) {
        if (target.effect === 'beam') return
        this.drift(target)
        if (target.effect === 'lift')
            this.control(target.id).to({ lift: 1 }, this.way(LIFTING))
    }

    private disengage(target: PointerTarget) {
        if (target.effect === 'beam') return
        const control = this.control(target.id)
        control.to({ dx: 0, dy: 0 }, this.way(DRIFTING))
        control.to({ lift: 0 }, this.way(LIFTING))
    }

    private drift(target: PointerTarget) {
        const { x, y } = driftOf(
            target,
            this.cursor.x,
            this.cursor.y,
            this.reduced
        )
        const control = this.control(target.id)
        const to = control.target
        if (to.dx !== x) control.to({ dx: x }, this.way(DRIFTING))
        if (to.dy !== y) control.to({ dy: y }, this.way(DRIFTING))
    }

    /* ───────────────────────── drawing ───────────────────────── */

    /** Draws what a move of the cursor changed, which no number of the pointer says. */
    private draw() {
        this.dot.redraw()
        this.writeSurface()
    }

    private writeSurface() {
        this.elements?.surface.toggleAttribute(
            'data-custom-pointer',
            this.inside
        )
    }

    /** Draws a control on its element: its drift, lift and press, and the shadow it casts lifted. */
    private bindControl(id: string) {
        const element = this.elements?.controls.get(id)
        if (!element) return
        this.bound.push(
            this.control(id).bind(element, ({ dx, dy, lift, press }) => {
                const rise = this.reduced ? 0 : lift
                const shadow = Math.max(0, lift)
                const scale = (1 + (LIFT_SCALE - 1) * rise) * press
                return {
                    transform: `translate3d(${dx}px, ${dy}px, 0) scale(${scale})`,
                    boxShadow:
                        shadow > 0.001
                            ? `0 ${(10 * shadow).toFixed(2)}px ${(28 * shadow).toFixed(2)}px rgba(0,0,0,${(0.22 * shadow).toFixed(3)})`
                            : undefined,
                }
            })
        )
    }
}
