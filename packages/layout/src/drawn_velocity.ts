import type { BoxVelocity } from './solve'

/** A drawn origin point's velocity, view-space px/s. */
export interface OriginVelocity {
    readonly x: number
    readonly y: number
}

/**
 * The velocity of a drawn box's origin point (§4.2 Velocity, §5.10): the
 * position rate plus the size rate scaled by the origin fraction `fx`, `fy`.
 * The one formula by which a drawn box velocity becomes an origin velocity:
 * a take's handle velocity, a caught landing's, a moving ancestor's, and a
 * landing hold's ḣ.
 */
export function originVelocity(
    v: BoxVelocity,
    fx: number,
    fy: number
): OriginVelocity {
    return { x: v.x + fx * v.w, y: v.y + fy * v.h }
}

/**
 * Up to this rate, px/s, a channel is at rest. What is written is rounded, so
 * a node that only holds its place while its parent is drawn resizing is
 * measured with a rate of its own, of a few millionths of a pixel a second.
 */
const STILL_RATE = 1e-3

/**
 * Whether a drawn box stands still. A node that stands still at a flush is at
 * rest (§4.5), also while its track has time left or while only its
 * descendants move: its next track starts from rest.
 */
export function isStill({ x, y, w, h }: BoxVelocity): boolean {
    return (
        Math.abs(x) <= STILL_RATE &&
        Math.abs(y) <= STILL_RATE &&
        Math.abs(w) <= STILL_RATE &&
        Math.abs(h) <= STILL_RATE
    )
}

/** What decides whether a planned node starts with its drawn velocity. */
export interface DrawnMotionState {
    /** The scope realizes on WAAPI, which has no velocity term (§10). */
    readonly waapi: boolean
    /** The node's own track runs. */
    readonly ownTrack: boolean
    /** That track is still inside its delay, drawn at rest at B. */
    readonly delayed: boolean
    /** A live hold covers the node (its own or an ancestor's). */
    readonly underHold: boolean
    /** The node itself is held (its origin is the hold's, not a track's). */
    readonly held: boolean
}

/**
 * Whether a node's drawn velocity is real motion that its next track starts
 * with (§4.2 Velocity, §5.8, §5.10): its own track moves it (past its delay),
 * or it rides a live hold without a hold of its own. A rider is drawn at
 * own(t) + h(t), so its velocity is its residual's plus ḣ even without a track
 * of its own; a handoff from it, or a track it starts once the hold ends,
 * carries that velocity (L3). The WAAPI engine has no velocity term.
 */
export function carriesDrawnVelocity(state: DrawnMotionState): boolean {
    if (state.waapi) return false
    return (
        (state.ownTrack && !state.delayed) || (state.underHold && !state.held)
    )
}
