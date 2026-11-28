import { type LayoutOptions, ownsRadius } from '../../motion'
import type { Capture, FrameNode, Participant, Retained } from '../model'
import { isLiveHold } from '../track_math'

interface DepartureParticipants {
    get(element: HTMLElement): Participant | undefined
    remove(p: Participant): void
    releaseClaim(element: HTMLElement): void
    readonly document: Document | null
    values(): IterableIterator<Participant>
    connected(): Participant[]
}

interface DepartureRoots {
    dropRoot(p: Participant): void
    share(options: LayoutOptions, sign: 1 | -1): void
    sync(): void
}

interface DepartureDev {
    removed(element: HTMLElement): void
}

interface DepartureHistory {
    lead(id: string): Participant | undefined
    dropLead(id: string): void
    retain(id: string, entry: Retained): void
    forget(id: string): void
}

interface DepartureConfig {
    readonly retain: number
    readonly clock: { now(): number }
}

interface DepartureCapture {
    readonly current: Capture | null
    forgetCaptured(p: Participant): void
}

interface DepartureSettling {
    invalidateHold(p: Participant): void
    settle(p: Participant, cancelled: boolean): void
}

interface DepartureFrame {
    readonly nodes: readonly FrameNode[]
    readonly holding: ReadonlySet<Participant>
    release(p: Participant): void
    rebuild(): void
    readonly tracks: number
    markKeyRestored(p: Participant): void
}

interface DepartureWrites {
    discardFor(element: HTMLElement): void
    commit(): void
}

interface DepartureStats {
    tracks: number
}

interface DepartureRealizer {
    stop(): void
}

interface DepartureRuns {
    readonly deferring: boolean
    defer(): void
    undefer(): boolean
    flushDeferred(): void
    activeRunId(frame: readonly FrameNode[]): number | null
}

interface DepartureTransaction {
    abort(
        error: unknown,
        id: number | null,
        affected: readonly Participant[]
    ): void
}

interface DepartureDiagnostics {
    setParticipants(count: number): void
    diagnose(
        code: 'document-mismatch',
        action: 'finish',
        detail: { readonly element: HTMLElement }
    ): void
}

interface DepartureRetention {
    releaseDeparted(p: Participant): void
}

interface DeparturePorts {
    readonly participants: DepartureParticipants
    readonly roots: DepartureRoots
    readonly dev: DepartureDev | null
    readonly history: DepartureHistory
    readonly config: DepartureConfig
    readonly capture: DepartureCapture
    readonly settling: DepartureSettling
    readonly frame: DepartureFrame
    readonly writes: DepartureWrites
    readonly stats: DepartureStats
    readonly realizer: DepartureRealizer
    readonly runs: DepartureRuns
    readonly transaction: DepartureTransaction
    readonly diagnostics: DepartureDiagnostics
    readonly retention: DepartureRetention
}

/** A participant leaves or restarts its drive, with its cause and its write boundary; owns no value. */
export class Departures {
    readonly #ports: DeparturePorts

    constructor(ports: DeparturePorts) {
        this.#ports = ports
    }

