import {
    animatedOwned,
    type Measured,
    measure,
    normalizeUsedRadii,
    readComputedStyle,
    resolveLen,
    viewRect,
} from '../../dom'
import { DEV } from '../../env'
import { snapsReferenceBox } from '../../feature'
import {
    aboutOrigin,
    type Box,
    compose,
    IDENTITY_MAP,
    invert,
    type Map2,
    mapBox,
    ownMap,
    unmapOwn,
    usedOrigin,
} from '../../geometry'
import { ownsRadius } from '../../motion'
import { IDENTITY_MATRIX, IDENTITY_POSE } from '../constants'
import type { ReadCounts } from '../ledger/read_stats'
import type { Authored, Geometry, Participant } from '../model'
import { innerPose, sameMatrix } from '../track_math'

export function resolveGeometry(
    p: Participant,
    rect: Box,
    m: Measured,
    parentFull: Map2,
    parentRest: Map2,
    dpr: number
): { geometry: Geometry; full: Map2 } {
    const { scale, matrix } = m
    const local = mapBox(invert(parentFull), rect)
    let unsupported = m.unsupported
    const kx = scale[0] * matrix.a
    const ky = scale[1] * matrix.d
    if (!(kx > 0) || !(ky > 0))
        unsupported ??= DEV ? 'a zero or negative scale' : 'unsupported'
    const sx = kx > 0 ? kx : 1
    const sy = ky > 0 ? ky : 1
    const w = local.w / sx
    const h = local.h / sy
    const [originX, originY] = usedOrigin(m.origin, m.originPct, w, h, dpr)
    const tx = resolveLen(m.translate[0], w) + scale[0] * matrix.e
    const ty = resolveLen(m.translate[1], h) + scale[1] * matrix.f
    let css = local
    let full = parentFull
    let inner = IDENTITY_MAP
    let authored: Authored = p.drive?.authored ?? IDENTITY_POSE
    // an element that draws no map of its own keeps its parent's
    if (
        authored !== IDENTITY_POSE ||
        kx !== 1 ||
        ky !== 1 ||
        tx !== 0 ||
        ty !== 0 ||
        !sameMatrix(matrix, IDENTITY_MATRIX)
    ) {
        const own = { kx: sx, ky: sy, tx, ty, ox: originX, oy: originY }
        css = unmapOwn(local, own)
        full = compose(parentFull, ownMap(css, own))
        if (!p.drive)
            authored = {
                tx: resolveLen(m.translate[0], css.w),
                ty: resolveLen(m.translate[1], css.h),
                sx: scale[0],
                sy: scale[1],
            }
        inner = aboutOrigin(
            innerPose(authored, matrix),
            css.x + originX,
            css.y + originY
        )
    }
    const box = mapBox(inner, css)
    return {
        geometry: {
            a: mapBox(parentRest, box),
            box,
            ox: css.x + originX,
            oy: css.y + originY,
            inner,
            rest: compose(parentRest, inner),
            fx: css.w > 0 ? m.origin[0] / css.w : 0.5,
            fy: css.h > 0 ? m.origin[1] / css.h : 0.5,
            authored,
            radius:
                m.radius &&
                normalizeUsedRadii(
                    m.radius.map((len, i) =>
                        resolveLen(len, i % 2 === 0 ? css.w : css.h)
                    ),
                    css.w,
                    css.h
                ),
            radiusSource: m.radius,
            matrix,
            unsupported,
        },
        full,
    }
}

/** The view space a frame was planned in is still the current one. */
export const NO_CAMERA = { x: 0, y: 0 }

/** A participant's computed style and values, read outside a flush (§4.3). */
export function measureNow(
    stats: Pick<ReadCounts, 'styles'>,
    { element, options }: Participant
): { readonly style: CSSStyleDeclaration; readonly measured: Measured } {
    const doc = element.ownerDocument
    const style = readComputedStyle(element)
    stats.styles += 1
    const measured = measure(
        element,
        ownsRadius(options),
        () => animatedOwned(doc),
        snapsReferenceBox(doc),
        style
    )
    return { style, measured }
}

/**
 * A participant's geometry from one take read, through the same
 * `resolveGeometry` a flush uses (§5.10). A rest descendant has no
 * geometry of its own; the hold needs one to draw it at `A + h`. The frame it
 * joins was planned in a view space the camera has moved by `camera` since.
 */
export function measureGeometry(
    stats: Pick<ReadCounts, 'rects' | 'styles'>,
    p: Participant,
    frameMaps?: ReadonlyMap<Participant, Map2>,
    camera: { readonly x: number; readonly y: number } = NO_CAMERA
): Geometry | null {
    if (p.geometry) return p.geometry
    const element = p.element
    const doc = element.ownerDocument
    const parent = p.parent
    let parentFull: Map2 = IDENTITY_MAP
    let parentRest: Map2 = IDENTITY_MAP
    if (parent) {
        const pg = measureGeometry(stats, parent, frameMaps, camera)
        const current = frameMaps?.get(parent)
        if (pg) {
            parentFull = current ?? pg.rest
            parentRest = pg.rest
        }
    }
    const seen = viewRect(element)
    const rect = { ...seen, x: seen.x - camera.x, y: seen.y - camera.y }
    stats.rects += 1
    const { measured } = measureNow(stats, p)
    if (measured.unsupported || !(rect.w > 0) || !(rect.h > 0)) return null
    const dpr = doc.defaultView?.devicePixelRatio ?? 1
    const g = resolveGeometry(
        p,
        rect,
        measured,
        parentFull,
        parentRest,
        dpr
    ).geometry
    p.geometry = g
    return g
}
