import type { Clock } from '@freestylejs/ani-core'
import { ClockDriven } from '../kit/clock_driven'
import {
    type ChannelMotion,
    INSTANT,
    SpringChannel,
    type SpringConfig,
    spring,
} from '../kit/spring_channel'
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
    /** The article: transform, clip and (reduced motion) opacity. */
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
}

const OPEN: SpringConfig = { response: 0.5, dampingFraction: 0.82 }
const CLOSE: SpringConfig = { response: 0.44, dampingFraction: 0.9 }
const BACK: SpringConfig = { response: 0.36, dampingFraction: 0.86 }
const FADE: SpringConfig = { response: 0.3, dampingFraction: 1 }
const PRESS: SpringConfig = { response: 0.22, dampingFraction: 0.8 }
const RELEASE: SpringConfig = { response: 0.32, dampingFraction: 0.62 }
const REDUCED = 0.2

const PX = { position: 0.05, speed: 2 }
const UNIT = { position: 0.0005, speed: 0.005 }

type Phase = 'closed' | 'open' | 'closing'

class Pressable {
    readonly scale = new SpringChannel(1, UNIT)
    private written = ''
    constructor(public element: HTMLElement) {}
    draw(time: number, hidden: boolean) {
        const s = this.scale.valueAt(time)
        const css = Math.abs(s - 1) < 1e-4 ? '' : `scale(${s.toFixed(4)})`
        const key = `${css}|${hidden}`
        if (key === this.written) return
        this.written = key
        this.element.style.transform = css
        this.element.style.visibility = hidden ? 'hidden' : ''
    }
}

export class StoreEngine extends ClockDriven {
    private readonly cards = new Map<string, Pressable>()
    private surface: ArticleSurface | null = null
    private id: string | null = null
    private phase: Phase = 'closed'
    private article: Rect = { x: 0, y: 0, w: 0, h: 0 }
    private view: Rect = { x: 0, y: 0, w: 0, h: 0 }
    private photo: Photo = { width: 1, height: 1, focus: { x: 0.5, y: 0.5 } }
    private fills = false
    private titled = true
    private pulling = false
    private readonly frame = {
        x: new SpringChannel(0, PX),
        y: new SpringChannel(0, PX),
        t: new SpringChannel(0, PX),
        w: new SpringChannel(0, PX),
        h: new SpringChannel(0, PX),
        r: new SpringChannel(STORE.cardRadius, PX),
        k: new SpringChannel(1, UNIT),
    }
    private readonly scrim = new SpringChannel(0, UNIT)
    private readonly chrome = new SpringChannel(0, UNIT)
    /** The surface's own opacity: 1, except for the reduced-motion crossfade. */
    private readonly fade = new SpringChannel(1, UNIT)
    private written = {
        transform: '',
        clip: '',
        photo: '',
        scrim: '',
        chrome: '',
        title: '',
        fade: '',
    }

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

    /** A finger on a card: it sinks a little. */
    press(id: string) {
        const card = this.cards.get(id)
        if (!card || this.reduced) return
        card.scale.set(STORE.press, this.now, spring(PRESS))
        this.wake()
    }