    remove(self: Participant, element: HTMLElement): void {
        if (self.removed || this.#ports.participants.get(element) !== self)
            return
        this.#ports.participants.remove(self)
        this.#ports.dev?.removed(element)
        this.#ports.participants.releaseClaim(element)
        this.#ports.roots.dropRoot(self)
        this.#ports.roots.share(self.options, -1)
        this.#ports.roots.sync()
        const id = self.options.layoutId
        if (id !== undefined && this.#ports.history.lead(id) === self) {
            // its last presented box, radius and velocity, in view
            // space as the fresh capture measured them (§5.8); with no
            // valid measurement nothing is retained
            const seen =
                this.#ports.capture.current && !this.#ports.capture.current.aged
                    ? this.#ports.capture.current
                    : null
            const box = seen?.rects.get(self)
            this.#ports.history.dropLead(id)
            if (
                seen &&
                box &&
                this.#ports.config.retain > 0 &&
                element.ownerDocument === this.#ports.participants.document
            )
                this.#ports.history.retain(id, {
                    box,
                    velocity: seen.engine.moving.has(self)
                        ? (seen.engine.rates.get(self) ?? null)
                        : null,
                    radius: ownsRadius(self.options)
                        ? (seen.radius.get(self) ?? null)
                        : null,
                    scrolling: seen.scrolling.get(self) ?? [],
                    until:
                        this.#ports.config.clock.now() +
                        this.#ports.config.retain * 1000,
                })
        }
        const d = self.drive
        if (d || self.hold) {
            // unmount cancels its track (§9): the run reports
            // 'disposed' if nothing else of it is left
            this.#writeLifecycle(() => {
                this.#ports.writes.discardFor(element)
                this.#ports.settling.invalidateHold(self)
                if (d) this.#ports.settling.settle(self, true)
                this.#ports.writes.commit()
                this.#ports.frame.rebuild()
                this.#ports.stats.tracks = this.#ports.frame.tracks
                // unsubscribe once this task's microtasks have run,
                // unless a flush among them (a handoff) started a run
                queueMicrotask(() => {
                    if (
                        !this.#ports.frame.nodes.some(
                            (node) =>
                                node.p.drive !== null &&
                                node.p.drive.kind !== 'held'
                        )
                    ) {
                        this.#ports.realizer.stop()
                    }
                })
            }, [self])
        }
        this.#ports.retention.releaseDeparted(self)
    }

    /**
     * A lifecycle write path outside a flush/frame (§9.2, OPS-04): it either
     * commits its restores or aborts without throwing. Inside a transaction it
     * lets the enclosing boundary own the failure.
     */
    #writeLifecycle(work: () => void, affected: readonly Participant[]): void {
        const nested = this.#ports.runs.deferring
        if (!nested) this.#ports.runs.defer()
        try {
            work()
            if (!nested) this.#ports.runs.flushDeferred()
        } catch (error) {
            if (nested) throw error
            this.#ports.transaction.abort(
                error,
                this.#ports.runs.activeRunId(this.#ports.frame.nodes),
                affected
            )
        } finally {
            if (!nested) this.#ports.runs.undefer()
        }
    }

    #stopParticipantDrive(p: Participant, cancelled: boolean): void {
        const d = p.drive
        if (!d) return
        this.#writeLifecycle(() => {
            this.#ports.writes.discardFor(p.element)
            this.#ports.settling.settle(p, cancelled)
            this.#ports.writes.commit()
            this.#ports.frame.rebuild()
            this.#ports.stats.tracks = this.#ports.frame.tracks
            if (
                !this.#ports.frame.nodes.some(
                    (node) =>
                        node.p.drive !== null && node.p.drive.kind !== 'held'
                )
            ) {
                this.#ports.realizer.stop()
            }
        }, [p])
    }

    /**
     * Unregisters a participant whose element was adopted into another
     * document (§4.6, §7.2 `document-mismatch`).
     */
    documentMismatch(p: Participant): void {
        this.#ports.participants.remove(p)
        this.#ports.dev?.removed(p.element)
        this.#ports.participants.releaseClaim(p.element)
        this.#ports.roots.dropRoot(p)
        this.#ports.roots.share(p.options, -1)
        this.#ports.roots.sync()
        this.#ports.settling.invalidateHold(p)
        const id = p.options.layoutId
        if (id !== undefined && this.#ports.history.lead(id) === p) {
            this.#ports.history.forget(id)
        }
        this.#ports.capture.forgetCaptured(p)
        this.#stopParticipantDrive(p, true)
        this.#ports.diagnostics.setParticipants(
            this.#ports.participants.connected().length
        )
        this.#ports.retention.releaseDeparted(p)
        this.#ports.diagnostics.diagnose('document-mismatch', 'finish', {
            element: p.element,
        })
    }

    evictAdopted(): void {
        if (!this.#ports.participants.document) return
        for (const p of [...this.#ports.participants.values()]) {
            if (p.element.ownerDocument !== this.#ports.participants.document) {
                this.documentMismatch(p)
            }
        }
    }

    resetKey(p: Participant): void {
        p.keyChanged = true
        p.changed = false
        this.#ports.settling.invalidateHold(p)
        // §5.10 l.961: the restore below is not camera motion. Live holds in
        // the subtree take no camera shift at their next read (a re-layout is
        // still taken in), and a take before the next frame baselines from
        // its own read (5.A R6)
        this.#ports.frame.markKeyRestored(p)
        for (const q of this.#ports.frame.holding) {
            if (q === p || !q.hold || !isLiveHold(q.hold)) continue
            for (let a = q.parent; a; a = a.parent) {
                if (a === p) {
                    q.hold.keyRebase = true
                    break
                }
            }
        }
        this.#ports.capture.forgetCaptured(p)
        this.#stopParticipantDrive(p, true)
        p.lastBox = null
        p.geometry = null
    }
}
