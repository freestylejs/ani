import { originVelocity } from '../../../drawn_velocity'
import type { Box } from '../../../geometry'
import { HOLD_SIZE_TOL, type TimeOrigin } from '../../../held_size'
import type { Motion } from '../../../motion'
import type { PlanNode } from '../../../plan'
import {
    type BoxVelocity,
    createTrack,
    trackOrigin,
    ZERO_VELOCITY,
} from '../../../solve'
import type { LayoutRuntime } from '../../../types'
import { HOLD_ORIGIN_TOL } from '../../constants'
import type { DriveHold, Geometry, Participant } from '../../model'
import { isLiveHold, translated } from '../../track_math'
import type { FlushDecision, FlushEntry, FlushReadState } from '../pass'

interface HoldConfig {
    readonly reducedMode: 'jump' | 'clamp' | 'none'
    readonly clock: { now(): number }
    motionOf(p: Participant, reduced: 'jump' | 'clamp' | 'none'): Motion
}

interface HoldDiagnostics {
    diagnose(
        code: 'runtime-disabled' | 'spring-timeout' | 'reduced-no-fit',
        action: 'snap',
        detail: {
            readonly element: HTMLElement
            readonly reason: 'disabled' | 'unsupported' | 'reduced'
            readonly springSettleMs?: number | null
        }
    ): void
}

export interface RefreshHoldsPorts {
    readonly runtime: { readonly mode: LayoutRuntime['mode'] }
    readonly heldReads: {
        readLayoutOffset(element: HTMLElement): [number, number]
    }
    readonly config: HoldConfig
    readonly settling: {
        invalidateHold(p: Participant): void
        settle(p: Participant): void
    }
    readonly stepper: { finishHold(hold: DriveHold, result: 'ended'): void }
    readonly diagnostics: HoldDiagnostics
}

function liveHoldOf(p: Participant): DriveHold | null {
    const h = p.hold
    return isLiveHold(h) ? h : null
}

/**
 * §5.10: a held node and every descendant participant riding its
 * inherited displacement stay outside the normal plan. Their origin
 * channels are the hold's (or its release path); a flush updates A,
 * the size target and the options, never the held point.
 */
export function refreshHolds(
    entry: Pick<FlushEntry, 'fresh'> & {
        readonly topology: Pick<FlushEntry['topology'], 'list' | 'index'>
        readonly scratch: Pick<FlushEntry['scratch'], 'geometry'>
    },
    read: Pick<FlushReadState, 'anyHold' | 'unowned' | 'velocity'> & {
        readonly nodes: readonly (Pick<PlanNode, 'optionsChanged'> | null)[]
    },
    decision: Pick<FlushDecision, 'snapped'>,
    ports: RefreshHoldsPorts
): void {
    const { runtime, heldReads, config, settling, stepper, diagnostics } = ports
    const { list, index } = entry.topology
    const { geometry } = entry.scratch
    if (runtime.mode === 'snap') {
        for (const p of list) {
            if (!liveHoldOf(p)) continue
            diagnostics.diagnose('runtime-disabled', 'snap', {
                element: p.element,
                reason: 'disabled',
            })
            settling.invalidateHold(p)
            if (p.drive) settling.settle(p)
        }
    }
    // a new view space: the held point is screen space again, and a
    // released path is re-expressed by the fresh capture below
    if (read.anyHold)
        for (const p of list) {
            const hold = liveHoldOf(p)
            if (!hold) continue
            hold.shiftX = 0
            hold.shiftY = 0
            // H18-C/F: the flush's A read is the support proof and the
            // current layout offset. The next held read must not treat
            // this already-adopted move as a new layout move (which would
            // re-apply its delta and read an offset pair + style again).
            const [layoutLeft, layoutTop] = heldReads.readLayoutOffset(
                p.element
            )
            hold.layoutLeft = layoutLeft
            hold.layoutTop = layoutTop
            const riders = [...hold.rides]
            hold.rides.clear()
            const g = geometry[index.get(p)!]
            if (!g || read.unowned[index.get(p)!] || g.unsupported) {
                // the node follows the failed support check's rule; its
                // diagnostic comes from the plan's snapped list, once
                if (
                    !decision.snapped.some(
                        (entry) => entry.element === p.element
                    )
                ) {
                    decision.snapped.push({
                        element: p.element,
                        reason: 'unsupported',
                    })
                }
                for (const rider of riders) hold.rides.add(rider)
                settling.invalidateHold(p)
                settling.settle(p)
                continue
            }
            const i = index.get(p)!
            const reducedNow = config.reducedMode
            // a released landing follows a policy change at the next flush;
            // a held phase never does (§5.10, §9.4)
            // a cancelled landing is a release with zero velocity (§5.10)
            if (hold.state !== 'held' && reducedNow === 'jump') {
                for (const rider of riders) hold.rides.add(rider)
                stepper.finishHold(hold, 'ended')
                continue
            }
            const planNode = read.nodes[i]!
            // §5.10: a held node's own resize in place before this commit
            // (its capture already presents another size than the hold
            // last drew) is real CSS size, taken into the hold as the
            // held read takes it, with the written pose divided out;
            // only a change after the capture retargets the size channel
            const captured = entry.fresh?.rects.get(p) ?? null
            adoptSize(
                p,
                hold,
                g,
                planNode,
                captured,
                reducedNow,
                config,
                diagnostics
            )
            retargetLanding(
                p,
                hold,
                g,
                planNode,
                entry,
                read,
                reducedNow,
                config,
                riders,
                stepper,
                diagnostics
            )
        }
}

