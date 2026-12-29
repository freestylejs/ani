import { ani, type Clock, type Transition } from '@freestylejs/ani-core'
import { eased, engineOf, type SwiftSpring, swift } from '../motion'
import type { SheetPress } from '../scroll_binding'
import {
    articleFrame,
    type CardFrame,
    cardFrame,
    drawable,
    frameClip,
    frameTransform,
    type Photo,
    photoTransform,
    pulledFrame,
    type Rect,
    STORE,
} from './store_geometry'

/**
 * The App Store Today card, opened, pulled and closed.
 *
 * One surface moves: the article, laid out once at its open size. A frame
 * (its place, the part of the article it shows, its corner and a uniform
 * scale), one `ani.value` with the scrim and the chrome, grows it from the
 * pressed card to the article and back, so the text is never stretched and
 * nothing crossfades: the grid card hides the instant the article covers it
 * exactly and shows again the instant the article lands on it. The scrim lies
 * under the surface. A pull at the top of the article scales the card down
 * (the dismiss axis of the native scroller recipe drives it); released past
 * the dismiss detent it closes with the release velocity, otherwise it springs
 * back. A command plays in the browser by itself (the places, scales and
 * fades on the compositor, apart from the clip); a finger draws it frame by
 * frame.
 */

export interface ArticleSurface {
    /** The full-screen scroller holding the article (its `scrollTop` is the article's). */
    readonly scroller: HTMLElement
    readonly scrim: HTMLElement
    /**
     * The article: transform, clip and (reduced motion) `--ani-store-fade`, which its
     * children and its background layer apply to themselves, so no material
     * in it (the close button's blur) is under an opacity ancestor.
     */
    readonly surface: HTMLElement
    /** The hero photo, laid out to cover the article's hero box. */
    readonly photo: HTMLElement
    /** The close button and anything else that appears with the open article. */
    readonly chrome: HTMLElement
    /** The title, when the grid card does not show it (narrow layouts). */
    readonly title: HTMLElement | null
}

export interface StoreEngineOptions {
    readonly clock: Clock
    /** The article finished closing: its overlay may unmount. Called from a frame. */
    readonly onClosed: (id: string) => void
    /**
     * A pull dismissed the article (it is already closing, with the release
     * velocity): the selection must follow. A controlled owner that keeps it
     * open turns it around with `open`.
     */
    readonly onDismiss: (id: string) => void
    /**
     * A touch caught the closing article and landed it open again: the
     * selection must follow.
     */
    readonly onReopen: (id: string) => void
}

/** A touch holding the article: the frame it caught, as an offset from the pull at rest. */
interface Caught {
    readonly delta: CardFrame
    /** It was caught closing: a lift without a drag lets the close go on. */
    readonly closing: boolean
}

const OPEN: SwiftSpring = { response: 0.5, dampingFraction: 0.82 }
const CLOSE: SwiftSpring = { response: 0.44, dampingFraction: 0.9 }
const BACK: SwiftSpring = { response: 0.36, dampingFraction: 0.86 }
const FADE: SwiftSpring = { response: 0.3, dampingFraction: 1 }
const PRESS: SwiftSpring = { response: 0.22, dampingFraction: 0.8 }
const RELEASE: SwiftSpring = { response: 0.32, dampingFraction: 0.62 }
const REDUCED = eased(0.2)
/**
 * A touch waits this long (s) before the card sinks, as a scroll view holds
 * a touch back to see whether it scrolls (UIScrollView's
 * `delaysContentTouches`): a flick that starts on a card never sinks it.
 * A widely cited figure, not measured here.
 */
const TOUCH_PRESS_DELAY = 0.15

const PX = { position: 0.05, speed: 2 }
const UNIT = { position: 0.0005, speed: 0.005 }

type Phase = 'closed' | 'open' | 'closing'

const FRAME_KEYS = ['x', 'y', 't', 'w', 'h', 'r', 'k'] as const
type Frame = { readonly [K in (typeof FRAME_KEYS)[number]]: number }
const NOWHERE: Frame = {
    x: 0,
    y: 0,
    t: 0,
    w: 0,
    h: 0,
    r: STORE.cardRadius,
    k: 1,
}

/** A grid card, and how deep it is pressed. */
class Pressable {
    private readonly press
    private unbind: (() => void) | null = null
    /** The article covers it. */
    private covered = false

