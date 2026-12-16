import { project, rubberBand } from '@freestylejs/ani-gesture'

/**
 * Where each notification rests, and what a swipe decides. Pure.
 *
 * y is measured from the top of the stack's content box, x from the card's
 * resting place; a card scales about its top centre.
 */

export const STACK = {
    /** Gap between cards in the expanded list. */
    gap: 8,
    /** How far each rear card shows below the one in front of it. */
    peek: 10,
    /** Scale of the front card and the two rear cards of a collapsed stack. */
    scale: [1, 0.94, 0.88],
    /** The dark tint over the rear cards' material (0 = none). */
    dim: [0, 0.18, 0.34],
    /** Rear cards shown behind the front one. */
    rear: 2,
    /** The expanded list's header row (title, Show less, clear) and the gap under it. */
    header: 44,
    /** The swipe-left actions behind a card: their width when fully revealed. */
    actions: 156,
    /** Resistance of a card pulled right, past its resting place (UIScrollView's band, in px). */
    band: 56,
    /** A card's corner radius (CSS `border-radius`, before its scale). */
    radius: 24,
} as const

/** A card as drawn: its translation, scale (about its top centre) and unscaled size. */
export interface CardBox {
    readonly x: number
    readonly y: number
    readonly scale: number
    readonly width: number
    readonly height: number
}

const f = (v: number) => Number(v.toFixed(2))

/**
 * The part of `rear` that the card in front of it leaves uncovered, as a
 * clip path in `rear`'s own (unscaled) coordinates: everything below the front
 * card's rounded bottom edge.
 *
 * A rear card's material is clipped by it so that it never shows through the
 * front card's translucent material: WebKit's backdrop does not take in the
 * sibling cards behind, so without the clip their edges show sharp.
 *
 * Every answer has one shape, `M0 a A r r 0 0 0 b c H d A r r 0 0 0 e f V h
 * H0 Z` (an arc of radius 0 or of zero length where a side has none), so the
 * browser interpolates it between two frames of a native run (C-5.8). Where
 * nothing of `rear` is covered, or the front card does not span it side to
 * side (swiped aside, or still growing in), the path is the whole card and
 * `covered` is false.
 */
export function uncoveredClip(
    rear: CardBox,
    front: CardBox
): { readonly path: string; readonly covered: boolean } {
    const { width: w, height: h, scale: s } = rear
    const whole = {
        path: `M0 0A0 0 0 0 0 0 0H${f(w)}A0 0 0 0 0 ${f(w)} 0V${f(h)}H0Z`,
        covered: false,
    }
    if (w <= 0 || h <= 0 || s <= 0) return whole
    // Screen → rear-local: u = (X − x − w/2)/s + w/2, v = (Y − y)/s.
    const u = (X: number) => (X - rear.x - w / 2) / s + w / 2
    const left = u(front.x + (w - front.width * front.scale) / 2)
    const right = u(front.x + (w + front.width * front.scale) / 2)
    const top = (front.y - rear.y) / s
    const bottom = (front.y + front.height * front.scale - rear.y) / s
    if (bottom <= 0 || top >= h) return whole
    if (left > 0.5 || right < w - 0.5) return whole
    if (bottom >= h) {
        return {
            path: `M0 ${f(h)}A0 0 0 0 0 0 ${f(h)}H${f(w)}A0 0 0 0 0 ${f(w)} ${f(h)}V${f(h)}H0Z`,
            covered: true,
        }
    }
    const r = Math.max(
        0,
        Math.min(
            (STACK.radius * front.scale) / s,
            (right - left) / 2,
            bottom - Math.max(top, 0)
        )
    )
    // The front card's bottom corners are arcs about (cl|cr, bottom − r);
    // where one reaches past the rear card's side, the contour meets that side.
    const cl = left + r
    const cr = right - r
    const meet = (dx: number) =>
        Math.max(0, bottom - r + Math.sqrt(Math.max(0, r * r - dx * dx)))
    const arc = `A${f(r)} ${f(r)} 0 0 0`
    const start =
        cl > 0
            ? `M0 ${f(meet(cl))}${arc} ${f(cl)} ${f(bottom)}`
            : `M0 ${f(bottom)}${arc} 0 ${f(bottom)}`
    const end =
        cr < w
            ? `H${f(cr)}${arc} ${f(w)} ${f(meet(w - cr))}`
            : `H${f(w)}${arc} ${f(w)} ${f(bottom)}`
    return { path: `${start}${end}V${f(h)}H0Z`, covered: true }
}

