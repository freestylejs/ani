import type { LayoutReport } from '@freestylejs/ani-layout'
import type { EngineGroup } from '@freestylejs/ani-layout/adapter'

/**
 * The phase of one adapter scope's capture/flush cycle (ARCHITECTURE §7.3).
 *
 * - `idle`: nothing is owed and no flush is queued.
 * - `mount-pending`: a core group was created holding registrations (a mount,
 *   or a scope re-created with its participants); its capture is owed: taken
 *   after every ref of the commit is attached, it gives the first flush
 *   B = A for every participant.
 * - `flush-queued`: a commit queued the scope's one flush for a microtask.
 * - `flushing`: that flush runs.
 */
export type ScopePhase = 'idle' | 'mount-pending' | 'flush-queued' | 'flushing'

/** What the schedule reads from, and asks of, the scope it runs. */
export interface ScheduledScope {
    /** The core group, if one exists. */
    readonly group: EngineGroup | null
    /** A render may capture: a participant is registered or the group exists. */
    readonly capturable: boolean
    /** The core group, created if needed. */
    live(): EngineGroup
}

/**
 * One scope's capture/flush schedule. Renders capture the before-boxes, each
 * commit's layout effects queue one flush per scope, and the rule holds at
 * the one place a flush runs: **a flush never runs without the capture it
 * owes** (a created group's capture is taken immediately before its first
 * flush, whatever queued that flush).
 */
export class FlushSchedule {
    #phase: ScopePhase = 'idle'
    /** A created group's capture, owed and not taken yet. */
    #owesCapture = false
    /**
     * A render touched while a flush was queued, after the commit's layout
     * effects (K14): the open capture holds that commit's before-boxes, so the
     * render's capture is taken after the flush.
     */
    #recapture = false
    /** Bumped when the scope's group is replaced or gone: a queued run is void. */
    #generation = 0
    /**
     * A render of this task captured, and nothing has flushed since: the
     * capture is live until the end of the task, so the other participants'
     * renders share it without asking the group again.
     */
    #captured = false
    /** The change of an `update` runs, which has captured by itself. */
    #updating = false

    constructor(private readonly scope: ScheduledScope) {}

    get phase(): ScopePhase {
        return this.#phase
    }

    /** A core group was created holding registrations: its capture is owed. */
    owe(): void {
        this.#owesCapture = true
        if (this.#phase === 'idle') this.#phase = 'mount-pending'
    }

    /** A render of a participant, group or presence: the before-boxes. */
    touch(): void {
        const queued = this.#phase === 'flush-queued'
        if (queued || this.#phase === 'flushing') this.#recapture = true
        // a first render that knows no participant must not create the
        // scope's empty capture; the first registration's commit owes it
        if (!this.scope.capturable) return
        // a render after the commit's layout effects, before its flush: the
        // open capture holds that commit's before-boxes. Capturing now would
        // refresh it (a time-sliced render took it in an earlier task) with
        // the after-boxes; the flush captures for this render instead (K14)
        if (queued || this.#captured) return
        this.scope.live().capture()
        this.#captured = true
        queueMicrotask(() => {
            this.#captured = false
        })
    }

    /**
     * A commit's layout effect: queues the scope's one flush. An adapter whose
     * page changes in the task it is looked at in says `sameTask`: with no
     * capture of this task there is none, as of elements that were made while
     * they waited for data. The page as it is now is captured, so what changes
     * next in this task moves from here.
     */
    commit(sameTask = false): void {
        this.#recapture = false
        if (this.#phase === 'flush-queued') return
        if (sameTask && !this.#owesCapture && !this.#updating) this.touch()
        this.#phase = 'flush-queued'
        const at = this.#generation
        queueMicrotask(() => this.#run(at))
    }

    /**
     * `update(fn)`: a queued flush runs first with its own capture; the
     * update then captures, commits and flushes by itself, so nothing it
     * queued or owed survives it.
     */
    update(fn: () => void): Promise<LayoutReport> {
        this.#run(this.#generation)
        this.#updating = true
        try {
            const report = this.scope.live().update(fn)
            this.#settle(false)
            return report
        } finally {
            // a throwing update dropped its capture
            this.#captured = false
            this.#updating = false
        }
    }

    /**
     * The scope's group was replaced (`owesCapture`: the new one holds the
     * re-added registrations) or disposed. A queued run is void.
     */
    reset(owesCapture: boolean): void {
        this.#generation += 1
        this.#settle(owesCapture)
    }

    #settle(owesCapture: boolean): void {
        this.#recapture = false
        this.#captured = false
        this.#owesCapture = owesCapture
        this.#phase = owesCapture ? 'mount-pending' : 'idle'
    }

    #run(at: number): void {
        if (at !== this.#generation || this.#phase !== 'flush-queued') return
        const group = this.scope.group
        if (!group) {
            this.#phase = this.#owesCapture ? 'mount-pending' : 'idle'
            return
        }
        this.#phase = 'flushing'
        this.#captured = false
        try {
            if (this.#owesCapture) {
                this.#owesCapture = false
                group.capture()
            }
            void group.flush()
        } finally {
            // a commit inside the flush (a synchronous re-render) queued the next one
            if (this.#phase === 'flushing') this.#phase = 'idle'
        }
        if (this.#recapture) {
            this.#recapture = false
            group.capture()
        }
    }
}
