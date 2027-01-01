import { ani, type Clock, defaultClock } from '@freestylejs/ani-core'
import { eased, engineOf, type SwiftSpring, swift } from '../motion'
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
 * One swipe-actions row: the content's offset (`x`) and each side's full-swipe
 * expansion are one `ani.value`, so a catch, a command or a release keeps
 * value and velocity, and a manual clock replays exactly. Everything drawn is
 * a function of those three numbers, bound to the element it moves (the
 * content's transform, each side's clip and its actions' transforms). A
 * release or a command plays in the browser by itself (the content and the
 * actions on the compositor, apart from the clips); a finger draws it frame
 * by frame. It reads no layout in a frame (the row's width is given by
 * `resize`).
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
    /** Default `defaultClock`. */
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
const REDUCED = eased(0.2)

const UNIT = { position: 0.002, speed: 0.02 }

export class SwipeRowEngine {
    private readonly clock: Clock
    /** Whether the browser plays what no finger holds. */
    private readonly native: boolean
    /** The content's offset (px, positive shows the leading actions) and each side's expansion. */
    private readonly row
    private elements: SwipeRowElements | null = null
    /** Undoes what `attach` bound. */
    private bound: (() => void)[] = []
    private width = 0
    private sides: Record<SwipeSide, SwipeSideOptions> = {
        leading: { count: 0, fullSwipe: false, destructive: false },
        trailing: { count: 0, fullSwipe: false, destructive: false },
    }
    /** Where the finger caught the content, while a drag holds it. */
    private grabbed: number | null = null
    private isArmed = false
    private performing = false
    private shown: SwipeSide | null = null

    constructor(private readonly options: SwipeRowOptions) {
        this.clock = options.clock ?? defaultClock
        const engine = engineOf(this.clock)
        this.native = engine !== undefined
        this.row = ani.value(
            { x: 0, leading: 0, trailing: 0 },
            {
                engine,
                clock: this.clock,
                // it moves on a short ease then
                reducedMotion: 'ignore',
                tolerance: {
                    x: { position: 0.05, speed: 2 },
                    leading: UNIT,
                    trailing: UNIT,
                },
            }
        )
        this.row.onUpdate(({ value, status }) => {
            // no frame of a run is told: it showed its side when it left
            if (this.native && status === 'PLAYING' && this.grabbed === null)
                return
            this.showAt(value.x)
        })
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
        return this.row.value.x
    }

    /** How fast the content moves now (px/s). */
    get velocity(): number {
        return this.row.velocity.x
    }

    /** The side the content rests open on, or heads for (`null`: closed). */
    get target(): SwipeSide | null {
        return sideOf(this.row.target.x)
    }

    attach(elements: SwipeRowElements) {
        this.detach()
        this.elements = elements
        this.shown = null
        const { row } = this
        this.bound = [
            row.bind(elements.content, ({ x }) => ({
                transform: `translate3d(${x}px, 0, 0)`,
            })),
        ]
        this.bindSide('leading', elements.leading, elements.leadingActions)
        this.bindSide('trailing', elements.trailing, elements.trailingActions)
        this.showAt(this.offset)
    }

    detach() {
        for (const undo of this.bound) undo()
        this.bound = []
        this.elements = null
    }

    /** The row's width (px), read by the owner on attach and on resize. */
    resize(width: number) {
        if (!(width > 0) || width === this.width) return
        const open = this.target
        this.width = width
        // a row resting open stays open at its new open width
        if (open !== null && this.grabbed === null && !this.performing)
            this.row.set({ x: openOffset(this.spec, open) })
        this.row.redraw()
    }

    configure(leading: SwipeSideOptions, trailing: SwipeSideOptions) {
        this.sides = { leading, trailing }
        const side = this.target
        if (side !== null && this.sides[side].count === 0) this.close()
    }

    /* ───────────────────────── input ───────────────────────── */

    /** The finger took the row: the content stops where it is drawn. */
    grab() {
        this.grabbed = this.offset
        this.performing = false
        this.row.set({ x: this.grabbed })
    }

    /** `travel`: px from where the drag began. */
    drag(travel: number) {
        if (this.grabbed === null) return
        const x = dragOffset(this.spec, this.grabbed, travel)
        this.row.set({ x })
        this.arm(armed(this.spec, x, this.isArmed), sideOf(x))
    }

    /**
     * The finger lifted with `velocity` (px/s). Returns what it decided; a
     * performed side is the owner's to act on.
     */
    release(velocity: number): SwipeRelease {
        if (this.grabbed === null) return { kind: 'close' }
        this.grabbed = null
        const x = this.offset
        // it leaves from here and now, however long the finger rested here
        this.row.set({ x })
        const decision = releaseOf(this.spec, x, velocity, this.isArmed)
        if (decision.kind === 'perform') this.perform(decision.side, velocity)
        else if (decision.kind === 'open')
            this.settle(openOffset(this.spec, decision.side), velocity)
        else this.settle(0, velocity)
        return decision
    }

    /** A drag that ended without a decision (a cancelled Pan): closed. */
    cancelDrag() {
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
        this.settle(openOffset(this.spec, side))
    }

    close() {
        this.grabbed = null
        this.settle(0)
    }

    /** A destructive action was performed: the content is off the row (or leaving it). */
    get isPerforming(): boolean {
        return this.performing
    }

    /**
     * Performs the outermost action of `side` (a full swipe, or a tap on it):
     * it covers the reveal; a destructive one carries the content off the
     * row and stays, any other returns the content to rest.
     */
    perform(side: SwipeSide, velocity?: number) {
        this.grabbed = null
        this.arm(true, side)
        if (this.sides[side].destructive) {
            this.performing = true
            // as given: a command's own velocity (even one still heading the
            // other way turns on the spring), or the finger's
            this.go((side === 'leading' ? 1 : -1) * this.width, FLY, velocity)
            return
        }
        this.settle(0, velocity)
    }

    /** Nothing moves after it: the row stays as it is drawn. */
    dispose() {
        this.row.dispose()
        this.bound = []
        this.elements = null
    }

    /* ───────────────────────── motion ───────────────────────── */

    private settle(to: number, velocity?: number) {
        this.performing = false
        if (to === 0) this.arm(false, null)
        this.go(to, SNAP, velocity)
    }

    /** `velocity`: the finger's; without one the content keeps its own. */
    private go(x: number, spring: SwiftSpring, velocity?: number) {
        this.row.to(
            { x },
            {
                transition: this.clock.reducedMotion ? REDUCED : swift(spring),
                velocity: velocity === undefined ? undefined : { x: velocity },
            }
        )
        // a run draws no frame: the side it opens shows from its start
        const side = sideOf(x)
        if (this.native && side !== null) this.show(side)
    }

    /** Arms (or disarms) the full swipe of `side`; the other side disarms. */
    private arm(on: boolean, side: SwipeSide | null) {
        for (const name of ['leading', 'trailing'] as const) {
            const to = on && name === side ? 1 : 0
            if (this.row.target[name] === to) continue
            if (this.clock.reducedMotion) this.row.set({ [name]: to })
            else this.row.to({ [name]: to }, swift(EXPAND))
        }
        this.isArmed = on && side !== null
    }

    /* ───────────────────────── drawing ───────────────────────── */

    private showAt(x: number) {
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

    /**
     * One side: its box (the row's width) is clipped to the reveal, and each
     * action, as wide as the row and extending outward, starts at its slot,
     * the outer ones over the inner ones. The leading side's inner edge is
     * the reveal's right, the trailing one's its left.
     */
    private bindSide(
        side: SwipeSide,
        box: HTMLElement,
        actions: readonly HTMLElement[]
    ) {
        const { row, bound } = this
        const leading = side === 'leading'
        const reveal = (x: number) => Math.max(0, leading ? x : -x)
        bound.push(
            row.bind(box, ({ x }) => {
                const hidden = Math.max(0, this.width - reveal(x))
                return {
                    clipPath: leading
                        ? `inset(0 ${hidden}px 0 0)`
                        : `inset(0 0 0 ${hidden}px)`,
                }
            })
        )
        actions.forEach((action, index) => {
            const slot = (value: { x: number } & Record<SwipeSide, number>) =>
                slotsOf(actions.length, reveal(value.x), value[side])[index]!
            action.style.zIndex = String(index + 1)
            bound.push(
                row.bind(action, (value) => {
                    const { start } = slot(value)
                    const left = leading
                        ? reveal(value.x) - start - this.width
                        : this.width - reveal(value.x) + start
                    return { transform: `translate3d(${left}px, 0, 0)` }
                })
            )
            const label =
                action.querySelector<HTMLElement>('[data-swipe-label]')
            if (!label) return
            bound.push(
                row.bind(label, (value) => {
                    const at = slot(value).label
                    return {
                        transform: `translate3d(${leading ? -at : at}px, 0, 0)`,
                    }
                })
            )
        })
    }
}
