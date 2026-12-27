import type { Clock } from '@freestylejs/ani-core'
import type { Sheet, SheetEntry } from '@freestylejs/ani-core/engine'
import {
    type Channel,
    type ChannelMotion,
    type ChannelState,
    channel,
    FrameEngine,
    JUMP,
} from '@freestylejs/ani-core/engine'
import { headFor, type SwiftSpring, stateOf, swiftSpring } from '../motion'
import {
    type CardBox,
    type CardPose,
    dragOffset,
    STACK,
    stackLayout,
    swipeOutcome,
    uncoveredClip,
} from './stack_geometry'

/**
 * The Lock Screen notification stack, on Ani's clock and physical springs.
 *
 * Each card is a set of closed-form spring channels: its place in the stack
 * or list (`y`, `scale`), its swipe (`x`), and three opacities on three
 * different elements: the material (`glass`), the tint over it (`dim`) and the
 * text (`content`). No opacity is ever written on an ancestor of a
 * material, so its `backdrop-filter` keeps blurring the wallpaper (an ancestor
 * with opacity below 1 would become its backdrop root): the header and the
 * actions row fade through `--ani-stack-fade`, which each of their materials
 * and texts applies to itself. A swipe follows the
 * finger 1:1 from where the drag began, and its release lands on what the
 * projected rest decides, from the release velocity: the actions, closed, or
 * cleared (the card flies off with that velocity and the cards below close
 * up). A collapsed stack swipes as one. The engine is the only writer of what
 * it moves, as one sheet: a command (a layout, a release, a clear) plays it
 * on the browser's animation engine, the cards' places, swipes and opacities
 * where the browser can composite them, and their clips and the actions'
 * custom-property fades on the main thread's animation engine; a
 * finger on a card takes the motion back where it is drawn and draws it
 * frame by frame.
 */

export interface CardElements {
    /** The positioned card: transform only. */
    readonly card: HTMLElement
    /** The material (backdrop-filter): its own opacity only. */
    readonly glass: HTMLElement
    readonly tint: HTMLElement
    readonly content: HTMLElement
    /** The actions revealed behind the card. */
    readonly actions: HTMLElement
}

export interface StackSurface {
    readonly scroller: HTMLElement
    /** The content box: its height is the list's. */
    readonly space: HTMLElement
    readonly header: HTMLElement
}

export interface StackEngineOptions {
    readonly clock: Clock
    /** Cards that finished flying off; their DOM may go. Called from a frame. */
    readonly onCleared: (ids: readonly string[]) => void
    /**
     * Which cards (and whether the header) take input just changed: what
     * left is `inert` now. The owner moves a focus that was inside it.
     */
    readonly onReachable?: () => void
}

const LAYOUT: SwiftSpring = { response: 0.42, dampingFraction: 0.86 }
/** A command's retarget: each channel keeps the velocity it has. */
const KEEP = Symbol('keep')
const SNAP: SwiftSpring = { response: 0.36, dampingFraction: 0.88 }
const FLY: SwiftSpring = { response: 0.34, dampingFraction: 1 }
const ARRIVE: SwiftSpring = { response: 0.52, dampingFraction: 0.74 }
const FADE: SwiftSpring = { response: 0.28, dampingFraction: 1 }
/** The cascade of an expanding stack, per card. */
const CASCADE = 0.022
/** The cascade of Clear All, per card. */
const SWEEP = 0.045

const PX = { position: 0.05, speed: 2 }
const UNIT = { position: 0.002, speed: 0.02 }

const clamp = (v: number, min: number, max: number) =>
    Math.min(max, Math.max(min, v))

class Card {
    readonly y: Channel
    readonly x = channel(0, PX)
    readonly scale: Channel
    readonly dim: Channel
    readonly content: Channel
    readonly glass: Channel
    height = 0
    width = 0
    /** Where the current drag began. */
    grabbed: number | null = null
    clearing = false
    /** Flown off and reported: its actions stay hidden until it is gone. */
    cleared = false

    constructor(
        readonly id: string,
        public elements: CardElements,
        pose: CardPose
    ) {
        this.y = channel(pose.y, PX)
        this.scale = channel(pose.scale, UNIT)
        this.dim = channel(pose.dim, UNIT)
        this.content = channel(pose.content, UNIT)
        this.glass = channel(pose.glass, UNIT)
    }

