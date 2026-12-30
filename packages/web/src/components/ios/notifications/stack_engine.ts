import { ani, type Clock, type Transition } from '@freestylejs/ani-core'
import { eased, engineOf, type SwiftSpring, swift } from '../motion'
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
 * The Lock Screen notification stack.
 *
 * Each card is one `ani.value`: its place in the stack or list (`y`,
 * `scale`), its swipe (`x`), and three opacities on three different elements:
 * the material (`glass`), the tint over it (`dim`) and the text (`content`).
 * Beside its own numbers it has those of the card in front, sent wherever
 * that one is sent: a rear card is clipped to what the front one leaves
 * uncovered, and what draws it is a function of its own value alone, so the
 * browser can play it. No opacity is ever written on an ancestor of a
 * material, so its `backdrop-filter` keeps blurring the wallpaper (an ancestor
 * with opacity below 1 would become its backdrop root): the header and the
 * actions row are never translucent, each of their children is. A swipe follows the finger 1:1 from where the
 * drag began, and its release lands on what the projected rest decides, from
 * the release velocity: the actions, closed, or cleared (the card flies off
 * with that velocity and the cards below close up). A collapsed stack swipes
 * as one. A command (a layout, a release, a clear) plays in the browser by
 * itself: places, swipes and opacities on the compositor, apart from the
 * clips; the cards a finger holds are drawn frame by frame, the others play
 * on.
 */

export interface CardElements {
    /** The positioned card: transform only. */
    readonly card: HTMLElement
    /** The material (backdrop-filter): its own opacity only. */
    readonly glass: HTMLElement
    readonly tint: HTMLElement
    readonly content: HTMLElement
    /** The actions revealed behind the card: a row of materials. */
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
const SNAP: SwiftSpring = { response: 0.36, dampingFraction: 0.88 }
const FLY: SwiftSpring = { response: 0.34, dampingFraction: 1 }
const ARRIVE: SwiftSpring = { response: 0.52, dampingFraction: 0.74 }
const FADE: SwiftSpring = { response: 0.28, dampingFraction: 1 }
/** The cascade of an expanding stack, per card. */
const CASCADE = 0.022
/** The cascade of Clear All, per card. */
const SWEEP = 0.045
/** What takes the place of every spring under reduced motion. */
const REDUCED = eased(0.2)

const PX = { position: 0.05, speed: 2 }
const UNIT = { position: 0.002, speed: 0.02 }

const clamp = (v: number, min: number, max: number) =>
    Math.min(max, Math.max(min, v))

/** The numbers of one card: its swipe `x`, from its resting place (px), and its pose. */
type Key = 'x' | keyof CardPose
const KEYS: readonly Key[] = ['x', 'y', 'scale', 'dim', 'content', 'glass']
type Pose = { readonly [K in Key]: number }
type Part = { readonly [K in Key]?: number }

/** The card in front, as a card knows it. */
const AHEAD = {
    x: 'frontX',
    y: 'frontY',
    scale: 'frontScale',
    dim: 'frontDim',
    content: 'frontContent',
    glass: 'frontGlass',
} as const
type Drawn = Pose & { readonly [K in Key as (typeof AHEAD)[K]]: number }

/** Where a card starts: at the top, with nothing drawn. */
const HIDDEN: Pose = { x: 0, y: 0, scale: 1, dim: 0, content: 0, glass: 0 }

/** `part`, by the names it has in the card behind. */
const ahead = (part: Part) => {
    const out: Record<string, number> = {}
    for (const key of KEYS)
        if (part[key] !== undefined) out[AHEAD[key]] = part[key]
    return out
}

interface Way {
    /** How it goes there; without one it is there at once. */
    readonly by?: Transition | undefined
    readonly delay?: number
    /** The speeds it leaves with; a number without one keeps its own. */
    readonly velocity?: Part | undefined
}

class Card {
    private readonly value
    /** Undoes what was bound to the elements. */
    private bound: (() => void)[] = []
    /** The card drawn in front of this one, and the one drawn behind it. */
    private front: Card | null = null
    private behind: Card | null = null
    /** Where each of its numbers rests or goes, and how it was sent there. */
    private readonly goal: Record<Key, number> = { ...HIDDEN }
    private readonly how: { [K in Key]?: Transition | undefined } = {}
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
        clock: Clock
    ) {
        const at = { ...HIDDEN, ...ahead(HIDDEN) } as Drawn
        const tolerance = Object.fromEntries(
            Object.keys(at).map((key) => [
                key,
                /^(?:x|y|frontX|frontY)$/.test(key) ? PX : UNIT,
            ])
        ) as Record<keyof Drawn, typeof PX>
        this.value = ani.value(at, {
            engine: engineOf(clock),
            clock,
            // it lands on a short ease then
            reducedMotion: 'ignore',
            tolerance,
        })
        this.attach(elements)
    }

