import { isStill, originVelocity } from '../../../drawn_velocity'
import type { Box } from '../../../geometry'
import { HOLD_SIZE_TOL, type TimeOrigin } from '../../../held_size'
import type { PlanNode } from '../../../plan'
import {
    type BoxVelocity,
    createTrack,
    type Track,
    type TrackRefusalDetail,
    trackOrigin,
    ZERO_VELOCITY,
} from '../../../solve'
import type { LayoutRuntime } from '../../../types'
import { HOLD_ORIGIN_TOL } from '../../constants'
import type { FrameStepper } from '../../execution/frame_stepper'
import type { HeldReads } from '../../execution/held_reads'
import { rebaseLayout } from '../../execution/held_reads'
import type { Settling } from '../../execution/settling'
import type { ConfigView } from '../../ledger/config'
import type { DetailedDiagnostics } from '../../ledger/diagnostics'
import { diagnoseRefusal } from '../../ledger/diagnostics'
import type { DriveHold, Geometry, Participant } from '../../model'
import { isLiveHold, translated } from '../../track_math'
import type { FlushDecision, FlushEntry, FlushReadState } from '../pass'

type HoldConfig = ConfigView<'reducedMode' | 'motionOf'>
type HoldDiagnostics = DetailedDiagnostics<'element' | 'reason'>

export interface RefreshHoldsPorts {
    readonly runtime: Pick<LayoutRuntime, 'mode'>
    readonly heldReads: Pick<HeldReads, 'readLayoutOffset'>
    readonly config: HoldConfig
    readonly settling: Pick<Settling, 'invalidateHold' | 'settle'>
    readonly stepper: Pick<FrameStepper, 'finishHold'>
    readonly diagnostics: HoldDiagnostics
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
    const snap = ports.runtime.mode === 'snap'
    if (snap || read.anyHold) refreshLive(snap, entry, read, decision, ports)
}