export interface CardPose {
    readonly y: number
    readonly scale: number
    /** The tint over the material. */
    readonly dim: number
    /** The text and icon. */
    readonly content: number
    /** The material itself. */
    readonly glass: number
}

export interface StackLayout {
    readonly poses: readonly CardPose[]
    /** The content box's height (the scroller's scroll height). */
    readonly height: number
}

/**
 * Collapsed: the front card at the top, the next two behind it, scaled about
 * their top centre and lowered so each shows `peek` px below the one in front;
 * their text hidden and their material tinted. Cards past those sit behind the
 * last rear card with nothing drawn. Expanded: a list under the header row.
 */
export function stackLayout(
    heights: readonly number[],
    expanded: boolean
): StackLayout {
    if (heights.length === 0) return { poses: [], height: 0 }
    if (expanded) {
        let y: number = STACK.header
        const poses = heights.map((h) => {
            const pose = { y, scale: 1, dim: 0, content: 1, glass: 1 }
            y += h + STACK.gap
            return pose
        })
        return { poses, height: y - STACK.gap }
    }
    const front = heights[0]!
    const poses = heights.map((h, i) => {
        const depth = Math.min(i, STACK.rear)
        const scale = STACK.scale[depth]!
        const bottom = front + STACK.peek * depth
        return {
            y: depth === 0 ? 0 : bottom - h * scale,
            scale,
            dim: i > STACK.rear ? 0 : STACK.dim[depth]!,
            content: depth === 0 ? 1 : 0,
            glass: i > STACK.rear ? 0 : 1,
        }
    })
    return {
        poses,
        height: front + STACK.peek * Math.min(heights.length - 1, STACK.rear),
    }
}

/**
 * A card dragged `travel` px from where the drag began (x0): free to the left,
 * resisted past its resting place to the right.
 */
export function dragOffset(x0: number, travel: number): number {
    const x = x0 + travel
    return x > 0 ? rubberBand(x, STACK.band) : x
}

export type SwipeOutcome = 'clear' | 'open' | 'close'

/**
 * The deceleration a release is projected with: UIScrollView's `.fast`
 * (0.99 per ms), a tenth of a second of coasting. The normal rate (0.998)
 * would coast half a second and clear a card on a light flick.
 */
export const SWIPE_DECELERATION = 0.99
/** Past this share of the card's width, the projected rest clears it. */
export const CLEAR_AT = 0.62
/** A flick to the left this fast (px/s) clears a card that has moved `FLICK_TRAVEL` px. */
export const FLICK_SPEED = 1100
export const FLICK_TRAVEL = 24

/**
 * What a release decides, from where the card would coast to (UIScrollView's
 * projection at `SWIPE_DECELERATION`): past `CLEAR_AT` of the width it clears, past half the actions it
 * opens on them, otherwise it closes. A flick to the left clears.
 */
export function swipeOutcome(
    x: number,
    velocity: number,
    width: number
): SwipeOutcome {
    const rest = x + project(velocity, SWIPE_DECELERATION)
    if (
        rest < -width * CLEAR_AT ||
        (x < -FLICK_TRAVEL && velocity < -FLICK_SPEED)
    )
        return 'clear'
    if (rest < -STACK.actions / 2) return 'open'
    return 'close'
}