    /** Its numbers now, and how fast it is swiped and placed (px/s). */
    get pose() {
        const { x, y, scale, dim, content, glass } = this.value.value
        const { x: vx, y: vy } = this.value.velocity
        return { x, vx, y, vy, scale, dim, content, glass }
    }

    measure() {
        const { card } = this.elements
        this.height = card.offsetHeight || Number(card.dataset.h) || 0
        this.width = card.offsetWidth || Number(card.dataset.w) || 0
    }

    /* ── moving ── */

    /** Sends some of its numbers somewhere, here and where the card behind knows them. */
    go(to: Part, { by, delay = 0, velocity }: Way): Promise<string> {
        Object.assign(this.goal, to)
        for (const key of KEYS) if (to[key] !== undefined) this.how[key] = by
        const send = ({ value }: Card, goal: Part, speeds?: Part) => {
            if (by === undefined) {
                value.set(goal)
                return Promise.resolve('ended')
            }
            return value.to(
                delay > 0 ? ani.delay(delay, ani.to(goal, by)) : goal,
                { transition: by, velocity: speeds }
            ).finished
        }
        const { behind } = this
        if (behind) send(behind, ahead(to), velocity && ahead(velocity))
        const over = send(this, to, velocity)
        // on its way it is clipped as one that moves, from now on
        this.redraw()
        behind?.redraw()
        return over
    }

    /** Puts some of its numbers in place, at rest. */
    put(to: Part) {
        this.go(to, {})
    }

    /** Is drawn behind `front` from now on (`null`: nothing is in front). */
    follow(front: Card | null) {
        if (this.front === front) return
        if (this.front?.behind === this) this.front.behind = null
        this.front = front
        if (!front) return
        front.behind = this
        // from where that one is drawn, on to where it is going
        const { value, velocity } = front.value
        this.value.set(ahead(value))
        for (const key of KEYS)
            if (value[key] !== front.goal[key])
                this.value.to(ahead({ [key]: front.goal[key] }), {
                    transition: front.how[key],
                    velocity: ahead({ [key]: velocity[key] }),
                })
    }

    /* ── drawing ── */

    attach(elements: CardElements) {
        for (const undo of this.bound) undo()
        this.elements = elements
        const { value } = this
        // Material, tint and text stop at the front card's edge (see
        // uncoveredClip): nothing of a card shows through the one before it.
        const layer = (
            element: HTMLElement,
            key: 'glass' | 'dim' | 'content'
        ) =>
            value.bind(element, (v) => ({
                clipPath: this.clip(v),
                opacity: unit(v[key]),
            }))
        this.bound = [
            value.bind(elements.card, ({ x, y, scale }) => ({
                transform: `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) scale(${scale.toFixed(4)})`,
            })),
            layer(elements.glass, 'glass'),
            layer(elements.tint, 'dim'),
            layer(elements.content, 'content'),
            value.bind(elements.actions, ({ y, scale }) => ({
                transform: `translate3d(0,${y.toFixed(2)}px,0) scale(${scale.toFixed(4)})`,
            })),
            // The actions sit behind the card's row and grow in as it slides
            // away. Each is a material: it fades by itself, not with the row.
            ...[...elements.actions.children].map((action) =>
                value.bind(action as HTMLElement, ({ x, glass }) => {
                    const reveal = clamp(-x / STACK.actions, 0, 1)
                    const grown = Number(reveal.toFixed(3))
                    return {
                        transform: `scale(${(0.7 + 0.3 * grown).toFixed(4)})`,
                        opacity:
                            this.clearing || this.cleared
                                ? '0'
                                : unit(reveal * glass),
                    }
                })
            ),
        ]
    }