    /** The finger lifted or left: the card comes back up. */
    release(id: string) {
        const card = this.cards.get(id)
        if (!card) return
        card.scale.set(1, this.now, this.reduced ? INSTANT : spring(RELEASE))
        this.wake()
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
        const time = this.now
        const resume = this.phase === 'closing' && this.id === id
        this.surface = surface
        this.id = id
        this.photo = photo
        this.phase = 'open'
        this.pulling = false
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
            this.setFrame(target, time, INSTANT)
            this.fade.set(1, time, { kind: 'tween', duration: REDUCED })
            this.scrim.set(1, time, { kind: 'tween', duration: REDUCED })
            this.chrome.set(1, time, { kind: 'tween', duration: REDUCED })
        } else {
            this.setFrame(target, time, spring(OPEN))
            this.scrim.set(1, time, spring(FADE))
            this.chrome.set(1, time, spring(FADE, 0.12))
        }
        this.draw(time)
        this.wake()
    }

    /** Closes the open article back into its grid card, from where it is drawn. */
    close(velocity: Partial<CardFrame> = {}) {
        if (this.phase !== 'open' || !this.surface || this.id === null) return
        const card = this.cards.get(this.id)
        if (!card) return
        const time = this.now
        this.phase = 'closing'
        this.pulling = false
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
            this.setFrame(this.pose(time), time, INSTANT, {}, start)
            this.fade.set(0, time, { kind: 'tween', duration: REDUCED })
            this.scrim.set(0, time, { kind: 'tween', duration: REDUCED })
            this.chrome.set(0, time, { kind: 'tween', duration: REDUCED })
        } else {
            this.setFrame(target, time, spring(CLOSE), velocity, start)
            this.scrim.set(0, time, spring(FADE))
            this.chrome.set(
                0,
                time,
                spring({ response: 0.16, dampingFraction: 1 })
            )
        }
        this.draw(time)
        this.wake()
    }

    /**
     * The dismiss axis's hold (`DetentSheetAxis`): a pull at the top of the
     * open article. Declined while it is still opening or closing.
     */
    hold(): SheetPress | null {
        if (this.phase !== 'open' || !this.surface) return null
        const time = this.now
        if (!this.frame.w.settledAt(time) || !this.frame.h.settledAt(time))
            return null
        this.pulling = true
        return {
            offset: 0,
            detents: [0, STORE.dismiss],
            hold: {
                move: (offset) => this.pull(offset),
                land: (index, velocity, from) => {
                    this.pulling = false
                    if (index === 1) {
                        const id = this.id
                        this.close(this.pullVelocity(from, velocity))
                        if (id !== null) this.options.onDismiss(id)
                        return STORE.dismiss
                    }
                    this.back(this.pullVelocity(from, velocity))
                    return 0
                },
                cancel: () => {
                    if (!this.pulling) return
                    this.pulling = false
                    this.back({})
                },
            },
        }
    }

    override dispose() {
        super.dispose()
        this.surface = null
        this.cards.clear()
    }

    /* ───────────────────────── frame ───────────────────────── */

    protected step(time: number) {
        if (this.phase !== 'closing' || this.id === null) return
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
        const shown = this.phase === 'closed' ? null : this.id
        const reduced = this.phase === 'closing' && this.reduced
        for (const [id, card] of this.cards)
            card.draw(time, id === shown && !reduced)
        const surface = this.surface
        if (!surface || this.phase === 'closed') return
        const pose = this.pose(time)
        const frame = drawable(pose, this.article)
        const transform = frameTransform(frame, this.article)
        if (transform !== this.written.transform)
            surface.surface.style.transform = this.written.transform = transform
        const clip = frameClip(frame, this.article) ?? ''
        if (clip !== this.written.clip)
            surface.surface.style.clipPath = this.written.clip = clip
        const p = photoTransform(
            this.photo,
            { w: this.article.w, h: STORE.hero },
            frame
        )
        const photo =
            Math.abs(p.scale - 1) < 1e-4 &&
            Math.abs(p.x) < 0.01 &&
            Math.abs(p.y) < 0.01
                ? ''
                : `translate3d(${p.x.toFixed(2)}px,${p.y.toFixed(2)}px,0) scale(${p.scale.toFixed(4)})`
        if (photo !== this.written.photo)
            surface.photo.style.transform = this.written.photo = photo
        this.opacity(surface.scrim, 'scrim', pose.scrim)
        this.opacity(surface.chrome, 'chrome', pose.chrome)
        if (surface.title && !this.titled)
            this.opacity(surface.title, 'title', pose.chrome)
        this.opacity(surface.surface, 'fade', this.fade.valueAt(time), true)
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
        this.written = {
            transform: '',
            clip: '',
            photo: '',
            scrim: '',
            chrome: '',
            title: '',
            fade: '',
        }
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
                channel.set(frame[key], time, motion)
                continue
            }
            if (motion.kind === 'instant' && value !== undefined) {
                channel.jump(value)
                continue
            }
            channel.set(frame[key], time, motion, {
                value: value ?? channel.valueAt(time),
                velocity: speed ?? channel.velocityAt(time),
            })
        }
    }

    /** The article pulled `offset` px down (the dismiss axis's model, drawn at once). */
    private pull(offset: number) {
        if (!this.surface || this.phase !== 'open') return
        this.jumpFrame(pulledFrame(this.article, this.view, offset, this.fills))
        this.draw(this.now)
    }

    /** The frame's velocity for a pull released at `offset` moving `velocity` px/s. */
    private pullVelocity(offset: number, velocity: number): Partial<CardFrame> {
        if (this.reduced || velocity === 0) return {}
        const a = pulledFrame(this.article, this.view, offset, this.fills)
        const b = pulledFrame(this.article, this.view, offset + 1, this.fills)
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
            this.reduced ? INSTANT : spring(BACK),
            velocity
        )
        this.draw(time)
        this.wake()
    }

    private opacity(
        element: HTMLElement,
        key: 'scrim' | 'chrome' | 'title' | 'fade',
        value: number,
        clearAtOne = false
    ) {
        const v = Math.min(1, Math.max(0, value))
        const css = clearAtOne && v > 0.9995 ? '' : v.toFixed(3)
        if (css === this.written[key]) return
        this.written[key] = css
        element.style.opacity = css
    }
}