    get channels(): readonly Channel[] {
        return [this.y, this.x, this.scale, this.dim, this.content, this.glass]
    }

    measure() {
        this.height =
            this.elements.card.offsetHeight ||
            Number(this.elements.card.dataset.h) ||
            0
        this.width =
            this.elements.card.offsetWidth ||
            Number(this.elements.card.dataset.w) ||
            0
    }

    /** Where the card is drawn at `time`. */
    box(time: number): CardBox {
        return {
            x: this.x.valueAt(time),
            y: this.y.valueAt(time),
            scale: this.scale.valueAt(time),
            width: this.width,
            height: this.height,
        }
    }

    /**
     * The card's declarations at `time`. `front`: the card drawn in front of
     * this one, if any, and whether both have settled (a covered card at rest
     * keeps its clip; an uncovered one at rest wears none).
     */
    entries(
        time: number,
        front: CardBox | null,
        settled: boolean,
        out: SheetEntry[]
    ) {
        const x = this.x.valueAt(time)
        const y = this.y.valueAt(time)
        const s = this.scale.valueAt(time)
        const e = this.elements
        // Material, tint and text stop at the front card's edge (see
        // uncoveredClip): nothing of a card shows through the one before it.
        const clip = front ? uncoveredClip(this.box(time), front) : null
        const css =
            !clip || (settled && !clip.covered) ? '' : `path('${clip.path}')`
        const glass = this.glass.valueAt(time)
        // The actions sit behind the card's row and grow in as it slides away.
        const reveal = clamp(-x / STACK.actions, 0, 1)
        out.push(
            {
                element: e.card,
                style: {
                    transform: `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) scale(${s.toFixed(4)})`,
                },
            },
            {
                element: e.glass,
                style: { clipPath: css, opacity: unit(glass) },
            },
            {
                element: e.tint,
                style: { clipPath: css, opacity: unit(this.dim.valueAt(time)) },
            },
            {
                element: e.content,
                style: {
                    clipPath: css,
                    opacity: unit(this.content.valueAt(time)),
                },
            },
            {
                element: e.actions,
                style: {
                    transform: `translate3d(0,${y.toFixed(2)}px,0) scale(${s.toFixed(4)})`,
                    // Each action button is a material: it takes the fade as
                    // its own opacity, never from the row it sits in.
                    '--ani-stack-fade':
                        this.clearing || this.cleared
                            ? '0'
                            : unit(reveal * glass),
                    '--ani-stack-reveal': reveal.toFixed(3),
                },
            }
        )
    }

    settledAt(time: number): boolean {
        for (const channel of this.channels)
            if (!channel.settledAt(time)) return false
        return true
    }
}

const unit = (v: number) => clamp(v, 0, 1).toFixed(3)

export class StackEngine extends FrameEngine {
    private readonly cards = new Map<string, Card>()
    private order: string[] = []
    private expanded = false
    private surface: StackSurface | null = null
    private header = channel(0, UNIT)
    /** The cards a drag moves together: one card, or the whole collapsed stack. */
    private dragging: string[] = []
    private open: string[] = []
    /** The content box's height as last written. */
    private height = 0

    constructor(private readonly options: StackEngineOptions) {
        super(options.clock)
    }

    attach(surface: StackSurface | null) {
        this.surface = surface
        if (!surface) return
        this.writeHeaderAccess()
        // a run in flight is baked again onto the elements now attached
        if (this.nativePlaying) this.play()
        else this.draw(this.now)
    }

    register(id: string, elements: CardElements) {
        const found = this.cards.get(id)
        if (found) {
            const was = found.elements
            if (
                was.card === elements.card &&
                was.glass === elements.glass &&
                was.tint === elements.tint &&
                was.content === elements.content &&
                was.actions === elements.actions
            )
                return
            found.elements = elements
            // a run in flight is baked again; at rest the new elements are drawn
            if (this.nativePlaying) this.play()
            else this.draw(this.now)
            return
        }
        this.cards.set(
            id,
            new Card(id, elements, {
                y: 0,
                scale: 1,
                dim: 0,
                content: 0,
                glass: 0,
            })
        )
    }

    /** Whether a card (or the stack it fronts) rests open on its actions. */
    isOpen(id: string): boolean {
        return this.open.includes(id)
    }

