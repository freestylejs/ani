/**
 * The App Store card as drawn, and what each part of it shows. Pure.
 *
 * A card opens the way the phone does it: the article is laid out once, at its
 * open width, and a frame grows over it from the card's rectangle to the
 * article's. Nothing inside is stretched: the text keeps its layout and is
 * uncovered as the frame grows, and the photo is re-fitted to the frame's hero
 * box each frame (a uniform scale of a bitmap). While the article is pulled
 * down to dismiss, the whole card scales uniformly.
 */

export interface Rect {
    readonly x: number
    readonly y: number
    readonly w: number
    readonly h: number
}

/**
 * The drawn card: the part of the article `w × h` from (0, `t`) (article px),
 * with corner radius `r` (article px), drawn with that corner at (`x`, `y`)
 * (page px) and scaled by `k` about it.
 */
export interface CardFrame {
    readonly x: number
    readonly y: number
    /** The article's row at the frame's top (non-zero while a scrolled article closes). */
    readonly t: number
    readonly w: number
    readonly h: number
    readonly r: number
    readonly k: number
}

export const STORE = {
    /** The hero photo's height in the article. */
    hero: 420,
    /** The open article's corner radius (0 when it fills the width). */
    radius: 20,
    /** A grid card's corner radius. */
    cardRadius: 20,
    /** A pressed card's scale. */
    press: 0.96,
    /** The pull-down that dismisses (the dismiss detent, px). */
    dismiss: 160,
    /** The scale of a card pulled down by `dismiss`. */
    pulled: 0.84,
} as const

/**
 * The frame of a grid card drawn at `card` (page px), pressed to `scale`
 * about its centre: the rest card's article rows, scaled.
 */
export function cardFrame(card: Rect, scale = 1): CardFrame {
    return {
        x: card.x,
        y: card.y,
        t: 0,
        w: card.w / scale,
        h: card.h / scale,
        r: STORE.cardRadius,
        k: scale,
    }
}

/** The open article at rest. */
export function articleFrame(article: Rect, fills: boolean): CardFrame {
    return {
        x: article.x,
        y: article.y,
        t: 0,
        w: article.w,
        h: article.h,
        r: fills ? 0 : STORE.radius,
        k: 1,
    }
}

/**
 * The article pulled down by `offset` px (the dismiss axis, ≥ 0, possibly
 * past `dismiss` through the axis's band): it scales toward `pulled` about the
 * middle of what shows of it in `view`, and follows the finger by part of the
 * pull, its corners rounding as on the phone.
 */
export function pulledFrame(
    article: Rect,
    view: Rect,
    offset: number,
    fills: boolean
): CardFrame {
    const u = Math.max(0, offset) / STORE.dismiss
    const k =
        1 - (1 - STORE.pulled) * Math.min(1, u) - 0.04 * Math.max(0, u - 1)
    const shown = Math.min(article.h, view.y + view.h - article.y)
    const px = article.x + article.w / 2
    const py = article.y + shown / 2
    return {
        x: px + (article.x - px) * k,
        y: py + (article.y - py) * k + offset * 0.4,
        t: 0,
        w: article.w,
        h: shown,
        r: Math.max(fills ? 0 : STORE.radius, STORE.cardRadius * u * 1.6),
        k,
    }
}

/**
 * The frame as it can be drawn on an article laid out at `article`: a clip
 * cannot reach past the article's own box, so a frame larger than it (a
 * spring's overshoot) is drawn as the article scaled up uniformly by that
 * ratio, the same outline with nothing stretched.
 */
export function drawable(frame: CardFrame, article: Rect): CardFrame {
    const s = Math.max(
        1,
        frame.w / Math.max(1, article.w),
        (frame.t + frame.h) / Math.max(1, article.h)
    )
    if (s === 1) return frame
    return {
        ...frame,
        t: frame.t / s,
        w: frame.w / s,
        h: frame.h / s,
        r: frame.r / s,
        k: frame.k * s,
    }
}

/** The drawn card's outline on the page (for tests and oracles). */
export function drawnRect(frame: CardFrame): Rect {
    return {
        x: frame.x,
        y: frame.y,
        w: frame.w * frame.k,
        h: frame.h * frame.k,
    }
}

/** A photo's pixel size and the point of it that stays in view (fractions). */
export interface Photo {
    readonly width: number
    readonly height: number
    readonly focus: { readonly x: number; readonly y: number }
}

/** `object-fit: cover` with `object-position: focus`: where the photo lies in a `w × h` box. */
export function cover(photo: Photo, w: number, h: number): Rect {
    const s = Math.max(w / photo.width, h / photo.height)
    const pw = photo.width * s
    const ph = photo.height * s
    return {
        x: (w - pw) * photo.focus.x,
        y: (h - ph) * photo.focus.y,
        w: pw,
        h: ph,
    }
}

/**
 * The hero photo is an `object-fit: cover` element the size of the article's
 * hero box (`base`). Re-fitted to the hero box of `frame` (its width, and the
 * article's rows down to the frame's bottom, up to the hero's height; a grid
 * card is all hero), it is that element scaled about its top-left corner and
 * moved: the transform that draws `cover(frame's box)` from `cover(base)`.
 */
export function photoTransform(
    photo: Photo,
    base: { readonly w: number; readonly h: number },
    frame: Pick<CardFrame, 't' | 'w' | 'h'>
): { x: number; y: number; scale: number } {
    const laid = cover(photo, base.w, base.h)
    const drawn = cover(photo, frame.w, Math.min(frame.t + frame.h, base.h))
    const scale = drawn.w / laid.w
    return {
        x: drawn.x - laid.x * scale,
        y: drawn.y - laid.y * scale,
        scale,
    }
}

/**
 * The CSS `clip-path` of `frame` on an article laid out `article.w ×
 * article.h`; null when nothing is cut (the article's own CSS radius rounds
 * it at rest).
 */
export function frameClip(frame: CardFrame, article: Rect): string | null {
    const top = Math.max(0, frame.t)
    const right = Math.max(0, article.w - frame.w)
    const bottom = Math.max(0, article.h - frame.t - frame.h)
    if (top < 0.01 && right < 0.01 && bottom < 0.01) return null
    const f = (v: number) => Number(v.toFixed(2))
    return `inset(${f(top)}px ${f(right)}px ${f(bottom)}px 0 round ${f(Math.max(0, frame.r))}px)`
}

/** The surface's transform for `frame`, against the article's laid-out place. */
export function frameTransform(frame: CardFrame, article: Rect): string {
    const f = (v: number) => v.toFixed(2)
    return `translate3d(${f(frame.x - article.x)}px,${f(frame.y - frame.k * frame.t - article.y)}px,0) scale(${frame.k.toFixed(4)})`
}
