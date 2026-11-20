import { type Track, trackSize } from './solve'

/**
 * A track's time origin (§4.5): the instant its start state (B and its
 * velocity) was true. A number is a pending origin in the clock's `now()`
 * domain: the track's first update advances it by `clock.startDelta(origin)`.
 * `null` is a running time: its start state is the last painted frame, so
 * every update, the first included, advances it by the frame's `dt`.
 */
export type TimeOrigin = number | null

/** One hold-specific size tolerance, in view-space px (§5.10). */
export const HOLD_SIZE_TOL = 0.5

/** The state a held size channel starts from. */
export interface HeldSizeInit {
    readonly track: Track | null
    readonly elapsed: number
    readonly origin: TimeOrigin
    readonly w: number
    readonly h: number
    readonly vw: number
    readonly vh: number
    readonly targetW: number
    readonly targetH: number
}

/**
 * A held node's size channel (§5.10), in view space: its own continuation
 * track, or a constant size. The drive owns the origin; the size is real CSS
 * size, never a scale of the drive, so a hold reads it every frame and takes
 * a presented size the layout changed into its state.
 *
 * The one place the hold rules for size live: what "the presented size"
 * means to the hold ({@link adoptPresented}), when a channel is settled at
 * A ({@link settleAt}, {@link snapNear}), and how a continuation runs
 * ({@link continueAlong}, {@link sample}).
 */
export class HeldSize {
    /** The continuation: its own track, or `null` for a constant size. */
    track: Track | null
    /** The continuation's elapsed time and time origin (meaningful with a track). */
    elapsed: number
    origin: TimeOrigin
    /** The current size channels and their velocities. */
    w: number
    h: number
    vw: number
    vh: number
    /** A's size as the last read took it while the node was held. */
    targetW: number
    targetH: number

    constructor(init: HeldSizeInit) {
        this.track = init.track
        this.elapsed = init.elapsed
        this.origin = init.origin
        this.w = init.w
        this.h = init.h
        this.vw = init.vw
        this.vh = init.vh
        this.targetW = init.targetW
        this.targetH = init.targetH
    }

    /** An independent copy (a caught landing hands its size to the new hold). */
    clone(): HeldSize {
        return new HeldSize(this)
    }

    /** The channel is within one hold tolerance of `w × h` on both axes. */
    near(w: number, h: number): boolean {
        return (
            Math.abs(this.w - w) <= HOLD_SIZE_TOL &&
            Math.abs(this.h - h) <= HOLD_SIZE_TOL
        )
    }

    /**
     * The continuation ends at `w × h` within one hold tolerance (§5.10 "size
     * channels keep their track": a track aimed at the hold's size target).
     * A constant size is not a continuation, so it is never aimed.
     */
    aimedAt(w: number, h: number): boolean {
        const track = this.track
        return (
            track !== null &&
            Math.abs(track.a[2] - w) <= HOLD_SIZE_TOL &&
            Math.abs(track.a[3] - h) <= HOLD_SIZE_TOL
        )
    }

    /** A's size changed while the node was held. */
    retarget(w: number, h: number): void {
        this.targetW = w
        this.targetH = h
    }

    /**
     * The presented size `w × h` read while held. Beyond the tolerance it is a
     * re-layout: the continuation ends and the presented size is the state,
     * at rest (or the next write scales it back to the old size). Within it,
     * a constant size takes the presented value; a continuation keeps going.
     */
    adoptPresented(w: number, h: number): void {
        if (!this.near(w, h)) {
            this.#end()
            this.#rest(w, h)
        } else if (!this.track) {
            this.#rest(w, h)
        }
    }

    /** The channel is settled at A's size `w × h`: no continuation, at rest. */
    settleAt(w: number, h: number): void {
        this.#end()
        this.#rest(w, h)
        this.retarget(w, h)
    }

    /**
     * A sub-tolerance difference from A's size `w × h` is normalized so a
     * release can finish and the clock can stop; a continuation is kept.
     */
    snapNear(w: number, h: number): void {
        this.#rest(w, h)
        this.retarget(w, h)
    }

    /** The channel continues along `track` from `origin` toward `w × h`. */
    continueAlong(
        track: Track,
        origin: TimeOrigin,
        w: number,
        h: number
    ): void {
        this.track = track
        this.elapsed = 0
        this.origin = origin
        this.retarget(w, h)
    }

    /** The current size and velocity from the continuation; a constant size is at rest. */
    sample(): void {
        if (!this.track) {
            this.vw = 0
            this.vh = 0
            return
        }
        const size = trackSize(this.track, this.elapsed)
        this.w = size.w
        this.h = size.h
        this.vw = size.vw
        this.vh = size.vh
    }

    #end(): void {
        this.track = null
        this.elapsed = 0
        this.origin = null
    }

    #rest(w: number, h: number): void {
        this.w = w
        this.h = h
        this.vw = 0
        this.vh = 0
    }
}