    /** Opacity, place and swipe a card draws at `time` (tests, HUD). */
    pose(id: string, time = this.now) {
        const card = this.cards.get(id)
        if (!card) return null
        return {
            x: card.x.valueAt(time),
            /** The swipe's velocity (px/s). */
            vx: card.x.velocityAt(time),
            y: card.y.valueAt(time),
            scale: card.scale.valueAt(time),
            dim: card.dim.valueAt(time),
            content: card.content.valueAt(time),
            glass: card.glass.valueAt(time),
        }
    }

    /**
     * Lays the cards out for `order`, collapsed or expanded. Call it once the
     * cards are in the DOM (a layout effect): it measures them (outside a
     * frame), retargets every channel and draws at once. `arriving` cards drop
     * in from above; `instant` lands everything (the first layout).
     */
    arrange(
        order: readonly string[],
        expanded: boolean,
        options: { instant?: boolean; arriving?: readonly string[] } = {}
    ) {
        if (this.disposed) return
        const time = this.now
        const collapsing = this.expanded && !expanded
        const changed = this.expanded !== expanded
        this.expanded = expanded
        this.order = order.filter((id) => this.cards.has(id))
        // A card leaves the engine when it leaves the order (not when its
        // element unmounts: a remount, as under StrictMode, keeps its state).
        for (const id of [...this.cards.keys()])
            if (!this.order.includes(id)) this.cards.delete(id)
        const cards = this.order.map((id) => this.cards.get(id)!)
        for (const card of cards) card.measure()
        // A card flying off keeps its place; the others close up at once.
        const placed = cards.filter((card) => !card.clearing)
        const layout = stackLayout(
            placed.map((card) => card.height),
            expanded
        )
        // Collapsing a scrolled list: scroll to the top and keep every card
        // where it is drawn, so the content box can shrink without a jump.
        let shift = 0
        const scroller = this.surface?.scroller
        if (collapsing && scroller && scroller.scrollTop > 0) {
            shift = scroller.scrollTop
            scroller.scrollTop = 0
        }
        // The content box keeps its height while a card flies off, so a list
        // scrolled to its end does not jump as the cards close up.
        this.height =
            placed.length < cards.length
                ? Math.max(this.height, layout.height)
                : layout.height
        if (this.surface) this.surface.space.style.height = `${this.height}px`
        const reduced = this.reduced
        const go = (config: SwiftSpring, delay = 0): ChannelMotion =>
            options.instant
                ? JUMP
                : reduced
                  ? { kind: 'tween', duration: 0.2 }
                  : swiftSpring(config, delay)
        const arriving = new Set(options.arriving ?? [])
        this.open = this.open.filter(
            (id) => this.order.includes(id) && !changed
        )
        placed.forEach((card, index) => {
            const pose = layout.poses[index]!
            const delay = changed && expanded ? index * CASCADE : 0
            if (arriving.has(card.id) && !options.instant && !reduced) {
                // A new notification drops in from above with a little overshoot.
                card.y.jump(pose.y - 34)
                card.scale.jump(0.9)
                card.glass.jump(0)
                card.content.jump(0)
                card.dim.jump(pose.dim)
                card.y.retarget(pose.y, time, swiftSpring(ARRIVE))
                card.scale.retarget(pose.scale, time, swiftSpring(ARRIVE))
            } else {
                const from = shift
                    ? {
                          value: card.y.valueAt(time) - shift,
                          velocity: card.y.velocityAt(time),
                      }
                    : undefined
                headFor(card.y, pose.y, time, go(LAYOUT, delay), from)
                card.scale.retarget(pose.scale, time, go(LAYOUT, delay))
            }
            card.dim.retarget(pose.dim, time, go(FADE, delay))
            card.content.retarget(
                pose.content,
                time,
                go(FADE, delay + (pose.content > 0 && changed ? 0.06 : 0))
            )
            card.glass.retarget(pose.glass, time, go(FADE, delay))
            if (
                !this.dragging.includes(card.id) &&
                !this.open.includes(card.id)
            )
                card.x.retarget(0, time, go(SNAP))
        })
        cards.forEach((card, index) => {
            const style = card.elements.card.style
            style.zIndex = String(cards.length - index)
            card.elements.actions.style.zIndex = String(
                cards.length - index - 1
            )
            card.elements.actions.style.height = `${card.height}px`
            const interactive =
                !card.clearing && (expanded || card === placed[0])
            style.pointerEvents = interactive ? 'auto' : 'none'
            // The card and the actions behind it take input together.
            card.elements.card.toggleAttribute('inert', !interactive)
            card.elements.actions.toggleAttribute('inert', !interactive)
        })
        const shown = expanded && placed.length > 0 ? 1 : 0
        if (shown !== this.header.target || options.instant)
            this.header.retarget(shown, time, go(FADE, shown ? 0.05 : 0))
        this.writeHeaderAccess()
        this.draw(time)
        this.play()
        this.options.onReachable?.()
    }