function adoptSize(
    p: Participant,
    hold: DriveHold,
    g: Geometry,
    planNode: Pick<PlanNode, 'optionsChanged'>,
    captured: Box | null,
    reducedNow: HoldConfig['reducedMode'],
    config: Pick<HoldConfig, 'clock' | 'motionOf'>,
    diagnostics: HoldDiagnostics
): void {
    const drawn = hold.lastDrawn
    if (
        hold.state === 'held' &&
        captured &&
        drawn &&
        (Math.abs(captured.w - drawn.w) > HOLD_SIZE_TOL ||
            Math.abs(captured.h - drawn.h) > HOLD_SIZE_TOL)
    ) {
        // the whole written map is divided out, the parents'
        // included (§5.10 l.961-965): the hold drew its size
        // channel's box, `drawn`, for A's size `target` (5.A R11)
        hold.size.settleAt(
            (captured.w * hold.size.targetW) / drawn.w,
            (captured.h * hold.size.targetH) / drawn.h
        )
    }
    const sizeChanged =
        Math.max(
            Math.abs(g.a.w - hold.size.targetW),
            Math.abs(g.a.h - hold.size.targetH)
        ) > HOLD_SIZE_TOL
    if (sizeChanged || planNode.optionsChanged) {
        const pinned =
            (p.options.layout ?? true) === 'position' || reducedNow === 'jump'
        if (pinned) {
            hold.size.settleAt(g.a.w, g.a.h)
        } else {
            const motion = config.motionOf(p, reducedNow)
            const moving =
                Math.abs(hold.size.vw) > 1e-6 || Math.abs(hold.size.vh) > 1e-6
            // §4.5: a size continuation keeps its time origin;
            // a new one starts from rest now
            const origin: TimeOrigin =
                hold.size.track === null ? config.clock.now() : hold.size.origin
            const refusal: { settle: number | null } = {
                settle: null,
            }
            const track = createTrack(
                {
                    x: g.a.x,
                    y: g.a.y,
                    w: hold.size.w,
                    h: hold.size.h,
                },
                g.a,
                moving
                    ? {
                          x: 0,
                          y: 0,
                          w: hold.size.vw,
                          h: hold.size.vh,
                      }
                    : null,
                g.fx,
                g.fy,
                true,
                moving ? { ...motion, delay: 0 } : motion,
                null,
                refusal
            )
            if (typeof track === 'string') {
                if (track === 'spring-timeout') {
                    diagnostics.diagnose('spring-timeout', 'snap', {
                        element: p.element,
                        reason: 'unsupported',
                        springSettleMs:
                            refusal.settle === null
                                ? null
                                : refusal.settle * 1000,
                    })
                }
                // a size refusal snaps the size channel to A; the
                // hold itself continues (the policy never ends it)
                hold.size.settleAt(g.a.w, g.a.h)
            } else {
                hold.size.continueAlong(track, origin, g.a.w, g.a.h)
            }
        }
        hold.size.retarget(g.a.w, g.a.h)
    } else if (
        hold.size.near(g.a.w, g.a.h) &&
        (hold.size.track !== null ||
            hold.size.w !== g.a.w ||
            hold.size.h !== g.a.h)
    ) {
        // one size tolerance: normalize a sub-threshold difference so
        // release can reach its finish and the clock can stop
        hold.size.snapNear(g.a.w, g.a.h)
    }
}

