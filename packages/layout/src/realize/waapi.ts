/**
 * The WAAPI realizer (§10): one `translate` animation per depth-0
 * `'position'` track, its curve sampled into keyframes, created in the flush
 * and played from the next animation frame at the time since its origin
 * (§4.5), at most one frame, on the same time origin as the RAF engine; the
 * browser, not the main thread, then advances it. The only module that calls
 * `Element.animate`.
 */

import { layoutFault } from '../fault'
import type { Curve } from '../motion'

/**
 * The most a first frame advances (ms): one 60 Hz frame. The animations run
 * on the document timeline, which has no measured ordinary frame (§10).
 */
const FIRST_FRAME_MS = 1000 / 60

/** Target drawn error of the sampled curve, px (not a strict bound). */
const EASING_TOLERANCE = 0.05
const PROBES = 1024
const MAX_STOPS = 1000

export interface WaapiTrack {
    /** Total translate at the start and at the end (the authored translate), px. */
    readonly from: readonly [number, number]
    readonly to: readonly [number, number]
    /** Seconds. */
    readonly duration: number
    readonly delay: number
    readonly curve: Curve
    /**
     * The node is never the scroll anchor (§6, §11.4 S2): every keyframe
     * carries `overflow-anchor: none`, a discrete value held for the whole
     * animation, its delay included (`fill: 'backwards'`).
     */
    readonly noAnchor: boolean
    /**
     * The track's time origin (§4.5): the instant, in the window's
     * `performance.now()` domain, at which its start state was true.
     */
    readonly origin: number
}

function format(n: number): string {
    return Math.abs(n) < 1e-9 ? '0' : String(Number(n.toFixed(6)))
}

/**
 * The curve's progress at evenly spaced stops (both ends included), sampled
 * targeting `EASING_TOLERANCE` for a move of `distance` px (the chord error
 * is `|e″|·h²/8`). Curvature is estimated from PROBES intervals; MAX_STOPS
 * caps the subdivisions, so long travel can exceed the target.
 */
export function progressStops(curve: Curve, distance: number): number[] {
    let bend = 0
    const h = 1 / PROBES
    for (let i = 1; i < PROBES; i++) {
        const second =
            (curve.value((i + 1) * h) -
                2 * curve.value(i * h) +
                curve.value((i - 1) * h)) /
            (h * h)
        bend = Math.max(bend, Math.abs(second))
    }
    const stops = Math.min(
        MAX_STOPS,
        Math.max(
            1,
            Math.ceil(Math.sqrt((bend * distance) / (8 * EASING_TOLERANCE)))
        )
    )
    const values: number[] = []
    for (let i = 0; i <= stops; i++) values.push(curve.value(i / stops))
    return values
}

/** Starts a track; `onEnd` runs once when it finishes (not when cancelled). */
export function play(
    element: HTMLElement,
    track: WaapiTrack,
    onEnd: () => void
): Animation {
    layoutFault('animate')
    const [fx, fy] = track.from
    const [tx, ty] = track.to
    const keyframe = (x: number, y: number, offset: number): Keyframe => {
        const translate = `${format(x)}px ${format(y)}px`
        return track.noAnchor
            ? { offset, translate, overflowAnchor: 'none' }
            : { offset, translate }
    }
    // the curve is baked into evenly spaced keyframes on a linear easing, the
    // same piecewise-linear path a `linear()` easing over these stops draws:
    // in the measured WKWebView (macOS Tauri, tests/native) the path eased by
    // `linear()` presented at about 60 Hz and the same path as keyframes at
    // the display's 120 Hz; which thread renders either is not measured
    const progress = progressStops(
        track.curve,
        Math.max(Math.abs(fx - tx), Math.abs(fy - ty))
    )
    const last = progress.length - 1
    const keyframes = progress.map((p, i) =>
        keyframe(fx + (tx - fx) * p, fy + (ty - fy) * p, i / last)
    )
    const animation = element.animate(keyframes, {
        duration: track.duration * 1000,
        delay: track.delay * 1000,
        easing: 'linear',
        // the delay holds the start; at the end the layout box is A
        fill: 'backwards',
    })
    // held at τ = 0 until the next animation frame, then started there at
    // the time since its origin, at most one frame: a pending play would count
    // a main-thread block after the flush as elapsed time in Gecko and WebKit
    animation.pause()
    requestAnimationFrame((timestamp) => {
        if (animation.playState !== 'paused' || animation.currentTime !== 0)
            return
        const advance = Math.min(
            Math.max(0, timestamp - track.origin),
            FIRST_FRAME_MS
        )
        // play() at or beyond the effect's end auto-rewinds. A short track
        // whose delay and motion already fit in this frame lands instead.
        if (advance >= track.delay * 1000 + track.duration * 1000) {
            animation.finish()
            return
        }
        animation.currentTime = advance
        animation.play()
    })
    animation.finished.then(onEnd, () => undefined)
    return animation
}

/**
 * Seconds since the track started (its delay included); 0 while pending. A
 * running animation is set to the time it has, so that a rect read after this
 * is the box drawn then (§4.1).
 */
export function restyled(animation: Animation): number {
    const time = animation.currentTime
    if (typeof time !== 'number') return 0
    if (animation.playState === 'running') animation.currentTime = time
    return time / 1000
}
