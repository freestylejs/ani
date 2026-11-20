/**
 * An independent statement of the scroll model's motion, written from
 * ARCHITECTURE.md §6.2, §6.4, §7.1 ("Exact motion", D-G47) and §7.2 alone, with
 * no reference to the implementation. Units: offsets in px, velocities in px/s,
 * times in ms; a rate is per ms and `ω` is per ms.
 */

export const COEFFICIENT = 0.55
export const DEFAULT_RATE = 0.998
export const DEFAULT_BOUNCE_MS = 400

/** `limit · d / (limit + |d|)`, G-6.4, written out (not the package's function). */
export const band = (distance: number, limit: number): number =>
    (limit * distance) / (limit + Math.abs(distance))

/** The offset the finger's unresisted position `raw` shows (D-G47 "Drag"). */
export function offsetOfRaw(
    raw: number,
    min: number,
    max: number,
    size: number
): number {
    const limit = size / COEFFICIENT
    if (raw > max) return max + COEFFICIENT * band(raw - max, limit)
    if (raw < min) return min - COEFFICIENT * band(min - raw, limit)
    return raw
}

/**
 * The raw position that shows `offset`: the rubber band's inverse. For an
 * offset `y` past a bound, `y = 0.55 · L·o/(L + o)` with `L = size / 0.55`, so
 * `o = z·L / (L − z)` with `z = y / 0.55`.
 */
export function rawOfOffset(
    offset: number,
    min: number,
    max: number,
    size: number
): number {
    const limit = size / COEFFICIENT
    const inverse = (past: number) => {
        const z = past / COEFFICIENT
        return (z * limit) / (limit - z)
    }
    if (offset > max) return max + inverse(offset - max)
    if (offset < min) return min - inverse(min - offset)
    return offset
}

/**
 * `drag(d)` on a raw position: without `overscroll`, `raw` moves toward
 * `raw + d` but not past a bound; an offset already past a bound may move back
 * toward it (so the allowed range extends to include the current `raw`).
 */
export function dragRaw(
    raw: number,
    d: number,
    min: number,
    max: number,
    overscroll: boolean
): { raw: number; rest: number } {
    if (overscroll) return { raw: raw + d, rest: 0 }
    const low = Math.min(min, raw)
    const high = Math.max(max, raw)
    const next = Math.min(high, Math.max(low, raw + d))
    return { raw: next, rest: d - (next - raw) }
}

// ---- deceleration (G-6.2) -------------------------------------------------

/** Position and velocity `ms` after a release at `(x0, v0)`. */
export function decel(x0: number, v0: number, ms: number, rate = DEFAULT_RATE) {
    const r = rate ** ms
    return { x: x0 + (v0 * (r - 1)) / (1000 * Math.log(rate)), v: v0 * r }
}

/** The time (ms) at which a deceleration's speed falls to 1 px/s; 0 for a release of at most 1 px/s. */
export function restTime(v0: number, rate = DEFAULT_RATE): number {
    return Math.abs(v0) <= 1 ? 0 : Math.log(Math.abs(v0)) / -Math.log(rate)
}

/** Where it rests (the closed form at `restTime`). */
export function restOffset(
    x0: number,
    v0: number,
    rate = DEFAULT_RATE
): number {
    return decel(x0, v0, restTime(v0, rate), rate).x
}

/**
 * The time (ms after the release) a deceleration reaches `bound`, or `null`
 * when it rests first. `x(t) = bound` gives `r^t = 1 + (bound − x0)·1000·ln r / v0`.
 */
export function crossingTime(
    x0: number,
    v0: number,
    bound: number,
    side: 'max' | 'min',
    rate = DEFAULT_RATE
): number | null {
    // only an outward motion reaches the bound it is leaving through
    if (side === 'max' ? v0 <= 0 : v0 >= 0) return null
    if ((bound - x0) * Math.sign(v0) < 0) return null
    const argument = 1 + ((bound - x0) * 1000 * Math.log(rate)) / v0
    if (!(argument > 0)) return null
    const t = Math.log(argument) / Math.log(rate)
    return t < restTime(v0, rate) ? t : null
}