function retargetLanding(
    p: Participant,
    hold: DriveHold,
    g: Geometry,
    planNode: Pick<PlanNode, 'optionsChanged'>,
    entry: Pick<FlushEntry, 'fresh'>,
    read: Pick<FlushReadState, 'velocity'>,
    reducedNow: HoldConfig['reducedMode'],
    config: Pick<HoldConfig, 'motionOf'>,
    riders: readonly Participant[],
    stepper: RefreshHoldsPorts['stepper'],
    diagnostics: HoldDiagnostics
): void {
    if (hold.state !== 'held') {
        const target = hold.releaseTarget
        const targetOrigin = target
            ? {
                  x: target.x + g.fx * target.w,
                  y: target.y + g.fy * target.h,
              }
            : null
        const nowOrigin = {
            x: g.a.x + g.fx * g.a.w,
            y: g.a.y + g.fy * g.a.h,
        }
        const originDelta = targetOrigin
            ? Math.max(
                  Math.abs(nowOrigin.x - targetOrigin.x),
                  Math.abs(nowOrigin.y - targetOrigin.y)
              )
            : Number.POSITIVE_INFINITY
        const modeChanged = hold.releaseMode !== reducedNow
        if (
            hold.releaseTrack &&
            (originDelta >= HOLD_ORIGIN_TOL ||
                planNode.optionsChanged ||
                modeChanged)
        ) {
            // §5.10: a later flush retargeted the landing
            hold.outcome.settle('interrupted')
            // a landing no frame has drawn re-plans from its own
            // start box and incoming velocity: the capture's rect
            // shows a pose or re-layout never on screen (5.A R8)
            const start = hold.releaseDrawn
                ? null
                : trackOrigin(hold.releaseTrack, 0)
            const b: Box | null = start
                ? {
                      x: start.x - hold.releaseTrack.fx * hold.size.w,
                      y: start.y - hold.releaseTrack.fy * hold.size.h,
                      w: hold.size.w,
                      h: hold.size.h,
                  }
                : (entry.fresh?.rects.get(p) ?? null)
            const v: BoxVelocity | null = start
                ? {
                      // a box rate: its origin rate is the release's
                      x: start.vx - hold.releaseTrack.fx * hold.size.vw,
                      y: start.vy - hold.releaseTrack.fy * hold.size.vh,
                      w: hold.size.vw,
                      h: hold.size.vh,
                  }
                : (read.velocity.get(p) ?? null)
            // the landing keeps its time origin (§4.5)
            const origin = hold.releaseOrigin
            if (b && v) {
                const motion = config.motionOf(p, reducedNow)
                const speed = Math.hypot(v.x, v.y)
                const refusal: { settle: number | null } = { settle: null }
                const track = createTrack(
                    b,
                    g.a,
                    v,
                    g.fx,
                    g.fy,
                    true,
                    speed > 1e-9 ? { ...motion, delay: 0 } : motion,
                    null,
                    refusal
                )
                if (typeof track === 'string') {
                    if (track === 'spring-timeout') {
                        diagnostics.diagnose('spring-timeout', 'snap', {
                            element: p.element,
                            reason: 'unsupported',
                            springSettleMs:
                                refusal.settle === null
                                    ? null
                                    : refusal.settle * 1000,
                        })
                    } else {
                        diagnostics.diagnose('reduced-no-fit', 'snap', {
                            element: p.element,
                            reason: 'reduced',
                        })
                    }
                    // A refusal is terminal: use the same finalizer as a
                    // completed landing so the old track, owner and riders
                    // are released together. The earlier interrupted result
                    // remains the hold's one-shot outcome.
                    for (const rider of riders) hold.rides.add(rider)
                    stepper.finishHold(hold, 'ended')
                    return
                }
                hold.releaseTrack = track
                hold.releaseElapsed = 0
                hold.releaseOrigin = origin
                hold.releaseTarget = g.a
                hold.releaseMode = reducedNow
                const d = p.drive
                if (d) {
                    d.track = track
                    d.target = g.a
                    d.elapsed = 0
                    d.origin = origin
                    d.mode = reducedNow
                }
            } else {
                hold.releaseTrack = translated(
                    hold.releaseTrack,
                    g.a.x - (target?.x ?? g.a.x),
                    g.a.y - (target?.y ?? g.a.y)
                )
                hold.releaseTarget = g.a
                hold.releaseMode = reducedNow
                const d = p.drive
                if (d) {
                    d.track = hold.releaseTrack
                    d.target = g.a
                    d.mode = reducedNow
                }
            }
        }
    }
}

