import {
    animatedOwned,
    type Len,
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
import type { ReadCounts } from '../ledger/read_stats'
import type { Authored, Geometry, Participant } from '../model'
import { isIdentityMap } from '../track_math'

export function resolveGeometry(
    p: Participant,
    rect: Box,
    m: Measured,
    parentFull: Map2,
    parentRest: Map2,
    dpr: number
): { geometry: Geometry; full: Map2 } {
    const atTop = isIdentityMap(parentFull) && isIdentityMap(parentRest)
    const translated =
        !atTop &&
        parentFull.x.k === 1 &&
        parentFull.y.k === 1 &&
        parentRest.x.k === 1 &&
        parentRest.y.k === 1
    const local = atTop
        ? rect
        : translated
          ? {
                x: rect.x - parentFull.x.b,
                y: rect.y - parentFull.y.b,
                w: rect.w,
                h: rect.h,
            }
          : mapBox(invert(parentFull), rect)
    let unsupported = m.unsupported
    const kx = m.scale[0] * m.matrix.a
    const ky = m.scale[1] * m.matrix.d
    if (!(kx > 0) || !(ky > 0))
        unsupported ??= DEV ? 'a zero or negative scale' : 'unsupported'
    const sx = kx > 0 ? kx : 1
    const sy = ky > 0 ? ky : 1
    const w = local.w / sx
    const h = local.h / sy
    const [originX, originY] = usedOrigin(m.origin, m.originPct, w, h, dpr)
    const own = {
        kx: sx,
        ky: sy,
        tx: resolveLen(m.translate[0], w) + m.scale[0] * m.matrix.e,
        ty: resolveLen(m.translate[1], h) + m.scale[1] * m.matrix.f,
        ox: originX,
        oy: originY,
    }
    const css = unmapOwn(local, own)
    const ownMapped = ownMap(css, own)
    const full = atTop
        ? ownMapped
        : translated
          ? {
                x: {
                    k: ownMapped.x.k,
                    b: ownMapped.x.b + parentFull.x.b,
                },
                y: {
                    k: ownMapped.y.k,
                    b: ownMapped.y.b + parentFull.y.b,
                },
            }
          : compose(parentFull, ownMapped)
    const authored: Authored = p.drive?.authored ?? {
        tx: resolveLen(m.translate[0], css.w),
        ty: resolveLen(m.translate[1], css.h),
        sx: m.scale[0],
        sy: m.scale[1],
    }
    const ox = css.x + originX
    const oy = css.y + originY
    const inner = aboutOrigin(
        {
            tx: authored.tx + authored.sx * m.matrix.e,
            ty: authored.ty + authored.sy * m.matrix.f,
            sx: authored.sx * m.matrix.a,
            sy: authored.sy * m.matrix.d,
        },
        ox,
        oy
    )
    const box = mapBox(inner, css)
    const rest = atTop
        ? inner
        : translated
          ? {
                x: { k: inner.x.k, b: inner.x.b + parentRest.x.b },
                y: { k: inner.y.k, b: inner.y.b + parentRest.y.b },
            }
          : compose(parentRest, inner)
    let radius: number[] | null = null
    if (m.radius) {
        radius = normalizeUsedRadii(
            m.radius.map((len: Len, i) =>
                resolveLen(len, i % 2 === 0 ? css.w : css.h)
            ),
            css.w,
            css.h
        )
    }
    return {
        geometry: {
            a: atTop
                ? box
                : translated
                  ? {
                        x: box.x + parentRest.x.b,
                        y: box.y + parentRest.y.b,
                        w: box.w,
                        h: box.h,
                    }
                  : mapBox(parentRest, box),
            box,
            ox,
            oy,
            inner,
            rest,
            fx: css.w > 0 ? m.origin[0] / css.w : 0.5,
            fy: css.h > 0 ? m.origin[1] / css.h : 0.5,
            authored,
            radius,
            radiusSource: m.radius,
            matrix: m.matrix,
            unsupported,
        },
        full,
    }
}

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
 * geometry of its own; the hold needs one to draw it at `A + h`.
 */
export function measureGeometry(
    stats: Pick<ReadCounts, 'rects' | 'styles'>,
    p: Participant,
    frameMaps?: ReadonlyMap<Participant, Map2>
): Geometry | null {
    if (p.geometry) return p.geometry
    const element = p.element
    const doc = element.ownerDocument
    const parent = p.parent
    let parentFull: Map2 = IDENTITY_MAP
    let parentRest: Map2 = IDENTITY_MAP
    if (parent) {
        const pg = measureGeometry(stats, parent, frameMaps)
        const current = frameMaps?.get(parent)
        if (pg) {
            parentFull = current ?? pg.rest
            parentRest = pg.rest
        }
    }
    const rect = viewRect(element)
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
