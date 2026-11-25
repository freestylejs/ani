import { DriveOutcome } from '../../drive_outcome'
import { DEV } from '../../env'
import { invalidNumber, invalidOptions } from '../../motion'
import type { LayoutDriveHandle, LayoutDriveVector } from '../../types'
import type { DriveHold } from '../model'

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

/** The handle object shared by the live hold and the terminal snap result. */
export class DriveHandles {
    readonly #ops: HandleOperations
    readonly #warn: HandleWarn

    constructor(ops: HandleOperations, warn: HandleWarn) {
        this.#ops = ops
        this.#warn = warn
    }

    live(hold: DriveHold): LayoutDriveHandle {
        const ops = this.#ops
        const warn = this.#warn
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
                        DEV
                            ? 'move() on a terminal drive handle is a no-op.'
                            : ''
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

    terminal(): LayoutDriveHandle {
        const warn = this.#warn
        const outcome = DriveOutcome.ended('invalidated')
        const handle: LayoutDriveHandle = {
            state: 'invalidated',
            velocity: { x: 0, y: 0 },
            move() {
                warn(
                    'ANI_DEV_DRIVE_TERMINAL_MOVE',
                    handle,
                    DEV
                        ? 'move() on an invalidated drive handle is a no-op.'
                        : ''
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
