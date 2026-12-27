import type { Clock } from '@freestylejs/ani-core'
import type { Sheet, SheetEntry } from '@freestylejs/ani-core/engine'
import {
    type ChannelMotion,
    channel,
    FrameEngine,
    JUMP,
} from '@freestylejs/ani-core/engine'
import { type SwiftSpring, swiftSpring } from '../motion'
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
 * The App Store Today card, opened, pulled and closed on Ani's clock.
 *
 * One surface moves: the article, laid out once at its open size. A frame of
 * spring channels (its place, the part of the article it shows, its corner and
 * a uniform scale) grows it from the pressed card to the article and back, so
 * the text is never stretched and nothing crossfades: the grid card hides the
 * instant the article covers it exactly and shows again the instant the
 * article lands on it. The scrim lies under the surface. A pull at the top of
 * the article scales the card down (the dismiss axis of the native scroller
 * recipe drives it); released past the dismiss detent it closes with the
 * release velocity, otherwise it springs back. The engine is the only writer
 * of what it moves and writes in the clock's commit phase.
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
const REDUCED = 0.2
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

class Pressable {
    readonly scale = channel(1, UNIT)
    constructor(public element: HTMLElement) {}
    /** The card's declarations: no transform at rest, so it is never a layer for nothing. */
    entry(time: number, hidden: boolean): SheetEntry {
        const s = this.scale.valueAt(time)
        // by what is drawn: a touch press waiting out its delay draws 1
        const rest =
            Math.abs(s - 1) < 1e-4 &&
            Math.abs(this.scale.velocityAt(time)) < 1e-3
        return {
            element: this.element,
            style: {
                transform: rest ? '' : `scale(${s.toFixed(4)})`,
                visibility: hidden ? 'hidden' : '',
            },
        }
    }
}

export class StoreEngine extends FrameEngine {
    private readonly cards = new Map<string, Pressable>()
    private surface: ArticleSurface | null = null
    private id: string | null = null
    private phase: Phase = 'closed'
    private article: Rect = { x: 0, y: 0, w: 0, h: 0 }
    private view: Rect = { x: 0, y: 0, w: 0, h: 0 }
    private photo: Photo = { width: 1, height: 1, focus: { x: 0.5, y: 0.5 } }
    private fills = false
    private titled = true
    private caught: Caught | null = null
    private readonly frame = {
        x: channel(0, PX),
        y: channel(0, PX),
        t: channel(0, PX),
        w: channel(0, PX),
        h: channel(0, PX),
        r: channel(STORE.cardRadius, PX),
        k: channel(1, UNIT),
    }
    private readonly scrim = channel(0, UNIT)
    private readonly chrome = channel(0, UNIT)
    /** The surface's own opacity: 1, except for the reduced-motion crossfade. */
    private readonly fade = channel(1, UNIT)

    constructor(private readonly options: StoreEngineOptions) {
        super(options.clock)
    }

    /* ───────────────────────── grid ───────────────────────── */

    /** A grid card's element (null when it unmounts). */
    card(id: string, element: HTMLElement | null) {
        if (!element) {
            this.cards.delete(id)
            return
        }
        const found = this.cards.get(id)
        if (found) found.element = element
        else this.cards.set(id, new Pressable(element))
    }

    /**
     * A press on a card: it sinks a little. A touch sinks it after
     * `TOUCH_PRESS_DELAY`, so a release or a scroll before then leaves it up.
     */
    press(id: string, touch = false) {
        const card = this.cards.get(id)
        if (!card || this.reduced) return
        card.scale.retarget(
            STORE.press,
            this.now,
            swiftSpring(PRESS, touch ? TOUCH_PRESS_DELAY : 0)
        )
        this.play()
    }

    /** The finger lifted or left: the card comes back up. */
    release(id: string) {
        const card = this.cards.get(id)
        if (!card) return
        card.scale.retarget(
            1,
            this.now,
            this.reduced ? JUMP : swiftSpring(RELEASE)
        )
        this.play()
    }