    constructor(
        public element: HTMLElement,
        clock: Clock
    ) {
        this.press = ani.value(
            { scale: 1 },
            {
                engine: engineOf(clock),
                clock,
                reducedMotion: 'ignore',
                tolerance: UNIT,
            }
        )
        this.attach(element)
    }

    attach(element: HTMLElement) {
        this.unbind?.()
        this.element = element
        this.unbind = this.press.bind(element, ({ scale }) => ({
            // no transform at rest, so it is never a layer for nothing
            transform: scale === 1 ? undefined : `scale(${scale.toFixed(4)})`,
            visibility: this.covered ? 'hidden' : undefined,
        }))
    }

    /** How large it is drawn now. */
    get scale(): number {
        return this.press.value.scale
    }

    /** Sinks or rises to `scale`; at once without a way. */
    to(scale: number, by: Transition | null, delay = 0) {
        if (!by) this.press.set({ scale })
        else if (delay > 0)
            this.press.to(ani.delay(delay, ani.to({ scale }, by)))
        else this.press.to({ scale }, by)
    }

    /** Hides under the article that covers it, or shows again. */
    cover(covered: boolean) {
        if (covered === this.covered) return
        this.covered = covered
        this.press.redraw()
    }

    dispose() {
        this.press.dispose()
    }
}

export class StoreEngine {
    private readonly clock: Clock
    private readonly cards = new Map<string, Pressable>()
    /** The frame, the scrim, the chrome, and the surface's own opacity (1, except for the reduced-motion crossfade). */
    private readonly drawn
    /** Where the frame rests or goes. */
    private goal: Frame = NOWHERE
    private surface: ArticleSurface | null = null
    /** Undoes what was bound to the surface. */
    private bound: (() => void)[] = []
    private id: string | null = null
    private phase: Phase = 'closed'
    private disposed = false
    private article: Rect = { x: 0, y: 0, w: 0, h: 0 }
    private view: Rect = { x: 0, y: 0, w: 0, h: 0 }
    private photo: Photo = { width: 1, height: 1, focus: { x: 0.5, y: 0.5 } }
    private fills = false
    private titled = true
    private caught: Caught | null = null

    constructor(private readonly options: StoreEngineOptions) {
        this.clock = options.clock
        this.drawn = ani.value(
            { ...NOWHERE, scrim: 0, chrome: 0, fade: 1 },
            {
                engine: engineOf(this.clock),
                clock: this.clock,
                // it crossfades then
                reducedMotion: 'ignore',
                tolerance: {
                    x: PX,
                    y: PX,
                    t: PX,
                    w: PX,
                    h: PX,
                    r: PX,
                    k: UNIT,
                    scrim: UNIT,
                    chrome: UNIT,
                    fade: UNIT,
                },
            }
        )
    }

    private get reduced(): boolean {
        return this.clock.reducedMotion
    }

    /* ───────────────────────── grid ───────────────────────── */

    /** A grid card's element (null when it unmounts). */
    card(id: string, element: HTMLElement | null) {
        const found = this.cards.get(id)
        if (!element) {
            found?.dispose()
            this.cards.delete(id)
        } else if (found) found.attach(element)
        else {
            const card = new Pressable(element, this.clock)
            this.cards.set(id, card)
            card.cover(this.covers(id))
        }
    }

    /** Whether the article is drawn over the grid card it came from. */
    private covers(id: string): boolean {
        // under reduced motion it fades out over the card
        const fades = this.phase === 'closing' && this.reduced
        return this.phase !== 'closed' && this.id === id && !fades
    }

    /**
     * A press on a card: it sinks a little. A touch sinks it after
     * `TOUCH_PRESS_DELAY`, so a release or a scroll before then leaves it up.
     */
    press(id: string, touch = false) {
        if (this.reduced) return
        this.cards
            .get(id)
            ?.to(STORE.press, swift(PRESS), touch ? TOUCH_PRESS_DELAY : 0)
    }

    /** The finger lifted or left: the card comes back up. */
    release(id: string) {
        this.cards.get(id)?.to(1, this.reduced ? null : swift(RELEASE))
    }

    /* ───────────────────────── open / close ───────────────────────── */

    /** The open article's id, or null. */
    get openId(): string | null {
        return this.phase === 'closed' ? null : this.id
    }

    get state(): Phase {
        return this.phase
    }

    /** The frame drawn now (tests, oracles). */
    pose(): CardFrame & { scrim: number; chrome: number } {
        const { fade: _, ...pose } = this.drawn.value
        return pose
    }

