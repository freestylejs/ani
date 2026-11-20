/**
 * The iPadOS pointer's shapes, pure (`UIPointerInteraction`'s effects).
 *
 * Free, the pointer is a small circle exactly at the cursor. Over a control
 * it takes the control's effect: `highlight` (bar buttons), where the pointer
 * becomes a platter behind the control and both drift a little toward the
 * cursor; `lift` (tiles), where the pointer fades into the control as it
 * rises (scale, shadow) and drifts; or `beam` (text), where the pointer is
 * an I-beam on the line under the cursor. Every function here maps a cursor
 * and a target to the drawn shape; the engine animates between them.
 */

export interface Rect {
    readonly x: number
    readonly y: number
    readonly w: number
    readonly h: number
}

export type PointerEffect = 'highlight' | 'lift' | 'beam'

/** A control the pointer reacts to, measured in the surface's coordinates. */
export interface PointerTarget {
    readonly id: string
    readonly effect: PointerEffect
    readonly box: Rect
    /** The platter's (or the lifted control's) corner radius. */
    readonly radius: number
    /** A text line's height (a beam's length). */
    readonly line: number
    /**
     * Where the control's text lines are: its content box (the box less its
     * padding). A single-line field has one line there, wherever in its
     * padded box the cursor is.
     */
    readonly text: Rect
}

/** The drawn pointer: its centre, size, corner and opacity. */
export interface PointerShape {
    readonly x: number
    readonly y: number
    readonly w: number
    readonly h: number
    readonly r: number
    readonly alpha: number
}

/** The free pointer: a 19 pt circle. */
export const FREE_SIZE = 19
export const FREE_ALPHA = 0.46
/** The highlight platter: the control's box plus this padding. */
export const PLATTER_PAD = { x: 10, y: 6 }
export const PLATTER_ALPHA = 0.13
/** A pressed platter darkens by this much. */
export const PRESSED_ALPHA = 0.08
export const BEAM = { w: 2, alpha: 0.72 }
/** How far content drifts toward the cursor: a fraction of the offset, clamped (px). */
export const DRIFT = {
    highlight: { k: 0.1, max: 4 },
    lift: { k: 0.07, max: 6 },
} as const
/** A lifted control's scale. */
export const LIFT_SCALE = 1.08
/** A press on a control: its scale (bar buttons and tiles alike). */
export const PRESSED_SCALE = 0.95
/** How far outside a control the pointer is still taken by it (px). */
export const REACH = 4

const clamp = (v: number, lo: number, hi: number) =>
    Math.min(hi, Math.max(lo, v))

/** The control under (x, y), the last listed winning, or `null`. */
export function hitTest(
    targets: readonly PointerTarget[],
    x: number,
    y: number
): PointerTarget | null {
    for (let i = targets.length - 1; i >= 0; i--) {
        const { box } = targets[i]!
        if (
            x >= box.x - REACH &&
            x <= box.x + box.w + REACH &&
            y >= box.y - REACH &&
            y <= box.y + box.h + REACH
        )
            return targets[i]!
    }
    return null
}

/** The drift of a control's content toward the cursor (px). */
export function driftOf(
    target: PointerTarget,
    x: number,
    y: number,
    reduced: boolean
): { readonly x: number; readonly y: number } {
    if (reduced || target.effect === 'beam') return { x: 0, y: 0 }
    const { k, max } = DRIFT[target.effect]
    const { box } = target
    return {
        x: clamp((x - (box.x + box.w / 2)) * k, -max, max),
        y: clamp((y - (box.y + box.h / 2)) * k, -max, max),
    }
}

/** The pointer's shape for the cursor at (x, y) over `target`. */
export function shapeOf(
    target: PointerTarget | null,
    x: number,
    y: number,
    reduced: boolean
): PointerShape {
    if (!target)
        return {
            x,
            y,
            w: FREE_SIZE,
            h: FREE_SIZE,
            r: FREE_SIZE / 2,
            alpha: FREE_ALPHA,
        }
    const { box } = target
    if (target.effect === 'beam') {
        const { line, text } = target
        const lines = Math.max(1, Math.round(text.h / line))
        const row = clamp(Math.floor((y - text.y) / line), 0, lines - 1)
        return {
            x,
            y: text.y + (row + 0.5) * line,
            w: BEAM.w,
            h: line,
            r: BEAM.w / 2,
            alpha: BEAM.alpha,
        }
    }
    const drift = driftOf(target, x, y, reduced)
    const cx = box.x + box.w / 2 + drift.x
    const cy = box.y + box.h / 2 + drift.y
    if (target.effect === 'lift')
        // the pointer fades into the control as it rises
        return { x: cx, y: cy, w: box.w, h: box.h, r: target.radius, alpha: 0 }
    return {
        x: cx,
        y: cy,
        w: box.w + 2 * PLATTER_PAD.x,
        h: box.h + 2 * PLATTER_PAD.y,
        r: target.radius,
        alpha: PLATTER_ALPHA,
    }
}
