/**
 * Pure gesture math: no DOM, no clock, no animation engine.
 */
import { invalidOptions } from '../errors'

/**
 * `value` clamped to `[min, max]`.
 *
 * @throws RangeError (`ANI_GESTURE_INVALID_OPTIONS`) when `value`, `min` or
 * `max` is not finite, or `min > max`: a corrupt range is a caller bug, never
 * silently repaired.
 */
export function finiteClamp(value: number, min: number, max: number): number {
    if (
        !Number.isFinite(value) ||
        !Number.isFinite(min) ||
        !Number.isFinite(max) ||
        min > max
    ) {
        throw invalidOptions(
            'finiteClamp expects a finite value and ordered finite bounds.'
        )
    }
    return Math.max(min, Math.min(max, value))
}

/**
 * Elastic resistance past an edge: `limit * d / (limit + |d|)` (G-6.4).
 *
 * Odd, continuous, strictly increasing and bounded by `limit`; half the limit
 * at `d = limit`, with slope 1 at the edge. UIScrollView's
 * `(1 − 1/(d·c/D + 1))·D` with `c = 0.55` and dimension `D` equals
 * `c * rubberBand(d, D / c)` (slope `c` at the edge).
 *
 * @throws RangeError (`ANI_GESTURE_INVALID_OPTIONS`) when `distance` is not
 * finite or `limit` is not a positive finite number.
 */
export function rubberBand(distance: number, limit: number): number {
    if (!Number.isFinite(distance) || !Number.isFinite(limit) || limit <= 0) {
        throw invalidOptions(
            'rubberBand expects a finite distance and a positive finite limit.'
        )
    }
    return (limit * distance) / (limit + Math.abs(distance))
}
