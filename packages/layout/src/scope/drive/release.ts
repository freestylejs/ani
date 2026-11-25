import { type Measured, viewRect } from '../../dom'
import { DEV } from '../../env'
import type { Box } from '../../geometry'
import { HOLD_SIZE_TOL, type TimeOrigin } from '../../held_size'
import type { Motion } from '../../motion'
import { createTrack, type Track, trackEnded, trackEndTime } from '../../solve'
import type { LayoutDriveResult, LayoutDriveVector } from '../../types'
import { HOLD_ORIGIN_TOL } from '../constants'
import { hasLiveResiduals } from '../execution/frame_stepper'
import { markInvalidated } from '../execution/settling'
import type { ReadCounts } from '../ledger/read_stats'
import type { DriveHold, Geometry, Participant } from '../model'
import { aimHeldSize } from './held_size_aim'

interface ReleaseTransaction {
    frameBoundary<T>(work: () => T, fallback: T, hint?: number | null): T
}

interface ReleaseStepper {
    step(dt: number | null): boolean
    finishHold(hold: DriveHold, result: LayoutDriveResult): void
}

interface ReleaseHeldReads {
    readLayoutOffset(element: HTMLElement): [number, number]
    heldRectSupported(p: Participant, rect: Box): Measured | null
    adoptPresented(
        p: Participant,
        hold: DriveHold,
        rect: Box,
        measured: Measured
    ): Geometry
    heldCameraShift(
        p: Participant,
        rect: Box,
        last: Box,
        dx: number,
        dy: number,
        was: { readonly fx: number; readonly fy: number },
        now: { readonly fx: number; readonly fy: number }
    ): { x: number; y: number }
}

interface ReleaseCapture {
    readonly current: object | null
}

interface ReleaseRuns {
    readonly deferring: boolean
    defer(): void
    undefer(): boolean
    flushDeferred(): void
}

interface ReleaseDiagnostics {
    diagnose(
        code: 'unsupported-geometry' | 'spring-timeout' | 'reduced-no-fit',
        action: 'snap',
        detail: {
            readonly element: HTMLElement
            readonly reason: 'unsupported' | 'reduced'
            readonly springSettleMs?: number | null
        }
    ): void
}

interface ReleaseConfig {
    readonly reducedMode: 'jump' | 'clamp' | 'none'
    motionOf(p: Participant, reduced: 'jump' | 'clamp' | 'none'): Motion
    readonly clock: { now(): number; readonly inFrame: boolean }
}

interface ReleaseWrites {
    commit(): void
}

interface ReleaseRealizer {
    start(): void
    stop(): void
}

interface ReleasePorts {
    readonly transaction: ReleaseTransaction
    readonly stepper: ReleaseStepper
    readonly heldReads: ReleaseHeldReads
    readonly capture: ReleaseCapture
    readonly runs: ReleaseRuns
    readonly diagnostics: ReleaseDiagnostics
    readonly config: ReleaseConfig
    readonly stats: Pick<ReadCounts, 'rects'>
    readonly writes: ReleaseWrites
    readonly realizer: ReleaseRealizer
    warn(
        code:
            | 'ANI_DEV_DRIVE_HOLD_UNSUPPORTED'
            | 'ANI_DEV_LAYOUT_REDUCED_NO_FIT',
        subject: object,
        message: string
    ): void
}

/** Plans the held origin's landing and schedules its first frame. */
export class DriveRelease {
    readonly #ports: ReleasePorts

    constructor(ports: ReleasePorts) {
        this.#ports = ports
    }

