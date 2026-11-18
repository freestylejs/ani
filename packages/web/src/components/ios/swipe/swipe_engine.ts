import type { Clock } from '@freestylejs/ani-core'
import { ClockDriven } from '../kit/clock_driven'
import {
    type ChannelMotion,
    INSTANT,
    SpringChannel,
    type SpringConfig,
    spring,
} from '../kit/spring_channel'
import {
    armed,
    dragOffset,
    openOffset,
    releaseOf,
    type SwipeRelease,
    type SwipeSide,
    type SwipeSpec,
    sideOf,
    slotsOf,
} from './swipe_geometry'

/**
 * One swipe-actions row on Ani's clock: the content's offset (`x`) and each
 * side's full-swipe expansion are closed-form spring channels, so a catch, a
 * retarget or a release keeps value and velocity, and a manual clock replays
 * exactly. The engine is the only writer of what it moves (the content's
 * transform, each side's clip and its actions' transforms) and writes in the
 * clock's commit phase; it reads no layout in a frame (the row's width is
 * given by `resize`).
 */

export interface SwipeRowElements {
    readonly root: HTMLElement
    /** The row's content: transform only. */
    readonly content: HTMLElement
    /** Each side's actions box (the row's full width, clipped to the reveal). */
    readonly leading: HTMLElement
    readonly trailing: HTMLElement
    /** Each side's actions from the content outward; each has a `[data-swipe-label]`. */
    readonly leadingActions: readonly HTMLElement[]
    readonly trailingActions: readonly HTMLElement[]
}

export interface SwipeSideOptions {
    readonly count: number
    readonly fullSwipe: boolean
    /** The outermost action removes the row: performed, the content stays off. */
    readonly destructive: boolean
}

export interface SwipeRowOptions {
    readonly clock: Clock
    /** The side whose actions show changed (drawn, not targeted). */
    readonly onShown?: ((side: SwipeSide | null) => void) | undefined
}

/** The content's spring toward rest or open: UIKit's swipe snap, nearly critical. */
const SNAP: SpringConfig = { response: 0.38, dampingFraction: 0.92 }
/** A performed destructive action carries the content off the row. */
const FLY: SpringConfig = { response: 0.3, dampingFraction: 1 }
/** The outermost action growing over the others when the full swipe arms. */
const EXPAND: SpringConfig = { response: 0.26, dampingFraction: 0.86 }
const REDUCED: ChannelMotion = { kind: 'tween', duration: 0.2 }

export class SwipeRowEngine extends ClockDriven {
    /** The content's offset (px): positive shows the leading actions. */
    readonly x = new SpringChannel(0, { position: 0.05, speed: 2 })
    private readonly expansion = {
        leading: new SpringChannel(0, { position: 0.002, speed: 0.02 }),
        trailing: new SpringChannel(0, { position: 0.002, speed: 0.02 }),
    }
    private elements: SwipeRowElements | null = null
    private width = 0
    private sides: Record<SwipeSide, SwipeSideOptions> = {
        leading: { count: 0, fullSwipe: false, destructive: false },
        trailing: { count: 0, fullSwipe: false, destructive: false },
    }
    /** Where the finger caught the content, while a drag holds it. */
    private grabbed: number | null = null
    private isArmed = false
    private shown: SwipeSide | null = null

    constructor(private readonly options: SwipeRowOptions) {
        super(options.clock)
    }

    private get spec(): SwipeSpec {
        return {
            width: this.width,
            leading: this.sides.leading,
            trailing: this.sides.trailing,
        }
    }

    /** The drawn offset now (px). */
    get offset(): number {
        return this.x.valueAt(this.now)
    }

    /** The side the content rests open on, or heads for (`null`: closed). */
    get target(): SwipeSide | null {
        return sideOf(this.x.target)
    }

    attach(elements: SwipeRowElements) {
        this.elements = elements
        this.shown = null
        this.draw(this.now)
    }

    detach() {
        this.elements = null
    }

    /** The row's width (px), read by the owner on attach and on resize. */
    resize(width: number) {
        if (!(width > 0) || width === this.width) return
        const open = this.target
        this.width = width
        // a row resting open stays open at its new open width
        if (open !== null && this.grabbed === null && !this.performing)
            this.x.jump(openOffset(this.spec, open))
        this.draw(this.now)
    }

    configure(leading: SwipeSideOptions, trailing: SwipeSideOptions) {
        this.sides = { leading, trailing }
        const side = this.target
        if (side !== null && this.sides[side].count === 0) this.close()
    }

    /* ───────────────────────── input ───────────────────────── */

    /** The finger took the row: the content stops where it is drawn. */
    grab() {
        const time = this.now
        const x = this.x.valueAt(time)
        this.x.jump(x)
        this.grabbed = x
        this.performing = false
        this.wake()
    }

    /** `travel`: px from where the drag began. */
    drag(travel: number) {
        if (this.grabbed === null) return
        const x = dragOffset(this.spec, this.grabbed, travel)
        this.x.jump(x)
        this.arm(armed(this.spec, x, this.isArmed), sideOf(x))
        this.draw(this.now)
        this.wake()
    }

