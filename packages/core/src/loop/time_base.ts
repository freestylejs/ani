// Owns clock timing options, frame-time arithmetic, and the captured frame time base.
import { numericError } from '../error/numeric'
import type { ClockTimingOptions } from './types'

declare const __ANI_DEV__: boolean

const DEFAULT_LAG_THRESHOLD = 1 / 2
/**
 * Gaps up to this (seconds) are ordinary frames (>= 20 fps); the latest one
 * is what a suspension advances by.
 */
const ORDINARY_FRAME_LIMIT = 1 / 20
const DEFAULT_FRAME = 1 / 60

function assertPositive(name: string, value: number): number {
    if (!(value > 0)) {
        throw numericError(
            'ANI_INVALID_OPTIONS',
            __ANI_DEV__
                ? `[Clock] ${name} must be a positive number (Infinity allowed), received ${value}.`
                : '',
            value
        )
    }
    return value
}

export class TimeBase {
    readonly #now: () => number
    #scale = 1
    #maxDeltaTime = Infinity
    #lagThreshold = DEFAULT_LAG_THRESHOLD
    // Latest ordinary frame gap: what a suspension advances by.
    #ordinaryFrame = DEFAULT_FRAME
    // The most a start gives away: a frame. The gap from an idle clock's start
    // to its first frame is a part of one, and never makes it less.
    #startLimit = DEFAULT_FRAME
    #lastTimestamp = 0
    // Whether that was a frame, and not an idle clock that started between two.
    #sinceFrame = false
    // The frame being run (valid while `ticking`): its timestamp and its time
    // scale, so `startDelta` measures with the scale `dt` was computed with.
    #frameTimestamp = 0
    #frameScale = 1

    public constructor(now: () => number) {
        this.#now = now
    }

    public get scale(): number {
        return this.#scale
    }

    /** The timestamp of the last frame. */
    public get frame(): number {
        return this.#frameTimestamp
    }

    public get maxDeltaTime(): number {
        return this.#maxDeltaTime
    }

    public set scale(value: number) {
        if (!Number.isFinite(value) || value < 0) {
            throw numericError(
                'ANI_INVALID_OPTIONS',
                __ANI_DEV__
                    ? `[Clock] timeScale must be a finite number >= 0, received ${String(value)}.`
                    : '',
                value
            )
        }
        this.#scale = value
    }

    /**
     * Reconfigure frame timing (`lagThreshold` / `maxDeltaTime`). Atomic:
     * every field is validated first, and an invalid one throws and changes
     * nothing.
     */
    public configure({
        lagThreshold = this.#lagThreshold,
        maxDeltaTime = this.#maxDeltaTime,
    }: ClockTimingOptions): void {
        const lag = assertPositive(
            __ANI_DEV__ ? 'lagThreshold' : '',
            lagThreshold
        )
        this.#maxDeltaTime = assertPositive(
            __ANI_DEV__ ? 'maxDeltaTime' : '',
            maxDeltaTime
        )
        this.#lagThreshold = lag
    }

    public restart(now: number): void {
        // started again at the instant of a frame, the gap to the next is whole
        if (now !== this.#lastTimestamp) this.#sinceFrame = false
        this.#lastTimestamp = now
    }

    public beginFrame(timestamp: number, suspended: boolean): number {
        const elapsed = (timestamp - this.#lastTimestamp) / 1000
        const scale = this.#scale
        const dt = this.#toDelta(elapsed, suspended) * scale
        this.#frameTimestamp = timestamp
        this.#frameScale = scale
        if (!suspended && elapsed > 0 && elapsed <= ORDINARY_FRAME_LIMIT) {
            this.#ordinaryFrame = elapsed
            if (this.#sinceFrame || elapsed > this.#startLimit)
                this.#startLimit = elapsed
        }
        this.#lastTimestamp = timestamp
        this.#sinceFrame = true
        return dt
    }

    public joinDelta(
        timestamp: number,
        joinedAt: number,
        suspended: boolean
    ): number {
        return (
            this.#toDelta((timestamp - joinedAt) / 1000, suspended) *
            this.#frameScale
        )
    }

    public startDelta(origin: number, ticking: boolean): number {
        const seconds =
            ((ticking ? this.#frameTimestamp : this.#now()) - origin) / 1000
        if (!(seconds > 0)) return 0
        const delta = Math.min(seconds, this.#startLimit, this.#maxDeltaTime)
        return delta * (ticking ? this.#frameScale : this.#scale)
    }

    public restoreDefaults(): void {
        this.#scale = 1
        this.#maxDeltaTime = Infinity
        this.#lagThreshold = DEFAULT_LAG_THRESHOLD
        this.#ordinaryFrame = DEFAULT_FRAME
        this.#startLimit = DEFAULT_FRAME
    }

    /**
     * Elapsed seconds -> delta handed to subscribers (lag smoothing):
     * negative / NaN -> 0; up to `lagThreshold` -> real time; a longer gap or
     * a suspended frame -> one ordinary frame, never more than the elapsed
     * time of the subscriber itself. Never above `maxDeltaTime`.
     */
    #toDelta(seconds: number, suspended: boolean): number {
        if (!(seconds > 0)) return 0
        let delta = seconds
        if (suspended) {
            delta = Math.min(this.#ordinaryFrame, seconds)
        } else if (seconds > this.#lagThreshold) {
            delta = this.#ordinaryFrame
        }
        return delta > this.#maxDeltaTime ? this.#maxDeltaTime : delta
    }
}
