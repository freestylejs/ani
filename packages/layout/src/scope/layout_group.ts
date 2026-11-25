/**
 * The layout scope: registry, capture epochs, flush, runs and lifecycle
 * (§4, §5.5, §5.6, §9). The public `LayoutGroup`.
 */
import { createLayoutDevChecks } from '../dev'
import {
    adoptAuthored,
    containsFlat,
    flatTree,
    put,
    putAttribute,
    saveInert,
} from '../dom'
import { DEV } from '../env'
import { layoutFault } from '../fault'
import { hasDOM, snapsReferenceBox } from '../feature'
import {
    invalidOptions,
    type LayoutOptions,
    ownsRadius,
    sameTrackOptions,
    validateLayoutOptions,
    validateMotionLayers,
} from '../motion'
import type { SnapReason } from '../plan'
import { createRaf } from '../realize/raf'
import {
    emitDiagnostic,
    hasDiagnosticListeners,
    layoutRuntime,
    nextLayoutRunId,
    nextLayoutScopeId,
    noteDiagnosticBuilt,
    registerRuntimeScope,
    reportCallbackError,
} from '../runtime'
import { trackEndTime } from '../solve'
import type {
    LayoutDriveHandle,
    LayoutGroup,
    LayoutGroupOptions,
    LayoutReport,
} from '../types'
import { NO_WRITES } from './constants'
import { DriveStarter } from './drive/drive_starter'
import { DriveHandles } from './drive/handle'
import { DriveRelease } from './drive/release'
import { ResidualPlanner } from './drive/residual'
import { DriveTake } from './drive/take'
import { Fades } from './execution/fades'
import { FrameList } from './execution/frame_list'
import { FrameStepper } from './execution/frame_stepper'
import { HeldReads } from './execution/held_reads'
import { NativeAnimations } from './execution/native_animations'
import { markInvalidated, Settling } from './execution/settling'
import { Transaction } from './execution/transaction'
import { FlushApply } from './flush/apply'
import { FlushBody } from './flush/body'
import { FlushOutcome } from './flush/outcome'
import { FlushReads } from './flush/reads'
import { ScopeConfig } from './ledger/config'
import { Diagnostics, warn } from './ledger/diagnostics'
import { LeadHistory } from './ledger/leads'
import { Participants } from './ledger/participants'
import { ReadStats } from './ledger/read_stats'
import { RunLedger } from './ledger/runs'
import { OwnedWrites } from './ledger/writes'
import type { Participant } from './model'
import { validateGroupOptions, validateWaapiOptions } from './options'
import { microtask, noop } from './platform'
import { CaptureController } from './read/capture'
import { RootWatch } from './read/root_watch'
import { ReadScratch } from './read/scratch'
import { TreeReader } from './read/tree'
import { fadeEnded, isLiveHold } from './track_math'

