/**
 * The geometry of an iOS Home Screen folder, pure.
 *
 * A folder icon is its open folder seen from far away: the 3 × 3 mini grid of
 * the icon is the open folder's grid, scaled. So the folder opens as one
 * surface zooming from the icon's box to the open box. Nothing is re-laid
 * out, no icon flies on its own, and every frame is one transform of one
 * element. The drawn corner keeps its screen radius, because the CSS radius is
 * divided by the scale. A progress of 0 is the icon on the Home Screen and 1 is
 * the open folder. A spring's overshoot past 1 zooms a little past the open box,
 * as on iOS.
 */

/** One page of a folder: 3 columns × 3 rows. */
export const COLUMNS = 3
export const PAGE = COLUMNS * COLUMNS

export interface Box {
    readonly x: number
    readonly y: number
    readonly size: number
}

export interface Size {
    readonly width: number
    readonly height: number
}

/** The open folder, in the stage's coordinates. */
export interface OpenLayout {
    /** The open surface (square). */
    readonly box: Box
    /** The grid's inset in the surface. */
    readonly padding: number
    /** One cell's side: an icon and its label. */
    readonly pitch: number
    /** An app icon's side in the open folder. */
    readonly icon: number
}

/** The side of the open folder: the stage less a margin, within [MIN, MAX]. */
export const OPEN_MARGIN = 24
export const OPEN_MIN = 264
export const OPEN_MAX = 420
/** An icon's continuous-corner radius as a fraction of its side (iOS ≈ 0.2237). */
export const ICON_RADIUS = 0.2237
/** The open folder's corner as a fraction of its side. */
export const OPEN_RADIUS = 0.12
/** The label under an open icon: line height (px) and gap above it. */
export const LABEL_HEIGHT = 16
export const LABEL_GAP = 6

export function openLayout(stage: Size): OpenLayout {
    const side = Math.max(
        OPEN_MIN,
        Math.min(OPEN_MAX, stage.width - 2 * OPEN_MARGIN)
    )
    const padding = side * 0.075
    const pitch = (side - 2 * padding) / COLUMNS
    const icon = Math.round(pitch * 0.62)
    return {
        box: {
            x: (stage.width - side) / 2,
            // a little above centre, where iOS draws an open folder
            y: Math.max(
                OPEN_MARGIN,
                (stage.height - side) / 2 - stage.height * 0.03
            ),
            size: side,
        },
        padding,
        pitch,
        icon,
    }
}

/**
 * Where an app's icon sits in the open surface (its top-left, in the
 * surface's own px). The cell holds the icon and its label, centred, so the
 * icons are evenly spaced in both directions and the scaled grid is the
 * icon's mini grid.
 */
export function appSlot(index: number, layout: OpenLayout): Box {
    const { padding, pitch, icon } = layout
    const column = index % COLUMNS
    const row = Math.floor(index / COLUMNS)
    return {
        x: padding + column * pitch + (pitch - icon) / 2,
        y:
            padding +
            row * pitch +
            (pitch - icon - LABEL_GAP - LABEL_HEIGHT) / 2,
        size: icon,
    }
}

/** The drawn surface at a progress: its translation, scale and CSS radius. */
export interface FolderPose {
    readonly x: number
    readonly y: number
    readonly scale: number
    /** The CSS border radius (px, in the surface's own coordinates). */
    readonly radius: number
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t

export function poseAt(progress: number, closed: Box, open: Box): FolderPose {
    const x = lerp(closed.x, open.x, progress)
    const y = lerp(closed.y, open.y, progress)
    const side = Math.max(1, lerp(closed.size, open.size, progress))
    const scale = side / open.size
    // the screen radius runs from the icon's to the folder's
    const screen = lerp(
        closed.size * ICON_RADIUS,
        open.size * OPEN_RADIUS,
        Math.min(1, Math.max(0, progress))
    )
    return { x, y, scale, radius: screen / scale }
}

const ramp = (value: number, from: number, to: number) =>
    Math.min(1, Math.max(0, (value - from) / (to - from)))

/** What fades with the zoom: each is a function of the progress only. */
export function fadesAt(progress: number) {
    return {
        /** The app labels inside the folder: they read once it is mostly open. */
        labels: ramp(progress, 0.55, 0.95),
        /** The open folder's title above it. */
        title: ramp(progress, 0.35, 0.85),
        /** The folder's name under its icon on the Home Screen. */
        caption: 1 - ramp(progress, 0, 0.22),
        /** The blur and dim over the Home Screen. */
        dim: ramp(progress, 0, 1),
    }
}