    /** How fast each number of the frame moves now, per second. */
    get velocity(): CardFrame {
        return mapFrame((key) => this.drawn.velocity[key])
    }

    /**
     * Opens `id` from its grid card into `surface` (call once the article is in
     * the DOM, outside a frame: it measures). Opening the article that is
     * closing turns it around from where it is drawn.
     */
    open(id: string, surface: ArticleSurface, photo: Photo) {
        if (this.disposed) return
        const card = this.cards.get(id)
        if (!card) return
        const { drawn, reduced } = this
        const { velocity } = drawn
        // a closing article stops where it is drawn, inline, to be measured
        drawn.stop()
        const resume = this.phase === 'closing' && this.id === id
        this.id = id
        this.photo = photo
        this.phase = 'open'
        this.caught = null
        this.measure(surface, card.element)
        // The article and its scrim are hidden until the first open draws them.
        surface.surface.style.visibility = 'visible'
        const target = articleFrame(this.article, this.fills)
        if (!resume) {
            this.put(cardFrame(this.cardRect(card.element), card.scale), {
                scrim: 0,
                chrome: 0,
                fade: reduced ? 0 : 1,
            })
        }
        card.to(1, null)
        this.attach(surface)
        // turned around, everything goes on from the speed it had
        const go = (goal: Partial<typeof drawn.value>, by: Transition) =>
            drawn.to(goal, {
                transition: by,
                velocity: resume ? pick(velocity, goal) : undefined,
            })
        if (reduced) {
            this.put(target)
            go({ fade: 1, scrim: 1, chrome: 1 }, REDUCED)
        } else {
            this.goal = target
            go({ ...target }, swift(OPEN))
            go({ scrim: 1 }, swift(FADE))
            drawn.to(ani.delay(0.12, ani.to({ chrome: 1 }, swift(FADE))))
        }
        for (const [name, one] of this.cards) one.cover(this.covers(name))
    }

    /** Closes the open article back into its grid card, from where it is drawn. */
    close(velocity: Partial<CardFrame> = {}) {
        if (this.phase !== 'open') return
        this.closeFrom(velocity)
    }

    /** Closes from the drawn frame (open, or caught while closing). */
    private closeFrom(velocity: Partial<CardFrame>) {
        if (!this.surface || this.id === null) return
        const card = this.cards.get(this.id)
        if (!card) return
        this.phase = 'closing'
        this.caught = null
        // Only what shows closes. A scrolled article goes back to its top
        // without a jump: the frame starts at the row now at the view's top
        // (or the article's top), drawn where that row is, down to the view's
        // bottom or the article's end, and its top row then runs back to 0.
        // Each number keeps its velocity: only offscreen rows are re-based.
        const { scroller } = this.surface
        const scrolled = scroller.scrollTop
        const speeds = this.velocity
        const pose = this.pose()
        const { k } = pose
        const y = pose.y - scrolled * k
        const row = Math.max(0, (this.view.y - y) / k)
        const top = y + row * k
        const bottom = Math.min(this.view.y + this.view.h, y + pose.h * k)
        if (scrolled > 0) scroller.scrollTop = 0
        this.put({
            ...mapFrame((key) => pose[key]),
            y: top,
            t: pose.t + row,
            h: Math.max(0, (bottom - top) / k),
        })
        const { drawn } = this
        if (this.reduced) {
            drawn.to({ scrim: 0, chrome: 0 }, REDUCED)
            this.closesWith(drawn.to({ fade: 0 }, REDUCED).finished)
        } else {
            this.goal = cardFrame(this.cardRect(card.element))
            this.closesWith(
                drawn.to(
                    { ...this.goal },
                    {
                        transition: swift(CLOSE),
                        velocity: { ...speeds, ...velocity },
                    }
                ).finished
            )
            drawn.to({ scrim: 0 }, swift(FADE))
            drawn.to(
                { chrome: 0 },
                swift({ response: 0.16, dampingFraction: 1 })
            )
        }
        card.cover(this.covers(this.id))
    }

    /** The article is gone once this motion ends, unless something else takes it. */
    private async closesWith(motion: Promise<string>) {
        if ((await motion) !== 'ended') return
        const { id, phase, caught } = this
        if (phase !== 'closing' || id === null || caught || this.disposed)
            return
        this.phase = 'closed'
        this.id = null
        this.drawn.stop()
        this.detach()
        // in the frame the article lands on it
        this.cards.get(id)?.cover(false)
        this.options.onClosed(id)
    }