export function createLayoutGroup(
    options: LayoutGroupOptions = {}
): LayoutGroup {
    validateGroupOptions(options)
    // the one write-then-read of the engine, outside every flush and frame
    if (hasDOM()) snapsReferenceBox(document)
    const config = new ScopeConfig(options)
    const nativeAnimations = new NativeAnimations()

    const participants = new Participants()
    const readScratch = new ReadScratch()
    const frameList = new FrameList(nativeAnimations, config)
    const writes = new OwnedWrites(
        { put, putAttribute, adoptAuthored, saveInert },
        { at: layoutFault }
    )
    const driveStarter = new DriveStarter(config, writes)
    const leadHistory = new LeadHistory()
    const readStats = new ReadStats()
    const stats = readStats.counts

    /* ─────────────────── diagnostics (§7.2, §9.2) ─────────────────── */

    const diagnostics = new Diagnostics(
        nextLayoutScopeId(),
        {
            hasListeners: hasDiagnosticListeners,
            noteBuilt: noteDiagnosticBuilt,
            emit: emitDiagnostic,
            reportCallbackError,
        },
        readStats,
        { at: (point) => layoutFault(point) },
        {
            isClosed: () => participants.closed,
            get onSnap() {
                return options.onSnap
            },
            maxNodes: config.maxNodes,
            waapi: config.waapi,
        }
    )
    const runLedger = new RunLedger()
    const residualPlanner = new ResidualPlanner(
        config,
        diagnostics,
        runLedger,
        warn
    )
    const settling = new Settling(writes, runLedger, nativeAnimations)
    const fades = new Fades(writes)

    const runtimeScope = {
        snap(): void {
            if (participants.closed) return
            snapToDisabled()
        },
        resume(): void {
            if (participants.closed) return
            rootWatch.sync()
        },
    }
    const unregisterRuntimeScope = registerRuntimeScope(runtimeScope)

    const rootWatch = new RootWatch(participants, { microtask })
    const treeReader = new TreeReader(participants, rootWatch, {
        get Observer() {
            return typeof MutationObserver === 'undefined'
                ? undefined
                : MutationObserver
        },
    })

    const realizer = createRaf(config.clock, {
        read: () => transaction.frameRead(),
        update: (dt) => transaction.frameUpdate(dt),
        commit: () => transaction.frameCommit(),
    })

    const frameStepper = new FrameStepper({
        frame: frameList,
        settling,
        fades,
        writes,
        diagnostics,
        stats,
        clock: config.clock,
        runs: runLedger,
        realizer,
        warn,
    })

    const heldReads = new HeldReads(frameList, participants, stats)

    /* ───────────────────────── flush ───────────────────────── */

    function flush(): Promise<LayoutReport> {
        return transaction.flush(flushBody)
    }

    /* ───────────────────────── lifecycle ───────────────────────── */

    function finishAll(status: 'ended' | 'disposed' | 'disabled'): void {
        const nested = runLedger.deferring
        if (!nested) runLedger.defer()
        try {
            // §5.10: a dispose ends every hold 'disposed'; finish() and the
            // kill switch end them without landing ('invalidated')
            for (const p of frameList.holding) {
                const hold = p.hold
                if (!hold) continue
                if (status === 'disposed') hold.outcome.settle('disposed')
                markInvalidated(hold)
            }
            // every unresolved run reports the cause before its nodes settle,
            // but the report is not observable until the writes below succeed
            for (const run of runLedger.unresolved()) {
                if (run.resolved) continue
                const merged = new Map(
                    run.snapped.map((entry) => [entry.element, entry.reason])
                )
                if (status === 'disabled') {
                    for (const p of run.nodes) {
                        merged.set(p.element, 'disabled')
                    }
                }
                runLedger.resolveRun(
                    run,
                    status,
                    [...merged].map(([element, reason]) => ({
                        element,
                        reason,
                    }))
                )
            }
            if (status === 'disabled') {
                for (const node of frameList.nodes)
                    settling.invalidateHold(node.p)
            }
            // every track jumps to A
            for (const node of frameList.nodes) {
                const d = node.p.drive
                if (!d || d.kind === 'held') continue
                if (d.timeline) d.timeline.done = true
                if (d.track) d.elapsed = trackEndTime(d.track)
                if (d.fade) d.fade.elapsed = d.fade.law.duration
            }
            if (status === 'ended' && !config.waapi) {
                frameStepper.step(null)
                writes.commit()
            }
            if (status === 'disabled') {
                // a crossfade ends as a completed fade: the lead gets its
                // opacity back, the exiting follower is held at 0 until
                // presence removes it
                for (const node of frameList.nodes) {
                    const d = node.p.drive
                    if (d?.fade) {
                        const follower = d.fade.role === 'follower'
                        fades.endFade(node.p)
                        if (follower) d.kind = 'held'
                    }
                }
            } else if (status === 'ended') {
                // F1: `step(null)` above ended every live fade at p = 1; the
                // still-mounted followers must not be settled back to their
                // authored opacity and interactive state (§5.8).
                for (const node of frameList.nodes)
                    fades.holdFinishedFollower(node.p)
            }
            for (const node of frameList.nodes) {
                const d = node.p.drive
                if (!d) continue
                if (status === 'disposed' || d.kind !== 'held')
                    settling.settle(node.p)
            }
            writes.commit()
            frameList.prune()
            realizer.stop()
            stats.tracks = 0
            // §7.2: the kill switch also disarms the scroll listeners;
            // setMode('animate') re-arms them through resume()
            if (status === 'disabled') rootWatch.disarm()
            frameList.releaseAll()
            if (!nested) runLedger.flushDeferred()
        } finally {
            if (!nested) runLedger.undefer()
        }
    }

    /**
     * `setMode('snap')` in this scope (§7.2): every live track finishes at
     * identity with styles restored, holds invalidate, pending reports
     * resolve `'disabled'`. Synchronous; never throws.
     */
    function snapToDisabled(): void {
        readStats.mark()
        diagnostics.setParticipants(participants.connected().length)
        const previous = diagnostics.runId
        let affected: number | null = null
        const movers: {
            readonly participant: Participant
            readonly run: number | null
        }[] = []
        const finished: { element: HTMLElement; reason: SnapReason }[] = []
        for (const node of frameList.nodes) {
            const d = node.p.drive
            if (!d || d.kind === 'held') continue
            const run = d.run
            if (run && !run.done) affected ??= run.id
            // a live drive hold is a mover too, even when its drive is static
            // (a hold taken at rest) or it is landing (P4-C3/P4-C4)
            if (
                d.kind === 'track' ||
                // a finished follower is a held visual layer, not a live
                // mover: the kill switch must not emit a false event for it
                (d.kind === 'follow' &&
                    (d.fade === null || !fadeEnded(d.fade))) ||
                isLiveHold(node.p.hold)
            ) {
                movers.push({ participant: node.p, run: run?.id ?? null })
            }
            finished.push({ element: node.p.element, reason: 'disabled' })
        }
        diagnostics.enterRun(affected)
        try {
            finishAll('disabled')
            for (const mover of movers) {
                const current = diagnostics.enterRun(mover.run ?? affected)
                diagnostics.diagnose('runtime-disabled', 'snap', {
                    element: mover.participant.element,
                    reason: 'disabled',
                })
                diagnostics.restoreRun(current)
            }
            if (movers.length > 0) diagnostics.notifySnaps(finished)
        } catch (error) {
            transaction.abort(
                error,
                affected,
                frameList.nodes.map((node) => node.p)
            )
        } finally {
            diagnostics.restoreRun(previous)
        }
    }

    /**
     * A lifecycle write path outside a flush/frame (§9.2, OPS-04): it either
     * commits its restores or aborts without throwing. Inside a transaction it
     * lets the enclosing boundary own the failure.
     */
    function writeLifecycle(
        work: () => void,
        affected: readonly Participant[]
    ): void {
        const nested = runLedger.deferring
        if (!nested) runLedger.defer()
        try {
            work()
            if (!nested) runLedger.flushDeferred()
        } catch (error) {
            if (nested) throw error
            transaction.abort(
                error,
                runLedger.activeRunId(frameList.nodes),
                affected
            )
        } finally {
            if (!nested) runLedger.undefer()
        }
    }

    function stopParticipantDrive(p: Participant, cancelled: boolean): void {
        const d = p.drive
        if (!d) return
        writeLifecycle(() => {
            writes.discardFor(p.element)
            settling.settle(p, cancelled)
            writes.commit()
            frameList.rebuild()
            stats.tracks = frameList.tracks
            if (
                !frameList.nodes.some(
                    (node) =>
                        node.p.drive !== null && node.p.drive.kind !== 'held'
                )
            ) {
                realizer.stop()
            }
        }, [p])
    }

    /**
     * Unregisters a participant whose element was adopted into another
     * document (§4.6, §7.2 `document-mismatch`).
     */
    function documentMismatch(p: Participant): void {
        participants.remove(p)
        dev?.removed(p.element)
        participants.releaseClaim(p.element)
        rootWatch.dropRoot(p)
        rootWatch.share(p.options, -1)
        rootWatch.sync()
        settling.invalidateHold(p)
        const id = p.options.layoutId
        if (id !== undefined && leadHistory.lead(id) === p) {
            leadHistory.forget(id)
        }
        captureController.forgetCaptured(p)
        stopParticipantDrive(p, true)
        diagnostics.setParticipants(participants.connected().length)
        releaseDeparted(p)
        diagnostics.diagnose('document-mismatch', 'finish', {
            element: p.element,
        })
    }

    function evictAdopted(): void {
        if (!participants.document) return
        for (const p of [...participants.values()]) {
            if (p.element.ownerDocument !== participants.document) {
                documentMismatch(p)
            }
        }
    }

    function resetLayoutKey(p: Participant): void {
        p.keyChanged = true
        p.changed = false
        settling.invalidateHold(p)
        // §5.10 l.961: the restore below is not camera motion. Live holds in
        // the subtree take no camera shift at their next read (a re-layout is
        // still taken in), and a take before the next frame baselines from
        // its own read (5.A R6)
        frameList.markKeyRestored(p)
        for (const q of frameList.holding) {
            if (q === p || !q.hold || !isLiveHold(q.hold)) continue
            for (let a = q.parent; a; a = a.parent) {
                if (a === p) {
                    q.hold.keyRebase = true
                    break
                }
            }
        }
        captureController.forgetCaptured(p)
        stopParticipantDrive(p, true)
        p.lastBox = null
        p.geometry = null
    }

    /**
     * §9.5 Retention: a participant that left is kept by no cache past the
     * flush that consumes its departure. A support pass that holds it can
     * never verify again (the registry no longer yields it), so dropping it
     * at once changes no outcome. The open capture keeps it for that flush
     * (its scroll containers, §5.8), which rebuilds the participant tree and
     * forgets it in the capture scratch. An empty scope keeps none at all.
     */
    function releaseDeparted(p: Participant): void {
        forgetKeyRestored(p)
        readScratch.noteDeparted(p)
        frameList.dropStaleLayers()
        if (participants.size === 0 && !diagnostics.buffering) releaseScratch()
    }

    /**
     * §9.5 (FINAL-J-001): the key-restore bookkeeping (5.A R6) owns no
     * departed participant. Its restore still changed what its registered
     * descendants present until the next frame, so they inherit the mark: a
     * take of one of them still baselines from its own read.
     */
    function forgetKeyRestored(p: Participant): void {
        if (!frameList.unmarkKeyRestored(p)) return
        for (const q of participants.values()) {
            for (let a = q.parent; a; a = a.parent) {
                if (a === p) {
                    frameList.markKeyRestored(q)
                    break
                }
            }
        }
    }

    /** Deletes departed participants from both capture scratch slots. */
    function forgetDeparted(): void {
        frameList.dropStaleLayers()
        readScratch.forgetDeparted()
    }

    /** Drops every scratch and cache reference to participants. */
    function releaseScratch(): void {
        readScratch.release()
        frameList.clearKeyRestored()
        treeReader.invalidate()
        frameList.clearEpochs()
    }

    function validateWaapiNesting(element: HTMLElement): void {
        // the new element's root counts before it is registered
        const known = flatTree(rootWatch.rootsWith(element))
        for (const other of participants.keys()) {
            if (
                other !== element &&
                (containsFlat(other, element, known) ||
                    containsFlat(element, other, known))
            ) {
                throw invalidOptions(
                    'type',
                    DEV
                        ? "the 'waapi' engine animates top-level participants only; a nested participant needs the 'raf' engine."
                        : ''
                )
            }
        }
    }

    /** Development checks (§7.5): never constructed in production. */
    const dev = DEV
        ? createLayoutDevChecks({
              participants: () => participants.connected(),
              isParticipant: (element) =>
                  participants.has(element as HTMLElement),
              heldElements: () =>
                  [...frameList.holding]
                      .filter((p) => isLiveHold(p.hold))
                      .map((p) => p.element),
              captureOpen: (): boolean => captureController.current !== null,
              warn,
              // §7.6: running or held tracks and what layout writes on them
              liveTracks: () =>
                  participants
                      .connected()
                      .filter((p) => p.drive !== null || isLiveHold(p.hold))
                      .map((p) => ({
                          element: p.element,
                          written: p.drive?.written ?? NO_WRITES,
                          inertHeld: (p.drive?.inert ?? null) !== null,
                      })),
          })
        : null

    const captureController: CaptureController = new CaptureController({
        participants,
        config,
        tree: treeReader,
        roots: rootWatch,
        scratch: readScratch,
        reads: readStats,
        diagnostics,
        dev,
        engine: () => frameList.engineState(),
        evict: evictAdopted,
        mismatch: documentMismatch,
        microtask,
    })

    const transaction = new Transaction({
        diagnostics,
        runs: runLedger,
        writes,
        frame: frameList,
        stepper: frameStepper,
        heldReads,
        settling,
        animations: nativeAnimations,
        roots: rootWatch,
        capture: captureController,
        scratch: {
            get holdsDeparted() {
                return readScratch.holdsDeparted
            },
            releaseScratch,
            forgetDeparted,
        },
        reads: readStats,
        stats,
        participants,
        realizer,
        nextLayoutRunId,
    })

    const flushReads = new FlushReads({
        roots: rootWatch,
        participants,
        frame: frameList,
        writes,
        runs: runLedger,
        config,
        history: leadHistory,
        dev,
        diagnostics,
        stats,
    })
    const outcome = new FlushOutcome({
        runtime: layoutRuntime,
        participants,
        runs: runLedger,
        settling,
        config,
        diagnostics,
    })
    const apply = new FlushApply({
        roots: rootWatch,
        history: leadHistory,
        runs: runLedger,
        fades,
        runtime: layoutRuntime,
        heldReads,
        config,
        settling,
        stepper: frameStepper,
        diagnostics,
        starter: driveStarter,
        residualPlanner,
        frame: frameList,
        native: nativeAnimations,
        writes,
        stats,
        realizer,
    })
    const body = new FlushBody({
        participants,
        scratch: readScratch,
        captures: captureController,
        dev,
        frame: frameList,
        settling,
        tree: treeReader,
        diagnostics,
        writes,
        realizer,
        stats,
        config,
        runs: runLedger,
        evict: evictAdopted,
        runtime: layoutRuntime,
        fades,
        warn,
        reads: flushReads,
        outcome,
        apply,
    })
    const flushBody = body.run.bind(body)

    const driveRelease = new DriveRelease({
        transaction,
        stepper: frameStepper,
        heldReads,
        capture: captureController,
        runs: runLedger,
        diagnostics,
        config,
        stats,
        writes,
        realizer,
        warn,
    })

    const driveHandles = new DriveHandles(
        {
            get captureOpen() {
                return captureController.current !== null
            },
            release: driveRelease.release.bind(driveRelease),
        },
        warn
    )

    const driveTake = new DriveTake({
        participants,
        tree: treeReader,
        frame: frameList,
        heldReads,
        settling,
        runs: runLedger,
        writes,
        diagnostics,
        config,
        stats,
        transaction,
        stepper: frameStepper,
        realizer,
        starter: driveStarter,
        residual: residualPlanner,
        handles: driveHandles,
        warn,
    })

    // Keep the root entry-point anchors (R14 / S-14).
    function takeDrive(element: HTMLElement): LayoutDriveHandle {
        return driveTake.take(element)
    }
    const takeCapture = (adopt: boolean): void => captureController.take(adopt)
    const captureAdded = (element: HTMLElement): void =>
        captureController.added(element)

    function updateRegistered(
        p: Participant,
        nextOptions: LayoutOptions
    ): void {
        // only a change that draws another track retargets (§3.3 inv. 5)
        if (!Object.is(p.options.layoutKey, nextOptions.layoutKey)) {
            resetLayoutKey(p)
        } else if (
            !sameTrackOptions(p.options, nextOptions, config.groupMotion)
        ) {
            p.changed = true
        }
        rootWatch.share(p.options, -1)
        rootWatch.share(nextOptions, 1)
        p.options = nextOptions
        p.motion = null
    }

    const group: LayoutGroup = {
        add(element, layoutOptions) {
            validateLayoutOptions(layoutOptions)
            validateMotionLayers([config.groupMotion, layoutOptions?.motion])
            participants.assertDocument(element)
            if (config.waapi) {
                validateWaapiOptions(layoutOptions, config.groupMotion)
                validateWaapiNesting(element)
            }
            if (participants.closed) return noop
            participants.claim(element)
            const nextOptions = layoutOptions ?? {}
            let p = participants.get(element)
            if (p) {
                updateRegistered(p, nextOptions)
            } else {
                p = participants.register(element, nextOptions)
                rootWatch.trackRoot(p)
                rootWatch.share(nextOptions, 1)
                dev?.added(element)
            }
            rootWatch.sync()
            const self = p
            return () => {
                if (self.removed || participants.get(element) !== self) return
                participants.remove(self)
                dev?.removed(element)
                participants.releaseClaim(element)
                rootWatch.dropRoot(self)
                rootWatch.share(self.options, -1)
                rootWatch.sync()
                const id = self.options.layoutId
                if (id !== undefined && leadHistory.lead(id) === self) {
                    // its last presented box, radius and velocity, in view
                    // space as the fresh capture measured them (§5.8); with no
                    // valid measurement nothing is retained
                    const seen =
                        captureController.current &&
                        !captureController.current.aged
                            ? captureController.current
                            : null
                    const box = seen?.rects.get(self)
                    leadHistory.dropLead(id)
                    if (
                        seen &&
                        box &&
                        config.retain > 0 &&
                        element.ownerDocument === participants.document
                    )
                        leadHistory.retain(id, {
                            box,
                            velocity: seen.engine.moving.has(self)
                                ? (seen.engine.rates.get(self) ?? null)
                                : null,
                            radius: ownsRadius(self.options)
                                ? (seen.radius.get(self) ?? null)
                                : null,
                            scrolling: seen.scrolling.get(self) ?? [],
                            until: config.clock.now() + config.retain * 1000,
                        })
                }
                const d = self.drive
                if (d) {
                    // unmount cancels its track (§9): the run reports
                    // 'disposed' if nothing else of it is left
                    writeLifecycle(() => {
                        writes.discardFor(element)
                        settling.settle(self, true)
                        frameList.release(self)
                        writes.commit()
                        frameList.rebuild()
                        stats.tracks = frameList.tracks
                        // unsubscribe once this task's microtasks have run,
                        // unless a flush among them (a handoff) started a run
                        queueMicrotask(() => {
                            if (
                                !frameList.nodes.some(
                                    (node) =>
                                        node.p.drive !== null &&
                                        node.p.drive.kind !== 'held'
                                )
                            ) {
                                realizer.stop()
                            }
                        })
                    }, [self])
                }
                releaseDeparted(self)
            }
        },

        set(element, layoutOptions) {
            validateLayoutOptions(layoutOptions)
            validateMotionLayers([config.groupMotion, layoutOptions?.motion])
            participants.assertDocument(element)
            if (config.waapi) {
                validateWaapiOptions(layoutOptions, config.groupMotion)
                validateWaapiNesting(element)
            }
            const p = participants.get(element)
            if (!p) return
            updateRegistered(p, layoutOptions)
            rootWatch.sync()
        },

        capture: () => takeCapture(true),

        captureAdded,

        flush,

        take: takeDrive,

        update(mutate) {
            takeCapture(false)
            try {
                mutate()
            } catch (error) {
                captureController.abandon()
                throw error
            }
            return flush()
        },

        finish() {
            if (participants.closed) return
            const affected = frameList.nodes.map((node) => node.p)
            try {
                finishAll('ended')
            } catch (error) {
                transaction.abort(
                    error,
                    runLedger.activeRunId(frameList.nodes),
                    affected
                )
            }
        },

        dispose() {
            if (participants.closed) return
            const affected = frameList.nodes.map((node) => node.p)
            try {
                finishAll('disposed')
            } catch (error) {
                transaction.abort(
                    error,
                    runLedger.activeRunId(frameList.nodes),
                    affected
                )
            } finally {
                participants.close()
                unregisterRuntimeScope()
                captureController.discard()
                participants.releaseAll(rootWatch.dropRoot)
                rootWatch.reset()
                try {
                    treeReader.disconnect()
                    dev?.dispose()
                } catch {
                    // disposal still completes
                }
                try {
                    rootWatch.disarm()
                } catch {
                    // disposal still completes
                }
                frameList.clear()
                leadHistory.clear()
                writes.clearRestingStyles()
                runLedger.endTouching()
                releaseScratch()
                stats.tracks = 0
            }
        },

        get disposed() {
            return participants.closed
        },

        get stats() {
            return readStats.snapshot(
                [...participants.values()].filter((p) => isLiveHold(p.hold))
                    .length
            )
        },
    }
    // test-only observation of the measured-jump shortcut; no public export
    Object.defineProperty(group, Symbol.for('ani-layout.keep-shortcut'), {
        value: () => flushReads.usedKeepShortcut,
        enumerable: false,
    })
    return group
}
