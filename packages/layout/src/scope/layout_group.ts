/**
 * The layout scope: registry, capture epochs, flush, runs and lifecycle
 * (§4, §5.5, §5.6, §9). The public `LayoutGroup`.
 */
import { createLayoutDevChecks } from '../dev'
import {
    adoptAuthored,
    borderSize,
    containsFlat,
    flatTree,
    OPACITY_PROPERTIES,
    put,
    putAttribute,
    RADIUS_PROPERTIES,
    saveInert,
} from '../dom'
import { originVelocity } from '../drawn_velocity'
import { DEV } from '../env'
import { layoutFault } from '../fault'
import { hasDOM, knownTransformAnchoring, snapsReferenceBox } from '../feature'
import { type Box, invert, mapBox, type Pose, still } from '../geometry'
import { HOLD_SIZE_TOL, type TimeOrigin } from '../held_size'
import { type ScreenBoundInput, screenBound, staleReported } from '../measure'
import {
    invalidOptions,
    type LayoutOptions,
    ownsRadius,
    sameTrackOptions,
    validateLayoutOptions,
    validateMotionLayers,
} from '../motion'
import {
    type Action,
    moved,
    resolveLayoutStatus,
    type SnapReason,
} from '../plan'
import { exitingPresence } from '../presence_link'
import { createRaf } from '../realize/raf'
import { play } from '../realize/waapi'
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
import {
    type BoxVelocity,
    createTrack,
    drawnBoxes,
    INSTANT_LAW,
    type RadiusBlend,
    type SolveNode,
    solve,
    type Track,
    type TrackLaw,
    trackEnded,
    trackEndTime,
    trackOrigin,
    ZERO_VELOCITY,
} from '../solve'
import type {
    LayoutDiagnosticCode,
    LayoutDriveHandle,
    LayoutDriveResult,
    LayoutGroup,
    LayoutGroupOptions,
    LayoutReport,
} from '../types'
import {
    HOLD_ORIGIN_TOL,
    IDENTITY_POSE,
    NO_ANCESTRY,
    NO_WRITES,
} from './constants'
import { DriveStarter } from './drive/drive_starter'
import { DriveHandles } from './drive/handle'
import { DriveRelease } from './drive/release'
import { ResidualPlanner } from './drive/residual'
import { DriveTake } from './drive/take'
import { Fades } from './execution/fades'
import { FrameList } from './execution/frame_list'
import { FrameStepper } from './execution/frame_stepper'
import { alignNestedFades, HeldReads } from './execution/held_reads'
import { NativeAnimations } from './execution/native_animations'
import { markInvalidated, Settling } from './execution/settling'
import { Transaction } from './execution/transaction'
import { FlushBody } from './flush/body'
import type { FlushEntry } from './flush/pass'
import { FlushReads } from './flush/reads'
import { ScopeConfig } from './ledger/config'
import { Diagnostics, warn } from './ledger/diagnostics'
import { LeadHistory } from './ledger/leads'
import { Participants } from './ledger/participants'
import { ReadStats } from './ledger/read_stats'
import { RunLedger } from './ledger/runs'
import { OwnedWrites } from './ledger/writes'
import type {
    Drive,
    DriveHold,
    FrameNode,
    Geometry,
    Ghost,
    Matrix,
    Participant,
    Run,
    Timeline,
} from './model'
import { validateGroupOptions, validateWaapiOptions } from './options'
import { microtask, noop } from './platform'
import { CaptureController } from './read/capture'
import { RootWatch } from './read/root_watch'
import { ReadScratch } from './read/scratch'
import { TreeReader } from './read/tree'
import { resolved } from './report'
import {
    currentFadeOpacity,
    fadeEnded,
    format,
    isLiveHold,
    keptGeometry,
    rebased,
    runs,
    translated,
} from './track_math'

