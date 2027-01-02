import type { Box } from '../../geometry'
import { HOLD_SIZE_TOL, type HeldSize, type TimeOrigin } from '../../held_size'
import { createTrack } from '../../solve'
import { ONE_FRAME_S } from '../constants'
import type { ScopeConfig } from '../ledger/config'
import type { Participant, ReducedMode } from '../model'

type HeldSizeMotion = Pick<ScopeConfig, 'motionOf'>

/**
 * §5.10 "size channels keep their track": a held node's size continuation
 * is a track aimed at its size target. One that ends elsewhere (a contract
 * miss moved A under a running track), or a size a kept pose timeline
 * draws with no single size track, continues from the current size and
 * rate toward `target`, ending when the motion it continues would have
 * ended (`remaining` seconds, when known). No read. An aimed continuation
 * is left alone; a constant size starts from rest under the full motion.
 */
export function aimHeldSize(
    config: HeldSizeMotion,
    p: Participant,
    size: HeldSize,
    target: Box,
    fx: number,
    fy: number,
    origin: TimeOrigin,
    reduced: ReducedMode,
    remaining: number | null
): void {
    if (size.aimedAt(target.w, target.h)) return
    const moving = Math.abs(size.vw) > 1e-9 || Math.abs(size.vh) > 1e-9
    const resolved = config.motionOf(p, reduced)
    // less than a frame is no time to go anywhere but where it goes anyway:
    // the full motion, at the rate it has now, would take it past its end
    const arrives = (from: number, to: number, rate: number) =>
        Math.abs(to - from - rate * remaining!) <= HOLD_SIZE_TOL
    const motion =
        resolved.kind === 'timing' &&
        remaining !== null &&
        (remaining > ONE_FRAME_S ||
            (remaining > 0 &&
                arrives(size.w, target.w, size.vw) &&
                arrives(size.h, target.h, size.vh)))
            ? { ...resolved, duration: remaining }
            : resolved
    const track = createTrack(
        { x: target.x, y: target.y, w: size.w, h: size.h },
        target,
        moving ? { x: 0, y: 0, w: size.vw, h: size.vh } : null,
        fx,
        fy,
        true,
        motion,
        null
    )
    if (typeof track !== 'string') {
        size.continueAlong(track, origin, target.w, target.h)
    } else if (size.track) {
        // a refused continuation must not keep a stale end: land the size
        size.settleAt(target.w, target.h)
    }
}
