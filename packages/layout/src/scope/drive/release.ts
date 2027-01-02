import { WARNINGS } from '../../dev/warnings'
import { viewRect } from '../../dom'
import { DEV } from '../../env'
import type { Box } from '../../geometry'
import { HOLD_SIZE_TOL, type TimeOrigin } from '../../held_size'
import type { Realizer } from '../../realize/raf'
import type { TrackRefusalDetail } from '../../solve'
import { createTrack, type Track, trackEnded, trackEndTime } from '../../solve'
import type { LayoutDriveVector } from '../../types'
import { HOLD_ORIGIN_TOL } from '../constants'
import type { FrameStepper } from '../execution/frame_stepper'
import { hasLiveResiduals } from '../execution/frame_stepper'
import type { HeldReads } from '../execution/held_reads'
import { rebaseLayout } from '../execution/held_reads'
import { dropHold } from '../execution/settling'
import type { Transaction } from '../execution/transaction'
import type { ConfigView } from '../ledger/config'
import type { DetailedDiagnostics, warn } from '../ledger/diagnostics'
import { diagnoseRefusal } from '../ledger/diagnostics'
import type { ReadCounts } from '../ledger/read_stats'
import type { RunLedger } from '../ledger/runs'
import type { OwnedWrites } from '../ledger/writes'
import type { DriveHold } from '../model'
import { aimHeldSize } from './held_size_aim'

interface ReleasePorts {
    readonly transaction: Pick<Transaction, 'frameBoundary'>
    readonly stepper: Pick<FrameStepper, 'step' | 'finishHold'>
    readonly heldReads: Pick<
        HeldReads,
        | 'readLayoutOffset'
        | 'heldRectSupported'
        | 'adoptPresented'
        | 'heldCameraShift'
    >
    readonly capture: { readonly current: object | null }
    readonly runs: Pick<
        RunLedger,
        'deferring' | 'defer' | 'undefer' | 'flushDeferred'
    >
    readonly diagnostics: DetailedDiagnostics<'element' | 'reason'>
    readonly config: ConfigView<'reducedMode' | 'motionOf', 'now' | 'inFrame'>
    readonly stats: Pick<ReadCounts, 'rects'>
    readonly writes: Pick<OwnedWrites, 'commit'>
    readonly realizer: Realizer
    readonly warn: typeof warn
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
        const { heldReads, config, diagnostics } = this.#ports
        const p = hold.owner
        const d = p.drive
        let g = p.geometry
        if (!d || !g) {
            dropHold(hold)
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
            // a key restore since the last frame is not camera motion (§4.7)
            const rebase = hold.keyRebase
            hold.keyRebase = false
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
                const offset = heldReads.readLayoutOffset(p.element)
                ;[dx, dy] = rebaseLayout(hold, offset)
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
                const measured = heldReads.heldRectSupported(p, rect)
                if (measured === null) {
                    dropHold(hold, 'unsupported')
                    if (DEV)
                        this.#ports.warn(
                            'ANI_DEV_DRIVE_HOLD_UNSUPPORTED',
                            p.element,
                            WARNINGS.ANI_DEV_DRIVE_HOLD_UNSUPPORTED()
                        )
                    diagnostics.diagnose('unsupported-geometry', 'snap', {
                        element: p.element,
                        reason: 'unsupported',
                    })
                    this.#finish(hold, 'invalidated')
                    return
                }
                // H13-02R: release/landing target from the take read
                g = heldReads.adoptPresented(p, hold, rect, measured)
            }
            if (last) {
                // camera motion since the last write
                const shift = heldReads.heldCameraShift(
                    p,
                    rect,
                    last,
                    dx,
                    dy,
                    was,
                    g
                )
                hold.shiftX = rebase ? 0 : shift.x
                hold.shiftY = rebase ? 0 : shift.y
            }
        }
        hold.state = reason
        const reduced = config.reducedMode
        const target = g.a
        // §4.5: a hold a frame has drawn continues that frame's time; one no
        // frame has drawn starts from rest at this instant. Its size
        // continuation starts in step with it.
        const origin: TimeOrigin = hold.painted ? null : config.clock.now()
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
        /** Lands at A with no motion; the size snaps too. */
        const land = () => {
            hold.size.settleAt(target.w, target.h)
            hold.releaseTrack = null
            hold.releaseTarget = target
            this.#finish(hold, 'ended')
        }
        if (reduced === 'jump') {
            land()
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
                config,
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
        const { size } = hold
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
            land()
            return
        }
        const moving =
            speed > 1e-9 ||
            Math.abs(hold.size.vw) > 1e-6 ||
            Math.abs(hold.size.vh) > 1e-6
        const motion = config.motionOf(p, reduced)
        const refusal: TrackRefusalDetail = { settle: null }
        const track = createTrack(
            before,
            target,
            { x: velocity.x, y: velocity.y, w: 0, h: 0 },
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
            if (DEV && track === 'reduced')
                this.#ports.warn(
                    'ANI_DEV_LAYOUT_REDUCED_NO_FIT',
                    p.element,
                    WARNINGS.ANI_DEV_LAYOUT_REDUCED_NO_FIT()
                )
            diagnoseRefusal(diagnostics, p.element, track, refusal)
            land()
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

    /**
     * Ends a hold in this task. Under an ancestor that still animates its
     * nodes go on in the frame, at rest: they are drawn there now, and not
     * where a flush drew the pointer. A take in this task would read that.
     */
    #finish(hold: DriveHold, result: 'ended' | 'invalidated'): void {
        this.#ports.stepper.finishHold(hold, result)
        if (hold.owner.drive && this.#outside) this.#drawNow()
    }

    /** Whether no flush or frame is on its way, which would draw it itself. */
    get #outside(): boolean {
        const { runs, config } = this.#ports
        return !runs.deferring && !config.clock.inFrame
    }

    /** Solves the scene as it stands in this task, and writes it. */
    #drawNow(): void {
        const { runs, transaction, stepper, writes, realizer } = this.#ports
        runs.defer()
        try {
            const running = transaction.frameBoundary(
                () => {
                    const active = stepper.step(null)
                    writes.commit()
                    return active
                },
                false,
                null
            )
            if (running) realizer.start()
            else realizer.stop()
        } finally {
            if (runs.undefer()) runs.flushDeferred()
        }
    }

    #startLanding(track: Track): void {
        // An explicit jump needs no clock time. Re-solve the scene so
        // live ancestors and descendant residuals keep their projection;
        // finishing the entire hold here would incorrectly erase them.
        if (trackEnded(track, 0) && this.#outside) this.#drawNow()
        else this.#ports.realizer.start()
    }
}
