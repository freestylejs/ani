export interface PopStyle {
    transform: string
    translate: string
    scale: string
    rotate: string
    width: string
    height: string
    boxSizing: string
    paddingLeft: string
    paddingRight: string
    paddingTop: string
    paddingBottom: string
    borderLeftWidth: string
    borderRightWidth: string
    borderTopWidth: string
    borderBottomWidth: string
    transformOrigin: string
}

export interface PopRect {
    left: number
    top: number
    width: number
    height: number
}

export interface PopReaders<N> {
    style(node: N): PopStyle
    rect(node: N): PopRect
    /**
     * Where a `position: absolute` box in `node`'s place is drawn: from its
     * `left` and `top`, in the px they are set in, to where rects are.
     */
    frame(node: N): Affine
}

const px = (value: string): number => Number.parseFloat(value) || 0

/** A computed value other than `none` (`''` where not computed). */
const set = (value: string | undefined): boolean =>
    value !== undefined && value !== '' && value !== 'none'

/** The border-box size of a computed style, before transforms (0 where not computed). */
export function borderBox(style: PopStyle): {
    width: number
    height: number
} {
    let width = px(style.width)
    let height = px(style.height)
    if (style.boxSizing !== 'border-box') {
        width +=
            px(style.paddingLeft) +
            px(style.paddingRight) +
            px(style.borderLeftWidth) +
            px(style.borderRightWidth)
        height +=
            px(style.paddingTop) +
            px(style.paddingBottom) +
            px(style.borderTopWidth) +
            px(style.borderBottomWidth)
    }
    return { width, height }
}

/** A 2D affine map `[a, b, c, d, e, f]`: `x′ = a·x + c·y + e`, `y′ = b·x + d·y + f`. */
export type Affine = readonly [number, number, number, number, number, number]

export const IDENTITY: Affine = [1, 0, 0, 1, 0, 0]

function compose(m: Affine, n: Affine): Affine {
    return [
        m[0] * n[0] + m[2] * n[1],
        m[1] * n[0] + m[3] * n[1],
        m[0] * n[2] + m[2] * n[3],
        m[1] * n[2] + m[3] * n[3],
        m[0] * n[4] + m[2] * n[5] + m[4],
        m[1] * n[4] + m[3] * n[5] + m[5],
    ]
}

const shift = (x: number, y: number): Affine => [1, 0, 0, 1, x, y]

/** A length of a computed `translate` / `transform-origin`; `%` of `size`. */
const length = (value: string | undefined, size: number): number =>
    value?.endsWith('%') ? (px(value) / 100) * size : px(value ?? '0')

const ANGLE: Record<string, number> = {
    deg: Math.PI / 180,
    grad: Math.PI / 200,
    rad: 1,
    turn: 2 * Math.PI,
}

/** A computed `rotate` about the z axis, in radians (0 for a 3D axis). */
function angle(value: string): number {
    const parts = value.trim().split(/\s+/)
    const axis = parts.slice(0, -1)
    if (
        axis.length > 0 &&
        axis.join(' ') !== 'z' &&
        axis.join(' ') !== '0 0 1'
    ) {
        return 0
    }
    const match = /^(-?[\d.e+-]+)([a-z]+)$/.exec(parts[parts.length - 1] ?? '')
    return match ? Number(match[1]) * (ANGLE[match[2]!] ?? 0) : 0
}

/** A computed `transform` (`matrix()`, or the 2D part of `matrix3d()`). */
function matrix(value: string): Affine {
    const match = /^matrix(3d)?\(([^)]*)\)$/.exec(value)
    if (!match) return IDENTITY
    const n = match[2]!.split(',').map(Number)
    const m: Affine = match[1]
        ? [n[0]!, n[1]!, n[4]!, n[5]!, n[12]!, n[13]!]
        : [n[0]!, n[1]!, n[2]!, n[3]!, n[4]!, n[5]!]
    return m.every(Number.isFinite) ? m : IDENTITY
}

/**
 * The element's own transforms as one map of its border box (`width` ×
 * `height`, local coordinates from its top left corner): `translate`,
 * `rotate`, `scale` and `transform` about `transform-origin`, as CSS
 * composes them. Presence's `transform` and layout's pose are among them.
 */
function ownMap(style: PopStyle, width: number, height: number): Affine {
    const origin = (style.transformOrigin || '50% 50%').split(/\s+/)
    const ox = length(origin[0], width)
    const oy = length(origin[1], height)
    let map = shift(ox, oy)
    if (set(style.translate)) {
        const [x, y] = style.translate.split(/\s+/)
        map = compose(map, shift(length(x, width), length(y, height)))
    }
    if (set(style.rotate)) {
        const r = angle(style.rotate)
        map = compose(map, [
            Math.cos(r),
            Math.sin(r),
            -Math.sin(r),
            Math.cos(r),
            0,
            0,
        ])
    }
    if (set(style.scale)) {
        const factor = (value: string) =>
            value.endsWith('%') ? px(value) / 100 : px(value)
        const [x = '1', y = x] = style.scale.split(/\s+/)
        map = compose(map, [factor(x), 0, 0, factor(y), 0, 0])
    }
    if (set(style.transform)) map = compose(map, matrix(style.transform))
    return compose(map, shift(-ox, -oy))
}

/**
 * From where a box at 0, 0 of `frame` starts to the corner of its rect, which
 * is that of the four corners it is drawn with.
 */
export function cornerOf(
    frame: Affine,
    style: PopStyle,
    width: number,
    height: number
): readonly [number, number] {
    const map = compose(frame, ownMap(style, width, height))
    return [
        map[4] + Math.min(0, map[0] * width) + Math.min(0, map[2] * height),
        map[5] + Math.min(0, map[1] * width) + Math.min(0, map[3] * height),
    ]
}

/**
 * The exiting element's CSS box as `position: absolute` offsets in its
 * containing block (§6, §7.2 popLayout), from where it is drawn. Its own
 * transforms (presence's `transform`, layout's pose, authored ones) are taken
 * back out: the lifted element keeps them, and draws exactly where it was.
 */
export function popBox<N>(
    element: N,
    read: PopReaders<N>
): {
    left: number
    top: number
    width: number
    height: number
} {
    const rect = read.rect(element)
    const style = read.style(element)
    // as it is now: one under way may be over once the frame is known
    const own = borderBox(style)
    const frame = read.frame(element)
    const e = frame[4]
    const f = frame[5]
    // nothing of it is drawn (a scale of 0), or nothing is laid out at all
    const flat = frame[0] * frame[3] === frame[1] * frame[2]
    const [a, b, c, d] = flat ? IDENTITY : frame
    const det = a * d - b * c
    const drawnWidth = rect.width / (Math.hypot(a, b) || 1)
    const drawnHeight = rect.height / (Math.hypot(c, d) || 1)
    // the CSS size where computed, else the drawn one through the own scale
    const unscale = ownMap(style, drawnWidth, drawnHeight)
    const straight = unscale[1] === 0 && unscale[2] === 0
    const width =
        own.width > 0
            ? own.width
            : drawnWidth / ((straight && Math.abs(unscale[0])) || 1)
    const height =
        own.height > 0
            ? own.height
            : drawnHeight / ((straight && Math.abs(unscale[3])) || 1)
    const [ox, oy] = cornerOf([a, b, c, d, 0, 0], style, width, height)
    const x = rect.left - e - ox
    const y = rect.top - f - oy
    return {
        left: (d * x - c * y) / det,
        top: (a * y - b * x) / det,
        width,
        height,
    }
}
