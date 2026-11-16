/**
 * The zoomed photo as UIScrollView draws it: a pose `translate(x, y)
 * scale(s)` (origin top left) of the bitmap inside its aspect-fit box, pure
 * numbers and no DOM.
 *
 * - **Pinch.** The content point under the focal at the pinch's start stays
 *   under the focal while the fingers spread and move: `s = s₀ ·
 *   scale / startScale`, `t = focal − s · p`. Past `[1, MAX_ZOOM]` the scale
 *   resists (UIScrollView's band, in log space).
 * - **Pan.** One `ScrollModel` per axis drags the translation with the
 *   finger's travel and UIScrollView's rubber band past the bounds; content
 *   smaller than the stage is centred on that axis.
 * - **Release.** Inside `[1, MAX_ZOOM]` the two models carry the momentum
 *   (deceleration, then the bounce from a bound), stepped by the caller's
 *   frame loop. A scale out of range springs back together with the clamped
 *   translation (UIScrollView's zoom bounce), as does any release under
 *   reduced motion, which has no momentum.
 */
import {
    finiteClamp,
    type Point,
    rubberBand,
    ScrollModel,
} from '@freestylejs/ani-gesture'

/** The largest scale at rest: the recorded pinches (`09-51-30`) peak at ×3.15 and ×3.56, inside it. */
export const MAX_ZOOM = 4
/** A double tap's zoom: UIKit's Photos zooms about 2–3× toward the tapped point. */
export const DOUBLE_TAP_SCALE = 2.5
/** The settle spring's perceptual duration (s), with no bounce: the viewer's own 0.42 s zoom. */
export const ZOOM_SETTLE_SECONDS = 0.42

/** UIScrollView's rubber-band coefficient (G-6.4). */
const BAND = 0.55
/** Past a scale limit the band never shows more than ×2. */
const SCALE_BAND = Math.log(2)
/** Scales this close to 1 count as not zoomed. */
const EPSILON = 1e-6

export interface ZoomPose {
    readonly scale: number
    readonly x: number
    readonly y: number
}

export const IDENTITY: ZoomPose = Object.freeze({ scale: 1, x: 0, y: 0 })

/** The stage and the photo's aspect-fit box in it, read once per press (px). */
export interface ZoomGeometry {
    /** The box's offset inside the stage. */
    readonly left: number
    readonly top: number
    /** The box at scale 1. */
    readonly width: number
    readonly height: number
    /** The stage: the viewport the zoomed photo pans in. */
    readonly viewWidth: number
    readonly viewHeight: number
}

/** What a release asks of the caller. */
export type ZoomRelease =
    /** Step the models from a frame loop (`step`) until they rest. */
    | { readonly kind: 'momentum' }
    /** Spring to this pose. */
    | { readonly kind: 'spring'; readonly target: ZoomPose }
    /** Nothing moves. */
    | { readonly kind: 'rest' }

/** The scale shown for a raw pinch scale: resisting past `[1, MAX_ZOOM]`. */
export function bandScale(raw: number): number {
    const r = Math.log(raw)
    const top = Math.log(MAX_ZOOM)
    if (r > top)
        return Math.exp(top + BAND * rubberBand(r - top, SCALE_BAND / BAND))
    if (r < 0) return Math.exp(-BAND * rubberBand(-r, SCALE_BAND / BAND))
    return raw
}

/**
 * The translations allowed on one axis at `scale`: the content's edges stay
 * outside the stage, or it is centred when it is the smaller.
 */
export function panRange(
    scale: number,
    size: number,
    offset: number,
    view: number
): { readonly min: number; readonly max: number } {
    const length = scale * size
    if (length >= view) return { min: view - offset - length, max: -offset }
    const centre = (view - length) / 2 - offset
    return { min: centre, max: centre }
}

/** `pose` scaled to `scale` about `point` (box px): the content under `point` stays under it. */
export function zoomAbout(
    pose: ZoomPose,
    point: Point,
    scale: number
): ZoomPose {
    const k = scale / pose.scale
    return {
        scale,
        x: point.x - k * (point.x - pose.x),
        y: point.y - k * (point.y - pose.y),
    }
}

/** `pose` with its translation clamped to the pan range at its scale. */
export function clampPose(geometry: ZoomGeometry, pose: ZoomPose): ZoomPose {
    const x = panRange(
        pose.scale,
        geometry.width,
        geometry.left,
        geometry.viewWidth
    )
    const y = panRange(
        pose.scale,
        geometry.height,
        geometry.top,
        geometry.viewHeight
    )
    return {
        scale: pose.scale,
        x: finiteClamp(pose.x, x.min, x.max),
        y: finiteClamp(pose.y, y.min, y.max),
    }
}

/** The zoom state of one photo across presses. */
export class PhotoZoom {
    private geometry: ZoomGeometry
    private shown: ZoomPose = IDENTITY
    /** Translation offsets (`−x`, `−y`) as scroll models: drag, momentum and bounce. */
    private readonly axisX = new ScrollModel({ min: 0, max: 0, size: 1 })
    private readonly axisY = new ScrollModel({ min: 0, max: 0, size: 1 })
    /** The pinch: the content point under its focal and the scale it started from. */
    private anchor: {
        readonly x: number
        readonly y: number
        readonly scale: number
    } | null = null
    /** The last focal (box px): a scale out of range settles about it. */
    private focal: Point | null = null

    constructor(geometry: ZoomGeometry) {
        this.geometry = geometry
    }