    /**
     * The dismiss axis's hold (`DetentSheetAxis`): a touch on the article,
     * whenever it is drawn (opening, open, springing back or closing), catches
     * it where it is drawn. The pull then moves it from that frame: the caught
     * frame's offset from the pull at rest fades out over the dismiss
     * distance, so the first move does not jump and a long pull is the pull.
     */
    hold(): SheetPress | null {
        if (this.phase === 'closed' || !this.surface || this.id === null)
            return null
        const { scrim, chrome, ...frame } = this.pose()
        const { fade } = this.drawn.value
        const closing = this.phase === 'closing'
        // the close stops under the finger, its scrim and chrome with it
        this.put(frame, closing ? { scrim, chrome, fade } : {})
        const rest = pulledFrame(this.article, this.view, 0, this.fills)
        this.caught = {
            delta: mapFrame((key) => frame[key] - rest[key]),
            closing,
        }
        return {
            offset: 0,
            detents: [0, STORE.dismiss],
            hold: {
                move: (offset) => this.pull(offset),
                land: (index, velocity, from) =>
                    this.land(index, velocity, from),
                cancel: () => {
                    if (this.caught) this.land(0, 0, 0)
                },
            },
        }
    }

    /** The finger lifted the caught article at `from` px moving `velocity` px/s. */
    private land(index: number, velocity: number, from: number): number {
        const { caught } = this
        if (!caught) return 0
        const motion = this.pullVelocity(from, velocity)
        this.caught = null
        if (index === 1) {
            const { id } = this
            this.closeFrom(motion)
            if (!caught.closing && id !== null) this.options.onDismiss(id)
            return STORE.dismiss
        }
        if (caught.closing) {
            // a lift without a drag lets the close go on
            if (Math.abs(from) < 1) {
                this.closeFrom({})
                return 0
            }
            this.reopen()
        }
        this.back(motion)
        return 0
    }

    /** A caught closing article lands open: its scrim and chrome come back, and the selection with it. */
    private reopen() {
        const { id, reduced } = this
        this.phase = 'open'
        const by = reduced ? REDUCED : swift(FADE)
        this.drawn.to(
            reduced
                ? { scrim: 1, chrome: 1, fade: 1 }
                : { scrim: 1, chrome: 1 },
            by
        )
        if (id === null) return
        this.cards.get(id)?.cover(this.covers(id))
        this.options.onReopen(id)
    }

    /** Nothing moves after it: the article and the cards stay as they are drawn. */
    dispose() {
        this.disposed = true
        this.drawn.dispose()
        for (const card of this.cards.values()) card.dispose()
        this.cards.clear()
        this.bound = []
        this.surface = null
    }

    /* ───────────────────────── drawing ───────────────────────── */

    private detach() {
        for (const undo of this.bound) undo()
        this.bound = []
        this.surface = null
    }

    /** Draws the article on `surface`. */
    private attach(surface: ArticleSurface) {
        if (this.surface === surface) {
            // it was measured again
            this.drawn.redraw()
            return
        }
        this.detach()
        this.surface = surface
        const { drawn } = this
        const { title } = surface
        this.bound = [
            drawn.bind(surface.surface, ({ scrim, chrome, fade, ...pose }) => {
                const frame = drawable(pose, this.article)
                return {
                    transform: frameTransform(frame, this.article),
                    // a moving frame always clips, so a run never passes
                    // through an absent clip; the article at rest wears none
                    clipPath:
                        frameClip(frame, this.article) ??
                        (this.rests(pose)
                            ? undefined
                            : `inset(0px 0px 0px 0 round ${Math.max(0, frame.r).toFixed(2)}px)`),
                    // a property its children apply to themselves, so no
                    // material in it (the close button's blur) is under an
                    // opacity ancestor
                    '--ani-store-fade': fade > 0.9995 ? undefined : unit(fade),
                }
            }),
            drawn.bind(surface.photo, (pose) => {
                const { x, y, scale } = photoTransform(
                    this.photo,
                    { w: this.article.w, h: STORE.hero },
                    drawable(pose, this.article)
                )
                // the photo at rest in the open article wears no transform
                const plain =
                    this.rests(pose) &&
                    Math.abs(scale - 1) < 1e-4 &&
                    Math.abs(x) < 0.01 &&
                    Math.abs(y) < 0.01
                return {
                    transform: plain
                        ? undefined
                        : `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,0) scale(${scale.toFixed(4)})`,
                }
            }),
            drawn.bind(surface.scrim, ({ scrim }) => ({
                opacity: unit(scrim),
            })),
            // the close button is a material: it fades itself
            drawn.bind(surface.chrome, ({ chrome, fade }) => ({
                opacity: unit(chrome * clamp(fade)),
            })),
        ]
        if (title)
            this.bound.push(
                drawn.bind(title, ({ chrome }) => ({
                    opacity: this.titled ? undefined : unit(chrome),
                }))
            )
    }