    /**
     * What the card in front leaves of this one. A covered card at rest keeps
     * its clip; an uncovered one at rest wears none.
     */
    private clip(v: Drawn): string | undefined {
        const { front } = this
        if (!front) return undefined
        const { covered, path } = uncoveredClip(this.box(v), {
            x: v.frontX,
            y: v.frontY,
            scale: v.frontScale,
            width: front.width,
            height: front.height,
        })
        const rests = KEYS.every(
            (key) =>
                v[key] === this.goal[key] && v[AHEAD[key]] === front.goal[key]
        )
        return rests && !covered ? undefined : `path('${path}')`
    }

    private box({ x, y, scale }: Drawn): CardBox {
        return { x, y, scale, width: this.width, height: this.height }
    }

    /** Draws a change that none of its numbers says: its size, or that it is leaving. */
    redraw() {
        this.value.redraw()
    }

    dispose() {
        if (this.behind) this.behind.follow(null)
        this.follow(null)
        this.value.dispose()
    }
}

const unit = (v: number) => clamp(v, 0, 1).toFixed(3)
/** A finger's velocity as the speed a card leaves with. */
const leaving = (x: number | undefined): Part | undefined =>
    x === undefined ? undefined : { x }

export class StackEngine {
    private readonly cards = new Map<string, Card>()
    private order: string[] = []
    private expanded = false
    private disposed = false
    private surface: StackSurface | null = null
    /** How much of the header shows. */
    private readonly header
    private boundHeader: (() => void)[] = []
    /** The cards a drag moves together: one card, or the whole collapsed stack. */
    private dragging: string[] = []
    private open: string[] = []
    /** The content box's height as last written. */
    private height = 0
    /** Cards that landed cleared and are not reported yet. */
    private landed: Card[] = []

    constructor(private readonly options: StackEngineOptions) {
        const { clock } = options
        this.header = ani.value(
            { shown: 0 },
            {
                engine: engineOf(clock),
                clock,
                reducedMotion: 'ignore',
                tolerance: UNIT,
            }
        )
    }

    private get reduced(): boolean {
        return this.options.clock.reducedMotion
    }

    attach(surface: StackSurface | null) {
        for (const undo of this.boundHeader) undo()
        this.boundHeader = []
        this.surface = surface
        if (!surface) return
        this.writeHeaderAccess()
        const { header } = this
        this.boundHeader = [
            header.bind(surface.header, ({ shown }) => ({
                transform: `translate3d(0,${((1 - clamp(shown, 0, 1)) * -8).toFixed(2)}px,0)`,
            })),
            // The title and each (material) button fade by themselves: the
            // header row itself is never translucent.
            ...[...surface.header.children].map((part) =>
                header.bind(part as HTMLElement, ({ shown }) => ({
                    opacity: unit(shown),
                }))
            ),
        ]
    }

    register(id: string, elements: CardElements) {
        const found = this.cards.get(id)
        if (!found) {
            const { clock } = this.options
            this.cards.set(id, new Card(id, elements, clock))
            return
        }
        const was = found.elements
        if (
            was.card !== elements.card ||
            was.glass !== elements.glass ||
            was.tint !== elements.tint ||
            was.content !== elements.content ||
            was.actions !== elements.actions
        )
            found.attach(elements)
    }

    /** Whether a card (or the stack it fronts) rests open on its actions. */
    isOpen(id: string): boolean {
        return this.open.includes(id)
    }

    /** Opacity, place and swipe a card draws now (tests, HUD). */
    pose(id: string) {
        return this.cards.get(id)?.pose ?? null
    }

