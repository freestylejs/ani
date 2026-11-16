/**
 * UIScrollView deceleration, projection and snapping (G-6.2, G-6.3). Pure.
 *
 * Deceleration has a rate `r` per ms (0.998 normal, 0.99 fast). In continuous
 * form, with `t` in ms and `v` in px/s:
 * `v(t) = v₀·r^t` and `x(t) = x₀ + v₀·(r^t − 1)/(1000·ln r)`.
 */
import { invalidOptions } from '../errors'

/** UIScrollView's normal deceleration rate per ms. */
export const DECELERATION_NORMAL = 0.998

function assertRate(rate: number): void {
    if (!Number.isFinite(rate) || rate <= 0 || rate >= 1)
        throw invalidOptions('A deceleration rate must lie in (0, 1).')
}

function assertFiniteArgs(...values: number[]): void {
    for (const value of values)
        if (typeof value !== 'number' || !Number.isFinite(value))
            throw invalidOptions('Kinematic arguments must be finite numbers.')
}

/** The rest offset of a release at `velocity` (px/s): `−v/(1000·ln r)`. */
export function project(velocity: number, rate: number): number {
    assertFiniteArgs(velocity)
    assertRate(rate)
    return -velocity / (1000 * Math.log(rate))
}

/** The position `ms` after a release at `x0` with velocity `v0` (px/s). */
export function decayPosition(
    x0: number,
    v0: number,
    rate: number,
    ms: number
): number {
    assertFiniteArgs(x0, v0, ms)
    assertRate(rate)
    if (ms < 0) throw invalidOptions('Elapsed time must not be negative.')
    return x0 + (v0 * (rate ** ms - 1)) / (1000 * Math.log(rate))
}

/** The velocity (px/s) `ms` after a release at `v0`. */
export function decayVelocity(v0: number, rate: number, ms: number): number {
    assertFiniteArgs(v0, ms)
    assertRate(rate)
    if (ms < 0) throw invalidOptions('Elapsed time must not be negative.')
    return v0 * rate ** ms
}

/**
 * The point of `points` nearest to `position + project(velocity, rate)`. A tie
 * breaks toward the velocity's direction; at zero velocity, toward the lower
 * index.
 */
export function snapTarget(
    position: number,
    velocity: number,
    points: readonly number[],
    rate = DECELERATION_NORMAL
): number {
    assertFiniteArgs(position, velocity)
    // validated before any read: a wrong type is a coded error too (G-6.5)
    if (!Array.isArray(points))
        throw invalidOptions('snapTarget needs an array of points.')
    if (points.length === 0)
        throw invalidOptions('snapTarget needs at least one point.')
    for (const point of points) assertFiniteArgs(point)
    const rest = position + project(velocity, rate)
    let best = points[0]!
    let bestDistance = Math.abs(best - rest)
    for (let i = 1; i < points.length; i++) {
        const point = points[i]!
        const distance = Math.abs(point - rest)
        const closer = distance < bestDistance
        const tieTowardVelocity =
            distance === bestDistance &&
            velocity !== 0 &&
            Math.sign(point - best) === Math.sign(velocity)
        if (closer || tieTowardVelocity) {
            best = point
            bestDistance = distance
        }
    }
    return best
}
