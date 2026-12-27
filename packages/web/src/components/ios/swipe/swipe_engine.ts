import type { Clock } from '@freestylejs/ani-core'
import type { Sheet, SheetEntry } from '@freestylejs/ani-core/engine'
import {
    type ChannelMotion,
    channel,
    FrameEngine,
    JUMP,
} from '@freestylejs/ani-core/engine'
import { type SwiftSpring, swiftSpring } from '../motion'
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
 * transform, each side's clip and its actions' transforms), as one sheet: a
 * release or a command plays it on the browser's animation engine (the
 * content and the actions on the compositor, the clips on the main thread's
 * animation engine), a finger draws it frame by frame. It reads no layout in
 * a frame (the row's width is given by `resize`).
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
    /** Default `defaultClock` (FrameEngine). */
    readonly clock?: Clock | undefined
    /** The side whose actions show changed (drawn, not targeted). */
    readonly onShown?: ((side: SwipeSide | null) => void) | undefined
}

/** The content's spring toward rest or open: UIKit's swipe snap, nearly critical. */
const SNAP: SwiftSpring = { response: 0.38, dampingFraction: 0.92 }
/** A performed destructive action carries the content off the row. */
const FLY: SwiftSpring = { response: 0.3, dampingFraction: 1 }
/** The outermost action growing over the others when the full swipe arms. */
const EXPAND: SwiftSpring = { response: 0.26, dampingFraction: 0.86 }
const REDUCED: ChannelMotion = { kind: 'tween', duration: 0.2 }

export class SwipeRowEngine extends FrameEngine {
    /** The content's offset (px): positive shows the leading actions. */
    readonly x = channel(0, { position: 0.05, speed: 2 })
    private readonly expansion = {
        leading: channel(0, { position: 0.002, speed: 0.02 }),
        trailing: channel(0, { position: 0.002, speed: 0.02 }),
    }
    private elements: SwipeRowElements | null = null
    /** Each action's label, read once at attach. */
    private labels: {
        leading: (HTMLElement | null)[]
        trailing: (HTMLElement | null)[]
    } = { leading: [], trailing: [] }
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
        const label = (action: HTMLElement) =>
            action.querySelector<HTMLElement>('[data-swipe-label]')
        this.labels = {
            leading: elements.leadingActions.map(label),
            trailing: elements.trailingActions.map(label),
        }
        this.shown = null
        elements.leadingActions.forEach((action, index) => {
            action.style.zIndex = String(index + 1)
        })
        elements.trailingActions.forEach((action, index) => {
            action.style.zIndex = String(index + 1)
        })
        this.redraw()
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
        this.redraw()
    }

    configure(leading: SwipeSideOptions, trailing: SwipeSideOptions) {
        this.sides = { leading, trailing }
        const side = this.target
        if (side !== null && this.sides[side].count === 0) this.close()
    }

    /* ───────────────────────── input ───────────────────────── */

    /** The finger took the row: the content stops where it is drawn. */
    grab() {
        // the finger takes the motion off the compositor where it is drawn
        this.holdNative()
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
            this.x.launch(
                sign * this.width,
                time,
                this.reduced ? REDUCED : swiftSpring(FLY),
                // as given: a command's own velocity (even one still heading
                // the other way turns on the spring), or the finger's
                { value: this.x.valueAt(time), velocity }
            )
            this.play()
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
        this.x.launch(to, time, this.reduced ? REDUCED : swiftSpring(SNAP), {
            value: this.x.valueAt(time),
            velocity,
        })
        if (to === 0) this.arm(false, null)
        this.play()
    }

    /** Plays the motion to its end, natively where the clock allows (C-5.8). */
    private play() {
        const until = Math.max(
            this.now,
            this.x.settlesAt,
            this.expansion.leading.settlesAt,
            this.expansion.trailing.settlesAt
        )
        this.draw(this.now)
        // a native run draws no frame: the side it opens shows from its start
        if (this.playNative(until)) {
            const side = sideOf(this.x.target)
            if (side !== null) this.show(side)
        }
    }

    /** Draws a change of width or elements now; a playing run is baked again. */
    private redraw() {
        if (this.nativePlaying) this.play()
        else this.draw(this.now)
    }

    /** Arms (or disarms) the full swipe of `side`; the other side disarms. */
    private arm(on: boolean, side: SwipeSide | null) {
        const time = this.now
        const motion = this.reduced ? JUMP : swiftSpring(EXPAND)
        for (const name of ['leading', 'trailing'] as const) {
            const to = on && name === side ? 1 : 0
            if (this.expansion[name].target !== to)
                this.expansion[name].retarget(to, time, motion)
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
        if (!this.elements) return
        this.drawSheet(time)
        const x = this.x.valueAt(time)
        this.show(x > 0.5 ? 'leading' : x < -0.5 ? 'trailing' : null)
    }

    /** The side whose actions show: the row's `data-open` and `onShown`. */
    private show(shown: SwipeSide | null) {
        const el = this.elements
        if (!el || shown === this.shown) return
        this.shown = shown
        el.root.dataset.open =
            shown === 'leading'
                ? 'left'
                : shown === 'trailing'
                  ? 'right'
                  : 'none'
        this.options.onShown?.(shown)
    }

    protected override sheet(time: number): Sheet {
        const el = this.elements
        if (!el) return []
        const x = this.x.valueAt(time)
        const width = this.width
        const sheet: SheetEntry[] = [
            {
                element: el.content,
                style: { transform: `translate3d(${x}px, 0, 0)` },
            },
        ]
        this.side(
            sheet,
            el.leading,
            el.leadingActions,
            this.labels.leading,
            Math.max(0, x),
            this.expansion.leading.valueAt(time),
            width,
            1
        )
        this.side(
            sheet,
            el.trailing,
            el.trailingActions,
            this.labels.trailing,
            Math.max(0, -x),
            this.expansion.trailing.valueAt(time),
            width,
            -1
        )
        return sheet
    }

    /**
     * One side: its box (the row's width) is clipped to the reveal, and each
     * action, as wide as the row and extending outward, starts at its slot,
     * the outer ones over the inner ones. `sign` 1 is the leading side (its
     * inner edge is the reveal's right), -1 the trailing one.
     */
    private side(
        sheet: SheetEntry[],
        box: HTMLElement,
        actions: readonly HTMLElement[],
        labels: readonly (HTMLElement | null)[],
        reveal: number,
        expansion: number,
        width: number,
        sign: 1 | -1
    ) {
        const hidden = Math.max(0, width - reveal)
        sheet.push({
            element: box,
            style: {
                clipPath:
                    sign > 0
                        ? `inset(0 ${hidden}px 0 0)`
                        : `inset(0 0 0 ${hidden}px)`,
            },
        })
        const slots = slotsOf(actions.length, reveal, expansion)
        actions.forEach((action, index) => {
            const slot = slots[index]!
            const left =
                sign > 0
                    ? reveal - slot.start - width
                    : width - reveal + slot.start
            sheet.push({
                element: action,
                style: { transform: `translate3d(${left}px, 0, 0)` },
            })
            const label = labels[index]
            if (label)
                sheet.push({
                    element: label,
                    style: {
                        transform: `translate3d(${sign > 0 ? -slot.label : slot.label}px, 0, 0)`,
                    },
                })
        })
    }
}
