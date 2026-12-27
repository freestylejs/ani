import type { Clock } from '@freestylejs/ani-core'
import {
    type Channel,
    type ChannelMotion,
    type ChannelState,
    channel,
    FrameEngine,
} from '@freestylejs/ani-core/engine'
import { type SwiftSpring, swiftSpring } from '../motion'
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
 * The iPadOS pointer on Ani's clock. Free, the pointer is drawn exactly at
 * the cursor: a move never retargets a spring that the pointer must catch
 * up with. Over a control it takes the control's effect (see
 * `pointer_geometry`). A change of shape is a morph: the size, corner and
 * opacity spring to the new shape, and the centre carries an offset (where
 * it was drawn, less where the new shape wants it) that springs to zero, so
 * the pointer flows out of a control and into the next with its velocity,
 * and is exactly at the cursor again once the offset has settled. Each
 * control's drift toward the cursor, lift and press are its own channels, so
 * a control left behind settles while the next one rises. The engine is the
 * only writer of the pointer and of the controls' transforms. It writes at
 * an input (no frame of latency) and in the clock's commit phase, and reads
 * no layout: the owner measures the controls on entry, resize and scroll.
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
    /** Default `defaultClock` (FrameEngine). */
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
const REDUCED: ChannelMotion = { kind: 'tween', duration: 0.15 }

interface Control {
    readonly dx: Channel
    readonly dy: Channel
    readonly lift: Channel
    readonly press: Channel
}

const px = () => ({ position: 0.01, speed: 0.5 })

export class PointerEngine extends FrameEngine {
    private elements: PointerElements | null = null
    private targets: readonly PointerTarget[] = []
    private current: PointerTarget | null = null
    private pressed: string | null = null
    private inside = false
    private cursor = { x: 0, y: 0 }
    private readonly ox = channel(0, px())
    private readonly oy = channel(0, px())
    private readonly w = channel(FREE_SIZE, px())
    private readonly h = channel(FREE_SIZE, px())
    private readonly r = channel(FREE_SIZE / 2, px())
    private readonly alpha = channel(0, {
        position: 0.002,
        speed: 0.02,
    })
    private readonly controls = new Map<string, Control>()

    constructor(options: PointerEngineOptions) {
        super(options.clock)
    }

    /** The control the pointer is over (`null`: free, or not over the surface). */
    get over(): string | null {
        return this.current?.id ?? null
    }

    attach(elements: PointerElements) {
        this.elements = elements
        this.draw(this.now)
    }

    detach() {
        this.elements = null
    }

    /** The controls in the surface's coordinates, measured by the owner (entry, resize, scroll). */
    measure(targets: readonly PointerTarget[]) {
        this.targets = targets
        const current = this.current
        if (current) {
            const again = targets.find((t) => t.id === current.id) ?? null
            this.current = again
        }
        if (this.inside) this.move(this.cursor.x, this.cursor.y)
    }

    /** The mouse at (x, y) in the surface's coordinates. */
    move(x: number, y: number) {
        const time = this.now
        this.cursor = { x, y }
        const next = hitTest(this.targets, x, y)
        if (!this.inside) {
            // entering: the pointer appears where the cursor is
            this.inside = true
            this.current = next
            this.ox.jump(0)
            this.oy.jump(0)
            const shape = shapeOf(next, x, y, this.reduced)
            this.w.jump(shape.w)
            this.h.jump(shape.h)
            this.r.jump(shape.r)
            if (next) this.engage(next, time)
            this.alpha.retarget(
                this.alphaFor(next),
                time,
                this.motionOf(FADING)
            )
        } else if (next?.id !== this.current?.id) this.morph(next, time)
        else if (next && next.effect !== 'beam') this.drift(next, time)
        this.draw(time)
        this.wake()
    }