    get pose(): ZoomPose {
        return this.shown
    }

    get zoomed(): boolean {
        return this.shown.scale > 1 + EPSILON
    }

    /** The geometry of a new press. */
    measure(geometry: ZoomGeometry): void {
        this.geometry = geometry
    }

    /** The pose actually drawn (a finger landed on a settling photo): motion stops there. */
    jump(pose: ZoomPose): void {
        this.axisX.stop()
        this.axisY.stop()
        this.shown = pose
        this.anchor = null
    }

    pinchStart(focal: Point): void {
        const { scale, x, y } = this.shown
        this.anchor = {
            x: (focal.x - x) / scale,
            y: (focal.y - y) / scale,
            scale,
        }
        this.focal = focal
    }

    /** `factor` is the pinch's `scale / startScale`, so its slop never steps the photo. */
    pinchTo(focal: Point, factor: number): void {
        const anchor = this.anchor
        if (!anchor) return
        const scale = bandScale(anchor.scale * factor)
        this.shown = {
            scale,
            x: focal.x - scale * anchor.x,
            y: focal.y - scale * anchor.y,
        }
        this.focal = focal
    }

    /** One finger pans from the pose shown now (also after a pinch). */
    panStart(): void {
        this.anchor = null
        this.load()
    }

    /** The finger's increment (px). */
    panBy(dx: number, dy: number): void {
        this.axisX.drag(-dx, { overscroll: true })
        this.axisY.drag(-dy, { overscroll: true })
        this.shown = {
            scale: this.shown.scale,
            x: -this.axisX.offset,
            y: -this.axisY.offset,
        }
    }

    /** The lift, with the gesture's velocity (px/s). */
    release(velocity: Point, reduced: boolean): ZoomRelease {
        this.anchor = null
        const { scale } = this.shown
        if (reduced || scale < 1 - EPSILON || scale > MAX_ZOOM + EPSILON) {
            const target = this.settled()
            return samePose(target, this.shown)
                ? { kind: 'rest' }
                : { kind: 'spring', target }
        }
        this.load()
        this.axisX.release(-velocity.x, 0)
        this.axisY.release(-velocity.y, 0)
        return this.axisX.settled && this.axisY.settled
            ? { kind: 'rest' }
            : { kind: 'momentum' }
    }

    /** Momentum at `ms` after the release; `true` while it still moves. */
    step(ms: number): boolean {
        this.shown = {
            scale: this.shown.scale,
            x: -this.axisX.step(ms),
            y: -this.axisY.step(ms),
        }
        return !(this.axisX.settled && this.axisY.settled)
    }

    /** A finger lands on the momentum: it freezes at the pose last stepped. */
    stop(): void {
        this.axisX.stop()
        this.axisY.stop()
    }

    /** A double tap at `point` (box px): zoomed returns to fit, else zooms toward it. */
    toggle(point: Point): ZoomPose {
        return this.zoomed
            ? IDENTITY
            : clampPose(
                  this.geometry,
                  zoomAbout(this.shown, point, DOUBLE_TAP_SCALE)
              )
    }

    /** `from` scaled by `factor` about the stage's centre, within `[1, MAX_ZOOM]` (the keyboard). */
    zoomBy(from: ZoomPose, factor: number): ZoomPose {
        const g = this.geometry
        const centre = {
            x: g.viewWidth / 2 - g.left,
            y: g.viewHeight / 2 - g.top,
        }
        const scale = finiteClamp(from.scale * factor, 1, MAX_ZOOM)
        return scale === 1
            ? IDENTITY
            : clampPose(g, zoomAbout(from, centre, scale))
    }

    /**
     * The pose at rest nearest the shown one: fit at scale 1 or less (the box
     * is the photo's rest), else the scale in range about the last focal, then
     * the bounds.
     */
    private settled(): ZoomPose {
        const { scale } = this.shown
        if (scale <= 1) return IDENTITY
        const g = this.geometry
        const inRange = Math.min(scale, MAX_ZOOM)
        const about = this.focal ?? { x: g.width / 2, y: g.height / 2 }
        return clampPose(
            g,
            inRange === scale
                ? this.shown
                : zoomAbout(this.shown, about, inRange)
        )
    }

    /**
     * The models take the shown translation with the bounds at the shown
     * scale. A pinch moves the photo freely, so it can end further past a
     * bound than a band of the stage's extent ever shows (a band shows less
     * than its `size`); that drag's band then extends to twice the shown
     * overshoot, so the photo continues from where it is drawn.
     */
    private load(): void {
        const g = this.geometry
        const { scale, x, y } = this.shown
        loadAxis(
            this.axisX,
            -x,
            panRange(scale, g.width, g.left, g.viewWidth),
            g.viewWidth
        )
        loadAxis(
            this.axisY,
            -y,
            panRange(scale, g.height, g.top, g.viewHeight),
            g.viewHeight
        )
    }
}

/** One axis model at `offset` (`−translation`) within `range` (translations). */
function loadAxis(
    axis: ScrollModel,
    offset: number,
    range: { readonly min: number; readonly max: number },
    view: number
): void {
    const min = -range.max
    const max = -range.min
    const over = Math.max(min - offset, offset - max, 0)
    axis.setBounds(min, max, 0, Math.max(1, view, 2 * over))
    axis.set(offset)
}

function samePose(a: ZoomPose, b: ZoomPose): boolean {
    return a.scale === b.scale && a.x === b.x && a.y === b.y
}
