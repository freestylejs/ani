/**
 * The layout scope: registry, capture epochs, flush, runs and lifecycle
 * (§4, §5.5, §5.6, §9). The public `LayoutGroup`.
 */
import { createLayoutDevChecks } from '../dev'
import { adoptAuthored, put, putAttribute, saveInert } from '../dom'
import { DEV } from '../env'
import { layoutFault } from '../fault'
import { hasDOM, snapsReferenceBox } from '../feature'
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
import type {
    LayoutDriveHandle,
    LayoutGroup,
    LayoutGroupOptions,
    LayoutReport,
} from '../types'
import { NO_WRITES } from './constants'
import { DriveStarter } from './drive/drive_starter'
import { DriveHandles } from './drive/handle'
import { Promotion } from './drive/promotion'
import { DriveRelease } from './drive/release'
import { ResidualPlanner } from './drive/residual'
import { DriveTake } from './drive/take'
import { Fades } from './execution/fades'
import { FrameList } from './execution/frame_list'
import { FrameStepper } from './execution/frame_stepper'
import { HeldReads } from './execution/held_reads'
import { NativeAnimations } from './execution/native_animations'
import { Settling } from './execution/settling'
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
import { Departures } from './lifecycle/departures'
import { ScopeDisposal } from './lifecycle/disposal'
import { ScopeEnding } from './lifecycle/ending'
import { Registration } from './lifecycle/registration'
import { ScratchRetention } from './lifecycle/retention'
import { validateGroupOptions } from './options'
import { microtask } from './platform'
import { CaptureController } from './read/capture'
import { RootWatch } from './read/root_watch'
import { ReadScratch } from './read/scratch'
import { TreeReader } from './read/tree'
import { isLiveHold } from './track_math'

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
    const promotion = new Promotion(config, writes)
    const driveStarter = new DriveStarter(config, writes, promotion)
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
    const settling = new Settling(
        writes,
        runLedger,
        nativeAnimations,
        frameList
    )
    const fades = new Fades(writes)

    const runtimeScope = {
        snap(): void {
            if (participants.closed) return
            ending.snapToDisabled()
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
        promotion,
        diagnostics,
        stats,
        clock: config.clock,
        runs: runLedger,
        realizer,
        warn,
    })

    const heldReads = new HeldReads(frameList, participants, stats)
    const retention = new ScratchRetention({
        participants,
        frame: frameList,
        scratch: readScratch,
        tree: treeReader,
        diagnostics,
    })

    /* ───────────────────────── flush ───────────────────────── */

    function flush(): Promise<LayoutReport> {
        return transaction.flush(flushBody)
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
        history: leadHistory,
        scratch: readScratch,
        reads: readStats,
        diagnostics,
        dev,
        engine: () => frameList.engineState(),
        evict: () => departures.evictAdopted(),
        mismatch: (p) => departures.documentMismatch(p),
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
            releaseScratch: retention.releaseScratch.bind(retention),
            forgetDeparted: retention.forgetDeparted.bind(retention),
        },
        reads: readStats,
        stats,
        participants,
        realizer,
        nextLayoutRunId,
    })

    const departures = new Departures({
        participants,
        roots: rootWatch,
        dev,
        history: leadHistory,
        config,
        capture: captureController,
        settling,
        frame: frameList,
        writes,
        stats,
        realizer,
        runs: runLedger,
        transaction,
        diagnostics,
        retention,
    })
    const registration = new Registration({
        participants,
        roots: rootWatch,
        config,
        dev,
        departures,
    })

    const ending = new ScopeEnding({
        participants,
        frame: frameList,
        runs: runLedger,
        writes,
        settling,
        fades,
        stepper: frameStepper,
        realizer,
        config,
        diagnostics,
        reads: readStats,
        stats,
        roots: rootWatch,
        transaction,
    })

    const disposal = new ScopeDisposal({
        participants,
        roots: rootWatch,
        tree: treeReader,
        dev,
        capture: captureController,
        frame: frameList,
        history: leadHistory,
        writes,
        runs: runLedger,
        retention,
        stats,
        unregister: unregisterRuntimeScope,
        ending,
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
        evict: departures.evictAdopted.bind(departures),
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

    const group: LayoutGroup = {
        add(element, layoutOptions) {
            return registration.add(element, layoutOptions)
        },

        set(element, layoutOptions) {
            registration.set(element, layoutOptions)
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
            ending.finish()
        },

        dispose() {
            disposal.dispose()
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
