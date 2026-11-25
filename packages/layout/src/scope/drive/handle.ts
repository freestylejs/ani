import { DriveOutcome } from '../../drive_outcome'
import { DEV } from '../../env'
import type { Box } from '../../geometry'
import type { HeldSize, TimeOrigin } from '../../held_size'
import { invalidNumber, invalidOptions, type Motion } from '../../motion'
import { createTrack } from '../../solve'
import type { LayoutDriveHandle, LayoutDriveVector } from '../../types'
import { ONE_FRAME_S } from '../constants'
import type { DriveHold, Participant } from '../model'

interface HandleOperations {
    readonly captureOpen: boolean
    release(
        hold: DriveHold,
        velocity: LayoutDriveVector,
        state: 'released' | 'cancelled'
    ): void
}

type HandleWarn = (
    code: 'ANI_DEV_DRIVE_TERMINAL_MOVE' | 'ANI_DEV_DRIVE_RELEASE_ORDER',
    subject: object,
    message: string
) => void

interface HeldSizeMotion {
    motionOf(p: Participant, reduced: 'jump' | 'clamp' | 'none'): Motion
}

/** The handle object shared by the live hold and the terminal snap result. */
export function createHandle(
    hold: DriveHold,
    ops: HandleOperations,
    warn: HandleWarn
): LayoutDriveHandle {
    return {
        get state() {
            return hold.state
        },
        velocity: hold.velocity,
        move(offset) {
            if (hold.state !== 'held') {
                warn(
                    'ANI_DEV_DRIVE_TERMINAL_MOVE',
                    hold,
                    DEV ? 'move() on a terminal drive handle is a no-op.' : ''
                )
                return
            }
            validateVector(offset, 'move offset')
            hold.hx = hold.takeX + offset.x
            hold.hy = hold.takeY + offset.y
        },
        release(velocity = { x: 0, y: 0 }) {
            if (hold.state === 'held') {
                validateVector(velocity, 'release velocity')
                warnReleaseOrder(hold, ops, warn)
                ops.release(hold, velocity, 'released')
            }
            return hold.outcome.completion()
        },
        cancel() {
            if (hold.state === 'held') {
                warnReleaseOrder(hold, ops, warn)
                ops.release(hold, { x: 0, y: 0 }, 'cancelled')
            }
            return hold.outcome.completion()
        },
    }
}

/**
 * §5.10 "Commit before release": a release while the capture is open and
 * not yet flushed starts toward the old A, and the flush then retargets
 * it. Development builds say so once per handle.
 */
function warnReleaseOrder(
    hold: DriveHold,
    ops: Pick<HandleOperations, 'captureOpen'>,
    warn: HandleWarn
): void {
    if (!DEV || !ops.captureOpen) return
    warn(
        'ANI_DEV_DRIVE_RELEASE_ORDER',
        hold,
        DEV
            ? 'release() or cancel() ran while a capture was open and not flushed: the landing starts toward the old layout and the flush retargets it. Commit first (group.update(commit), or let the framework flush), then release.'
            : ''
    )
}

export function terminalHandle(warn: HandleWarn): LayoutDriveHandle {
    const outcome = DriveOutcome.ended('invalidated')
    const handle: LayoutDriveHandle = {
        state: 'invalidated',
        velocity: { x: 0, y: 0 },
        move() {
            warn(
                'ANI_DEV_DRIVE_TERMINAL_MOVE',
                handle,
                DEV ? 'move() on an invalidated drive handle is a no-op.' : ''
            )
        },
        release() {
            return outcome.completion()
        },
        cancel() {
            return outcome.completion()
        },
    }
    return handle
}

function validateVector(
    value: LayoutDriveVector | undefined,
    label: string
): void {
    if (typeof value !== 'object' || value === null) {
        throw invalidOptions(
            'type',
            DEV ? `${label} must be a finite { x, y } vector.` : ''
        )
    }
    if (
        typeof value.x !== 'number' ||
        typeof value.y !== 'number' ||
        !Number.isFinite(value.x) ||
        !Number.isFinite(value.y)
    ) {
        throw invalidNumber(
            DEV ? `${label} must be a finite { x, y } vector.` : '',
            value.x,
            value.y
        )
    }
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