    /** The mouse left the surface, or a touch took it: the pointer goes. */
    leave(at = false) {
        const time = this.now
        this.inside = false
        if (this.current) this.disengage(this.current, time)
        this.current = null
        if (at) this.alpha.jump(0)
        else this.alpha.retarget(0, time, this.motionOf(FADING))
        this.draw(time)
        this.wake()
    }

    /** A press on control `id` (any input): it sinks for the whole press. */
    press(id: string) {
        this.pressed = id
        const time = this.now
        this.control(id).press.retarget(
            PRESSED_SCALE,
            time,
            this.motionOf(PRESSING)
        )
        if (this.current?.id === id)
            this.alpha.retarget(
                this.alphaFor(this.current),
                time,
                this.motionOf(FADING)
            )
        this.draw(time)
        this.wake()
    }

    /** The press on `id` ended (any terminal). */
    unpress(id: string) {
        if (this.pressed === id) this.pressed = null
        const time = this.now
        this.control(id).press.retarget(1, time, this.motionOf(PRESSING))
        if (this.current?.id === id)
            this.alpha.retarget(
                this.alphaFor(this.current),
                time,
                this.motionOf(FADING)
            )
        this.draw(time)
        this.wake()
    }

    override dispose() {
        super.dispose()
        this.elements = null
    }

    /* ───────────────────────── shapes ───────────────────────── */

    private motionOf(config: SwiftSpring): ChannelMotion {
        return this.reduced ? REDUCED : swiftSpring(config)
    }

    private alphaFor(target: PointerTarget | null): number {
        const base = shapeOf(target, this.cursor.x, this.cursor.y, false).alpha
        return target && this.pressed === target.id && base > 0
            ? base + PRESSED_ALPHA
            : base
    }

    private control(id: string): Control {
        let found = this.controls.get(id)
        if (!found) {
            found = {
                dx: channel(0, px()),
                dy: channel(0, px()),
                lift: channel(0, { position: 0.001, speed: 0.01 }),
                press: channel(1, { position: 0.0005, speed: 0.005 }),
            }
            this.controls.set(id, found)
        }
        return found
    }

    /** Where the shape wants the pointer's centre now (before the offset). */
    private desired(time: number): { x: number; y: number } {
        const target = this.current
        const { x, y } = this.cursor
        if (!target) return { x, y }
        if (target.effect === 'beam') {
            const shape = shapeOf(target, x, y, this.reduced)
            return { x: shape.x, y: shape.y }
        }
        const c = this.control(target.id)
        return {
            x: target.box.x + target.box.w / 2 + c.dx.valueAt(time),
            y: target.box.y + target.box.h / 2 + c.dy.valueAt(time),
        }
    }

    /**
     * How fast the desired centre moves: a control's drift channels. The
     * free pointer and the beam follow the input itself (no motion of
     * their own between moves).
     */
    private desiredVelocity(time: number): { x: number; y: number } {
        const target = this.current
        if (!target || target.effect === 'beam') return { x: 0, y: 0 }
        const c = this.control(target.id)
        return { x: c.dx.velocityAt(time), y: c.dy.velocityAt(time) }
    }

    private centre(time: number) {
        const d = this.desired(time)
        return {
            x: d.x + this.ox.valueAt(time),
            y: d.y + this.oy.valueAt(time),
        }
    }

