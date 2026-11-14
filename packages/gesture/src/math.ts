/**
 * Pure gesture math: no DOM, no clock, no animation engine.
 */

/**
 * `value` clamped to `[min, max]`.
 *
 * @throws RangeError when `value`, `min` or `max` is not finite, or `min > max`:
 * a corrupt range is a caller bug, never silently repaired.
 */
export function finiteClamp(value: number, min: number, max: number): number {
    if (
        !Number.isFinite(value) ||
        !Number.isFinite(min) ||
        !Number.isFinite(max) ||
        min > max
    ) {
        throw new RangeError(
            'Expected a finite value and ordered finite bounds.'
        )
    }
    return Math.max(min, Math.min(max, value))
}

/**
 * Elastic resistance past an edge: `limit * d / (limit + |d|)`.
 *
 * Odd, continuous, strictly increasing and bounded by `limit` (never a linear
 * runaway); half the limit at `d = limit`, with slope 1 at the edge.
 *
 * @param distance how far the finger is past the edge, in px (signed).
 * @param limit the asymptote, in px; positive.
 * @throws RangeError when `distance` is not finite or `limit` is not a positive
 * finite number.
 */
export function rubberBand(distance: number, limit: number): number {
    if (!Number.isFinite(distance) || !Number.isFinite(limit) || limit <= 0) {
        throw new RangeError(
            'Elastic distance must be finite and its limit positive.'
        )
    }
    return (limit * distance) / (limit + Math.abs(distance))
}
