import type { Box } from '../../geometry'
import type { HeldSize, TimeOrigin } from '../../held_size'
import type { Motion } from '../../motion'
import { createTrack } from '../../solve'
import { ONE_FRAME_S } from '../constants'
import type { Participant } from '../model'

interface HeldSizeMotion {
    motionOf(p: Participant, reduced: 'jump' | 'clamp' | 'none'): Motion
}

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
    reduced: 'jump' | 'clamp' | 'none',
    remaining: number | null
): void {
    if (size.aimedAt(target.w, target.h)) return
    const moving = Math.abs(size.vw) > 1e-9 || Math.abs(size.vh) > 1e-9
    const resolved = config.motionOf(p, reduced)
    const motion =
        resolved.kind === 'timing' &&
        remaining !== null &&
        remaining > ONE_FRAME_S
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
