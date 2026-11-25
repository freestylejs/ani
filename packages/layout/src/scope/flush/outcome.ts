import { DEV } from '../../env'
import type { Action, SnapReason } from '../../plan'
import type {
    LayoutDiagnosticAction,
    LayoutDiagnosticCode,
    LayoutReport,
    LayoutRuntime,
} from '../../types'
import { markInvalidated } from '../execution/settling'
import { warn } from '../ledger/diagnostics'
import type { Participant, Run } from '../model'
import { isLiveHold } from '../track_math'
import type { FlushDecision, FlushEntry, FlushReadState } from './pass'
import { staleReports } from './stale'

interface OutcomePorts {
    readonly runtime: { readonly mode: LayoutRuntime['mode'] }
    readonly participants: {
        values(): IterableIterator<Participant>
        get(element: HTMLElement): Participant | undefined
    }
    readonly runs: {
        interrupt(run: Run): void
        unresolved(): Run[]
        resolveRun(
            run: Run,
            status: 'disabled',
            snapped: LayoutReport['snapped']
        ): void
    }
    readonly settling: {
        invalidateHold(p: Participant): void
        settle(p: Participant): void
    }
    readonly config: {
        readonly threshold: number
        readonly maxNodes: number
    }
    readonly diagnostics: {
        readonly subject: object
        diagnose(
            code: LayoutDiagnosticCode,
            action: LayoutDiagnosticAction,
            detail?: {
                readonly element?: HTMLElement
                readonly reason?: SnapReason
                readonly error?: unknown
                readonly springSettleMs?: number | null
            }
        ): void
    }
}

export class FlushOutcome {
    readonly #ports: OutcomePorts

    constructor(ports: OutcomePorts) {
        this.#ports = ports
    }

    evaluate(entry: FlushEntry, read: FlushReadState): FlushDecision {
        const { list, index } = entry.topology
        const { unmeasured, why } = entry.scratch
        // 3. outcome
        const snapped: { element: HTMLElement; reason: SnapReason }[] =
            read.result.snapped.map(({ index: i, reason }) => ({
                element: list[i]!.element,
                reason,
            }))
        let actions: readonly Action[] = read.result.actions
        /** §4.3 gate 1: mode `'snap'` disables every mover of this flush. */
        const disabledMovers: number[] = []
        if (this.#ports.runtime.mode === 'snap') {
            if (read.result.status === 'capped') {
                // the plan capped movers; `'disabled'` precedes `'capped'` (§9.3)
                for (const entry of read.result.snapped) {
                    if (entry.reason === 'capped')
                        disabledMovers.push(entry.index)
                }
            } else {
                read.result.actions.forEach((action, i) => {
                    if (
                        action.kind === 'track' ||
                        action.kind === 'keep' ||
                        action.kind === 'follow'
                    ) {
                        disabledMovers.push(i)
                    }
                })
            }
            if (disabledMovers.length > 0) {
                actions = read.result.actions.map(
                    () => ({ kind: 'none' }) as const
                )
                for (const i of disabledMovers) {
                    const element = list[i]!.element
                    // the earlier status replaces the plan's `capped` entry
                    const was = snapped.findIndex(
                        (entry) =>
                            entry.element === element &&
                            entry.reason === 'capped'
                    )
                    if (was >= 0) snapped.splice(was, 1)
                    snapped.push({ element, reason: 'disabled' })
                }
            }
        }
        const disabled = disabledMovers.length > 0
        const capped = read.result.status === 'capped' && !disabled
        if (capped) {
            // the cap displaces the running tracks: their reports are
            // interrupted, not ended (§9.3, OPS-19)
            for (const p of this.#ports.participants.values()) {
                if (p.drive?.run) this.#ports.runs.interrupt(p.drive.run)
            }
            // P4-C4: a capped flush invalidates every live hold and stops its
            // read; the held node/riders are reported as capped
            for (const p of list) {
                const hold = p.hold
                if (!isLiveHold(hold)) continue
                markInvalidated(hold)
                this.#ports.settling.invalidateHold(p)
                if (p.drive) this.#ports.settling.settle(p)
            }
            for (const p of list) {
                if (!p.ride) continue
                p.ride = null
                if (p.drive) this.#ports.settling.settle(p)
            }
        } else if (disabled) {
            // a flush that meets the kill switch reports its movers disabled
            for (const run of this.#ports.runs.unresolved()) {
                if (run.resolved) continue
                const nodes = [...run.nodes]
                this.#ports.runs.resolveRun(
                    run,
                    'disabled',
                    nodes.map((p) => ({
                        element: p.element,
                        reason: 'disabled' as const,
                    }))
                )
            }
        }
        // a late-registered lead that took a handoff has a valid B (the
        // departing box), whether or not it needs a track: it is measured
        // for the §4.4 report too (N1)
        if (entry.fresh) {
            for (const i of read.result.handoffs.keys()) unmeasured[i] = false
            // a scroll-degraded handoff appears at A/its enter, reported
            // handoff-scroll-active, never stale
            for (const { index } of read.result.degraded)
                unmeasured[index] = false
        }
        /** §4.4: the nodes reported `'stale'`, with the flush's diagnostic code. */
        const staleReportedAt: number[] = []
        if (!capped && read.reduced === 'jump' && !disabled) {
            actions.forEach((action, i) => {
                if (
                    action.kind === 'track' ||
                    action.kind === 'follow' ||
                    action.kind === 'keep'
                ) {
                    snapped.push({
                        element: list[i]!.element,
                        reason: 'reduced',
                    })
                }
            })
            // A new follower keeps its action so the completed fade's
            // endpoint (opacity 0, inert, radius) is applied in this flush;
            // every mover's pose is still `none` (§9.4).
            actions = actions.map((action) =>
                action.kind === 'follow' && action.start
                    ? action
                    : ({ kind: 'none' } as const)
            )
        }
        staleReports(entry, read, snapped, staleReportedAt, this.#ports.config)
        for (const { element, reason } of snapped) {
            if (reason === 'unsupported') {
                const i = index.get(this.#ports.participants.get(element)!)!
                warn(
                    'ANI_DEV_LAYOUT_UNSUPPORTED',
                    element,
                    DEV
                        ? `a participant cannot be animated exactly and snaps (${why[i] ?? 'unsupported'}).`
                        : ''
                )
            } else if (reason === 'capped') {
                warn(
                    'ANI_DEV_LAYOUT_MOVER_CAP',
                    this.#ports.diagnostics.subject,
                    DEV
                        ? `more than ${this.#ports.config.maxNodes} visible participants moved at once; the change snaps. Raise maxNodes or narrow the scope.`
                        : ''
                )
            } else if (reason === 'stale') {
                warn(
                    'ANI_DEV_LAYOUT_STALE',
                    this.#ports.diagnostics.subject,
                    DEV
                        ? 'no valid measurement of what was presented (capture-less or aged flush), so participants that moved appear at their new layout without motion. Call capture() (or update()) in the task that changes the DOM.'
                        : ''
                )
            }
        }

        this.#diagnose(
            entry,
            read,
            snapped,
            disabledMovers,
            disabled,
            capped,
            staleReportedAt
        )

        return { snapped, actions, disabled }
    }

