import { ISLAND_METRICS as M, type ShapeTransition } from './island_tables'

/**
 * Where the island rests, and where its content sits at rest. Pure.
 *
 * x is measured from the screen's centre line (the sensor is always at 0),
 * y from the top of the screen, both in CSS px (the tables' points).
 */

export type Presentation = 'idle' | 'compact' | 'minimal' | 'expanded'

export interface ShapeTarget {
    readonly left: number
    readonly right: number
    readonly top: number
    readonly height: number
    readonly radius: number
    /** The detached capsule (the split). Without one it hides in the pill's trailing end. */
    readonly bubbleLeft: number
    readonly bubbleRight: number
    readonly bubbleHeight: number
}

export interface Size {
    readonly w: number
    readonly h: number
}
export interface Point {
    readonly x: number
    readonly y: number
}
export interface Box {
    readonly left: number
    readonly top: number
    readonly width: number
    readonly height: number
}

export type SlotName = 'leading' | 'trailing' | 'center' | 'bottom'
export type SlotSizes = Partial<Record<SlotName, Size>>

/**
 * What a content layer is laid out for: the compact pill, the split's
 * attached pill or detached capsule, or the expanded island.
 */
export type LayerKind = 'compact' | 'attached' | 'bubble' | 'expanded'

/** The content sizes the resting shape must fit. */
export interface ContentMeasure {
    /** The compact (or attached) slots. */
    readonly main: SlotSizes
    /** The detached capsule's slots, for the split. */
    readonly bubble?: SlotSizes
}

const clamp = (v: number, min: number, max: number) =>
    Math.min(max, Math.max(min, v))
const w = (size: Size | undefined) => size?.w ?? 0
const h = (size: Size | undefined) => size?.h ?? 0

const SENSOR = M.compact.sensorWidth / 2

/** The expanded island's width on a screen this wide. */
export function expandedWidth(screenWidth: number): number {
    return screenWidth - 2 * M.expanded.sideInset
}

/** The room the expanded top row leaves its center region. */
export function expandedCenterWidth(
    screenWidth: number,
    leading: number,
    trailing: number
): number {
    const e = M.expanded
    return Math.max(
        0,
        expandedWidth(screenWidth) -
            e.padding.side -
            e.padding.trailing -
            leading -
            trailing -
            (leading > 0 ? e.regionGap : 0) -
            (trailing > 0 ? e.regionGap : 0)
    )
}

/** The expanded bottom region's width. */
export function expandedBottomWidth(screenWidth: number): number {
    return expandedWidth(screenWidth) - 2 * M.expanded.padding.side
}

function hidden(right: number, height: number) {
    return { bubbleLeft: right - height, bubbleRight: right, bubbleHeight: 0 }
}

/**
 * The compact pill's extents beyond the sensor. Each side fits its content;
 * with content on both, neither is less than `balance` of the other (the
 * short side grows and its content stays at the outer edge).
 */
export function compactSides(main: SlotSizes): {
    leading: number
    trailing: number
} {
    const c = M.compact
    const side = (slot: number, inner: number) =>
        slot > 0 ? inner + Math.min(slot, c.maxSlotWidth) + c.edgePadding : 0
    const leading = side(w(main.leading), c.innerPadding.leading)
    const trailing = side(w(main.trailing), c.innerPadding.trailing)
    if (leading <= 0 || trailing <= 0) return { leading, trailing }
    return {
        leading: Math.max(leading, trailing * c.balance),
        trailing: Math.max(trailing, leading * c.balance),
    }
}

/** The split's two pills: the attached one ends at the sensor, the capsule floats right of it. */
export function splitEdges(measure: ContentMeasure) {
    const sp = M.split
    const pair = (slots: SlotSizes, gap: number) =>
        w(slots.leading) +
        w(slots.trailing) +
        (w(slots.leading) > 0 && w(slots.trailing) > 0 ? gap : 0)
    const attached =
        sp.attached.outerPadding +
        pair(measure.main, sp.attached.gap) +
        sp.attached.innerPadding
    const bubbleLeft = SENSOR + sp.gap
    return {
        left: -(SENSOR + attached),
        right: SENSOR,
        bubbleLeft,
        bubbleRight: bubbleLeft + sp.detached.width,
    }
}

/** The top row's height and the content height of the expanded island. */
function expandedContent(main: SlotSizes) {
    const row = Math.max(h(main.leading), h(main.center), h(main.trailing))
    const bottom = h(main.bottom)
    return { row, height: row + (bottom > 0 ? M.expanded.rowGap + bottom : 0) }
}

