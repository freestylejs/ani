// Shared by the scale curve (page.ts) and the A/B gate (ab_page.ts): the tile
// grid that fits N visible tiles in a viewport, and the frame recorder that
// `host.ts` installs before either page module loads.

export const VIEWPORT = { width: 2560, height: 1440 } as const

/** Tiles stay between 24 and 40 px (perf W3). */
const MIN_TILE = 24
const MAX_TILE = 40

/** One frame callback the recorder timed. */
export interface RecordedFrame {
    readonly id: number
    readonly ms: number
}

/** Installed by `host.ts`: times every frame callback while `on`. */
export interface FrameRecorder {
    on: boolean
    frames: RecordedFrame[]
    /** Every frame callback since load, recorded or not. */
    calls: number
}

declare global {
    interface Window {
        __frames: FrameRecorder
        /** The unwrapped `requestAnimationFrame`, for a scenario's own driver. */
        __rafRaw: typeof requestAnimationFrame
    }
}

export interface GridShape {
    readonly count: number
    readonly columns: number
    /** Slot pitch, px. */
    readonly pitch: number
    /** Tile edge, px. */
    readonly tile: number
}

/**
 * The densest square grid that holds `count` tiles inside the viewport, with
 * tiles of 24–40 px.
 */
export function gridShape(
    count: number,
    width: number = VIEWPORT.width,
    height: number = VIEWPORT.height
): GridShape {
    let pitch = Math.floor(Math.sqrt((width * height) / count))
    for (; pitch > MIN_TILE; pitch--) {
        const columns = Math.floor(width / pitch)
        if (Math.ceil(count / columns) * pitch <= height) break
    }
    const tile = Math.max(
        MIN_TILE,
        Math.min(MAX_TILE, pitch - Math.max(2, Math.round(pitch * 0.2)))
    )
    return { count, columns: Math.floor(width / pitch), pitch, tile }
}