    /**
     * Lays the cards out for `order`, collapsed or expanded. Call it once the
     * cards are in the DOM (a layout effect): it measures them (outside a
     * frame), sends every card to its place and draws at once. `arriving`
     * cards drop in from above; `instant` lands everything (the first layout).
     */
    arrange(
        order: readonly string[],
        expanded: boolean,
        options: { instant?: boolean; arriving?: readonly string[] } = {}
    ) {
        if (this.disposed) return
        const collapsing = this.expanded && !expanded
        const changed = this.expanded !== expanded
        this.expanded = expanded
        this.order = order.filter((id) => this.cards.has(id))
        // A card leaves the engine when it leaves the order (not when its
        // element unmounts: a remount, as under StrictMode, keeps its state).
        for (const [id, card] of this.cards)
            if (!this.order.includes(id)) {
                card.dispose()
                this.cards.delete(id)
            }
        const cards = this.order.map((id) => this.cards.get(id)!)
        for (const card of cards) card.measure()
        cards.forEach((card, index) => card.follow(cards[index - 1] ?? null))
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
        const { reduced } = this
        const go = (spring: SwiftSpring, delay = 0): Way =>
            options.instant
                ? {}
                : reduced
                  ? { by: REDUCED }
                  : { by: swift(spring), delay }
        const arriving = new Set(options.arriving ?? [])
        this.open = this.open.filter(
            (id) => this.order.includes(id) && !changed
        )
        placed.forEach((card, index) => {
            const { y, scale, dim, content, glass } = layout.poses[index]!
            const delay = changed && expanded ? index * CASCADE : 0
            if (arriving.has(card.id) && !options.instant && !reduced) {
                // A new notification drops in from above with a little overshoot.
                card.put({ y: y - 34, scale: 0.9, glass: 0, content: 0, dim })
                card.go({ y, scale }, go(ARRIVE))
            } else {
                const { y: from, vy } = card.pose
                if (shift) card.put({ y: from - shift })
                card.go(
                    { y, scale },
                    {
                        ...go(LAYOUT, delay),
                        velocity: shift ? { y: vy } : undefined,
                    }
                )
            }
            card.go({ dim, glass }, go(FADE, delay))
            card.go(
                { content },
                go(FADE, delay + (content > 0 && changed ? 0.06 : 0))
            )
            if (
                !this.dragging.includes(card.id) &&
                !this.open.includes(card.id)
            )
                card.go({ x: 0 }, go(SNAP))
        })
        cards.forEach((card, index) => {
            const { style } = card.elements.card
            const { actions } = card.elements
            style.zIndex = String(cards.length - index)
            actions.style.zIndex = String(cards.length - index - 1)
            actions.style.height = `${card.height}px`
            const interactive =
                !card.clearing && (expanded || card === placed[0])
            style.pointerEvents = interactive ? 'auto' : 'none'
            // The card and the actions behind it take input together.
            card.elements.card.toggleAttribute('inert', !interactive)
            actions.toggleAttribute('inert', !interactive)
        })
        const shown = expanded && placed.length > 0 ? 1 : 0
        if (options.instant) this.header.set({ shown })
        else if (shown !== this.header.target.shown) {
            const { by = REDUCED, delay = 0 } = go(FADE, shown ? 0.05 : 0)
            this.header.to(ani.delay(delay, ani.to({ shown }, by)))
        }
        this.writeHeaderAccess()
        // its size, or that it is leaving, may have changed
        for (const card of cards) card.redraw()
        this.options.onReachable?.()
    }

    /* ───────────────────────── swipe ───────────────────────── */

    /** The finger took a card: the cards it moves stop where they are drawn. */
    grab(id: string) {
        const ids = this.swipeSet(id)
        this.dragging = ids
        for (const card of this.cardsOf(ids)) {
            const { x } = card.pose
            card.put({ x })
            card.grabbed = x
            card.cleared = false
            // one caught as it flew off is as good as gone
            if (card.clearing) this.land(card)
        }
        // the others close while the finger holds the stack
        for (const other of this.open)
            if (!ids.includes(other)) this.close(other)
    }

    /** `travel`: px from where the drag began (the Pan's travel since it began). */
    drag(id: string, travel: number) {
        if (!this.dragging.includes(id) && !this.dragging.length) return
        for (const card of this.cardsOf(this.dragging))
            card.put({ x: dragOffset(card.grabbed ?? 0, travel) })
    }