export function restShape(
    presentation: Presentation,
    measure: ContentMeasure,
    screenWidth: number
): ShapeTarget {
    const top = M.top
    switch (presentation) {
        case 'idle': {
            const { width, height } = M.idle
            return {
                left: -width / 2,
                right: width / 2,
                top,
                height,
                radius: height / 2,
                ...hidden(width / 2, height),
            }
        }
        case 'compact': {
            const c = M.compact
            const sides = compactSides(measure.main)
            const left = -Math.min(SENSOR + sides.leading, c.maxWidth / 2)
            const right = Math.min(SENSOR + sides.trailing, c.maxWidth / 2)
            return {
                left,
                right,
                top,
                height: c.height,
                radius: c.height / 2,
                ...hidden(right, c.height),
            }
        }
        case 'minimal': {
            const edges = splitEdges(measure)
            return {
                ...edges,
                top,
                height: M.split.height,
                radius: M.split.height / 2,
                bubbleHeight: M.split.height,
            }
        }
        case 'expanded': {
            const e = M.expanded
            const half = expandedWidth(screenWidth) / 2
            const height = clamp(
                expandedContent(measure.main).height +
                    e.padding.top +
                    e.padding.bottom,
                e.minHeight,
                e.maxHeight
            )
            return {
                left: -half,
                right: half,
                top: e.top,
                height,
                radius: e.radius,
                ...hidden(half, M.compact.height),
            }
        }
    }
}

/** The box a layer kind follows: the pill, or the detached capsule. */
export function followBox(kind: LayerKind, shape: ShapeTarget): Box {
    if (kind === 'bubble')
        return {
            left: shape.bubbleLeft,
            top: shape.top,
            width: shape.bubbleRight - shape.bubbleLeft,
            height: shape.bubbleHeight || shape.height,
        }
    return {
        left: shape.left,
        top: shape.top,
        width: shape.right - shape.left,
        height: shape.height,
    }
}

/**
 * Each slot's centre at rest, for a layer laid out on `shape`. Compact slots
 * hold the pill's outer edges; the split's pair sits side by side after the
 * attached pill's padding and the capsule's trailing slot is centred in the
 * room after its leading one; the expanded top row is top-aligned with the
 * bottom region below it.
 */
export function slotCentres(
    kind: LayerKind,
    shape: ShapeTarget,
    sizes: SlotSizes
): Partial<Record<SlotName, Point>> {
    const out: Partial<Record<SlotName, Point>> = {}
    const L = sizes.leading
    const T = sizes.trailing
    switch (kind) {
        case 'compact': {
            const cy = shape.top + shape.height / 2
            const pad = M.compact.edgePadding
            if (L) out.leading = { x: shape.left + pad + L.w / 2, y: cy }
            if (T) out.trailing = { x: shape.right - pad - T.w / 2, y: cy }
            return out
        }
        case 'attached': {
            const a = M.split.attached
            const cy = shape.top + shape.height / 2
            const x0 = shape.left + a.outerPadding
            if (L) out.leading = { x: x0 + L.w / 2, y: cy }
            if (T)
                out.trailing = {
                    x: x0 + w(L) + (L ? a.gap : 0) + T.w / 2,
                    y: cy,
                }
            return out
        }
        case 'bubble': {
            const dd = M.split.detached
            const box = followBox('bubble', shape)
            const cy = box.top + box.height / 2
            if (L)
                out.leading = { x: box.left + dd.outerPadding + L.w / 2, y: cy }
            if (T) {
                const start = dd.outerPadding + w(L) + (L ? dd.slotGap : 0)
                const end = box.width - dd.slotEnd
                out.trailing = { x: box.left + (start + end) / 2, y: cy }
            }
            return out
        }
        case 'expanded': {
            const e = M.expanded
            const y0 = shape.top + e.padding.top
            if (L)
                out.leading = {
                    x: shape.left + e.padding.side + L.w / 2,
                    y: y0 + L.h / 2,
                }
            if (T)
                out.trailing = {
                    x: shape.right - e.padding.trailing - T.w / 2,
                    y: y0 + T.h / 2,
                }
            const C = sizes.center
            if (C)
                out.center = {
                    x:
                        shape.left +
                        e.padding.side +
                        w(L) +
                        (L ? e.regionGap : 0) +
                        C.w / 2,
                    y: y0 + C.h / 2,
                }
            const B = sizes.bottom
            if (B) {
                const row = Math.max(h(L), h(C), h(T))
                out.bottom = {
                    x: (shape.left + shape.right) / 2,
                    y: y0 + row + e.rowGap + B.h / 2,
                }
            }
            return out
        }
    }
}

/**
 * The motion for a change between presentations. `swap` is true when the
 * activity on show changes; `swelling` when a long press's swell is folded
 * into the change; `alert` when the expanded view being left was an alert.
 */
export function shapeTransition(
    from: Presentation,
    to: Presentation,
    options: { swap: boolean; swelling: boolean; alert: boolean }
): ShapeTransition {
    if (from === to)
        return to === 'expanded' && options.swap ? 'swap' : 'resize'
    if (to === 'expanded') {
        if (from === 'idle') return 'appearExpand'
        if (from === 'minimal' || options.swap) return 'swap'
        return options.swelling ? 'pressExpand' : 'expand'
    }
    if (from === 'expanded') {
        if (to === 'minimal') return 'collapseSplit'
        if (to === 'idle') return 'dismiss'
        return options.alert ? 'alertCollapse' : 'collapse'
    }
    if (to === 'idle') return 'dismiss'
    if (from === 'idle') return 'appear'
    if (to === 'minimal') return 'split'
    return 'unsplit'
}