    #diagnose(
        entry: Pick<FlushEntry, 'cap'> & {
            readonly topology: Pick<FlushEntry['topology'], 'list' | 'index'>
        },
        read: Pick<FlushReadState, 'result'>,
        snapped: FlushDecision['snapped'],
        disabledMovers: readonly number[],
        disabled: boolean,
        capped: boolean,
        staleReportedAt: readonly number[]
    ): void {
        const { list, index } = entry.topology
        // diagnostics: the same degradations, typed and versioned (§7.2)
        const springTimeouts = new Set<number>()
        for (const warning of read.result.warnings) {
            if (warning.kind !== 'spring-timeout') continue
            springTimeouts.add(warning.index)
            this.#ports.diagnostics.diagnose('spring-timeout', 'snap', {
                element: list[warning.index]!.element,
                reason: 'unsupported',
                springSettleMs: warning.settleMs,
            })
        }
        for (const { element, reason } of snapped) {
            if (reason !== 'unsupported') continue
            const i = index.get(this.#ports.participants.get(element)!)!
            if (springTimeouts.has(i)) continue
            this.#ports.diagnostics.diagnose('unsupported-geometry', 'snap', {
                element,
                reason,
            })
        }
        if (capped && read.result.status === 'capped') {
            this.#ports.diagnostics.diagnose('mover-cap', 'snap')
        }
        for (const i of disabledMovers) {
            this.#ports.diagnostics.diagnose('runtime-disabled', 'snap', {
                element: list[i]!.element,
                reason: 'disabled',
            })
        }
        for (const { index: i, reason } of read.result.degraded) {
            if (disabled) continue
            // §5.8, §8: a degradation, not a snap; focus in the exiting
            // follower skips the pair's crossfade, nothing is moved. The
            // usual cause is a clicked trigger that is itself the departing
            // shared element, so the silent no-motion is worth one warning.
            if (reason === 'focus-in-follower') {
                warn(
                    'ANI_DEV_LAYOUT_FOCUS_IN_FOLLOWER',
                    list[i]!.element,
                    DEV
                        ? 'focus is inside the departing element of a layoutId handoff, so the pair does not animate (§8): the new element appears in place. Move focus out of it in the same commit (for example into the new element, from a layout effect).'
                        : ''
                )
            }
            this.#ports.diagnostics.diagnose(
                reason,
                reason === 'focus-in-follower' ? 'none' : 'enter',
                {
                    element: list[i]!.element,
                }
            )
        }
        if (staleReportedAt.length > 0) {
            const code: LayoutDiagnosticCode | null =
                entry.cap === null || entry.cap.capped
                    ? 'capture-less-flush'
                    : entry.cap.aged
                      ? 'capture-aged'
                      : 'capture-less-flush'
            for (const i of staleReportedAt) {
                this.#ports.diagnostics.diagnose(code, 'snap', {
                    element: list[i]!.element,
                    reason: 'stale',
                })
            }
        } else if (entry.cap === null || entry.cap.capped || entry.cap.aged) {
            this.#ports.diagnostics.diagnose(
                entry.cap === null || entry.cap.capped
                    ? 'capture-less-flush'
                    : 'capture-aged',
                'snap'
            )
        }
    }
}