    /** The finger lifted with `velocity` (px/s): clear, open on the actions, or close. */
    release(id: string, velocity: number) {
        const ids = this.dragging.length ? this.dragging : this.swipeSet(id)
        this.dragging = []
        const lead = this.cards.get(ids[0] ?? id)
        if (!lead) return
        const { x } = lead.pose
        const outcome = swipeOutcome(x, velocity, lead.width || 340)
        for (const card of this.cardsOf(ids)) {
            card.grabbed = null
            // it leaves from here and now, however long the finger rested here
            card.put({ x: card.pose.x })
        }
        if (outcome === 'clear') this.clearIds(ids, -1, velocity)
        else if (outcome === 'open')
            this.settle(ids, -STACK.actions, true, velocity)
        else this.settle(ids, 0, false, velocity)
    }

    /** A drag that ended without a decision (a cancelled Pan): back to rest. */
    cancelDrag(id: string) {
        const ids = this.dragging.length ? this.dragging : this.swipeSet(id)
        this.dragging = []
        this.settle(ids, 0, false)
    }

    /**
     * Opens a card (or the collapsed stack) on its actions: the keyboard path.
     * A command keeps each card's value and velocity (a card still moving
     * turns on its spring); only a release supplies the finger's velocity.
     */
    reveal(id: string) {
        this.settle(this.swipeSet(id), -STACK.actions, true)
    }

    close(id: string) {
        this.settle(this.swipeSet(id), 0, false)
    }

    /**
     * Clears one card (or the collapsed stack it fronts), flying off to the
     * left. A command: each card leaves from its value and velocity.
     */
    clear(id: string) {
        this.clearIds(this.swipeSet(id), -1)
    }

    /** Clear All: every card sweeps off to the right, one after another, each from where and how it moves. */
    clearAll() {
        this.clearIds(this.order, 1, undefined, SWEEP)
    }

    /** Nothing moves after it: every card stays as it is drawn. */
    dispose() {
        this.disposed = true
        this.header.dispose()
        for (const card of this.cards.values()) card.dispose()
        this.cards.clear()
        this.surface = null
    }

    /* ───────────────────────── helpers ───────────────────────── */

    /** A card that flew off has landed: those that did in one frame are told together. */
    private land(card: Card) {
        card.clearing = false
        card.cleared = true
        if (this.landed.push(card) > 1) return
        queueMicrotask(() => {
            // in the order of the cards, whichever the clock moved first
            const at = [...this.cards.keys()]
            const ids = this.landed
                .map(({ id }) => id)
                .sort((a, b) => at.indexOf(a) - at.indexOf(b))
            this.landed = []
            if (!this.disposed) this.options.onCleared(ids)
        })
    }

    /**
     * The header sits above the cards (an arriving card drops in across it):
     * while it is going or gone it takes no input, from the change on.
     */
    private writeHeaderAccess() {
        const header = this.surface?.header
        if (!header) return
        const hidden = this.header.target.shown === 0
        header.style.pointerEvents = hidden ? 'none' : 'auto'
        header.toggleAttribute('inert', hidden)
    }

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

    /** `velocity`: the finger's (a release); without one each card keeps its own (a command). */
    private settle(
        ids: readonly string[],
        x: number,
        open: boolean,
        velocity?: number
    ) {
        const by = this.reduced ? REDUCED : swift(SNAP)
        for (const card of this.cardsOf(ids))
            card.go({ x }, { by, velocity: leaving(velocity) })
        const lead = ids[0]
        this.open = this.open.filter((other) => !ids.includes(other))
        if (open && lead) this.open.push(lead)
    }

    /** `velocity`: the finger's (a release, as given); without one each card keeps its own (a command). */
    private clearIds(
        ids: readonly string[],
        direction: -1 | 1,
        velocity?: number,
        stagger = 0
    ) {
        this.open = this.open.filter((other) => !ids.includes(other))
        const by = this.reduced ? REDUCED : swift(FLY)
        this.cardsOf(ids).forEach((card, index) => {
            card.clearing = true
            card.go(
                { x: direction * ((card.width || 340) + 48) },
                {
                    by,
                    delay: index * stagger,
                    velocity: leaving(velocity),
                }
            ).then((how) => {
                if (how === 'ended' && card.clearing) this.land(card)
            })
        })
        this.arrange(this.order, this.expanded)
    }
}
