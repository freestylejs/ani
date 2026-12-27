import type { RunLedger } from '../ledger/runs'
import type { OwnedWrites } from '../ledger/writes'
import type { DriveHold, Participant } from '../model'
import type { FrameList } from './frame_list'
import type { NativeAnimations } from './native_animations'

type SettleWrites = Pick<
    OwnedWrites,
    'rememberResting' | 'queueRestore' | 'releaseInert'
>
type SettleRuns = Pick<RunLedger, 'touch' | 'resolveRun'>
type SettleAnimations = Pick<NativeAnimations, 'stop'>
type SettleFrame = Pick<FrameList, 'release'>

/**
 * Makes a hold terminal `invalidated` and settles its completion (§5.10):
 * `'invalidated'`, unless an earlier site already decided how it ended (a
 * re-take or a retarget `'interrupted'`, a dispose `'disposed'`).
 */
export function markInvalidated(hold: DriveHold): void {
    hold.state = 'invalidated'
    hold.outcome.settle('invalidated')
}

/** Ends a hold that is no longer drawn; `reason` is what the next step reports. */
export function dropHold(
    hold: DriveHold,
    reason: DriveHold['invalidReason'] = hold.invalidReason
): void {
    markInvalidated(hold)
    hold.invalidReason = reason
    hold.releaseTrack = null
}

/** Settles drives, their holds and run membership in the base effect order. */
export class Settling {
    readonly #writes: SettleWrites
    readonly #runs: SettleRuns
    readonly #native: SettleAnimations
    readonly #frame: SettleFrame

    constructor(
        writes: SettleWrites,
        runs: SettleRuns,
        native: SettleAnimations,
        frame: SettleFrame
    ) {
        this.#writes = writes
        this.#runs = runs
        this.#native = native
        this.#frame = frame
    }

    finishRunNode(p: Participant): void {
        const run = p.drive?.run
        if (!run) return
        run.nodes.delete(p)
        if (run.nodes.size === 0) {
            this.#runs.resolveRun(run, 'ended', run.snapped)
        }
    }

    /** A node leaves its run unfinished: unregistered or gone from the document (§9). */
    #cancelRunNode(p: Participant): void {
        const run = p.drive?.run
        if (!run) return
        run.nodes.delete(p)
        p.drive!.run = null
        if (run.nodes.size === 0) {
            this.#runs.resolveRun(run, 'disposed', run.snapped)
        }
    }

    /** Queues the restore of every owned declaration of `p` and drops its drive. */
    settle(p: Participant, cancelled = false): void {
        if (p.ride) {
            p.ride.rides.delete(p)
            p.ride = null
        }
        if (p.hold) this.invalidateHold(p)
        const d = p.drive
        if (!d) return
        this.#runs.touch(p)
        this.#native.stop(p)
        if (cancelled) this.#cancelRunNode(p)
        else this.finishRunNode(p)
        d.release?.()
        p.drive = null
        if (p.geometry) p.lastBox = p.geometry.a
        // the transaction must restore this even if its commit later throws
        this.#writes.rememberResting(p.element, d.saved)
        this.#writes.queueRestore(p.element, d)
        this.#writes.releaseInert(p.element, d)
    }

    /**
     * Ends a live hold for a lifecycle event: the handle becomes
     * `invalidated` (a terminal state), reads stop, its riding descendants
     * stop riding, and the node follows the caller's event rule. A
     * `released`/`cancelled` landing is still live under P4-C3, so a
     * normative invalidation (kill switch, abort, cap, removal, support
     * failure) invalidates it too; only normal completion leaves the terminal
     * `released`/`cancelled` state (`finishHold` never calls this).
     */
    invalidateHold(p: Participant): void {
        const hold = p.hold
        if (!hold) {
            // Removal/abort can still find a stale strong-index entry even
            // when the participant's hold pointer has already been cleared.
            this.#frame.release(p)
            return
        }
        // The FrameList owns a strong index for the whole live hold. Release
        // it in the same operation, while p.hold still identifies the hold.
        markInvalidated(hold)
        this.#frame.release(p)
        p.hold = null
        hold.releaseTrack = null
        for (const rider of hold.rides) {
            if (rider.ride === hold) rider.ride = null
            if (rider.drive) this.settle(rider)
        }
        hold.rides.clear()
    }
}
