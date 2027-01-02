/**
 * The piecewise oracle (design note §4): a segment per participant, re-planned
 * at each op boundary from the painted box and a velocity that is either an
 * input of the contract (a release velocity) or the oracle's own analytic
 * derivative of its previous segment, with the time origin of ARCHITECTURE
 * §4.5. Imports `../oracle.ts` only: never the solver, the motion resolver,
 * the planner or the scope (the import guard in `import_guard.test.ts`).
 */
import type { TimingFunction } from '@freestylejs/ani-core/adapter'
import { expectedBox, type OTrackSpec, settleOracle } from '../oracle'
import type { Box } from './types'

export type MotionSpec =
    | {
          readonly type: 'timing'
          readonly duration: number
          readonly timing: TimingFunction
      }
    | {
          readonly type: 'spring'
          readonly duration: number
          readonly bounce: number
      }

/** One ordinary frame (§4.5 `clock.startDelta`): the cap of a first update from rest. */
export const ORDINARY_MS = 1000 / 60

export interface Segment {
    readonly spec: OTrackSpec
    /** Clock ms at which the segment's local time is 0. */
    t0: number
    /** A start from rest: its first update advances by at most one ordinary frame (§4.5). */
    cap: boolean
    /** A frame has drawn it (its time origin is settled). */
    started: boolean
    /** Local seconds at which it has settled. */
    readonly end: number
}

const ORIGIN = 0.5

export function segment(
    motion: MotionSpec,
    before: Box,
    after: Box,
    velocity: Box | null,
    t0: number,
    cap: boolean
): Segment {
    const spec: OTrackSpec = {
        before,
        after,
        velocity,
        fx: ORIGIN,
        fy: ORIGIN,
        mode: true,
        duration: motion.duration,
        delay: 0,
        timing:
            motion.type === 'timing'
                ? motion.timing
                : (undefined as unknown as TimingFunction),
        spring:
            motion.type === 'spring'
                ? { duration: motion.duration, bounce: motion.bounce, end: 60 }
                : undefined,
    }
    let end = motion.duration
    if (motion.type === 'spring') {
        const dist = Math.max(
            Math.abs(before.x - after.x),
            Math.abs(before.y - after.y),
            Math.abs(before.w - after.w),
            Math.abs(before.h - after.h)
        )
        const speed = velocity
            ? Math.max(
                  Math.abs(velocity.x),
                  Math.abs(velocity.y),
                  Math.abs(velocity.w),
                  Math.abs(velocity.h)
              )
            : 0
        end = settleOracle(motion.duration, motion.bounce, dist, speed)
    }
    return { spec, t0, cap, started: false, end }
}

/** Frame gaps up to this (ms) are ordinary frames (the clock's 20 fps limit). */
export const ORDINARY_LIMIT_MS = 50

/**
 * Settles a segment's time origin at the first frame that draws it. A track
 * from rest advances by the time since its origin, at most one ordinary
 * frame (§4.5): the clock's latest whole frame gap of at most 50 ms, `ordinary`.
 * The first frame after a suspension is worth no more to any track.
 */
export function firstFrame(
    s: Segment,
    now: number,
    ordinary = ORDINARY_MS,
    suspended = false
): void {
    if (s.started) return
    s.started = true
    if (s.cap || suspended)
        s.t0 = now - Math.min(Math.max(0, now - s.t0), ordinary)
}

export function predict(s: Segment, now: number): Box {
    return expectedBox(s.spec, Math.max(0, now - s.t0) / 1000)
}

/** Whether the segment still runs at `now`. */
export function running(s: Segment, now: number): boolean {
    return (now - s.t0) / 1000 < s.end
}

/** The analytic derivative of the drawn box at `now` (px/s per field). */
export function velocityAt(s: Segment, now: number): Box {
    const h = 1e-4
    const t = (now - s.t0) / 1000
    const a = expectedBox(s.spec, Math.max(0, t - h))
    const b = expectedBox(s.spec, Math.max(0, t - h) + 2 * h)
    return {
        x: (b.x - a.x) / (2 * h),
        y: (b.y - a.y) / (2 * h),
        w: (b.w - a.w) / (2 * h),
        h: (b.h - a.h) / (2 * h),
    }
}