function refreshLive(
    snap: boolean,
    ...[entry, read, decision, ports]: Parameters<typeof refreshHolds>
): void {
    const { heldReads, config, settling, stepper, diagnostics } = ports
    const { list, index } = entry.topology
    const { geometry } = entry.scratch
    if (snap) {
        for (const p of list) {
            if (!isLiveHold(p.hold)) continue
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
            const { hold } = p
            if (!isLiveHold(hold)) continue
            hold.shiftX = 0
            hold.shiftY = 0
            // H18-C/F: the flush's A read is the support proof and the
            // current layout offset. The next held read must not treat
            // this already-adopted move as a new layout move (which would
            // re-apply its delta and read an offset pair + style again).
            rebaseLayout(hold, heldReads.readLayoutOffset(p.element))
            const riders = [...hold.rides]
            hold.rides.clear()
            const i = index.get(p)!
            const g = geometry[i]
            if (!g || read.unowned[i] || g.unsupported) {
                // the node follows the failed support check's rule; its
                // diagnostic comes from the plan's snapped list, once
                const { element } = p
                if (!decision.snapped.some((s) => s.element === element))
                    decision.snapped.push({ element, reason: 'unsupported' })
                for (const rider of riders) hold.rides.add(rider)
                settling.invalidateHold(p)
                settling.settle(p)
                continue
            }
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
            const refusal: TrackRefusalDetail = { settle: null }
            const { size } = hold
            const track = createTrack(
                { x: g.a.x, y: g.a.y, w: size.w, h: size.h },
                g.a,
                moving ? { x: 0, y: 0, w: size.vw, h: size.vh } : null,
                g.fx,
                g.fy,
                true,
                moving ? { ...motion, delay: 0 } : motion,
                null,
                refusal
            )
            if (typeof track === 'string') {
                if (track === 'spring-timeout')
                    diagnoseRefusal(diagnostics, p.element, track, refusal)
                // a size refusal snaps the size channel to A; the
                // hold itself continues (the policy never ends it)
                size.settleAt(g.a.w, g.a.h)
            } else {
                size.continueAlong(track, origin, g.a.w, g.a.h)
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
    config: Pick<HoldConfig, 'clock' | 'motionOf'>,
    riders: readonly Participant[],
    stepper: RefreshHoldsPorts['stepper'],
    diagnostics: HoldDiagnostics
): void {
    const { a, fx, fy } = g
    const { releaseTrack: old, releaseTarget: target, size } = hold
    if (hold.state === 'held' || !old) return
    const moved =
        !target ||
        Math.max(
            Math.abs(a.x + fx * a.w - (target.x + fx * target.w)),
            Math.abs(a.y + fy * a.h - (target.y + fy * target.h))
        ) >= HOLD_ORIGIN_TOL
    if (!moved && !planNode.optionsChanged && hold.releaseMode === reducedNow)
        return
    // §5.10: a later flush retargeted the landing
    hold.outcome.settle('interrupted')
    // a landing no frame has drawn re-plans from its own start box and
    // incoming velocity: the capture's rect shows a pose or re-layout never on
    // screen (5.A R8). A box rate: its origin rate is the release's
    const start = hold.releaseDrawn ? null : trackOrigin(old, 0)
    const b: Box | null | undefined = start
        ? {
              x: start.x - old.fx * size.w,
              y: start.y - old.fy * size.h,
              w: size.w,
              h: size.h,
          }
        : entry.fresh?.rects.get(p)
    const v: BoxVelocity | null | undefined = start
        ? {
              x: start.vx - old.fx * size.vw,
              y: start.vy - old.fy * size.vh,
              w: size.vw,
              h: size.vh,
          }
        : read.velocity.get(p)
    const d = p.drive
    let track: Track
    if (b && v) {
        // §4.5: a landing that stands still (its origin is at A while its
        // descendants still move) starts from rest now, as its size does
        const ov = originVelocity(v, fx, fy)
        const rests = start ? !old.moving : isStill({ ...ov, w: 0, h: 0 })
        const motion = config.motionOf(p, reducedNow)
        const refusal: TrackRefusalDetail = { settle: null }
        const next = createTrack(
            b,
            a,
            rests ? null : v,
            fx,
            fy,
            true,
            !rests && Math.hypot(v.x, v.y) > 1e-9
                ? { ...motion, delay: 0 }
                : motion,
            null,
            refusal
        )
        if (typeof next === 'string') {
            diagnoseRefusal(diagnostics, p.element, next, refusal)
            // A refusal is terminal: use the same finalizer as a
            // completed landing so the old track, owner and riders
            // are released together. The earlier interrupted result
            // remains the hold's one-shot outcome.
            for (const rider of riders) hold.rides.add(rider)
            stepper.finishHold(hold, 'ended')
            return
        }
        track = next
        // a moving landing, or one no frame has drawn, keeps its time origin
        if (rests && !start) hold.releaseOrigin = config.clock.now()
        hold.releaseElapsed = 0
        if (d) {
            d.elapsed = 0
            d.origin = hold.releaseOrigin
        }
    } else {
        track = translated(old, a.x - (target ?? a).x, a.y - (target ?? a).y)
    }
    hold.releaseTrack = track
    hold.releaseTarget = a
    hold.releaseMode = reducedNow
    if (d) {
        d.track = track
        d.target = a
        d.mode = reducedNow
    }
}

export interface HoldDisplacement {
    readonly presented: {
        readonly x: number
        readonly y: number
    }
    readonly dh: { readonly x: number; readonly y: number }
    /**
     * Whether the held node's own A origin moved in this flush (its size or
     * place did): `h` is measured from it, so a residual kept as it was would
     * carry its rider by that much.
     */
    readonly shifted: boolean
}

export function sampleDisplacements(
    entry: Pick<FlushEntry, 'fresh'> & {
        readonly topology: Pick<FlushEntry['topology'], 'list' | 'index'>
        readonly scratch: Pick<FlushEntry['scratch'], 'geometry'>
    },
    read: Pick<FlushReadState, 'anyHold' | 'velocity'>
): Map<DriveHold, HoldDisplacement> {
    return read.anyHold ? displacementsOf(entry, read) : new Map()
}

function displacementsOf(
    ...[entry, read]: Parameters<typeof sampleDisplacements>
): ReturnType<typeof sampleDisplacements> {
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
    for (const p of list) {
        const { hold } = p
        const g = geometry[index.get(p)!]
        if (!isLiveHold(hold) || !g) continue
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
        holdDisplacements.set(hold, {
            presented: measured,
            dh,
            shifted:
                Math.max(
                    Math.abs(measured.x - hold.lastHX),
                    Math.abs(measured.y - hold.lastHY)
                ) >= HOLD_ORIGIN_TOL,
        })
        hold.lastHX = display.x
        hold.lastHY = display.y
    }
    return holdDisplacements
}