    /**
     * The finger lifted with `velocity` (px/s). Returns what it decided; a
     * performed side is the owner's to act on.
     */
    release(velocity: number): SwipeRelease {
        if (this.grabbed === null) return { kind: 'close' }
        this.grabbed = null
        const x = this.x.valueAt(this.now)
        const decision = releaseOf(this.spec, x, velocity, this.isArmed)
        if (decision.kind === 'perform') this.perform(decision.side, velocity)
        else if (decision.kind === 'open')
            this.settle(openOffset(this.spec, decision.side), velocity)
        else this.settle(0, velocity)
        return decision
    }

    /** A drag that ended without a decision (a cancelled Pan): closed. */
    cancelDrag() {
        this.grabbed = null
        this.close()
    }

    /* ───────────────────────── commands ───────────────────────── */

    /**
     * A command (a key, a tap on an action, another row of the group
     * opening): the content keeps its value and velocity and turns on its
     * spring; only a release supplies the finger's velocity.
     */
    open(side: SwipeSide) {
        if (this.sides[side].count === 0) return
        this.grabbed = null
        this.settle(openOffset(this.spec, side), this.x.velocityAt(this.now))
    }

    close() {
        this.grabbed = null
        this.settle(0, this.x.velocityAt(this.now))
    }

    private performing = false

    /** A destructive action was performed: the content is off the row (or leaving it). */
    get isPerforming(): boolean {
        return this.performing
    }

    /**
     * Performs the outermost action of `side` (a full swipe, or a tap on it):
     * it covers the reveal; a destructive one carries the content off the
     * row and stays, any other returns the content to rest.
     */
    perform(side: SwipeSide, velocity = this.x.velocityAt(this.now)) {
        this.grabbed = null
        this.arm(true, side)
        const sign = side === 'leading' ? 1 : -1
        if (this.sides[side].destructive) {
            this.performing = true
            const time = this.now
            this.x.set(
                sign * this.width,
                time,
                this.reduced ? REDUCED : spring(FLY),
                {
                    value: this.x.valueAt(time),
                    velocity:
                        sign > 0
                            ? Math.max(velocity, 0)
                            : Math.min(velocity, 0),
                }
            )
            this.wake()
            return
        }
        this.settle(0, velocity)
    }

    override dispose() {
        super.dispose()
        this.elements = null
    }

    /* ───────────────────────── motion ───────────────────────── */

    private settle(to: number, velocity: number) {
        const time = this.now
        this.performing = false
        this.x.set(to, time, this.reduced ? REDUCED : spring(SNAP), {
            value: this.x.valueAt(time),
            velocity,
        })
        if (to === 0) this.arm(false, null)
        this.wake()
    }

    /** Arms (or disarms) the full swipe of `side`; the other side disarms. */
    private arm(on: boolean, side: SwipeSide | null) {
        const time = this.now
        const motion = this.reduced ? INSTANT : spring(EXPAND)
        for (const name of ['leading', 'trailing'] as const) {
            const to = on && name === side ? 1 : 0
            if (this.expansion[name].target !== to)
                this.expansion[name].set(to, time, motion)
        }
        this.isArmed = on && side !== null
    }

    /* ───────────────────────── frame ───────────────────────── */

    protected step() {
        // nothing to account per frame: every motion is a channel
    }

    protected moving(time: number): boolean {
        return (
            !this.x.settledAt(time) ||
            !this.expansion.leading.settledAt(time) ||
            !this.expansion.trailing.settledAt(time)
        )
    }

    protected draw(time: number) {
        const el = this.elements
        if (!el) return
        const x = this.x.valueAt(time)
        el.content.style.transform = `translate3d(${x}px, 0, 0)`
        const width = this.width
        this.drawSide(
            el.leading,
            el.leadingActions,
            Math.max(0, x),
            this.expansion.leading.valueAt(time),
            width,
            1
        )
        this.drawSide(
            el.trailing,
            el.trailingActions,
            Math.max(0, -x),
            this.expansion.trailing.valueAt(time),
            width,
            -1
        )
        const shown = x > 0.5 ? 'leading' : x < -0.5 ? 'trailing' : null
        if (shown !== this.shown) {
            this.shown = shown
            el.root.dataset.open =
                shown === 'leading'
                    ? 'left'
                    : shown === 'trailing'
                      ? 'right'
                      : 'none'
            this.options.onShown?.(shown)
        }
    }

    /**
     * One side: its box (the row's width) is clipped to the reveal, and each
     * action, as wide as the row and extending outward, starts at its slot,
     * the outer ones over the inner ones. `sign` 1 is the leading side (its
     * inner edge is the reveal's right), -1 the trailing one.
     */
    private drawSide(
        box: HTMLElement,
        actions: readonly HTMLElement[],
        reveal: number,
        expansion: number,
        width: number,
        sign: 1 | -1
    ) {
        const hidden = Math.max(0, width - reveal)
        box.style.clipPath =
            sign > 0 ? `inset(0 ${hidden}px 0 0)` : `inset(0 0 0 ${hidden}px)`
        const slots = slotsOf(actions.length, reveal, expansion)
        actions.forEach((action, index) => {
            const slot = slots[index]!
            const left =
                sign > 0
                    ? reveal - slot.start - width
                    : width - reveal + slot.start
            action.style.transform = `translate3d(${left}px, 0, 0)`
            action.style.zIndex = String(index + 1)
            const label =
                action.querySelector<HTMLElement>('[data-swipe-label]')
            if (label)
                label.style.transform = `translate3d(${sign > 0 ? -slot.label : slot.label}px, 0, 0)`
        })
    }
}
