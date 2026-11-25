import { containsFlat } from '../../dom'
import { DEV } from '../../env'
import type { Box } from '../../geometry'
import type { TimeOrigin } from '../../held_size'
import type { LayoutAnchor, Motion } from '../../motion'
import {
    type AnchorPath,
    type BoxVelocity,
    createTrack,
    ZERO_VELOCITY,
} from '../../solve'
import type { Geometry, Participant, Run } from '../model'

interface ResidualConfig {
    readonly clock: { now(): number }
    motionOf(p: Participant, reduced: 'jump' | 'clamp' | 'none'): Motion
}

interface ResidualDiagnostics {
    diagnose(
        code: 'spring-timeout' | 'reduced-no-fit',
        action: 'snap',
        detail: {
            readonly element: HTMLElement
            readonly reason: 'unsupported' | 'reduced'
            readonly springSettleMs?: number | null
        }
    ): void
}

interface ResidualRuns {
    interrupt(run: Run): void
}

type ResidualWarn = (
    code: 'ANI_DEV_LAYOUT_REDUCED_NO_FIT',
    subject: object,
    message: string
) => void

interface ResidualParticipants {
    values(): IterableIterator<Participant>
}

/** Plans residual tracks and owns the ordered run interruption and refusal reporting. */
export class ResidualPlanner {
    readonly #config: ResidualConfig
    readonly #diagnostics: ResidualDiagnostics
    readonly #runs: ResidualRuns
    readonly #warn: ResidualWarn

    constructor(
        config: ResidualConfig,
        diagnostics: ResidualDiagnostics,
        runs: ResidualRuns,
        warn: ResidualWarn
    ) {
        this.#config = config
        this.#diagnostics = diagnostics
        this.#runs = runs
        this.#warn = warn
    }

    /**
     * Re-plans one descendant's residual from its presented `(B − h, v − ḣ)`
     * toward its A (§5.10). `drawn` and `velocity` are the descendant's
     * absolute presented state; `h` and `dh` the held node's displacement
     * and its rate.
     */
    plan(
        p: Participant,
        drawn: Box | null,
        velocity: BoxVelocity | null,
        h: { x: number; y: number },
        dh: { x: number; y: number },
        reduced: 'jump' | 'clamp' | 'none',
        anchorParent: Participant | null = null,
        parentVelocity: BoxVelocity | null = null,
        parentDrawn: { readonly w: number; readonly h: number } | null = null,
        restOrigin: number | null | undefined = undefined
    ): void {
        const d = p.drive
        const g = p.geometry
        if (!d || !g) return
        const a = g.a
        if (!drawn || !velocity) return
        const before: Box = {
            x: drawn.x - h.x,
            y: drawn.y - h.y,
            w: drawn.w,
            h: drawn.h,
        }
        if (reduced === 'jump') {
            // P4-C8/H13-10R: the jump policy settles a residual at its own A;
            // it stays a rider, so h still carries it with the parent
            d.track = null
            d.timeline = null
            d.target = a
            d.kind = 'static'
            d.elapsed = 0
            d.origin = this.#config.clock.now()
            d.mode = reduced
            return
        }
        const residual: BoxVelocity = {
            x: velocity.x - dh.x,
            y: velocity.y - dh.y,
            w: velocity.w,
            h: velocity.h,
        }
        // §4.5 l.491: a residual no frame has drawn since it was planned from
        // rest (its time origin is still pending and its track is not a
        // moving one; a static residual is A, at rest) re-plans from rest and
        // keeps that origin: its analytic rate was never presented (5.A R12).
        // An undrawn moving residual keeps its start velocity below. A retake
        // passes the state it took before the caught landing settled
        const pendingRest =
            restOrigin === undefined
                ? d.origin !== null && !(d.track?.moving ?? false)
                    ? d.origin
                    : null
                : restOrigin
        const undrawnFromRest = pendingRest !== null
        const moving =
            !undrawnFromRest &&
            (Math.abs(residual.x) > 1e-6 ||
                Math.abs(residual.y) > 1e-6 ||
                Math.abs(residual.w) > 1e-6 ||
                Math.abs(residual.h) > 1e-6)
        const motion = this.#config.motionOf(p, reduced)
        // H13-08/P4-C10: preserve an anchored child's layoutAnchor in the
        // residual frame; the solve then rides the parent's drawn anchor
        const anchor = p.options.layoutAnchor
        const pg = anchor && anchorParent ? anchorParent.geometry : null
        let path: AnchorPath | null = null
        if (anchor && pg) {
            path = residualAnchorPath(
                anchor,
                pg,
                before,
                a,
                dh,
                parentVelocity,
                parentDrawn,
                residual,
                moving
            )
        }
        const refusal: { settle: number | null } = { settle: null }
        const track = createTrack(
            before,
            a,
            moving ? residual : null,
            g.fx,
            g.fy,
            p.options.layout ?? true,
            moving ? { ...motion, delay: 0 } : motion,
            path,
            refusal
        )
        if (typeof track === 'string') {
            // H13-30: a refused residual is not silently ignored. Keep the
            // child riding h at its own A (a residual jump) and report the
            // typed refusal; the hold itself continues.
            if (track === 'spring-timeout') {
                this.#diagnostics.diagnose('spring-timeout', 'snap', {
                    element: p.element,
                    reason: 'unsupported',
                    springSettleMs:
                        refusal.settle === null ? null : refusal.settle * 1000,
                })
            } else {
                this.#warn(
                    'ANI_DEV_LAYOUT_REDUCED_NO_FIT',
                    p.element,
                    DEV
                        ? 'reduced motion found no residual path that fits maxDuration; the descendant residual jumps to its layout.'
                        : ''
                )
                this.#diagnostics.diagnose('reduced-no-fit', 'snap', {
                    element: p.element,
                    reason: 'reduced',
                })
            }
            d.track = null
            d.timeline = null
            d.target = a
            d.kind = 'static'
            d.elapsed = 0
            d.origin = this.#config.clock.now()
            d.mode = reduced
            return
        }
        // §4.5: a moving residual continues its drive's time (the last painted
        // frame, or the origin of a track no frame has drawn yet); one at
        // rest starts from rest now
        const origin: TimeOrigin = moving
            ? d.origin
            : undrawnFromRest
              ? pendingRest
              : this.#config.clock.now()
        if (d.run) {
            const old = d.run
            old.nodes.delete(p)
            d.run = null
            this.#runs.interrupt(old)
        }
        d.kind = 'track'
        d.track = track
        d.timeline = null
        d.target = a
        d.elapsed = 0
        d.origin = origin
        d.mode = reduced
        d.lead = null
        d.fade = null
        d.radiusBlend = null
    }
}