function now(): number {
    return typeof performance === 'undefined' ? Date.now() : performance.now()
}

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

    /* ───────────────────────── WAAPI (§10) ───────────────────────── */

    /**
     * One animation per track that does not have one: from the track's start
     * pose to the authored translate, keeping the running ones.
     */
    function playTracks(): void {
        // §4.5: every WAAPI track starts from rest at this flush (§10)
        const origin = now()
        let settled = false
        for (const node of frameList.nodes) {
            const p = node.p
            const d = p.drive
            if (d?.kind !== 'track' || !d.track) continue
            if (nativeAnimations.get(p)?.track === d.track) continue
            nativeAnimations.stop(p)
            const track = d.track
            if (trackEnded(track, d.elapsed)) {
                // A zero-delay timing jump is already at A. Do not create a
                // paused native animation that would need another frame.
                settling.settle(p)
                settled = true
                continue
            }
            // the WAAPI engine rejects springs at validation (§10)
            const law = track.law as Extract<TrackLaw, { kind: 'timing' }>
            const start = drawnBoxes(
                frameList.solveNodes([{ ...node, parent: -1 }])
            )[0]!
            const a = node.geometry.a
            const au = d.authored
            const animation = play(
                p.element,
                {
                    from: [start.x - a.x + au.tx, start.y - a.y + au.ty],
                    to: [au.tx, au.ty],
                    duration: law.duration,
                    delay: track.delay,
                    curve: law.curve,
                    // §11.4 S2: where a transform moves the scroll anchor
                    noAnchor:
                        knownTransformAnchoring(p.element.ownerDocument) ===
                        true,
                    origin,
                },
                () => {
                    if (nativeAnimations.get(p)?.animation !== animation) return
                    d.elapsed = trackEndTime(track)
                    settling.settle(p)
                    writes.commit()
                    frameList.prune()
                    stats.tracks = nativeAnimations.count
                }
            )
            nativeAnimations.adopt(p, animation, track)
        }
        if (settled) {
            writes.commit()
            frameList.prune()
        }
        stats.tracks = nativeAnimations.count
    }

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

    function flushFrom(entry: FlushEntry): Promise<LayoutReport> {
        const read = flushReads.readAndPlan(entry)
        if (read === null) return resolved('no-change')
        const { list, parents, index, tree } = entry.topology
        const { rects, offsets, geometry, unmeasured, why } = entry.scratch
        // H18-B's ghost is needed only when a nested kept track actually reads
        // a pose timeline; solving the whole frame eagerly costs every flush.
        let drawnNodes: SolveNode[] | null = null
        // 3. outcome
        const snapped: { element: HTMLElement; reason: SnapReason }[] =
            read.result.snapped.map(({ index: i, reason }) => ({
                element: list[i]!.element,
                reason,
            }))
        let actions: readonly Action[] = read.result.actions
        /** §4.3 gate 1: mode `'snap'` disables every mover of this flush. */
        const disabledMovers: number[] = []
        if (layoutRuntime.mode === 'snap') {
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
            for (const p of participants.values()) {
                if (p.drive?.run) runLedger.interrupt(p.drive.run)
            }
            // P4-C4: a capped flush invalidates every live hold and stops its
            // read; the held node/riders are reported as capped
            for (const p of list) {
                const hold = p.hold
                if (!isLiveHold(hold)) continue
                markInvalidated(hold)
                settling.invalidateHold(p)
                if (p.drive) settling.settle(p)
            }
            for (const p of list) {
                if (!p.ride) continue
                p.ride = null
                if (p.drive) settling.settle(p)
            }
        } else if (disabled) {
            // a flush that meets the kill switch reports its movers disabled
            for (const run of runLedger.unresolved()) {
                if (run.resolved) continue
                const nodes = [...run.nodes]
                runLedger.resolveRun(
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
        const lastBoxes = read.stale ? entry.scratch.lastBoxes : null
        const lastGeometry = read.stale ? entry.scratch.lastGeometry : null
        const lastParent = read.stale ? entry.scratch.lastParent : null
        const bounds = entry.scratch.bounds
        /** The last known box of an undriven node (§4.4). */
        const lastKnownOf = (i: number): Box | null =>
            (entry.fresh ? null : entry.cap?.rects.get(list[i]!)) ??
            lastBoxes?.[i] ??
            null
        /**
         * `β_π` (§4.4): how far the parent participant's local frame moved
         * on screen. A driven parent's own `β`; an undriven parent's box
         * displacement on any edge between its last known box and its A
         * (Infinity with none); 0 at the top level.
         */
        const frameOf = (i: number): number => {
            const k = parents[i]!
            if (k < 0) return 0
            if (runs(list[k]!.drive)) return boundOf(k)
            const from = lastKnownOf(k)
            if (!from) return Number.POSITIVE_INFINITY
            const to = geometry[k]?.a ?? rects[k]!
            return Math.max(
                Math.abs(to.x - from.x),
                Math.abs(to.y - from.y),
                Math.abs(to.x + to.w - from.x - from.w),
                Math.abs(to.y + to.h - from.y - from.h)
            )
        }
        /**
         * `β` of a driven node (§4.4), top-down: `β_π` plus the bound from
         * the change of its layout box in its parent participant's local
         * frame since the previous flush, its own pose scale and origin, and
         * the parent's raw rect and layout sizes at this flush. Infinity when
         * an input is unknown (a new or reparented node, an unmeasured
         * parent).
         */
        const boundOf = (i: number): number => {
            const known = bounds[i]
            if (known !== undefined) return known
            const value = ownBound(i)
            bounds[i] = value
            return value
        }
        const ownBound = (i: number): number => {
            const p = list[i]!
            const parent = parents[i]!
            const was = lastGeometry?.[i]
            const g = geometry[i]
            const parentNow = parent >= 0 ? list[parent]! : null
            if (!g || !was || lastParent?.[i] !== parentNow) {
                return Number.POSITIVE_INFINITY
            }
            /** The node's CSS box relative to its parent's, in its parent's local frame. */
            const local = (own: Geometry, of: Geometry | null): Box => {
                const css = mapBox(invert(own.inner), own.box)
                if (!of) return css
                const base = mapBox(invert(of.inner), of.box)
                return {
                    x: css.x - base.x,
                    y: css.y - base.y,
                    w: css.w,
                    h: css.h,
                }
            }
            const gp = parent >= 0 ? geometry[parent] : null
            const wasParent = parent >= 0 ? lastGeometry![parent] : null
            if (parent >= 0 && (!gp || !wasParent)) {
                return Number.POSITIVE_INFINITY
            }
            const now = local(g, gp ?? null)
            const then = local(was, wasParent ?? null)
            const pose = read.engine.poses.get(p) ?? IDENTITY_POSE
            let parentInput: ScreenBoundInput['parent'] = null
            if (parent >= 0) {
                const [ow, oh] = offsets[parent]!
                const exact =
                    ow > 1 && oh > 1 ? null : borderSize(read.styleOf(parent))
                parentInput = {
                    rect: { w: rects[parent]!.w, h: rects[parent]!.h },
                    size: {
                        w: ow > 1 ? ow - 1 : (exact?.[0] ?? 0),
                        h: oh > 1 ? oh - 1 : (exact?.[1] ?? 0),
                    },
                }
            }
            return screenBound({
                change: {
                    x: now.x - then.x,
                    y: now.y - then.y,
                    w: now.w - then.w,
                    h: now.h - then.h,
                },
                pose: { sx: pose.sx, sy: pose.sy },
                origin: { fx: g.fx, fy: g.fy },
                parent: parentInput,
                frame: frameOf(i),
            })
        }

        if (read.stale) {
            // §4.4: every node without a valid B that may have jumped is
            // reported, once
            const reported = list.map(() => false)
            const already = new Set(snapped.map((s) => s.element))
            read.result.actions.forEach((action, i) => {
                const p = list[i]!
                const node = read.nodes[i]!
                if (!unmeasured[i] || already.has(p.element) || node.skip)
                    return
                const r = read.reexpress[i]
                if (action.kind === 'keep') {
                    reported[i] = staleReported(
                        {
                            driven: true,
                            a: node.a,
                            lastKnown: null,
                            bound: r ? boundOf(i) : Number.POSITIVE_INFINITY,
                            translationExact: r?.exact ?? false,
                        },
                        config.threshold,
                        () => 0
                    )
                } else if (action.kind !== 'follow') {
                    reported[i] = staleReported(
                        {
                            driven: false,
                            a: node.a,
                            // the aged capture's box; with a fresh capture
                            // this node is judged as if it had none
                            lastKnown: lastKnownOf(i),
                            bound: 0,
                            translationExact: true,
                        },
                        config.threshold,
                        (from, to) =>
                            moved(from, to, {
                                mode: node.mode,
                                anchor: null,
                                fx: node.fx,
                                fy: node.fy,
                            })
                    )
                }
            })
            // a continuing crossfade follower is drawn at its lead
            read.result.actions.forEach((action, i) => {
                if (
                    action.kind === 'follow' &&
                    !already.has(list[i]!.element) &&
                    reported[action.lead]
                ) {
                    reported[i] = true
                }
            })
            list.forEach((p, i) => {
                if (!reported[i]) return
                staleReportedAt.push(i)
                snapped.push({ element: p.element, reason: 'stale' })
            })
        }
        for (const { element, reason } of snapped) {
            if (reason === 'unsupported') {
                const i = index.get(participants.get(element)!)!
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
                    diagnostics.subject,
                    DEV
                        ? `more than ${config.maxNodes} visible participants moved at once; the change snaps. Raise maxNodes or narrow the scope.`
                        : ''
                )
            } else if (reason === 'stale') {
                warn(
                    'ANI_DEV_LAYOUT_STALE',
                    diagnostics.subject,
                    DEV
                        ? 'no valid measurement of what was presented (capture-less or aged flush), so participants that moved appear at their new layout without motion. Call capture() (or update()) in the task that changes the DOM.'
                        : ''
                )
            }
        }

        // diagnostics: the same degradations, typed and versioned (§7.2)
        const springTimeouts = new Set<number>()
        for (const warning of read.result.warnings) {
            if (warning.kind !== 'spring-timeout') continue
            springTimeouts.add(warning.index)
            diagnostics.diagnose('spring-timeout', 'snap', {
                element: list[warning.index]!.element,
                reason: 'unsupported',
                springSettleMs: warning.settleMs,
            })
        }
        for (const { element, reason } of snapped) {
            if (reason !== 'unsupported') continue
            const i = index.get(participants.get(element)!)!
            if (springTimeouts.has(i)) continue
            diagnostics.diagnose('unsupported-geometry', 'snap', {
                element,
                reason,
            })
        }
        if (capped && read.result.status === 'capped') {
            diagnostics.diagnose('mover-cap', 'snap')
        }
        for (const i of disabledMovers) {
            diagnostics.diagnose('runtime-disabled', 'snap', {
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
            diagnostics.diagnose(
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
                diagnostics.diagnose(code, 'snap', {
                    element: list[i]!.element,
                    reason: 'stale',
                })
            }
        } else if (entry.cap === null || entry.cap.capped || entry.cap.aged) {
            diagnostics.diagnose(
                entry.cap === null || entry.cap.capped
                    ? 'capture-less-flush'
                    : 'capture-aged',
                'snap'
            )
        }

        // 4. apply: every write happens after every read
        let run: Run | null = null
        let promise: Promise<LayoutReport> | null = null
        if (actions.some((a) => a.kind === 'track')) {
            promise = new Promise<LayoutReport>((resolve) => {
                const created: Run = {
                    id: entry.id,
                    nodes: new Set(),
                    all: new Set(),
                    snapped,
                    resolve,
                    done: false,
                    resolved: false,
                    pending: null,
                }
                runLedger.track(created)
                run = created
            })
        }
        const startDrive = (
            p: Participant,
            kind: Drive['kind'],
            g: Geometry,
            properties: readonly string[]
        ): Drive =>
            driveStarter.ensure(
                p,
                kind,
                g,
                properties,
                read.reduced,
                read.anchorFallback && !config.waapi
            )

        // Radius handoff state comes from B's radii, measured by the fresh
        // capture, or from a retained removed lead (§4.1, §5.8, §5.9).
        const radiusBlendFrom = new Map<
            number,
            Pick<RadiusBlend, 'from' | 'to'>
        >()
        if (rootWatch.sharedCount > 0)
            actions.forEach((action, i) => {
                if (action.kind !== 'track' || !ownsRadius(list[i]!.options))
                    return
                const target = geometry[i]?.radius
                if (!target) return
                let source: readonly number[] | null = null
                if (action.handoffFrom !== undefined) {
                    if (action.handoffFrom >= 0) {
                        const previous = list[action.handoffFrom]!
                        if (!ownsRadius(previous.options)) return
                        source = entry.fresh?.radius.get(previous) ?? null
                    } else {
                        const id = list[i]!.options.layoutId
                        source =
                            id === undefined
                                ? null
                                : (leadHistory.retained(id)?.radius ?? null)
                    }
                } else if (list[i]!.drive?.radiusBlend) {
                    // A retarget of a running blend starts from what is painted.
                    source = entry.fresh?.radius.get(list[i]!) ?? null
                }
                if (!source) return
                radiusBlendFrom.set(i, { from: source, to: target })
            })

        // A pair that reverses mid-crossfade swaps roles. Sample both
        // layers before any drive is mutated so neither opacity pops (§5.6).
        const fadeFrom = new Map<
            number,
            { readonly lead: number; readonly follower: number }
        >()
        if (rootWatch.sharedCount > 0)
            actions.forEach((action, i) => {
                if (action.kind !== 'track' || !action.fadeLead) return
                const leadFade = list[i]!.drive?.fade
                if (leadFade?.role !== 'follower' || fadeEnded(leadFade)) return
                const followerIndex = actions.findIndex(
                    (candidate) =>
                        candidate.kind === 'follow' &&
                        candidate.start &&
                        candidate.lead === i
                )
                const followerFade =
                    followerIndex >= 0 ? list[followerIndex]!.drive?.fade : null
                fadeFrom.set(i, {
                    lead: currentFadeOpacity(leadFade),
                    follower:
                        followerFade?.role === 'lead' &&
                        !fadeEnded(followerFade)
                            ? currentFadeOpacity(followerFade)
                            : 1,
                })
            })

        /**
         * Kept tracks under a participant ancestor that keep their pose
         * timeline (§5.7 path 1; §4.4, whose pose stays relative to its
         * layout box): their poses are read from one ghost of the frame as
         * drawn at t_k, holding only the nodes those poses depend on.
         */
        const timelines = new Map<number, Timeline>()
        if (actions.some((action) => action.kind === 'keep')) {
            const drawnIndex = new Map<Participant, number>()
            entry.drawnFrame.forEach((node, j) => drawnIndex.set(node.p, j))
            const wanted: [number, number][] = []
            actions.forEach((action, i) => {
                const d = list[i]!.drive
                if (
                    action.kind !== 'keep' ||
                    parents[i]! < 0 ||
                    !d ||
                    d.timeline ||
                    !runs(d) ||
                    (read.reexpress[i]?.path === 'translate' && !unmeasured[i])
                ) {
                    return
                }
                const j = drawnIndex.get(list[i]!)
                if (j !== undefined) wanted.push([i, j])
            })
            if (wanted.length > 0) {
                const ghostNodes = (drawnNodes ??= frameList.solveNodes(
                    entry.drawnFrame
                ))
                const closure = (j: number, into: Set<number>): void => {
                    for (let k = j; k >= 0 && !into.has(k); ) {
                        into.add(k)
                        const lead = ghostNodes[k]!.follow
                        if (lead >= 0) closure(lead, into)
                        k = ghostNodes[k]!.parent
                    }
                }
                const all = new Set<number>()
                for (const [, j] of wanted) closure(j, all)
                const order = [...all].sort((a, b) => a - b)
                const slot = new Map<number, number>()
                order.forEach((j, k) => slot.set(j, k))
                const ghost: Ghost = {
                    nodes: order.map((j) => {
                        const n = ghostNodes[j]!
                        return {
                            ...n,
                            parent: n.parent >= 0 ? slot.get(n.parent)! : -1,
                            follow: n.follow >= 0 ? slot.get(n.follow)! : -1,
                            layers:
                                n.layers?.map((layer) => ({
                                    at: slot.get(layer.at)!,
                                    map: layer.map,
                                })) ?? null,
                            fade: null,
                            radius: null,
                            radiusBlend: null,
                            posed: null,
                        }
                    }),
                    timelines: order.map((j) => entry.drawnState[j]!.timeline),
                    elapsed: order.map((j) => ghostNodes[j]!.elapsed),
                    origins: order.map((j) => entry.drawnState[j]!.origin),
                    solved: null,
                }
                for (const [i, j] of wanted) {
                    const deps = new Set<number>()
                    closure(j, deps)
                    const g = entry.drawnFrame[j]!.geometry
                    timelines.set(i, {
                        ghost,
                        at: slot.get(j)!,
                        ox: g.ox,
                        oy: g.oy,
                        deps: [...deps].map((k) => slot.get(k)!),
                        done: false,
                    })
                }
            }
        }

        // §8: a pair skipped for focus is not coupled, even when one of its
        // nodes is static under a moving ancestor and does not settle here.
        // A held old follower that is now the lead is settled, not left at
        // opacity 0 and the follower pose (H12-03).
        /**
         * H18-B: a nested kept track whose participant ancestor is re-planned
         * in this flush must keep its own visual track, not its relative pose
         * timeline: the ancestor's own pose changes going forward (a height
         * retarget), so the child is counter-projected through the new parent
         * map. `visualKeeps` marks those nodes.
         */
        const visualKeeps = new Set<number>()
        const replanned = list.map(() => false)
        list.forEach((_, i) => {
            const parent = parents[i]!
            replanned[i] =
                parent >= 0 &&
                (replanned[parent] === true ||
                    actions[parent]!.kind === 'track' ||
                    actions[parent]!.kind === 'follow')
        })
        const focusSettled = new Set<Participant>()
        const planFocus = new Set<number>()
        for (const degraded of read.result.degraded) {
            if (degraded.reason === 'focus-in-follower')
                planFocus.add(degraded.index)
        }
        /**
         * H12-04/C5: focus inside a **continuing** live or held follower.
         * Keeping the follower interactive while its fade runs — or after it
         * ends, invisible at opacity 0 — creates the duplicate target §8
         * forbids. End the pair here: restore both opacities, release the
         * presence hold and the authored `inert`, emit the diagnostic, and
         * let presence alone draw the follower. The follower's action is
         * skipped below; the lead's position track may continue to A.
         */
        for (const p of read.focusChain === null ? [] : list) {
            const d = p.drive
            const id = p.options.layoutId
            if (!d || id === undefined || !read.focusChain?.has(p.element))
                continue
            if (planFocus.has(index.get(p)!)) continue
            const leadIndex = read.result.leads.get(id)
            if (leadIndex === undefined || !d.lead) continue
            if (index.get(d.lead) !== leadIndex) continue
            if (
                !(d.kind === 'follow' && d.fade?.role === 'follower') &&
                d.kind !== 'held'
            ) {
                continue
            }
            const leadDrive = d.lead.drive
            if (leadDrive?.fade?.role === 'lead') fades.dropCrossfade(d.lead)
            diagnostics.diagnose('focus-in-follower', 'none', {
                element: p.element,
            })
            focusSettled.add(p)
            settling.settle(p)
        }

        const dropFocus = (p: Participant): void => {
            const d = p.drive
            if (d?.kind === 'held') {
                focusSettled.add(p)
                settling.settle(p)
                return
            }
            fades.dropCrossfade(p)
        }
        for (const degraded of read.result.degraded) {
            if (degraded.reason !== 'focus-in-follower') continue
            const follower = list[degraded.index]!
            dropFocus(follower)
            const id = follower.options.layoutId
            const lead =
                id === undefined ? undefined : read.result.leads.get(id)
            if (lead !== undefined && lead !== degraded.index)
                dropFocus(list[lead]!)
        }

        /**
         * §5.10: a held node and every descendant participant riding its
         * inherited displacement stay outside the normal plan. Their origin
         * channels are the hold's (or its release path); a flush updates A,
         * the size target and the options, never the held point.
         */
        const holdAncestor = (p: Participant): DriveHold | null => {
            for (let a = p.parent; a; a = a.parent) {
                const h = a.hold
                if (h !== null && isLiveHold(h)) {
                    return h
                }
            }
            return null
        }
        const liveHoldOf = (p: Participant): DriveHold | null => {
            const h = p.hold
            return isLiveHold(h) ? h : null
        }
        if (layoutRuntime.mode === 'snap') {
            for (const p of list) {
                if (!liveHoldOf(p)) continue
                diagnostics.diagnose('runtime-disabled', 'snap', {
                    element: p.element,
                    reason: 'disabled',
                })
                settling.invalidateHold(p)
                if (p.drive) settling.settle(p)
            }
        }
        // a new view space: the held point is screen space again, and a
        // released path is re-expressed by the fresh capture below
        if (read.anyHold)
            for (const p of list) {
                const hold = liveHoldOf(p)
                if (!hold) continue
                hold.shiftX = 0
                hold.shiftY = 0
                // H18-C/F: the flush's A read is the support proof and the
                // current layout offset. The next held read must not treat
                // this already-adopted move as a new layout move (which would
                // re-apply its delta and read an offset pair + style again).
                const [layoutLeft, layoutTop] = heldReads.readLayoutOffset(
                    p.element
                )
                hold.layoutLeft = layoutLeft
                hold.layoutTop = layoutTop
                hold.rides.clear()
                const g = geometry[index.get(p)!]
                if (!g || read.unowned[index.get(p)!] || g.unsupported) {
                    // the node follows the failed support check's rule; its
                    // diagnostic comes from the plan's snapped list, once
                    if (!snapped.some((entry) => entry.element === p.element)) {
                        snapped.push({
                            element: p.element,
                            reason: 'unsupported',
                        })
                    }
                    settling.invalidateHold(p)
                    settling.settle(p)
                    continue
                }
                const i = index.get(p)!
                const reducedNow = config.reducedMode
                // a released landing follows a policy change at the next flush;
                // a held phase never does (§5.10, §9.4)
                // a cancelled landing is a release with zero velocity (§5.10)
                if (hold.state !== 'held' && reducedNow === 'jump') {
                    frameStepper.finishHold(hold, 'ended')
                    continue
                }
                const planNode = read.nodes[i]!
                // §5.10: a held node's own resize in place before this commit
                // (its capture already presents another size than the hold
                // last drew) is real CSS size, taken into the hold as the
                // held read takes it, with the written pose divided out;
                // only a change after the capture retargets the size channel
                const captured = entry.fresh?.rects.get(p) ?? null
                const drawn = hold.lastDrawn
                if (
                    hold.state === 'held' &&
                    captured &&
                    drawn &&
                    (Math.abs(captured.w - drawn.w) > HOLD_SIZE_TOL ||
                        Math.abs(captured.h - drawn.h) > HOLD_SIZE_TOL)
                ) {
                    // the whole written map is divided out, the parents'
                    // included (§5.10 l.961-965): the hold drew its size
                    // channel's box, `drawn`, for A's size `target` (5.A R11)
                    hold.size.settleAt(
                        (captured.w * hold.size.targetW) / drawn.w,
                        (captured.h * hold.size.targetH) / drawn.h
                    )
                }
                const sizeChanged =
                    Math.max(
                        Math.abs(g.a.w - hold.size.targetW),
                        Math.abs(g.a.h - hold.size.targetH)
                    ) > HOLD_SIZE_TOL
                if (sizeChanged || planNode.optionsChanged) {
                    const pinned =
                        (p.options.layout ?? true) === 'position' ||
                        reducedNow === 'jump'
                    if (pinned) {
                        hold.size.settleAt(g.a.w, g.a.h)
                    } else {
                        const motion = config.motionOf(p, reducedNow)
                        const moving =
                            Math.abs(hold.size.vw) > 1e-6 ||
                            Math.abs(hold.size.vh) > 1e-6
                        // §4.5: a size continuation keeps its time origin;
                        // a new one starts from rest now
                        const origin: TimeOrigin =
                            hold.size.track === null
                                ? config.clock.now()
                                : hold.size.origin
                        const refusal: { settle: number | null } = {
                            settle: null,
                        }
                        const track = createTrack(
                            {
                                x: g.a.x,
                                y: g.a.y,
                                w: hold.size.w,
                                h: hold.size.h,
                            },
                            g.a,
                            moving
                                ? {
                                      x: 0,
                                      y: 0,
                                      w: hold.size.vw,
                                      h: hold.size.vh,
                                  }
                                : null,
                            g.fx,
                            g.fy,
                            true,
                            moving ? { ...motion, delay: 0 } : motion,
                            null,
                            refusal
                        )
                        if (typeof track === 'string') {
                            if (track === 'spring-timeout') {
                                diagnostics.diagnose('spring-timeout', 'snap', {
                                    element: p.element,
                                    reason: 'unsupported',
                                    springSettleMs:
                                        refusal.settle === null
                                            ? null
                                            : refusal.settle * 1000,
                                })
                            }
                            // a size refusal snaps the size channel to A; the
                            // hold itself continues (the policy never ends it)
                            hold.size.settleAt(g.a.w, g.a.h)
                        } else {
                            hold.size.continueAlong(track, origin, g.a.w, g.a.h)
                        }
                    }
                    hold.size.retarget(g.a.w, g.a.h)
                } else if (
                    hold.size.near(g.a.w, g.a.h) &&
                    (hold.size.track !== null ||
                        hold.size.w !== g.a.w ||
                        hold.size.h !== g.a.h)
                ) {
                    // one size tolerance: normalize a sub-threshold difference so
                    // release can reach its finish and the clock can stop
                    hold.size.snapNear(g.a.w, g.a.h)
                }
                if (hold.state !== 'held') {
                    const target = hold.releaseTarget
                    const targetOrigin = target
                        ? {
                              x: target.x + g.fx * target.w,
                              y: target.y + g.fy * target.h,
                          }
                        : null
                    const nowOrigin = {
                        x: g.a.x + g.fx * g.a.w,
                        y: g.a.y + g.fy * g.a.h,
                    }
                    const originDelta = targetOrigin
                        ? Math.max(
                              Math.abs(nowOrigin.x - targetOrigin.x),
                              Math.abs(nowOrigin.y - targetOrigin.y)
                          )
                        : Number.POSITIVE_INFINITY
                    const modeChanged = hold.releaseMode !== reducedNow
                    if (
                        hold.releaseTrack &&
                        (originDelta >= HOLD_ORIGIN_TOL ||
                            planNode.optionsChanged ||
                            modeChanged)
                    ) {
                        // §5.10: a later flush retargeted the landing
                        hold.outcome.settle('interrupted')
                        // a landing no frame has drawn re-plans from its own
                        // start box and incoming velocity: the capture's rect
                        // shows a pose or re-layout never on screen (5.A R8)
                        const start = hold.releaseDrawn
                            ? null
                            : trackOrigin(hold.releaseTrack, 0)
                        const b: Box | null = start
                            ? {
                                  x:
                                      start.x -
                                      hold.releaseTrack.fx * hold.size.w,
                                  y:
                                      start.y -
                                      hold.releaseTrack.fy * hold.size.h,
                                  w: hold.size.w,
                                  h: hold.size.h,
                              }
                            : (entry.fresh?.rects.get(p) ?? null)
                        const v: BoxVelocity | null = start
                            ? {
                                  // a box rate: its origin rate is the release's
                                  x:
                                      start.vx -
                                      hold.releaseTrack.fx * hold.size.vw,
                                  y:
                                      start.vy -
                                      hold.releaseTrack.fy * hold.size.vh,
                                  w: hold.size.vw,
                                  h: hold.size.vh,
                              }
                            : (read.velocity.get(p) ?? null)
                        // the landing keeps its time origin (§4.5)
                        const origin = hold.releaseOrigin
                        if (b && v) {
                            const motion = config.motionOf(p, reducedNow)
                            const speed = Math.hypot(v.x, v.y)
                            const track = createTrack(
                                b,
                                g.a,
                                v,
                                g.fx,
                                g.fy,
                                true,
                                speed > 1e-9 ? { ...motion, delay: 0 } : motion,
                                null
                            )
                            if (typeof track !== 'string') {
                                hold.releaseTrack = track
                                hold.releaseElapsed = 0
                                hold.releaseOrigin = origin
                                hold.releaseTarget = g.a
                                hold.releaseMode = reducedNow
                                const d = p.drive
                                if (d) {
                                    d.track = track
                                    d.target = g.a
                                    d.elapsed = 0
                                    d.origin = origin
                                    d.mode = reducedNow
                                }
                            }
                        } else {
                            hold.releaseTrack = translated(
                                hold.releaseTrack,
                                g.a.x - (target?.x ?? g.a.x),
                                g.a.y - (target?.y ?? g.a.y)
                            )
                            hold.releaseTarget = g.a
                            hold.releaseMode = reducedNow
                            const d = p.drive
                            if (d) {
                                d.track = hold.releaseTrack
                                d.target = g.a
                                d.mode = reducedNow
                            }
                        }
                    }
                }
            }
        /**
         * `h`/`ḣ` of every live hold in this flush's view space. While held,
         * the *displayed* h reaches the finger target H, but a descendant's
         * residual is planned from the *presented* h measured by the capture:
         * an unpresented move then carries the descendants with the parent's
         * t = 0 write instead of being absorbed into their residuals.
         */
        const holdDisplacements = new Map<
            DriveHold,
            {
                readonly presented: {
                    readonly x: number
                    readonly y: number
                }
                readonly dh: { readonly x: number; readonly y: number }
            }
        >()
        if (read.anyHold)
            for (const p of list) {
                const hold = liveHoldOf(p)
                const g = geometry[index.get(p)!]
                if (!hold || !g) continue
                const originX = g.a.x + g.fx * g.a.w
                const originY = g.a.y + g.fy * g.a.h
                const drawn = entry.fresh?.rects.get(p) ?? null
                const measured = drawn
                    ? {
                          x: drawn.x + g.fx * drawn.w - originX,
                          y: drawn.y + g.fy * drawn.h - originY,
                      }
                    : { x: hold.lastHX, y: hold.lastHY }
                const v = read.velocity.get(p) ?? ZERO_VELOCITY
                const dh =
                    hold.state === 'held'
                        ? { x: 0, y: 0 }
                        : originVelocity(v, g.fx, g.fy)
                const display =
                    hold.state === 'held'
                        ? { x: hold.hx - originX, y: hold.hy - originY }
                        : measured
                holdDisplacements.set(hold, { presented: measured, dh })
                hold.lastHX = display.x
                hold.lastHY = display.y
            }
        if (read.anyHold || read.anyRide)
            for (const p of list) {
                const i = index.get(p)!
                const g = geometry[i]
                const hold = p.hold === null ? holdAncestor(p) : null
                if (!hold) {
                    if (p.ride) {
                        p.ride = null
                        if (p.drive) settling.settle(p)
                    }
                    continue
                }
                if (!g) continue
                if (!p.drive) {
                    driveStarter.ensure(
                        p,
                        'static',
                        g,
                        [],
                        config.reducedMode,
                        knownTransformAnchoring(p.element.ownerDocument) ===
                            true && !config.waapi
                    )
                }
                if (p.drive?.kind === 'follow' || p.drive?.kind === 'held')
                    continue
                p.ride = hold
                hold.rides.add(p)
                const { presented: presentedH, dh } = holdDisplacements.get(
                    hold
                ) ?? {
                    presented: { x: 0, y: 0 },
                    dh: { x: 0, y: 0 },
                }
                const b = entry.fresh?.rects.get(p) ?? null
                // a rider's drawn velocity is its residual's plus ḣ (§5.10):
                // its pose is solved to ride h, so the product rule through
                // its parent's presented map does not describe it (5.A R12)
                const v =
                    read.engine.rates.get(p) ?? read.velocity.get(p) ?? null
                if (!b || !v) {
                    // H13-10R/S3: under jump a capture-less flush has no B/v, but
                    // the stale residual must still settle at its own A
                    const d = p.drive
                    if (read.reduced === 'jump' && d) {
                        d.track = null
                        d.timeline = null
                        d.target = g.a
                        d.kind = 'static'
                        d.elapsed = 0
                        d.origin = config.clock.now()
                        d.mode = read.reduced
                    }
                    continue
                }
                const residualBefore = {
                    x: b.x - presentedH.x,
                    y: b.y - presentedH.y,
                    w: b.w,
                    h: b.h,
                }
                const distance = moved(residualBefore, g.a, {
                    mode: p.options.layout ?? true,
                    anchor: null,
                    fx: g.fx,
                    fy: g.fy,
                })
                const running = p.drive?.kind === 'track' && runs(p.drive)
                // §5.7 on the residual: its own A is unchanged and options are
                // equal, so keep the residual's remaining time; the new h still
                // carries the child with the parent's t = 0 write
                const lk = read.nodes[i]!.presented
                const residualKeeps =
                    running &&
                    read.reduced !== 'jump' &&
                    !read.nodes[i]!.optionsChanged &&
                    (lk === null ||
                        moved(lk, g.a, {
                            mode: p.options.layout ?? true,
                            anchor: null,
                            fx: g.fx,
                            fy: g.fy,
                        }) < config.threshold)
                if (residualKeeps) {
                    // §5.7 path 2: a presented layout move translates the residual
                    const target = p.drive!.target
                    if (target && p.drive!.track) {
                        const dx = g.a.x - target.x
                        const dy = g.a.y - target.y
                        if (Math.abs(dx) > 1e-9 || Math.abs(dy) > 1e-9) {
                            p.drive!.track = translated(p.drive!.track, dx, dy)
                            p.drive!.target = g.a
                        }
                    }
                    continue
                }
                if (
                    running ||
                    distance >= config.threshold ||
                    read.nodes[i]!.optionsChanged ||
                    read.reduced === 'jump'
                ) {
                    residualPlanner.plan(
                        p,
                        b,
                        v,
                        presentedH,
                        dh,
                        read.reduced,
                        p.parent,
                        p.parent ? (read.velocity.get(p.parent) ?? null) : null,
                        p.parent
                            ? (entry.fresh?.rects.get(p.parent) ??
                                  (p.parent.hold
                                      ? {
                                            w: p.parent.hold.size.w,
                                            h: p.parent.hold.size.h,
                                        }
                                      : (p.parent.geometry?.a ?? null)))
                            : null
                    )
                }
            }

        /**
         * §9.4 `'jump'`: the follower's visible fade is already over, so its
         * corners are the lead's endpoint radii, expressed in the follower's
         * own box. The authored declarations stay owned until unmount.
         */
        function writeJumpRadius(
            p: Participant,
            target: readonly number[] | null,
            drive: Drive,
            g: Geometry
        ): void {
            if (!target || !ownsRadius(p.options) || !g.radius) return
            const presented = entry.fresh?.rects.get(p) ?? null
            if (!presented) return
            const nx = presented.w > 0 ? g.a.w / presented.w : 1
            const ny = presented.h > 0 ? g.a.h / presented.h : 1
            for (let corner = 0; corner < 4; corner++) {
                writes.writeValue(
                    p.element,
                    drive,
                    RADIUS_PROPERTIES[corner]!,
                    `${format(target[corner * 2]! * nx)}px ${format(target[corner * 2 + 1]! * ny)}px`
                )
            }
        }

        // §5.8/§5.10: a held or landing node that departs under presence and
        // becomes a handoff's crossfade follower leaves its hold. The new lead
        // took its drawn box and analytic velocity (the release velocity of a
        // landing); the follower now draws at the lead's box and fades, so a
        // hold must not keep landing it on its own. The handle ends
        // `invalidated` (the node left, like a removal).
        actions.forEach((action, i) => {
            if (action.kind !== 'follow' || !action.start) return
            const p = list[i]!
            if (!isLiveHold(p.hold)) return
            settling.invalidateHold(p)
            frameList.release(p)
        })

        actions.forEach((action, i) => {
            const p = list[i]!
            const g = geometry[i]
            const d = p.drive
            // a quiescent node: no drive, no hold and no id (the plan left it
            // null); it can have no action, no report and no write
            if (
                read.nodes[i] === null &&
                action.kind === 'none' &&
                d === null &&
                p.hold === null &&
                p.ride === null
            ) {
                return
            }
            if (p.hold !== null) {
                // the hold owns this node's origin; its event rule already ran
                runLedger.touch(p)
                return
            }
            if (p.ride !== null) {
                // a residual is drawn at its own box plus h; no normal action
                runLedger.touch(p)
                return
            }
            if (focusSettled.has(p)) return
            if (action.kind !== 'none' || d) runLedger.touch(p)
            switch (action.kind) {
                case 'none':
                    if (read.reduced === 'jump' && d?.fade) {
                        const follower = d.fade.role === 'follower'
                        const target = follower
                            ? (d.radiusBlend?.to ??
                              (d.lead
                                  ? geometry[index.get(d.lead)!]?.radius
                                  : null) ??
                              null)
                            : null
                        fades.endFade(p)
                        // §9.4: jump ends the fade at once; the exiting
                        // follower stays held invisible at its presented box
                        if (follower) {
                            d.kind = 'held'
                            if (g) writeJumpRadius(p, target, d, g)
                        }
                    }
                    // a crossfade follower stays invisible until presence removes it
                    if (d && (d.kind !== 'held' || !read.nodes[i]?.exiting))
                        settling.settle(p)
                    return
                case 'keep': {
                    if (!d?.track || !d.target || !g) return
                    const r = read.reexpress[i]
                    const was = read.frozen.get(p)?.geometry
                    const landsAtA =
                        Math.abs(d.target.x - g.a.x) <= config.threshold &&
                        Math.abs(d.target.y - g.a.y) <= config.threshold &&
                        Math.abs(d.target.w - g.a.w) <= config.threshold &&
                        Math.abs(d.target.h - g.a.h) <= config.threshold
                    if (d.timeline) {
                        if (!(replanned[i] === true && landsAtA)) {
                            // its pose timeline goes on in this flush's geometry
                            d.target = g.a
                            return
                        }
                        // an ancestor re-planned under a prior timeline: fall
                        // through and keep the visual track (H18-B)
                        d.timeline = null
                        d.target = g.a
                        visualKeeps.add(i)
                    } else if (parents[i]! < 0 && was) {
                        // top level: the same poses about the new origin
                        // (§5.7 paths 1 and 2, §4.4)
                        d.track = rebased(d.track, was, g)
                        d.target = g.a
                    } else if (r?.path === 'translate' && !unmeasured[i]) {
                        // path 2: translated by δ, keeping the ancestor
                        // matrices it was planned with (§3.2)
                        d.track = translated(d.track, r.dx, r.dy)
                        d.target = {
                            ...d.target,
                            x: d.target.x + r.dx,
                            y: d.target.y + r.dy,
                        }
                    } else if (
                        // H18-B: an ancestor's own track is re-planned in this
                        // flush, so a relative pose timeline would draw the
                        // child through the ancestor's new pose (a height
                        // retarget would squash it). Its own visual track still
                        // lands on the same A: keep the track and let solve
                        // counter-project it through this flush's parent map.
                        replanned[i] === true &&
                        Math.abs(d.target.x - g.a.x) <= config.threshold &&
                        Math.abs(d.target.y - g.a.y) <= config.threshold &&
                        Math.abs(d.target.w - g.a.w) <= config.threshold &&
                        Math.abs(d.target.h - g.a.h) <= config.threshold
                    ) {
                        d.timeline = null
                        d.target = g.a
                        visualKeeps.add(i)
                    } else {
                        // path 1 or §4.4 under an ancestor: its pose timeline
                        const timeline = timelines.get(i)
                        if (!timeline) return
                        d.timeline = timeline
                        d.target = g.a
                    }
                    // the same animation draws it: the WAAPI pose is relative too
                    const playing = nativeAnimations.get(p)
                    if (playing) {
                        nativeAnimations.adopt(p, playing.animation, d.track)
                    }
                    return
                }
                case 'static': {
                    if (
                        d?.kind === 'held' ||
                        (d?.kind === 'follow' && (!d.fade || d.fade.finished))
                    ) {
                        // a held follower (or one whose fade ended) that is no
                        // longer exiting was reversed into a lead: it belongs
                        // at A, not at 0 (§5.8, §9.4)
                        if (!read.nodes[i]?.exiting) settling.settle(p)
                        return
                    }
                    if (d?.run) {
                        settling.finishRunNode(p)
                        d.run = null
                    }
                    const drive = startDrive(p, 'static', g!, [])
                    drive.track = null
                    drive.timeline = null
                    drive.target = null
                    drive.radiusBlend = null
                    return
                }
                case 'track': {
                    if (d?.run) {
                        const old = d.run
                        old.nodes.delete(p)
                        d.run = null
                        runLedger.interrupt(old)
                    }
                    const wasFollower =
                        d?.kind === 'follow' || d?.kind === 'held'
                    // a lead retargeted mid-crossfade keeps its fade: the pair
                    // stays on the same asymmetric timeline and release (§5.6)
                    const keptFade =
                        !action.fadeLead &&
                        d?.fade?.role === 'lead' &&
                        !fadeEnded(d.fade)
                            ? d.fade
                            : null
                    const drive = startDrive(
                        p,
                        'track',
                        g!,
                        action.fadeLead ? OPACITY_PROPERTIES : []
                    )
                    if (wasFollower) {
                        // a reversing follower keeps its current opacity as the
                        // new lead's from (§5.8), but is interactive again
                        if (!action.fadeLead)
                            fades.restoreOpacity(p.element, drive)
                        writes.releaseInert(p.element, drive)
                    }
                    // §4.5: a node painted moving continues from that frame's
                    // time: B and its velocity are the drawn box and velocity
                    // of the last painted frame; a drive no frame has drawn yet
                    // keeps its origin; a node at rest starts from rest now
                    const origin: TimeOrigin = action.track.moving
                        ? d
                            ? d.origin
                            : null
                        : config.clock.now()
                    drive.release?.()
                    drive.release = null
                    drive.track = action.track
                    drive.timeline = null
                    drive.target = read.nodes[i]!.a
                    drive.elapsed = 0
                    drive.origin = origin
                    drive.mode = read.reduced
                    drive.lead = null
                    drive.radiusBlend = radiusBlendFrom.get(i) ?? null
                    drive.fade = action.fadeLead
                        ? {
                              role: 'lead',
                              from: fadeFrom.get(i)?.lead ?? 0,
                              elapsed: -action.track.delay,
                              origin,
                              law: action.track.law,
                          }
                        : keptFade
                    drive.run = run
                    const startedRun = run as Run | null
                    startedRun?.nodes.add(p)
                    startedRun?.all.add(p)
                    runLedger.touch(p)
                    return
                }
                case 'follow': {
                    if (!action.start) {
                        const blend = radiusBlendFrom.get(action.lead)
                        if (blend && d) d.radiusBlend = blend
                        // the follower is inert for its whole exit (§6, §8)
                        if (d) {
                            writes.ownInert(p, d)
                            writes.assertInert(p.element, d)
                        }
                        return
                    }
                    if (d?.run) {
                        const old = d.run
                        old.nodes.delete(p)
                        d.run = null
                        runLedger.interrupt(old)
                    }
                    if (read.reduced === 'jump') {
                        // §9.4: jump ends the crossfade at once. The pair has
                        // no track; the exiting follower is held at its
                        // presented box, invisible, inert, drawing the lead's
                        // endpoint radius, and presence releases immediately.
                        const drive = startDrive(
                            p,
                            'held',
                            g!,
                            OPACITY_PROPERTIES
                        )
                        drive.track = null
                        drive.timeline = null
                        drive.target = null
                        drive.elapsed = 0
                        drive.origin = null
                        drive.lead = null
                        drive.radiusBlend = null
                        drive.fade = null
                        writes.writeValue(p.element, drive, 'opacity', '0')
                        writeJumpRadius(
                            p,
                            geometry[action.lead]?.radius ?? null,
                            drive,
                            g!
                        )
                        writes.ownInert(p, drive)
                        drive.release?.()
                        drive.release = null
                        return
                    }
                    const lead = list[action.lead]!
                    const leadAction = actions[action.lead]!
                    const track =
                        leadAction.kind === 'track' ? leadAction.track : null
                    // in step with the lead's fade: its new drive's origin, or
                    // (not planned yet) the lead's own rule from its previous one
                    const origin: TimeOrigin =
                        track === null
                            ? config.clock.now()
                            : lead.drive?.track === track
                              ? lead.drive.origin
                              : track.moving
                                ? lead.drive
                                    ? lead.drive.origin
                                    : null
                                : config.clock.now()
                    const drive = startDrive(
                        p,
                        'follow',
                        g!,
                        OPACITY_PROPERTIES
                    )
                    drive.track = null
                    drive.timeline = null
                    drive.target = null
                    drive.elapsed = 0
                    drive.origin = config.clock.now()
                    drive.lead = lead
                    drive.radiusBlend = radiusBlendFrom.get(action.lead) ?? null
                    drive.fade = {
                        role: 'follower',
                        from: fadeFrom.get(action.lead)?.follower ?? 1,
                        elapsed: -(track?.delay ?? 0),
                        origin,
                        law: track?.law ?? INSTANT_LAW,
                    }
                    const presence = exitingPresence(p.element, tree)
                    if (presence) {
                        let release!: () => void
                        presence.hold(
                            new Promise<void>((done) => {
                                release = done
                            })
                        )
                        drive.release = release
                    }
                    // §5.8/§8: no duplicate interactive target while the pair fades
                    writes.ownInert(p, drive)
                    return
                }
            }
        })
        alignNestedFades(list, parents, index, actions)

        // the frame: every driven node and its participant ancestors; a
        // follower's lead stays in the frame even after it settles, so the
        // follower keeps drawing at the lead's final A (§5.8)
        const inFrame: boolean[] = list.map((p) => p.drive !== null)
        for (const p of list) {
            const d = p.drive
            if (d?.kind !== 'follow' || !d.lead) continue
            const lead = index.get(d.lead)
            if (lead !== undefined) inFrame[lead] = true
        }
        for (let i = list.length - 1; i >= 0; i--) {
            if (inFrame[i] && parents[i]! >= 0) inFrame[parents[i]!] = true
        }
        const next: FrameNode[] = []
        list.forEach((p, i) => {
            if (!inFrame[i]) return
            p.frameIndex = next.length
            const parent = parents[i]!
            // a kept track (or a continuing follower) keeps the presence
            // matrices it was planned with, its own and its ancestors': a
            // presence transform changed since stays a visual layer over it
            // (§3.1); its CSS box is the current one. A new track starts in
            // this flush's space.
            const action = actions[i]!
            // a kept pose timeline, and a rebased top-level track, are in
            // this flush's geometry like every node (§5.7 path 1)
            const refreshed =
                action.kind === 'keep' &&
                (p.drive?.timeline != null || parent < 0 || visualKeeps.has(i))
            const continues =
                (action.kind === 'keep' && !refreshed) ||
                (action.kind === 'follow' && !action.start)
            const kept = continues ? read.frozen.get(p) : undefined
            let ancestry = kept?.ancestry
            if (!ancestry) {
                let now: Map<Participant, Matrix> | null = null
                for (let k = parent; k >= 0; k = parents[k]!) {
                    const m = geometry[k]!.matrix
                    // identity is the default an absent entry means; storing it
                    // would allocate a map per node for no information
                    if (m.a === 1 && m.d === 1 && m.e === 0 && m.f === 0) {
                        continue
                    }
                    ;(now ??= new Map()).set(list[k]!, m)
                }
                ancestry = now ?? NO_ANCESTRY
            }
            const frameGeometry = kept
                ? keptGeometry(
                      kept.geometry,
                      geometry[i]!,
                      read.nodes[i]?.planned ?? kept.geometry.a
                  )
                : geometry[i]!
            const reused = p.frameNode
            if (reused) {
                reused.parent = parent >= 0 ? list[parent]!.frameIndex : -1
                reused.geometry = frameGeometry
                reused.ancestry = ancestry
                next.push(reused)
            } else {
                const node: FrameNode = {
                    p,
                    parent: parent >= 0 ? list[parent]!.frameIndex : -1,
                    geometry: frameGeometry,
                    ancestry,
                    solveNode: null,
                    solved: null,
                }
                p.frameNode = node
                next.push(node)
            }
        })
        frameList.replace(next)

        if (config.waapi) {
            writes.commit()
            playTracks()
        } else {
            // the pose at each node's current time (t = 0 for a new track)
            const running =
                frameList.nodes.length > 0 && frameStepper.step(null)
            writes.commit()
            if (running) realizer.start()
            else realizer.stop()
        }

        diagnostics.stageSnaps(snapped)

        const started = run as Run | null
        if (promise && started) {
            if (started.nodes.size === 0 && !started.done) {
                runLedger.resolveRun(started, 'ended', snapped)
            }
            return promise
        }
        // no track ran (§9.3): the first status that applies, in order
        return resolved(
            resolveLayoutStatus([
                ...(disabled ? (['disabled'] as const) : []),
                ...(capped ? (['capped'] as const) : []),
                ...(snapped.some((s) => s.reason === 'reduced')
                    ? (['reduced'] as const)
                    : []),
                ...(snapped.some((s) => s.reason === 'stale')
                    ? (['stale'] as const)
                    : []),
            ]) ?? 'no-change',
            snapped
        )
    }

    /**
     * A flush over `maxParticipants` (§4.1, §9.1): no reads, the whole scope
     * snaps. Restoring the owned declarations is exactly the snap to A.
     */
    function cappedFlush(list: readonly Participant[]): Promise<LayoutReport> {
        const disabled = layoutRuntime.mode === 'snap'
        const reason: SnapReason = disabled ? 'disabled' : 'capped'
        if (!disabled) {
            warn(
                'ANI_DEV_LAYOUT_PARTICIPANT_CAP',
                diagnostics.subject,
                DEV
                    ? `more than ${config.maxParticipants} connected participants; the change snaps without a read. Raise maxParticipants or narrow the scope.`
                    : ''
            )
        }
        const snapped = list.map((p) => ({
            element: p.element,
            reason,
        }))
        if (disabled) {
            // the winning condition is the kill switch: a pending report is
            // disabled, never a cap event for a superseded condition
            for (const run of runLedger.unresolved()) {
                if (run.resolved) continue
                const nodes = [...run.nodes]
                runLedger.resolveRun(
                    run,
                    'disabled',
                    nodes.map((p) => ({
                        element: p.element,
                        reason: 'disabled' as const,
                    }))
                )
            }
        } else {
            // the cap displaces running tracks: their reports are interrupted
            for (const run of runLedger.unresolved()) runLedger.interrupt(run)
        }
        // §5.8/§9.1: a cap is a degradation, not the author's removal. A live
        // crossfade still ends as a completed fade: the lead snaps to A and
        // gives its opacity back, while the exiting follower stays invisible
        // and inert at its last pose until presence unmounts it (F2).
        for (const p of participants.values()) fades.holdFinishedFollower(p)
        for (const p of participants.values()) {
            const d = p.drive
            if (!d || d.kind === 'held') continue
            settling.settle(p)
        }
        writes.commit()
        frameList.prune()
        realizer.stop()
        stats.tracks = 0
        if (disabled) {
            diagnostics.diagnose('runtime-disabled', 'snap', {
                reason: 'disabled',
            })
        } else {
            diagnostics.diagnose('participant-cap', 'snap')
        }
        diagnostics.stageSnaps(snapped)
        return resolved(disabled ? 'disabled' : 'capped', snapped)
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
        cappedFlush,
        flushFrom,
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
