import { project, rubberBand } from '@freestylejs/ani-gesture'
import { SWIPE_DECELERATION } from '../notifications/stack_geometry'

/**
 * The geometry and the release policy of a UIKit swipe-actions row
 * (`UIContextualAction` in a table): pure numbers, no DOM.
 *
 * `x` is the content's offset: positive reveals the leading actions (on the
 * left), negative the trailing ones (on the right). Each action is
 * `ACTION_WIDTH` wide when the row rests open; while the content moves, the
 * revealed width is shared evenly among the side's actions (they spread out
 * from under the content). Past `FULL_SWIPE` of the row's width, a side with
 * a full-swipe action arms it: that action covers the whole revealed width,
 * and a release performs it.
 */

/** One action's width (px) when its side rests open. */
export const ACTION_WIDTH = 74
/** Past this share of the row's width, a full-swipe action arms. */
export const FULL_SWIPE = 0.6
/** The full swipe arms at least this share of an action past the open width. */
export const ARM_PAST_OPEN = 0.75
/** The arming disarms only this far (px) back inside the threshold. */
export const FULL_SWIPE_HYSTERESIS = 12
/** A side without a full-swipe action stretches this far (px) past its open width. */
export const OVERDRAG_BAND = 48

export type SwipeSide = 'leading' | 'trailing'

export interface SwipeSideSpec {
    /** Actions from the content outward. */
    readonly count: number
    /** Whether a full swipe on this side performs its outermost action. */
    readonly fullSwipe: boolean
}

export interface SwipeSpec {
    readonly width: number
    readonly leading: SwipeSideSpec
    readonly trailing: SwipeSideSpec
}

export const sideOf = (x: number): SwipeSide | null =>
    x > 0 ? 'leading' : x < 0 ? 'trailing' : null

const signOf = (side: SwipeSide) => (side === 'leading' ? 1 : -1)

/** The offset a side rests open at (px, signed). */
export function openOffset(spec: SwipeSpec, side: SwipeSide): number {
    const count = spec[side].count
    return (
        signOf(side) *
        Math.min(count * ACTION_WIDTH, Math.max(0, spec.width - 44))
    )
}

/**
 * The content's offset for a drag `travel` px from where it was caught at
 * `x0`: 1:1, nothing toward a side with no actions, a band past the open
 * width of a side that cannot be full-swiped, and never past the row.
 */
export function dragOffset(
    spec: SwipeSpec,
    x0: number,
    travel: number
): number {
    const x = x0 + travel
    const side = sideOf(x)
    if (side === null) return 0
    const own = spec[side]
    if (own.count === 0) return 0
    const reach = Math.abs(x)
    if (!own.fullSwipe) {
        const open = Math.abs(openOffset(spec, side))
        if (reach > open)
            return (
                signOf(side) * (open + rubberBand(reach - open, OVERDRAG_BAND))
            )
    }
    return signOf(side) * Math.min(reach, spec.width)
}

/**
 * Where a side's full swipe arms (px from rest): past `FULL_SWIPE` of the
 * width, and always past the open width by `ARM_PAST_OPEN` of an action (a
 * row can rest open without arming), short of the row's edge.
 */
export function armAt(spec: SwipeSpec, side: SwipeSide): number {
    const open = Math.abs(openOffset(spec, side))
    return Math.min(
        spec.width - 20,
        Math.max(spec.width * FULL_SWIPE, open + ARM_PAST_OPEN * ACTION_WIDTH)
    )
}

/** Whether a drag at `x` arms the full swipe, given whether it was armed. */
export function armed(spec: SwipeSpec, x: number, was: boolean): boolean {
    const side = sideOf(x)
    if (side === null || !spec[side].fullSwipe) return false
    const at = armAt(spec, side)
    return Math.abs(x) > (was ? at - FULL_SWIPE_HYSTERESIS : at)
}

export type SwipeRelease =
    | { readonly kind: 'perform'; readonly side: SwipeSide }
    | { readonly kind: 'open'; readonly side: SwipeSide }
    | { readonly kind: 'close' }

/**
 * What a lift decides: an armed full swipe performs; otherwise the projected
 * rest (UIScrollView's `.fast` deceleration, as the notification swipe)
 * opens the side it lands on past half its open width, or closes.
 */
export function releaseOf(
    spec: SwipeSpec,
    x: number,
    velocity: number,
    isArmed: boolean
): SwipeRelease {
    const side = sideOf(x)
    if (isArmed && side !== null) return { kind: 'perform', side }
    const rest = x + project(velocity, SWIPE_DECELERATION)
    const toward = sideOf(rest)
    if (
        toward !== null &&
        spec[toward].count > 0 &&
        Math.abs(rest) > Math.abs(openOffset(spec, toward)) / 2
    )
        return { kind: 'open', side: toward }
    return { kind: 'close' }
}

export interface ActionSlot {
    /** From the side's inner edge (next to the content), px. */
    readonly start: number
    readonly width: number
    /** The label's offset inside its slot, from the inner edge, px. */
    readonly label: number
}

/**
 * Where each action of a side is drawn for a reveal of `reveal` px, from the
 * content outward: an even share each; the outermost one grows over the
 * others by `expansion` (0..1) until it covers the whole reveal, its label
 * moving to the inner edge with it.
 */
export function slotsOf(
    count: number,
    reveal: number,
    expansion: number
): readonly ActionSlot[] {
    const share = count > 0 ? reveal / count : 0
    const label = (width: number) => Math.max(0, (width - ACTION_WIDTH) / 2)
    return Array.from({ length: count }, (_, index) => {
        if (index < count - 1)
            return { start: index * share, width: share, label: label(share) }
        const start = (1 - expansion) * index * share
        const width = reveal - start
        return { start, width, label: (1 - expansion) * label(width) }
    })
}