/** Residual anchor relative to the parent's drawn anchor, not its origin. */
function residualAnchorPath(
    anchor: LayoutAnchor,
    pg: Geometry,
    before: Box,
    a: Box,
    dh: { x: number; y: number },
    parentVelocity: BoxVelocity | null,
    parentDrawn: { readonly w: number; readonly h: number } | null,
    residual: BoxVelocity,
    moving: boolean
): AnchorPath {
    const parentResidualV = parentVelocity
        ? {
              x: parentVelocity.x - dh.x,
              y: parentVelocity.y - dh.y,
              w: parentVelocity.w,
              h: parentVelocity.h,
          }
        : ZERO_VELOCITY
    const point = (box: Box) => ({
        x: box.x + anchor.x * box.w,
        y: box.y + anchor.y * box.h,
    })
    const from = point(before)
    const to = point(a)
    const parentPoint = point(pg.a)
    // H13-08R: `before` is displaced by the held origin h, but an
    // anchor offset is measured from the parent's drawn anchor, not
    // its origin. A parent size change under the hold contributes
    // (u − fx)·Δw at the anchor; without it the child jumps by that
    // amount when the parent reflows.
    const anchorDX = parentDrawn
        ? (anchor.x - pg.fx) * (parentDrawn.w - pg.a.w)
        : 0
    const anchorDY = parentDrawn
        ? (anchor.y - pg.fy) * (parentDrawn.h - pg.a.h)
        : 0
    return {
        u: anchor.x,
        v: anchor.y,
        fromX: from.x - parentPoint.x - anchorDX,
        fromY: from.y - parentPoint.y - anchorDY,
        toX: to.x - parentPoint.x,
        toY: to.y - parentPoint.y,
        velocity: moving
            ? {
                  x:
                      residual.x +
                      anchor.x * residual.w -
                      (parentResidualV.x + anchor.x * parentResidualV.w),
                  y:
                      residual.y +
                      anchor.y * residual.h -
                      (parentResidualV.y + anchor.y * parentResidualV.h),
              }
            : null,
    }
}

/** Every registered participant under `element` in the flat tree. */
export function descendantsOf(
    element: HTMLElement,
    participants: ResidualParticipants
): Participant[] {
    const found: Participant[] = []
    for (const q of participants.values()) {
        if (q.removed || !q.element.isConnected || q.element === element)
            continue
        if (containsFlat(element, q.element)) found.push(q)
    }
    return found
}
