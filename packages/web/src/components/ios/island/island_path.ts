/**
 * SVG outlines of the island: continuous corners and the split's neck.
 *
 * Adapted from islandcn `lib/island/path.ts` (MIT, Copyright (c) 2026 Leo,
 * https://github.com/opencoredev/islandcn): the corner construction and the
 * metaball bridge are theirs; the code here keeps only what this bed draws.
 *
 * A continuous corner is a circular arc of radius r with a cubic on each side
 * that eases the curvature in from the straight edge, so the corner turns into
 * the edge gradually instead of at a tangent point (Apple's shape). `smoothing`
 * (0 to 1) sets how much of the arc the transitions take: each eats 45° ×
 * smoothing of it and reaches (1 + smoothing) × r along its edge. An edge with
 * no room for that (a capsule's short side) takes only the smoothing that fits,
 * so a capsule keeps its height with round ends and soft shoulders.
 */

const fmt = (n: number) => (Math.round(n * 1000) / 1000).toString()

interface EdgeEase {
    /** Distance from the corner, along the edge, where the curve leaves it. */
    readonly p: number
    /** Bézier handle lengths along the edge, from `p` toward the corner. */
    readonly a: number
    readonly b: number
    /** The arc's end on this side: along the edge from the corner, and in from it. */
    readonly along: number
    readonly across: number
}

function edgeEase(r: number, smoothing: number, room: number): EdgeEase {
    const s = Math.max(0, Math.min(smoothing, room / r - 1))
    const angle = (Math.PI / 4) * s
    const p = (1 + s) * r
    const along = r * (1 - Math.sin(angle))
    const across = r * (1 - Math.cos(angle))
    const c = r * Math.tan(angle / 2) * Math.cos(angle)
    const b = Math.max(0, (p - c - along) / 3)
    return { p, a: 2 * b, b, along, across }
}

interface Vec {
    readonly x: number
    readonly y: number
}

/**
 * A rectangle with continuous corners of radius `radius`, clockwise from the
 * top edge. The radius clamps to half the shorter side; each edge's smoothing
 * clamps to the room that edge has. Empty for a zero-area box.
 */
export function continuousRectPath(
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
    smoothing: number
): string {
    const w = Math.max(0, width)
    const h = Math.max(0, height)
    if (w === 0 || h === 0) return ''
    const r = Math.max(0, Math.min(radius, w / 2, h / 2))
    if (r < 1e-3)
        return `M ${fmt(x)} ${fmt(y)} H ${fmt(x + w)} V ${fmt(y + h)} H ${fmt(x)} Z`
    const across = edgeEase(r, smoothing, w / 2)
    const down = edgeEase(r, smoothing, h / 2)
    const pt = (k: Vec, u: Vec, du: number, v: Vec, dv: number) =>
        `${fmt(k.x + u.x * du + v.x * dv)} ${fmt(k.y + u.y * du + v.y * dv)}`
    // `u` points back along the edge the path arrives on, `v` along the edge it leaves on.
    const corner = (k: Vec, u: Vec, v: Vec, inc: EdgeEase, out: EdgeEase) =>
        `L ${pt(k, u, inc.p, v, 0)} ` +
        `C ${pt(k, u, inc.p - inc.a, v, 0)} ${pt(k, u, inc.p - inc.a - inc.b, v, 0)} ${pt(k, u, inc.along, v, inc.across)} ` +
        `A ${fmt(r)} ${fmt(r)} 0 0 1 ${pt(k, v, out.along, u, out.across)} ` +
        `C ${pt(k, v, out.p - out.a - out.b, u, 0)} ${pt(k, v, out.p - out.a, u, 0)} ${pt(k, v, out.p, u, 0)} `
    const right = x + w
    const bottom = y + h
    return (
        `M ${fmt(x + across.p)} ${fmt(y)} ` +
        corner({ x: right, y }, { x: -1, y: 0 }, { x: 0, y: 1 }, across, down) +
        corner(
            { x: right, y: bottom },
            { x: 0, y: -1 },
            { x: -1, y: 0 },
            down,
            across
        ) +
        corner(
            { x, y: bottom },
            { x: 1, y: 0 },
            { x: 0, y: -1 },
            across,
            down
        ) +
        corner({ x, y }, { x: 0, y: 1 }, { x: 1, y: 0 }, down, across) +
        'Z'
    )
}

export interface Circle {
    readonly x: number
    readonly y: number
    readonly r: number
}

export interface BridgeOptions {
    /** Handle length factor of the connecting curves. */
    readonly handleSize: number
    /** 0 to 1: how far round each circle the neck attaches. */
    readonly spread: number
    /** The gap between the circles' edges past which there is no neck. */
    readonly maxGap: number
}

const polar = (c: Vec, angle: number, length: number): Vec => ({
    x: c.x + length * Math.cos(angle),
    y: c.y + length * Math.sin(angle),
})

/**
 * The gooey neck between two circles (a metaball bridge): a closed path that
 * overlaps both. Filled with them, the union reads as one liquid shape. The
 * neck thins to nothing as the gap reaches `maxGap`, so the pinch-off has no
 * pop. Empty when the circles are apart by `maxGap` or more, or nested.
 */
export function bridgePath(
    a: Circle,
    b: Circle,
    options: BridgeOptions
): string {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const d = Math.hypot(dx, dy)
    if (a.r <= 0 || b.r <= 0 || d <= Math.abs(a.r - b.r)) return ''
    const gap = d - a.r - b.r
    if (gap >= options.maxGap) return ''
    const reach = Math.max(0, gap) / options.maxGap
    const v = options.spread * (1 - reach) ** 1.5
    if (v <= 1e-4) return ''
    let u1 = 0
    let u2 = 0
    if (d < a.r + b.r) {
        u1 = Math.acos(
            Math.min(
                1,
                Math.max(-1, (a.r * a.r + d * d - b.r * b.r) / (2 * a.r * d))
            )
        )
        u2 = Math.acos(
            Math.min(
                1,
                Math.max(-1, (b.r * b.r + d * d - a.r * a.r) / (2 * b.r * d))
            )
        )
    }
    const between = Math.atan2(dy, dx)
    const maxSpread = Math.acos(Math.min(1, Math.max(-1, (a.r - b.r) / d)))
    const angle1 = between + u1 + (maxSpread - u1) * v
    const angle2 = between - u1 - (maxSpread - u1) * v
    const angle3 = between + Math.PI - u2 - (Math.PI - u2 - maxSpread) * v
    const angle4 = between - Math.PI + u2 + (Math.PI - u2 - maxSpread) * v
    const p1 = polar(a, angle1, a.r)
    const p2 = polar(a, angle2, a.r)
    const p3 = polar(b, angle3, b.r)
    const p4 = polar(b, angle4, b.r)
    const total = a.r + b.r
    const handle =
        Math.min(
            v * options.handleSize,
            Math.hypot(p1.x - p3.x, p1.y - p3.y) / total
        ) * Math.min(1, (d * 2) / total)
    const h1 = polar(p1, angle1 - Math.PI / 2, a.r * handle)
    const h2 = polar(p2, angle2 + Math.PI / 2, a.r * handle)
    const h3 = polar(p3, angle3 + Math.PI / 2, b.r * handle)
    const h4 = polar(p4, angle4 - Math.PI / 2, b.r * handle)
    const pt = (p: Vec) => `${fmt(p.x)} ${fmt(p.y)}`
    return `M ${pt(p1)} C ${pt(h1)} ${pt(h3)} ${pt(p3)} L ${pt(p4)} C ${pt(h4)} ${pt(h2)} ${pt(p2)} Z`
}
