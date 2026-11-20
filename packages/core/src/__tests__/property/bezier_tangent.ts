import type { BezierTimingFunction } from '~/timing'

/** Absorbs the higher-order terms of the expansion and the solver's 1e-7 noise. */
const VERTICAL_TANGENT_MARGIN = 1.5

/**
 * How far a bezier's eased value can sit from its end (or start) value one
 * `gap` seconds away from it, when that end has a vertical tangent: `p3.x = 1`
 * at the end, `p2.x = 0` at the start. There the curve is square-root steep, so
 * no chord (and no slope times gap) bounds it.
 *
 * Derivation (end): with u the normalized time left, `1 - x(u) ≈ 3(1 - p2.x)u²`
 * and `1 - y(u) ≈ 3(1 - p3.y)u`, so at `u = sqrt(δ / (3(1 - p2.x)))`, `δ = gap /
 * duration`, the progress is `(1 - p3.y)·sqrt(3δ / (1 - p2.x))` short of 1. The
 * start is the mirror image (`p2 ↔ 1 - p3`): `p2.y·sqrt(3δ / p3.x)`.
 *
 * Returns 0 for a bezier whose tangent at that end is not vertical (the
 * existing slope bound applies). `distance` is the travel of the segment in
 * value units; the leading-order bound is multiplied by `VERTICAL_TANGENT_MARGIN`.
 */
export function verticalTangentDeviation(
    timing: BezierTimingFunction,
    end: 'start' | 'end',
    distance: number,
    duration: number,
    gap: number
): number {
    const { p2, p3 } = timing.opt
    const delta = gap / duration
    const progress =
        end === 'end'
            ? p3.x === 1
                ? (1 - p3.y) * Math.sqrt((3 * delta) / (1 - p2.x))
                : 0
            : p2.x === 0
              ? p2.y * Math.sqrt((3 * delta) / p3.x)
              : 0
    return VERTICAL_TANGENT_MARGIN * Math.abs(distance) * progress
}
