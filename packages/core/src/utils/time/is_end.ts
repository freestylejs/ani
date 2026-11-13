/**
 * Time (in seconds) below which a remaining span is treated as "already ended".
 * Only meant to absorb floating point accumulation error; it must stay far
 * below any real animation duration (sub-millisecond segments are legal).
 */
export const END_TOLERANCE = 1e-9

/**
 * Time (in seconds) by which a sampled time may fall short of a plan instant
 * and still be that instant: the float noise between the sums that produced
 * the sample (a loop's `origin + i * period`, a seek) and the plan's own. It
 * stays below the keyframe compiler's left-limit offset (`END_TOLERANCE / 2`),
 * so a left limit sampled just before an instant never counts as at it.
 */
export const INSTANT_TOLERANCE = END_TOLERANCE / 4

export function isEndOfAnimation(
    currentT: number,
    duration: number,
    tolerance: number = END_TOLERANCE
): boolean {
    return Math.abs(currentT - duration) <= tolerance || currentT >= duration
}