export interface HoldDisplacement {
    readonly presented: {
        readonly x: number
        readonly y: number
    }
    readonly dh: { readonly x: number; readonly y: number }
}

export function sampleDisplacements(
    entry: Pick<FlushEntry, 'fresh'> & {
        readonly topology: Pick<FlushEntry['topology'], 'list' | 'index'>
        readonly scratch: Pick<FlushEntry['scratch'], 'geometry'>
    },
    read: Pick<FlushReadState, 'anyHold' | 'velocity'>
) {
    const { list, index } = entry.topology
    const { geometry } = entry.scratch
    /**
     * `h`/`ḣ` of every live hold in this flush's view space. While held,
     * the *displayed* h reaches the finger target H, but a descendant's
     * residual is planned from the *presented* h measured by the capture:
     * an unpresented move then carries the descendants with the parent's
     * t = 0 write instead of being absorbed into their residuals.
     */
    const holdDisplacements = new Map<DriveHold, HoldDisplacement>()
    if (read.anyHold)
        for (const p of list) {
            const hold = liveHoldOf(p)
            const g = geometry[index.get(p)!]
            if (!hold || !g) continue
            const originX = g.a.x + g.fx * g.a.w
            const originY = g.a.y + g.fy * g.a.h
            const drawn = entry.fresh?.rects.get(p) ?? null
            const measured = drawn
                ? {
                      x: drawn.x + g.fx * drawn.w - originX,
                      y: drawn.y + g.fy * drawn.h - originY,
                  }
                : { x: hold.lastHX, y: hold.lastHY }
            const v = read.velocity.get(p) ?? ZERO_VELOCITY
            const dh =
                hold.state === 'held'
                    ? { x: 0, y: 0 }
                    : originVelocity(v, g.fx, g.fy)
            const display =
                hold.state === 'held'
                    ? { x: hold.hx - originX, y: hold.hy - originY }
                    : measured
            holdDisplacements.set(hold, { presented: measured, dh })
            hold.lastHX = display.x
            hold.lastHY = display.y
        }
    return holdDisplacements
}
