export interface PopStyle {
    position: string
    transform: string
    translate: string
    scale: string
    rotate: string
    filter: string
    backdropFilter: string
    perspective: string
    contain: string
    containerType?: string
    contentVisibility?: string
    transformStyle?: string
    offsetPath?: string
    willChange: string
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

export interface PopView {
    scrollX: number
    scrollY: number
}

export interface PopReaders<N> {
    parent(node: N): N | null
    style(node: N): PopStyle
    rect(node: N): PopRect
    scrollLeft(node: N): number
    scrollTop(node: N): number
    view(node: N): PopView | null
    /**
     * Whether this browser takes a size container for one that contains
     * absolute descendants: browsers did, until CSS took it back.
     */
    sizesContain(node: N): boolean
    /** How many px on the page one of `node`'s own is, by CSS `zoom`. */
    zoom(node: N): number
}

const px = (value: string): number => Number.parseFloat(value) || 0

/** A computed value other than its initial one (`''` where not computed). */
const set = (value: string | undefined, initial = 'none'): boolean =>
    value !== undefined && value !== '' && value !== initial

/** Whether `style` makes its element the containing block of absolute descendants. */
function containsAbsolute(style: PopStyle, sizes: () => boolean): boolean {
    return (
        set(style.position, 'static') ||
        set(style.transform) ||
        set(style.translate) ||
        set(style.scale) ||
        set(style.rotate) ||
        set(style.filter) ||
        set(style.backdropFilter) ||
        set(style.perspective) ||
        /layout|paint|strict|content/.test(style.contain) ||
        set(style.contentVisibility, 'visible') ||
        set(style.transformStyle, 'flat') ||
        set(style.offsetPath) ||
        /position|contain|transform|translate|scale|rotate|filter|perspective/.test(
            style.willChange
        ) ||
        (/size/.test(style.containerType ?? '') && sizes())
    )
}

/** The border-box size of a computed style, before transforms (0 where not computed). */
function borderBox(style: PopStyle): {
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
type Affine = readonly [number, number, number, number, number, number]

const IDENTITY: Affine = [1, 0, 0, 1, 0, 0]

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
 * The exiting element's CSS box as `position: absolute` offsets in its
 * containing block (§6, §7.2 popLayout): the nearest ancestor that contains
 * absolute descendants, else the initial containing block. Measured from the
 * rect, so the block's scale is divided out and the element's own transforms
 * (presence's `transform`, layout's pose, authored ones) are taken back out:
 * the lifted element keeps them, and draws exactly where it was.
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
    let block: N | null = null
    let blockStyle: PopStyle | null = null
    for (let node = read.parent(element); node; node = read.parent(node)) {
        const candidate = read.style(node)
        if (containsAbsolute(candidate, () => read.sizesContain(element))) {
            block = node
            blockStyle = candidate
            break
        }
    }
    // the drawn rect in the block's padding-box coordinates
    let left: number
    let top: number
    let sx = 1
    let sy = 1
    /** In a block turned or skewed: the middle of the element in it. */
    let middle: readonly [number, number] | null = null
    if (!block || !blockStyle) {
        const view = read.view(element)
        left = rect.left + (view?.scrollX ?? 0)
        top = rect.top + (view?.scrollY ?? 0)
    } else {
        const outer = read.rect(block)
        // the border-box size before transforms, exact
        const size = borderBox(blockStyle)
        sx = size.width > 0 ? outer.width / size.width : 1
        sy = size.height > 0 ? outer.height / size.height : 1
        left =
            (rect.left - outer.left) / sx -
            px(blockStyle.borderLeftWidth) +
            read.scrollLeft(block)
        top =
            (rect.top - outer.top) / sy -
            px(blockStyle.borderTopWidth) +
            read.scrollTop(block)
        const [a, b, c, d] = ownMap(blockStyle, size.width, size.height)
        const det = a * d - b * c
        if ((b !== 0 || c !== 0) && det !== 0) {
            // the box drawn around it says nothing of its corners: its middle
            // is the middle still
            const across = Math.abs(a) * size.width + Math.abs(c) * size.height
            const down = Math.abs(b) * size.width + Math.abs(d) * size.height
            sx = across > 0 ? outer.width / across : 1
            sy = down > 0 ? outer.height / down : 1
            const x =
                (rect.left - outer.left + (rect.width - outer.width) / 2) / sx
            const y =
                (rect.top - outer.top + (rect.height - outer.height) / 2) / sy
            middle = [
                (d * x - c * y) / det +
                    size.width / 2 -
                    px(blockStyle.borderLeftWidth) +
                    read.scrollLeft(block),
                (a * y - b * x) / det +
                    size.height / 2 -
                    px(blockStyle.borderTopWidth) +
                    read.scrollTop(block),
            ]
        }
    }
    // what is zoomed inside the block counts in px of its own
    const zoom = read.zoom(element) / (block ? read.zoom(block) : 1)
    left /= zoom
    top /= zoom
    const drawnWidth = rect.width / sx / zoom
    const drawnHeight = rect.height / sy / zoom
    const style = read.style(element)
    const own = borderBox(style)
    // the CSS size where computed, else the drawn one through the own scale
    const unscale = ownMap(style, drawnWidth, drawnHeight)
    const width =
        own.width > 0
            ? own.width
            : unscale[1] === 0 && unscale[2] === 0 && unscale[0] !== 0
              ? drawnWidth / Math.abs(unscale[0])
              : drawnWidth
    const height =
        own.height > 0
            ? own.height
            : unscale[1] === 0 && unscale[2] === 0 && unscale[3] !== 0
              ? drawnHeight / Math.abs(unscale[3])
              : drawnHeight
    // the drawn rect is the bounding box of the own map's corners
    const map = ownMap(style, width, height)
    if (middle)
        return {
            left:
                middle[0] / zoom -
                (map[0] * width + map[2] * height) / 2 -
                map[4],
            top:
                middle[1] / zoom -
                (map[1] * width + map[3] * height) / 2 -
                map[5],
            width,
            height,
        }
    let minX = Number.POSITIVE_INFINITY
    let minY = Number.POSITIVE_INFINITY
    for (const [x, y] of [
        [0, 0],
        [width, 0],
        [0, height],
        [width, height],
    ] as const) {
        minX = Math.min(minX, map[0] * x + map[2] * y + map[4])
        minY = Math.min(minY, map[1] * x + map[3] * y + map[5])
    }
    return { left: left - minX, top: top - minY, width, height }
}