    /* ───────────────────────── open / close ───────────────────────── */

    /** The open article's id, or null. */
    get openId(): string | null {
        return this.phase === 'closed' ? null : this.id
    }

    get state(): Phase {
        return this.phase
    }

    /** The frame drawn at `time` (tests, oracles). */
    pose(time = this.now): CardFrame & { scrim: number; chrome: number } {
        const f = this.frame
        return {
            x: f.x.valueAt(time),
            y: f.y.valueAt(time),
            t: f.t.valueAt(time),
            w: f.w.valueAt(time),
            h: f.h.valueAt(time),
            r: f.r.valueAt(time),
            k: f.k.valueAt(time),
            scrim: this.scrim.valueAt(time),
            chrome: this.chrome.valueAt(time),
        }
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
        // a closing article stops where it is drawn, inline, to be measured
        this.holdNative()
        const time = this.now
        const resume = this.phase === 'closing' && this.id === id
        this.surface = surface
        this.id = id
        this.photo = photo
        this.phase = 'open'
        this.caught = null
        this.measure(surface, card.element)
        // The article and its scrim are hidden until the first open draws them.
        surface.surface.style.visibility = 'visible'
        const target = articleFrame(this.article, this.fills)
        const reduced = this.reduced
        if (!resume) {
            const scale = card.scale.valueAt(time)
            const start = cardFrame(this.cardRect(card.element), scale)
            this.jumpFrame(start)
            this.scrim.jump(0)
            this.chrome.jump(0)
            this.fade.jump(reduced ? 0 : 1)
        }
        card.scale.jump(1)
        if (reduced) {
            this.setFrame(target, time, JUMP)
            this.fade.retarget(1, time, { kind: 'tween', duration: REDUCED })
            this.scrim.retarget(1, time, { kind: 'tween', duration: REDUCED })
            this.chrome.retarget(1, time, { kind: 'tween', duration: REDUCED })
        } else {
            this.setFrame(target, time, swiftSpring(OPEN))
            this.scrim.retarget(1, time, swiftSpring(FADE))
            this.chrome.retarget(1, time, swiftSpring(FADE, 0.12))
        }
        this.draw(time)
        this.play()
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
        const time = this.now
        this.phase = 'closing'
        this.caught = null
        // Only what shows closes. A scrolled article goes back to its top
        // without a jump: the frame starts at the row now at the view's top
        // (or the article's top), drawn where that row is, down to the view's
        // bottom or the article's end, and its top row then runs back to 0.
        // Each channel keeps its velocity: only offscreen rows are re-based.
        const scroller = this.surface.scroller
        const scrolled = scroller.scrollTop
        const f = this.frame
        const k = f.k.valueAt(time)
        const y = f.y.valueAt(time) - scrolled * k
        const row = Math.max(0, (this.view.y - y) / k)
        const top = y + row * k
        const bottom = Math.min(
            this.view.y + this.view.h,
            y + f.h.valueAt(time) * k
        )
        if (scrolled > 0) scroller.scrollTop = 0
        const start: Partial<CardFrame> = {
            y: top,
            t: f.t.valueAt(time) + row,
            h: Math.max(0, (bottom - top) / k),
        }
        const target = cardFrame(this.cardRect(card.element))
        if (this.reduced) {
            this.setFrame(this.pose(time), time, JUMP, {}, start)
            this.fade.retarget(0, time, { kind: 'tween', duration: REDUCED })
            this.scrim.retarget(0, time, { kind: 'tween', duration: REDUCED })
            this.chrome.retarget(0, time, { kind: 'tween', duration: REDUCED })
        } else {
            this.setFrame(target, time, swiftSpring(CLOSE), velocity, start)
            this.scrim.retarget(0, time, swiftSpring(FADE))
            this.chrome.retarget(
                0,
                time,
                swiftSpring({ response: 0.16, dampingFraction: 1 })
            )
        }
        this.draw(time)
        this.play()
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
        // the finger takes the motion off the compositor where it is drawn
        this.holdNative()
        const time = this.now
        const pose = this.pose(time)
        const drawn: CardFrame = {
            x: pose.x,
            y: pose.y,
            t: pose.t,
            w: pose.w,
            h: pose.h,
            r: pose.r,
            k: pose.k,
        }
        this.jumpFrame(drawn)
        const closing = this.phase === 'closing'
        if (closing) {
            // the close stops under the finger, its scrim and chrome with it
            this.scrim.jump(pose.scrim)
            this.chrome.jump(pose.chrome)
            this.fade.jump(this.fade.valueAt(time))
        }
        const rest = pulledFrame(this.article, this.view, 0, this.fills)
        this.caught = {
            delta: mapFrame((key) => drawn[key] - rest[key]),
            closing,
        }
        this.draw(time)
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
        const caught = this.caught
        if (!caught) return 0
        const motion = this.pullVelocity(from, velocity)
        this.caught = null
        if (index === 1) {
            const id = this.id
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
        const time = this.now
        const id = this.id
        this.phase = 'open'
        if (this.reduced) {
            this.scrim.retarget(1, time, { kind: 'tween', duration: REDUCED })
            this.chrome.retarget(1, time, { kind: 'tween', duration: REDUCED })
            this.fade.retarget(1, time, { kind: 'tween', duration: REDUCED })
        } else {
            this.scrim.retarget(1, time, swiftSpring(FADE))
            this.chrome.retarget(1, time, swiftSpring(FADE))
        }
        if (id !== null) this.options.onReopen(id)
    }

    override dispose() {
        super.dispose()
        this.surface = null
        this.cards.clear()
    }

    /* ───────────────────────── frame ───────────────────────── */

    protected step(time: number) {
        if (this.phase !== 'closing' || this.id === null || this.caught) return
        if (!this.frameSettled(time) || !this.fade.settledAt(time)) return
        const id = this.id
        this.phase = 'closed'
        this.id = null
        this.options.onClosed(id)
    }

    protected moving(time: number): boolean {
        for (const card of this.cards.values())
            if (!card.scale.settledAt(time)) return true
        if (this.phase === 'closed') return false
        return (
            !this.frameSettled(time) ||
            !this.scrim.settledAt(time) ||
            !this.chrome.settledAt(time) ||
            !this.fade.settledAt(time)
        )
    }

    protected draw(time: number) {
        this.drawSheet(time)
    }

    protected override sheet(time: number): Sheet {
        const shown = this.phase === 'closed' ? null : this.id
        const reduced = this.phase === 'closing' && this.reduced
        const sheet: SheetEntry[] = []
        for (const [id, card] of this.cards)
            sheet.push(card.entry(time, id === shown && !reduced))
        const surface = this.surface
        if (!surface || this.phase === 'closed') return sheet
        const pose = this.pose(time)
        const frame = drawable(pose, this.article)
        const p = photoTransform(
            this.photo,
            { w: this.article.w, h: STORE.hero },
            frame
        )
        const fade = clamp(this.fade.valueAt(time))
        const settled = this.frameSettled(time)
        // the photo at rest in the open article wears no transform
        const photo =
            settled &&
            Math.abs(p.scale - 1) < 1e-4 &&
            Math.abs(p.x) < 0.01 &&
            Math.abs(p.y) < 0.01
                ? ''
                : `translate3d(${p.x.toFixed(2)}px,${p.y.toFixed(2)}px,0) scale(${p.scale.toFixed(4)})`
        sheet.push(
            {
                element: surface.surface,
                style: {
                    transform: frameTransform(frame, this.article),
                    // a moving frame always clips, so a run never passes
                    // through an absent clip; the article at rest wears none
                    clipPath:
                        frameClip(frame, this.article) ??
                        (settled
                            ? ''
                            : `inset(0px 0px 0px 0 round ${Math.max(0, frame.r).toFixed(2)}px)`),
                    // a property its children apply to themselves, so no
                    // material in it (the close button's blur) is under an
                    // opacity ancestor
                    '--ani-store-fade': fade > 0.9995 ? '' : fade.toFixed(3),
                },
            },
            {
                element: surface.photo,
                style: { transform: photo },
            },
            {
                element: surface.scrim,
                style: { opacity: clamp(pose.scrim).toFixed(3) },
            },
            {
                // the close button is a material: it fades itself
                element: surface.chrome,
                style: { opacity: clamp(pose.chrome * fade).toFixed(3) },
            }
        )
        if (surface.title && !this.titled)
            sheet.push({
                element: surface.title,
                style: { opacity: clamp(pose.chrome).toFixed(3) },
            })
        return sheet
    }

    /** Plays every motion to its end, natively where the clock allows (C-5.8). */
    private play() {
        let until = this.now
        for (const card of this.cards.values())
            until = Math.max(until, card.scale.settlesAt)
        if (this.phase !== 'closed') {
            for (const channel of Object.values(this.frame))
                until = Math.max(until, channel.settlesAt)
            until = Math.max(
                until,
                this.scrim.settlesAt,
                this.chrome.settlesAt,
                this.fade.settlesAt
            )
        }
        this.playNative(until)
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

    private frameSettled(time: number): boolean {
        for (const channel of Object.values(this.frame))
            if (!channel.settledAt(time)) return false
        return true
    }

    private jumpFrame(frame: CardFrame) {
        const f = this.frame
        f.x.jump(frame.x)
        f.y.jump(frame.y)
        f.t.jump(frame.t)
        f.w.jump(frame.w)
        f.h.jump(frame.h)
        f.r.jump(frame.r)
        f.k.jump(frame.k)
    }

    /**
     * Retargets every frame channel to `frame`. A channel starts from
     * `start` (a value re-based where nothing shows) or where it is drawn,
     * and with `velocity` (a release) or the velocity it has.
     */
    private setFrame(
        frame: CardFrame,
        time: number,
        motion: ChannelMotion,
        velocity: Partial<CardFrame> = {},
        start: Partial<CardFrame> = {}
    ) {
        const f = this.frame
        for (const key of ['x', 'y', 't', 'w', 'h', 'r', 'k'] as const) {
            const channel = f[key]
            const value = start[key]
            const speed = velocity[key]
            if (value === undefined && speed === undefined) {
                channel.retarget(frame[key], time, motion)
                continue
            }
            if (motion.kind === 'jump' && value !== undefined) {
                channel.jump(value)
                continue
            }
            channel.launch(frame[key], time, motion, {
                value: value ?? channel.valueAt(time),
                velocity: speed ?? channel.velocityAt(time),
            })
        }
    }

    /** The article pulled `offset` px down from where it was caught (drawn at once). */
    private pull(offset: number) {
        if (!this.surface || !this.caught) return
        this.jumpFrame(this.pulledAt(offset))
        this.draw(this.now)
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
        const time = this.now
        this.setFrame(
            articleFrame(this.article, this.fills),
            time,
            this.reduced ? JUMP : swiftSpring(BACK),
            velocity
        )
        this.draw(time)
        this.play()
    }
}

const clamp = (v: number) => Math.min(1, Math.max(0, v))

const FRAME_KEYS = ['x', 'y', 't', 'w', 'h', 'r', 'k'] as const
/** A frame built key by key. */
function mapFrame(value: (key: keyof CardFrame) => number): CardFrame {
    const out: Record<string, number> = {}
    for (const key of FRAME_KEYS) out[key] = value(key)
    return out as unknown as CardFrame
}