    /**
     * Release or cancel (§5.10): the held origin starts its own track toward
     * the current A with the supplied velocity exactly once; the release
     * velocity never enters a descendant's residual. `'jump'` lands at A with
     * no motion.
     */
    release(
        hold: DriveHold,
        velocity: LayoutDriveVector,
        reason: 'released' | 'cancelled'
    ): void {
        const p = hold.owner
        const d = p.drive
        let g = p.geometry
        if (!d || !g) {
            markInvalidated(hold)
            hold.releaseTrack = null
            return
        }
        // one last read before the release: the current screen shift, the
        // current A and a final support check (outside a frame, so no write
        // precedes it)
        let presented: Box | null = null
        const was = { fx: g.fx, fy: g.fy }
        if (p.element.isConnected) {
            const rect = viewRect(p.element)
            this.#ports.stats.rects += 1
            presented = rect
            const last = hold.lastDrawn
            // the element's own re-layout (its integer offset, its size) is
            // not camera motion, so the offsets are read when the rect moved
            let dx = 0
            let dy = 0
            if (
                last !== null &&
                (Math.abs(rect.x - last.x) > 0.01 ||
                    Math.abs(rect.y - last.y) > 0.01 ||
                    Math.abs(rect.w - last.w) > 0.01 ||
                    Math.abs(rect.h - last.h) > 0.01)
            ) {
                const [layoutLeft, layoutTop] =
                    this.#ports.heldReads.readLayoutOffset(p.element)
                dx = layoutLeft - hold.layoutLeft
                dy = layoutTop - hold.layoutTop
                hold.layoutLeft = layoutLeft
                hold.layoutTop = layoutTop
            }
            const sizeMoved = last !== null && !hold.size.near(rect.w, rect.h)
            // a re-layout that moves the box at its size (as the held read
            // takes it): the release lands at the new A. Under an open
            // capture that re-layout is the commit's, which the flush adopts
            // and retargets the landing to (§5.10 "Commit before release")
            const layoutMoved =
                this.#ports.capture.current === null && (dx !== 0 || dy !== 0)
            const layoutDelta = Math.max(
                Math.abs(rect.w - g.a.w),
                Math.abs(rect.h - g.a.h)
            )
            if (
                sizeMoved ||
                layoutMoved ||
                (!hold.size.track && layoutDelta > 0.01)
            ) {
                const measured = this.#ports.heldReads.heldRectSupported(
                    p,
                    rect
                )
                if (measured === null) {
                    markInvalidated(hold)
                    hold.invalidReason = 'unsupported'
                    hold.releaseTrack = null
                    this.#ports.warn(
                        'ANI_DEV_DRIVE_HOLD_UNSUPPORTED',
                        p.element,
                        DEV
                            ? 'a held element cannot be drawn exactly any more; the hold ends and the element snaps to its layout.'
                            : ''
                    )
                    this.#ports.diagnostics.diagnose(
                        'unsupported-geometry',
                        'snap',
                        {
                            element: p.element,
                            reason: 'unsupported',
                        }
                    )
                    this.#ports.stepper.finishHold(hold, 'invalidated')
                    return
                }
                // H13-02R: release/landing target from the take read
                g = this.#ports.heldReads.adoptPresented(
                    p,
                    hold,
                    rect,
                    measured
                )
            }
            if (last) {
                // camera motion since the last write
                const shift = this.#ports.heldReads.heldCameraShift(
                    p,
                    rect,
                    last,
                    dx,
                    dy,
                    was,
                    g
                )
                hold.shiftX = shift.x
                hold.shiftY = shift.y
            }
        }
        hold.state = reason
        const reduced = this.#ports.config.reducedMode
        const target = g.a
        // §4.5: a hold a frame has drawn continues that frame's time; one no
        // frame has drawn starts from rest at this instant. Its size
        // continuation starts in step with it.
        const origin: TimeOrigin = hold.painted
            ? null
            : this.#ports.config.clock.now()
        // H18-E, §4.5: the release starts at the presented origin of the last
        // painted frame, moved by the camera since, not at the last finger
        // target H and not at a pose written since without a frame (a flush,
        // a resize in place in this task): neither was ever on screen. `H` is
        // only the fallback when the element could not be read.
        const painted = presented ? hold.paintedBox : null
        const originX = painted
            ? painted.x + g.fx * painted.w + hold.shiftX
            : hold.hx - hold.shiftX
        const originY = painted
            ? painted.y + g.fy * painted.h + hold.shiftY
            : hold.hy - hold.shiftY
        if (reduced === 'jump') {
            // jump: land at A with no motion; the size snaps too
            hold.size.settleAt(target.w, target.h)
            hold.releaseTrack = null
            hold.releaseTarget = target
            this.#ports.stepper.finishHold(hold, 'ended')
            return
        }
        // the size continuation is independent of the release origin: plan it
        // now if the presented size differs from A beyond the hold tolerance,
        // or re-aim one that ends elsewhere (5.A R1), so the landing settles
        if (hold.size.near(target.w, target.h)) {
            hold.size.settleAt(target.w, target.h)
        } else {
            const continued = hold.size.track
            aimHeldSize(
                this.#ports.config,
                p,
                hold.size,
                target,
                g.fx,
                g.fy,
                origin,
                reduced,
                continued ? trackEndTime(continued) - hold.size.elapsed : null
            )
        }
        const size = { w: hold.size.w, h: hold.size.h }
        const before: Box = {
            x: originX - g.fx * size.w,
            y: originY - g.fy * size.h,
            w: size.w,
            h: size.h,
        }
        const distance = Math.max(
            Math.abs(before.x + g.fx * before.w - (target.x + g.fx * target.w)),
            Math.abs(before.y + g.fy * before.h - (target.y + g.fy * target.h))
        )
        const sizeDistance = Math.max(
            Math.abs(before.w - target.w),
            Math.abs(before.h - target.h)
        )
        const speed = Math.hypot(velocity.x, velocity.y)
        if (
            speed < 1e-9 &&
            distance <= HOLD_ORIGIN_TOL &&
            sizeDistance <= HOLD_SIZE_TOL &&
            !hasLiveResiduals(hold)
        ) {
            hold.releaseTrack = null
            hold.releaseTarget = target
            this.#ports.stepper.finishHold(hold, 'ended')
            return
        }
        const moving =
            speed > 1e-9 ||
            Math.abs(hold.size.vw) > 1e-6 ||
            Math.abs(hold.size.vh) > 1e-6
        const motion = this.#ports.config.motionOf(p, reduced)
        const refusal: { settle: number | null } = { settle: null }
        const track = createTrack(
            before,
            target,
            {
                x: velocity.x,
                y: velocity.y,
                w: 0,
                h: 0,
            },
            g.fx,
            g.fy,
            true,
            moving ? { ...motion, delay: 0 } : motion,
            null,
            refusal
        )
        if (typeof track === 'string') {
            // P4-C8: a reduced no-fit is a released jump, not invalidation;
            // a spring refusal is a typed snap
            if (track === 'spring-timeout') {
                this.#ports.diagnostics.diagnose('spring-timeout', 'snap', {
                    element: p.element,
                    reason: 'unsupported',
                    springSettleMs:
                        refusal.settle === null ? null : refusal.settle * 1000,
                })
            } else {
                this.#ports.warn(
                    'ANI_DEV_LAYOUT_REDUCED_NO_FIT',
                    p.element,
                    DEV
                        ? 'reduced motion found no release path that fits maxDuration; the element lands at its layout.'
                        : ''
                )
                this.#ports.diagnostics.diagnose('reduced-no-fit', 'snap', {
                    element: p.element,
                    reason: 'reduced',
                })
            }
            hold.releaseTrack = null
            hold.releaseTarget = target
            hold.size.settleAt(target.w, target.h)
            this.#ports.stepper.finishHold(hold, 'ended')
            return
        }
        hold.releaseTrack = track
        hold.releaseElapsed = 0
        hold.releaseOrigin = origin
        hold.releaseDrawn = false
        hold.releaseTarget = target
        hold.releaseMode = reduced
        d.kind = 'track'
        d.track = track
        d.timeline = null
        d.target = target
        d.elapsed = 0
        d.origin = origin
        d.mode = reduced
        this.#startLanding(track)
    }

    #startLanding(track: Track): void {
        if (
            trackEnded(track, 0) &&
            !this.#ports.runs.deferring &&
            !this.#ports.config.clock.inFrame
        ) {
            // An explicit jump needs no clock time. Re-solve the scene so
            // live ancestors and descendant residuals keep their projection;
            // finishing the entire hold here would incorrectly erase them.
            this.#ports.runs.defer()
            try {
                const running = this.#ports.transaction.frameBoundary(
                    () => {
                        const active = this.#ports.stepper.step(null)
                        this.#ports.writes.commit()
                        return active
                    },
                    false,
                    null
                )
                if (running) this.#ports.realizer.start()
                else this.#ports.realizer.stop()
            } finally {
                if (this.#ports.runs.undefer()) this.#ports.runs.flushDeferred()
            }
        } else {
            this.#ports.realizer.start()
        }
    }
}