    /* ───────────────────────── swipe ───────────────────────── */

    /** The finger took a card: the cards it moves stop where they are drawn. */
    grab(id: string) {
        // the finger takes the motion off the compositor where it is drawn
        this.holdNative()
        const time = this.now
        const ids = this.swipeSet(id)
        this.dragging = ids
        for (const card of this.cardsOf(ids)) {
            const x = card.x.valueAt(time)
            card.x.jump(x)
            card.grabbed = x
            card.cleared = false
        }
        // the others close inline while the finger holds the stack
        for (const other of this.open)
            if (!ids.includes(other)) this.close(other)
        this.wake()
    }

    /** `travel`: px from where the drag began (the Pan's travel since it began). */
    drag(id: string, travel: number) {
        if (!this.dragging.includes(id) && !this.dragging.length) return
        for (const card of this.cardsOf(this.dragging))
            card.x.jump(dragOffset(card.grabbed ?? 0, travel))
        this.draw(this.now)
    }

    /** The finger lifted with `velocity` (px/s): clear, open on the actions, or close. */
    release(id: string, velocity: number) {
        const ids = this.dragging.length ? this.dragging : this.swipeSet(id)
        this.dragging = []
        const lead = this.cards.get(ids[0] ?? id)
        if (!lead) return
        const time = this.now
        const outcome = swipeOutcome(
            lead.x.valueAt(time),
            velocity,
            lead.width || 340
        )
        for (const card of this.cardsOf(ids)) card.grabbed = null
        if (outcome === 'clear') this.clearIds(ids, velocity, -1)
        else if (outcome === 'open')
            this.settle(ids, -STACK.actions, velocity, true)
        else this.settle(ids, 0, velocity, false)
    }

    /** A drag that ended without a decision (a cancelled Pan): back to rest. */
    cancelDrag(id: string) {
        const ids = this.dragging.length ? this.dragging : this.swipeSet(id)
        this.dragging = []
        this.settle(ids, 0, KEEP, false)
    }

    /**
     * Opens a card (or the collapsed stack) on its actions: the keyboard path.
     * A command keeps each card's value and velocity (a card still moving
     * turns on its spring); only a release supplies the finger's velocity.
     */
    reveal(id: string) {
        this.settle(this.swipeSet(id), -STACK.actions, KEEP, true)
    }

    close(id: string) {
        this.settle(this.swipeSet(id), 0, KEEP, false)
    }

    /**
     * Clears one card (or the collapsed stack it fronts), flying off to the
     * left. A command: each card leaves from its value and velocity.
     */
    clear(id: string) {
        this.clearIds(this.swipeSet(id), KEEP, -1)
    }

    /** Clear All: every card sweeps off to the right, one after another, each from where and how it moves. */
    clearAll() {
        this.clearIds(this.order, KEEP, 1, SWEEP)
    }

    override dispose() {
        super.dispose()
        this.surface = null
        this.cards.clear()
    }

    /* ───────────────────────── frame ───────────────────────── */

    protected step(time: number) {
        const done: string[] = []
        for (const card of this.cards.values())
            if (card.clearing && card.x.settledAt(time)) {
                card.clearing = false
                card.cleared = true
                done.push(card.id)
            }
        if (done.length) {
            this.options.onCleared(done)
            // the rest plays on from here, natively where it can
            this.play()
        }
    }

    protected moving(time: number): boolean {
        if (!this.header.settledAt(time)) return true
        for (const card of this.cards.values())
            for (const channel of card.channels)
                if (!channel.settledAt(time)) return true
        return false
    }