// ---- bounce (D-G47 "Bounce") ----------------------------------------------

export const omega = (bounceMs: number): number => (2 * Math.PI) / bounceMs

/**
 * `y(t) = (y0 + (v0 + ω y0) t) e^(−ωt)`, with `t` in ms, `ω` per ms and `v0` in
 * px/s (so `v0 / 1000` px/ms). The speed is `|y'|` in px/s.
 */
export function bounce(
    y0: number,
    v0: number,
    ms: number,
    bounceMs = DEFAULT_BOUNCE_MS
) {
    const w = omega(bounceMs)
    const a = v0 / 1000 + w * y0
    const e = Math.exp(-w * ms)
    const y = (y0 + a * ms) * e
    const dy = (a - w * (y0 + a * ms)) * e // px/ms
    return { y, speed: Math.abs(dy) * 1000, v: dy * 1000 }
}

/** The bounce's rest rule: `|y| ≤ 0.5` px and a speed of at most 1 px/s. */
export const bounceRests = (y: number, speed: number): boolean =>
    Math.abs(y) <= 0.5 && speed <= 1

/** Comfortably inside / outside the rest rule, for comparing without caring where it flips. */
export const clearlyActive = (y: number, speed: number): boolean =>
    Math.abs(y) > 0.5 + 1e-3 || speed > 1 + 1e-3
export const clearlyAtRest = (y: number, speed: number): boolean =>
    Math.abs(y) < 0.5 - 1e-3 && speed < 1 - 1e-3

// ---- a whole motion from a release ------------------------------------------

export interface Start {
    readonly x: number
    readonly v: number
    readonly t0: number
}
export interface Bounds {
    readonly min: number
    readonly max: number
}

export interface Reading {
    readonly offset: number
    readonly phase: 'decel' | 'bounce' | 'rest'
    /** Bounce only: the bound, the signed offset past it and the speed (px/s). */
    readonly bound?: number
    readonly y?: number
    readonly speed?: number
}

/**
 * The offset at `now` of a motion started by a release at `start` against
 * `bounds`: deceleration (closed form), continued as a bounce at the exact
 * crossing, or a bounce at once from past a bound; at rest at 1 px/s. For a
 * bounce the reading says whether it is clearly active or clearly at rest; in
 * the band between, the rest check of the model (made at each step) decides.
 */
export function motion(
    start: Start,
    bounds: Bounds,
    now: number,
    options: { rate?: number; bounceMs?: number } = {}
): Reading {
    const rate = options.rate ?? DEFAULT_RATE
    const bounceMs = options.bounceMs ?? DEFAULT_BOUNCE_MS
    const dt = Math.max(0, now - start.t0)
    const bounceFrom = (
        bound: number,
        y0: number,
        v0: number,
        begin: number
    ): Reading => {
        const b = bounce(y0, v0, Math.max(0, now - begin), bounceMs)
        if (bounceRests(b.y, b.speed) && clearlyAtRest(b.y, b.speed))
            return {
                offset: bound,
                phase: 'rest',
                bound,
                y: b.y,
                speed: b.speed,
            }
        return {
            offset: bound + b.y,
            phase: 'bounce',
            bound,
            y: b.y,
            speed: b.speed,
        }
    }
    if (start.x > bounds.max)
        return bounceFrom(bounds.max, start.x - bounds.max, start.v, start.t0)
    if (start.x < bounds.min)
        return bounceFrom(bounds.min, start.x - bounds.min, start.v, start.t0)
    for (const [bound, side] of [
        [bounds.max, 'max'],
        [bounds.min, 'min'],
    ] as const) {
        const crossing = crossingTime(start.x, start.v, bound, side, rate)
        if (crossing !== null && dt >= crossing) {
            const at = decel(start.x, start.v, crossing, rate)
            return bounceFrom(bound, 0, at.v, start.t0 + crossing)
        }
    }
    const rest = restTime(start.v, rate)
    if (dt >= rest)
        return { offset: decel(start.x, start.v, rest, rate).x, phase: 'rest' }
    return { offset: decel(start.x, start.v, dt, rate).x, phase: 'decel' }
}