    /** Whether the frame is where it rests: only one that is there for good is exactly there. */
    private rests(frame: Frame): boolean {
        return FRAME_KEYS.every((key) => frame[key] === this.goal[key])
    }

    /* ───────────────────────── helpers ───────────────────────── */

    private measure(surface: ArticleSurface, card: HTMLElement) {
        const el = surface.surface
        const saved = { t: el.style.transform, c: el.style.clipPath }
        el.style.transform = ''
        el.style.clipPath = ''
        const box = el.getBoundingClientRect()
        el.style.transform = saved.t
        el.style.clipPath = saved.c
        // At the article's top: the scroller is at 0 while it opens.
        const top = box.top + surface.scroller.scrollTop
        this.article = { x: box.left, y: top, w: box.width, h: box.height }
        const view = surface.scroller.getBoundingClientRect()
        this.view = { x: view.left, y: view.top, w: view.width, h: view.height }
        this.fills = box.width >= view.width - 1
        // Narrow layouts hide the card's title: the article's fades in with the chrome.
        const title = card.querySelector('[data-store-title]')
        this.titled = !title || getComputedStyle(title).visibility !== 'hidden'
    }

    /** A grid card's drawn box (pressed, it is scaled about its centre). */
    private cardRect(element: HTMLElement): Rect {
        const box = element.getBoundingClientRect()
        return { x: box.left, y: box.top, w: box.width, h: box.height }
    }

    /** Puts the frame in place, at rest, and some of what fades with it. */
    private put(
        frame: CardFrame,
        fades: { scrim?: number; chrome?: number; fade?: number } = {}
    ) {
        this.goal = mapFrame((key) => frame[key])
        this.drawn.set({ ...this.goal, ...fades })
    }

    /** The article pulled `offset` px down from where it was caught (drawn at once). */
    private pull(offset: number) {
        if (this.surface && this.caught) this.put(this.pulledAt(offset))
    }

    /** The pull's frame at `offset`, with the caught offset fading out over the dismiss distance. */
    private pulledAt(offset: number): CardFrame {
        const pulled = pulledFrame(this.article, this.view, offset, this.fills)
        const delta = this.caught?.delta
        if (!delta) return pulled
        const keep = 1 - Math.min(1, Math.max(0, offset) / STORE.dismiss)
        return mapFrame((key) => pulled[key] + delta[key] * keep)
    }

    /** The frame's velocity for a pull released at `offset` moving `velocity` px/s. */
    private pullVelocity(offset: number, velocity: number): Partial<CardFrame> {
        if (this.reduced || velocity === 0) return {}
        const a = this.pulledAt(offset)
        const b = this.pulledAt(offset + 1)
        return {
            x: (b.x - a.x) * velocity,
            y: (b.y - a.y) * velocity,
            k: (b.k - a.k) * velocity,
            r: (b.r - a.r) * velocity,
        }
    }

    /** A pull that does not dismiss springs back to the open article. */
    private back(velocity: Partial<CardFrame>) {
        const target = articleFrame(this.article, this.fills)
        if (this.reduced) return this.put(target)
        // it leaves from here and now, however long the finger rested here
        this.put(this.pose())
        this.goal = target
        this.drawn.to({ ...target }, { transition: swift(BACK), velocity })
        this.drawn.redraw()
    }
}

const clamp = (v: number) => Math.min(1, Math.max(0, v))
const unit = (v: number) => clamp(v).toFixed(3)

/** What `from` says of the keys of `keys`. */
function pick<T extends object>(from: T, keys: Partial<T>): Partial<T> {
    const out: Partial<T> = {}
    for (const key in keys) out[key] = from[key]
    return out
}

/** A frame built key by key. */
function mapFrame(value: (key: keyof CardFrame) => number): CardFrame {
    const out: Record<string, number> = {}
    for (const key of FRAME_KEYS) out[key] = value(key)
    return out as unknown as CardFrame
}