    protected draw(time: number) {
        this.drawSheet(time)
    }

    protected override sheet(time: number): Sheet {
        const surface = this.surface
        if (!surface) return []
        const sheet: SheetEntry[] = []
        let front: CardBox | null = null
        let frontSettled = true
        for (const id of this.order) {
            const card = this.cards.get(id)
            if (!card) continue
            const settled = card.settledAt(time)
            card.entries(time, front, settled && frontSettled, sheet)
            front = card.box(time)
            frontSettled = settled
        }
        const h = clamp(this.header.valueAt(time), 0, 1)
        sheet.push({
            element: surface.header,
            style: {
                // The title and each (material) button take the fade as their
                // own opacity: the header row itself is never translucent.
                '--ani-stack-fade': h.toFixed(3),
                transform: `translate3d(0,${((1 - h) * -8).toFixed(2)}px,0)`,
            },
        })
        return sheet
    }

    /**
     * Plays every motion natively where the clock allows (C-5.8), up to the
     * first card that lands cleared: `step` reports it in the frame it lands
     * (it leaves the DOM then) and plays the rest on. A finger on a card
     * keeps the motion inline: a run would draw over the finger's writes.
     */
    private play() {
        if (this.dragging.length) {
            this.holdNative()
            this.wake()
            return
        }
        const now = this.now
        let until = Math.max(now, this.header.settlesAt)
        let cleared = Number.POSITIVE_INFINITY
        for (const card of this.cards.values()) {
            for (const channel of card.channels)
                until = Math.max(until, channel.settlesAt)
            if (card.clearing && card.x.settlesAt > now)
                cleared = Math.min(cleared, card.x.settlesAt)
        }
        this.playNative(Math.min(until, cleared))
    }

    /**
     * The header sits above the cards (an arriving card drops in across it):
     * while it is going or gone it takes no input, from the change on.
     */
    private writeHeaderAccess() {
        const header = this.surface?.header
        if (!header) return
        const hidden = this.header.target === 0
        header.style.pointerEvents = hidden ? 'none' : 'auto'
        header.toggleAttribute('inert', hidden)
    }

    /* ───────────────────────── helpers ───────────────────────── */

    /** A collapsed stack swipes as one: its front card moves every card of it. */
    private swipeSet(id: string): string[] {
        if (this.expanded || this.order[0] !== id) return [id]
        return [...this.order]
    }

    private cardsOf(ids: readonly string[]): Card[] {
        return ids.flatMap((id) => {
            const card = this.cards.get(id)
            return card ? [card] : []
        })
    }

    /** `velocity`: the finger's (a release), or `KEEP` each card's own (a command). */
    private settle(
        ids: readonly string[],
        x: number,
        velocity: number | typeof KEEP,
        open: boolean
    ) {
        const time = this.now
        const motion: ChannelMotion = this.reduced
            ? { kind: 'tween', duration: 0.2 }
            : swiftSpring(SNAP)
        for (const card of this.cardsOf(ids)) {
            const from: ChannelState =
                velocity === KEEP
                    ? stateOf(card.x, time)
                    : { value: card.x.valueAt(time), velocity }
            card.x.launch(x, time, motion, from)
        }
        const lead = ids[0]
        this.open = this.open.filter((other) => !ids.includes(other))
        if (open && lead) this.open.push(lead)
        this.draw(time)
        this.play()
    }

    /** `velocity`: the finger's (a release, as given), or `KEEP` each card's own (a command). */
    private clearIds(
        ids: readonly string[],
        velocity: number | typeof KEEP,
        direction: -1 | 1,
        stagger = 0
    ) {
        const time = this.now
        this.open = this.open.filter((other) => !ids.includes(other))
        this.cardsOf(ids).forEach((card, index) => {
            card.clearing = true
            const to = direction * ((card.width || 340) + 48)
            const from: ChannelState =
                velocity === KEEP
                    ? stateOf(card.x, time)
                    : { value: card.x.valueAt(time), velocity }
            const motion: ChannelMotion = this.reduced
                ? { kind: 'tween', duration: 0.2, delay: index * stagger }
                : swiftSpring(FLY, index * stagger)
            if (index * stagger === 0) card.x.launch(to, time, motion, from)
            else card.x.retarget(to, time, motion)
        })
        this.arrange(this.order, this.expanded)
    }
}