    /**
     * A new shape: drawn from where the old one is, with its velocity. The
     * offset takes up the difference between the drawn centre and the new
     * desired one, in value and in velocity (the old control's drift stops
     * counting, the new one's starts).
     */
    private morph(next: PointerTarget | null, time: number) {
        const drawn = this.centre(time)
        const old = this.desiredVelocity(time)
        const speed = {
            x: old.x + this.ox.velocityAt(time),
            y: old.y + this.oy.velocityAt(time),
        }
        if (this.current) this.disengage(this.current, time)
        this.current = next
        if (next) this.engage(next, time)
        const wanted = this.desired(time)
        const now = this.desiredVelocity(time)
        const offset = (value: number, velocity: number): ChannelState => ({
            value,
            velocity,
        })
        const morph = this.motionOf(MORPH)
        this.ox.launch(
            0,
            time,
            morph,
            offset(drawn.x - wanted.x, speed.x - now.x)
        )
        this.oy.launch(
            0,
            time,
            morph,
            offset(drawn.y - wanted.y, speed.y - now.y)
        )
        const shape = shapeOf(next, this.cursor.x, this.cursor.y, this.reduced)
        this.w.retarget(shape.w, time, morph)
        this.h.retarget(shape.h, time, morph)
        this.r.retarget(shape.r, time, morph)
        this.alpha.retarget(this.alphaFor(next), time, this.motionOf(FADING))
    }

    private engage(target: PointerTarget, time: number) {
        if (target.effect === 'beam') return
        this.drift(target, time)
        if (target.effect === 'lift')
            this.control(target.id).lift.retarget(
                1,
                time,
                this.motionOf(LIFTING)
            )
    }

    private disengage(target: PointerTarget, time: number) {
        if (target.effect === 'beam') return
        const c = this.control(target.id)
        c.dx.retarget(0, time, this.motionOf(DRIFTING))
        c.dy.retarget(0, time, this.motionOf(DRIFTING))
        c.lift.retarget(0, time, this.motionOf(LIFTING))
    }

    private drift(target: PointerTarget, time: number) {
        const d = driftOf(target, this.cursor.x, this.cursor.y, this.reduced)
        const c = this.control(target.id)
        const motion = this.motionOf(DRIFTING)
        if (c.dx.target !== d.x) c.dx.retarget(d.x, time, motion)
        if (c.dy.target !== d.y) c.dy.retarget(d.y, time, motion)
    }

    /* ───────────────────────── frame ───────────────────────── */

    protected step() {
        // every motion is a channel
    }

    protected moving(time: number): boolean {
        for (const ch of [this.ox, this.oy, this.w, this.h, this.r, this.alpha])
            if (!ch.settledAt(time)) return true
        for (const c of this.controls.values())
            if (
                !c.dx.settledAt(time) ||
                !c.dy.settledAt(time) ||
                !c.lift.settledAt(time) ||
                !c.press.settledAt(time)
            )
                return true
        return false
    }

    protected draw(time: number) {
        const el = this.elements
        if (!el) return
        if (this.inside) el.surface.setAttribute('data-custom-pointer', '')
        else el.surface.removeAttribute('data-custom-pointer')
        const c = this.centre(time)
        const w = Math.max(0, this.w.valueAt(time))
        const h = Math.max(0, this.h.valueAt(time))
        const alpha = Math.min(1, Math.max(0, this.alpha.valueAt(time)))
        const s = el.pointer.style
        s.transform = `translate3d(${c.x - w / 2}px, ${c.y - h / 2}px, 0)`
        s.width = `${w}px`
        s.height = `${h}px`
        s.borderRadius = `${Math.max(0, this.r.valueAt(time))}px`
        s.opacity = alpha.toFixed(3)
        s.visibility = alpha > 0.001 ? 'visible' : 'hidden'
        for (const [id, control] of this.controls) {
            const element = el.controls.get(id)
            if (!element) continue
            const lift = this.reduced ? 0 : control.lift.valueAt(time)
            const shadow = Math.max(0, control.lift.valueAt(time))
            const scale =
                (1 + (LIFT_SCALE - 1) * lift) * control.press.valueAt(time)
            element.style.transform = `translate3d(${control.dx.valueAt(time)}px, ${control.dy.valueAt(time)}px, 0) scale(${scale})`
            element.style.boxShadow =
                shadow > 0.001
                    ? `0 ${(10 * shadow).toFixed(2)}px ${(28 * shadow).toFixed(2)}px rgba(0,0,0,${(0.22 * shadow).toFixed(3)})`
                    : ''
        }
    }
}
