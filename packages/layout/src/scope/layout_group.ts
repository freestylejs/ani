/**
 * The layout scope: registry, capture epochs, flush, runs and lifecycle
 * (§4, §5.5, §5.6, §9). The public `LayoutGroup`.
 */
import { devKey } from '@freestylejs/ani-core/adapter'
import { createLayoutDevChecks } from '../dev'
import {
    ANCHOR_PROPERTY,
    adoptAuthored,
    animatedOwned,
    borderSize,
    containsFlat,
    type FlatTree,
    flatTree,
    type Measured,
    measure,
    OPACITY_PROPERTIES,
    ownedAnimationIn,
    POSE_PROPERTIES,
    put,
    putAttribute,
    RADIUS_PROPERTIES,
    readComputedStyle,
    readLayoutOffsets,
    readOffsetSize,
    readTransform,
    resolveLen,
    save,
    saveInert,
    viewportBox,
    viewportFixed,
    viewRect,
} from '../dom'
import { carriesDrawnVelocity, originVelocity } from '../drawn_velocity'
import { DriveOutcome } from '../drive_outcome'
import { DEV } from '../env'
import { enclosingFades, type FadeNode } from '../fade_nesting'
import { layoutFault } from '../fault'
import {
    hasDOM,
    knownTransformAnchoring,
    probeTransformAnchoring,
    snapsReferenceBox,
    supportsLinearEasing,
} from '../feature'
import {
    aboutOrigin,
    type Box,
    carry,
    compose,
    composeMoving,
    IDENTITY_MAP,
    invert,
    invertMoving,
    type Map2,
    type MovingMap,
    mapBox,
    movingOnto,
    type Pose,
    STILL_IDENTITY,
    still,
    unmapOwn,
    usedOrigin,
} from '../geometry'
import { HeldSize, HOLD_SIZE_TOL, type TimeOrigin } from '../held_size'
import {
    frameJump,
    type KeepAncestor,
    type KeepPath,
    keepPath,
    type PresentedNode,
    presentedLayoutBoxes,
    presentedVelocities,
    type ScreenBoundInput,
    screenBound,
    staleReported,
    supportCheck,
    translationExact,
} from '../measure'
import {
    invalidNumber,
    invalidOptions,
    type LayoutOptions,
    ownsRadius,
    sameTrackOptions,
    validateLayoutOptions,
    validateMotionLayers,
} from '../motion'
import {
    type Action,
    type IdHistory,
    leadChanges,
    moved,
    type PlanNode,
    plan,
    resolveLayoutStatus,
    type SnapReason,
} from '../plan'
import {
    exitingPresence,
    type PresenceLink,
    presenceOf,
} from '../presence_link'
import { createRaf } from '../realize/raf'
import { elapsedOf, play } from '../realize/waapi'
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
    type AnchorPath,
    type BoxVelocity,
    createTrack,
    drawnBoxes,
    drawnRates,
    drawnVelocities,
    type Fade,
    INSTANT_LAW,
    type Layer,
    movingParents,
    type RadiusBlend,
    type Solved,
    type SolveNode,
    solve,
    type Track,
    type TrackLaw,
    trackEnded,
    trackEndTime,
    trackOrigin,
    trackSize,
    ZERO_VELOCITY,
} from '../solve'
import type {
    LayoutDiagnosticCode,
    LayoutDriveHandle,
    LayoutDriveResult,
    LayoutDriveVector,
    LayoutGroup,
    LayoutGroupOptions,
    LayoutReport,
} from '../types'
import {
    HOLD_ORIGIN_TOL,
    IDENTITY_MATRIX,
    IDENTITY_POSE,
    MAX_SCALE,
    MIN_SCALE,
    MOVER_HEADROOM,
    NO_ANCESTRY,
    NO_WRITES,
    ONE_FRAME_S,
} from './constants'
import { ScopeConfig } from './ledger/config'
import { Diagnostics, warn } from './ledger/diagnostics'
import { LeadHistory } from './ledger/leads'
import { Participants } from './ledger/participants'
import { ReadStats } from './ledger/read_stats'
import { RunLedger, resolved } from './ledger/runs'
import { OwnedWrites } from './ledger/writes'
import type {
    Drive,
    DriveHold,
    EngineState,
    FrameNode,
    Geometry,
    Ghost,
    Matrix,
    Mutable,
    Participant,
    RetakeState,
    Run,
    Timeline,
} from './model'
import { validateGroupOptions, validateWaapiOptions } from './options'
import { microtask, noop } from './platform'
import { CaptureController } from './read/capture'
import { measureGeometry, resolveGeometry } from './read/geometry'
import { ancestorsAmong, RootWatch } from './read/root_watch'
import { fillOffsets, ReadScratch, resetNulls } from './read/scratch'
import { styleReader, supportMatches, supportOf } from './read/support'
import { TreeReader } from './read/tree'
import {
    collectGhosts,
    currentFadeOpacity,
    epochLayers,
    fadeEnded,
    fadeLatched,
    innerOf,
    innerPose,
    isLiveHold,
    keptGeometry,
    ownLive,
    rebased,
    runs,
    sameMatrix,
    timelineEnded,
    timelinePose,
    timelineRemaining,
    translated,
    writtenPose,
} from './track_math'

/** The owned declarations of a drive with no extra property. */
const POSE_ONLY: readonly string[] = POSE_PROPERTIES

function format(n: number): string {
    // avoid exponent notation, which CSS lengths do not accept
    if (n === 0) return '0'
    // integer channels (the t = 0 translation of an integer layout delta, a
    // scale of 1) need no decimal formatting
    if (Number.isInteger(n)) return String(n)
    return String(Number(n.toFixed(6)))
}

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
    /** The running animation of each WAAPI track, with the track it draws. */
    const animations = new Map<
        Participant,
        { readonly animation: Animation; readonly track: Track }
    >()

    const participants = new Participants()
    const readScratch = new ReadScratch()
    let frame: FrameNode[] = []
    /** Last flush used the measured-jump shortcut; package-internal test seam. */
    let lastKeepShortcut = false
    /** Advances with every clock update: the instant ghost poses are solved for. */
    let tick = 0
    const writes = new OwnedWrites(
        { put, putAttribute, adoptAuthored, saveInert },
        { at: layoutFault }
    )
    /**
     * H18-G: participants with a live or just-invalidated hold. The held read
     * and the invalidation event run over this set, not the whole registry,
     * so a held frame's fixed work does not scale with the participant count.
     */
    const holds = new Set<Participant>()
    /**
     * Participants whose `layoutKey` restore (§4.7) changed what is presented
     * since the last clock frame: a write outside a frame that no analytic
     * drawn box of the last solve knows (5.A R6). Cleared by the next frame.
     */
    const keyRestored = new Set<Participant>()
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
    let aborting = false
    const runLedger = new RunLedger()
    /** The run of the current frame's update, carried into its commit. */
    let frameRunId: number | null = null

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

    /* ───────────────────────── frame ───────────────────────── */

    let epochs: {
        at: readonly FrameNode[]
        layers: (Layer[] | null)[]
    } | null = null

    /** `epochLayers` of a frame, computed once per frame array. */
    function layersOf(at: readonly FrameNode[]): (Layer[] | null)[] {
        if (epochs?.at !== at) epochs = { at, layers: epochLayers(at) }
        return epochs.layers
    }

    /**
     * A held node's exact drawn box and velocity (§5.10): its origin channels
     * are the held point while held and its release origin path afterwards;
     * its size channels are the size continuation. The measured screen shift
     * is removed, so the box lives in the frame's pre-camera view space.
     */
    function heldOverride(
        hold: DriveHold,
        p: Participant
    ): { readonly box: Box; readonly velocity: BoxVelocity } | null {
        const g = p.geometry
        if (!g) return null
        const fx = g.fx
        const fy = g.fy
        let x: number
        let y: number
        let vx = 0
        let vy = 0
        if (hold.state === 'held') {
            x = hold.hx - hold.shiftX
            y = hold.hy - hold.shiftY
            vx = 0
            vy = 0
        } else if (
            (hold.state === 'released' || hold.state === 'cancelled') &&
            hold.releaseTrack
        ) {
            const origin = trackOrigin(hold.releaseTrack, hold.releaseElapsed)
            x = origin.x
            y = origin.y
            vx = origin.vx
            vy = origin.vy
        } else {
            return null
        }
        const override = (hold.override ??= {
            box: { x: 0, y: 0, w: 0, h: 0 },
            velocity: { x: 0, y: 0, w: 0, h: 0 },
        })
        override.box.x = x - fx * hold.size.w
        override.box.y = y - fy * hold.size.h
        override.box.w = hold.size.w
        override.box.h = hold.size.h
        override.velocity.x = vx - fx * hold.size.vw
        override.velocity.y = vy - fy * hold.size.vh
        override.velocity.w = hold.size.vw
        override.velocity.h = hold.size.vh
        return override
    }

    function solveNodes(at: FrameNode[]): SolveNode[] {
        const simple = at.every(
            (node) =>
                node.p.hold === null &&
                node.p.ride === null &&
                !(node.p.drive?.kind === 'follow' && node.p.drive.lead)
        )
        const index = simple ? null : new Map<Participant, number>()
        if (index) at.forEach((node, i) => index.set(node.p, i))
        const layers = layersOf(at)
        const out: SolveNode[] = []
        at.forEach((node, i) => {
            const d = node.p.drive
            const g = node.geometry
            const live = d !== null && d.kind !== 'held'
            const hold = node.p.hold
            const held = isLiveHold(hold)
            const ride = node.p.ride
            const fade: Fade | null =
                live && d.fade
                    ? {
                          role: d.fade.role,
                          from: d.fade.from,
                          elapsed: Math.max(0, d.fade.elapsed),
                          law: d.fade.law,
                      }
                    : null
            const s = (node.solveNode ??= {} as SolveNode) as Mutable<SolveNode>
            s.parent = node.parent
            s.a = g.a
            s.box = g.box
            s.ox = g.ox
            s.oy = g.oy
            s.fx = g.fx
            s.fy = g.fy
            s.inner = g.inner
            s.track = live && d.kind === 'track' && !d.timeline ? d.track : null
            s.elapsed = d?.elapsed ?? 0
            s.posed =
                live && d.kind === 'track' && d.timeline
                    ? timelinePose(d.timeline, tick, g.ox, g.oy)
                    : null
            s.follow =
                live && d.kind === 'follow' && d.lead
                    ? (index?.get(d.lead) ?? -1)
                    : -1
            s.fade = fade
            s.radius = live && ownsRadius(node.p.options) ? g.radius : null
            if (!live || !ownsRadius(node.p.options) || !d.radiusBlend) {
                s.radiusBlend = null
            } else {
                const leadDrive = d.kind === 'follow' ? d.lead?.drive : d
                const track = leadDrive?.track
                s.radiusBlend = track
                    ? {
                          ...d.radiusBlend,
                          track,
                          elapsed: leadDrive.elapsed,
                      }
                    : null
            }
            s.layers = layers[i] ?? null
            s.override = held ? heldOverride(hold, node.p) : (d?.frozen ?? null)
            s.ride = isLiveHold(ride) ? (index?.get(ride.owner) ?? -1) : -1
            out.push(s)
        })
        return out
    }

    /**
     * Ends a pair's crossfade without settling its pose: a pair whose handoff
     * was skipped for focus (§8) gives both opacities back at A, and a
     * follower that stays in the frame under a moving ancestor releases its
     * presence hold and its `inert` as it exits under presence alone.
     */
    function dropCrossfade(p: Participant): void {
        const d = p.drive
        if (!d?.fade) return
        const role = d.fade.role
        d.fade = null
        restoreOpacity(p.element, d)
        if (role === 'follower') {
            d.release?.()
            d.release = null
        }
        writes.releaseInert(p.element, d)
    }

    function queuePose(node: FrameNode, solved: Solved): void {
        const d = node.p.drive!
        const { pose } = solved
        const a = d.authored
        const element = node.p.element
        // in the same mutation as its first pose write (§11.4 S2)
        if (d.saved.has(ANCHOR_PROPERTY)) {
            writes.writeValue(element, d, ANCHOR_PROPERTY, 'none')
        }
        writes.writeValue(
            element,
            d,
            'translate',
            `${format(pose.tx + pose.sx * a.tx)}px ${format(pose.ty + pose.sy * a.ty)}px`
        )
        writes.writeValue(
            element,
            d,
            'scale',
            `${format(pose.sx * a.sx)} ${format(pose.sy * a.sy)}`
        )
        // only while it owns a fade: a lead gives its opacity back at the end
        if (solved.opacity !== null && d.fade !== null) {
            writes.writeValue(element, d, 'opacity', format(solved.opacity))
        }
        if (solved.radius) {
            RADIUS_PROPERTIES.forEach((property, corner) => {
                writes.writeValue(
                    element,
                    d,
                    property,
                    `${format(solved.radius![corner * 2]!)}px ${format(solved.radius![corner * 2 + 1]!)}px`
                )
            })
        }
    }

    function finishRunNode(p: Participant): void {
        const run = p.drive?.run
        if (!run) return
        run.nodes.delete(p)
        if (run.nodes.size === 0) {
            runLedger.resolveRun(run, 'ended', run.snapped)
        }
    }

    /** A node leaves its run unfinished: unregistered or gone from the document (§9). */
    function cancelRunNode(p: Participant): void {
        const run = p.drive?.run
        if (!run) return
        run.nodes.delete(p)
        p.drive!.run = null
        if (run.nodes.size === 0) {
            runLedger.resolveRun(run, 'disposed', run.snapped)
        }
    }

    /** Queues the restore of every owned declaration of `p` and drops its drive. */
    function settle(p: Participant, cancelled = false): void {
        if (p.ride) {
            p.ride.rides.delete(p)
            p.ride = null
        }
        if (p.hold) invalidateHold(p)
        const d = p.drive
        if (!d) return
        runLedger.touch(p)
        stopAnimation(p)
        if (cancelled) cancelRunNode(p)
        else finishRunNode(p)
        d.release?.()
        p.drive = null
        if (p.geometry) p.lastBox = p.geometry.a
        // the transaction must restore this even if its commit later throws
        writes.rememberResting(p.element, d.saved)
        writes.queueRestore(p.element, d)
        writes.releaseInert(p.element, d)
    }

    /**
     * Starts or continues a drive (§4.3, §5.10). A held node needs a drive
     * even when it has no track; take creates one through this same path, so
     * its ownership and the byte-exact restore are identical.
     */
    function ensureDrive(
        p: Participant,
        kind: Drive['kind'],
        g: Geometry,
        properties: readonly string[],
        reduced: 'jump' | 'clamp' | 'none',
        anchor: boolean
    ): Drive {
        const existing = p.drive
        if (existing) {
            // an owned property it did not save yet (opacity for a new
            // crossfade, corners when `radius` was turned on mid-run)
            const wanted = [...properties]
            if (ownsRadius(p.options) && g.radius)
                wanted.push(...RADIUS_PROPERTIES)
            if (anchor) wanted.push(ANCHOR_PROPERTY)
            const missing = wanted.filter((prop) => !existing.saved.has(prop))
            for (const [k, v] of save(p.element, missing))
                existing.saved.set(k, v)
            // corners it no longer owns go back now
            if (
                !ownsRadius(p.options) &&
                existing.saved.has(RADIUS_PROPERTIES[0])
            ) {
                writes.queueRestore(p.element, existing, RADIUS_PROPERTIES)
                for (const prop of RADIUS_PROPERTIES) {
                    existing.saved.delete(prop)
                    existing.written.delete(prop)
                }
                existing.radius = null
            } else if (ownsRadius(p.options)) {
                existing.radius = g.radiusSource
            }
            // a new action invalidates a previous frozen-follower box
            existing.frozen = null
            existing.kind = kind
            return existing
        }
        // the WAAPI engine writes no inline style
        const radius = !config.waapi && ownsRadius(p.options) && g.radius
        const extra =
            !config.waapi && (properties.length > 0 || radius || anchor)
        const all: string[] = config.waapi
            ? []
            : extra
              ? [...POSE_PROPERTIES, ...properties]
              : []
        if (radius) all.push(...RADIUS_PROPERTIES)
        if (anchor) all.push(ANCHOR_PROPERTY)
        const d: Drive = {
            kind,
            track: null,
            timeline: null,
            target: null,
            elapsed: 0,
            origin: config.clock.now(),
            fade: null,
            frozen: null,
            radiusBlend: null,
            lead: null,
            inert: null,
            saved: save(p.element, config.waapi ? [] : extra ? all : POSE_ONLY),
            authored: g.authored,
            radius: g.radiusSource,
            mode: reduced,
            run: null,
            release: null,
            written: new Map(),
        }
        p.drive = d
        return d
    }

    /* ─────────────────────── drive (§5.10) ─────────────────────── */

    /**
     * Ends a live hold for a lifecycle event: the handle becomes
     * `invalidated` (a terminal state), reads stop, its riding descendants
     * stop riding, and the node follows the caller's event rule. A
     * `released`/`cancelled` landing is still live under P4-C3, so a
     * normative invalidation (kill switch, abort, cap, removal, support
     * failure) invalidates it too; only normal completion leaves the terminal
     * `released`/`cancelled` state (`finishHold` never calls this).
     */
    function invalidateHold(p: Participant): void {
        const hold = p.hold
        if (!hold) return
        markInvalidated(hold)
        p.hold = null
        hold.releaseTrack = null
        for (const rider of hold.rides) {
            if (rider.ride === hold) rider.ride = null
            if (rider.drive) settle(rider)
        }
        hold.rides.clear()
    }

    /**
     * Makes a hold terminal `invalidated` and settles its completion (§5.10):
     * `'invalidated'`, unless an earlier site already decided how it ended (a
     * re-take or a retarget `'interrupted'`, a dispose `'disposed'`).
     */
    function markInvalidated(hold: DriveHold): void {
        hold.state = 'invalidated'
        hold.outcome.settle('invalidated')
    }

    /**
     * The held read's support check for a presented rect: a supported layout
     * resize passes (and is taken into the hold); a map the engine does not
     * own, an owned CSS animation, or a mismatched scale fails (P4-C7).
     */
    function heldRectSupported(p: Participant, rect: Box): Measured | null {
        const offset = readOffsetSize(p.element)
        stats.offsets += 1
        const style = readComputedStyle(p.element)
        stats.styles += 1
        const measured = measure(
            p.element,
            ownsRadius(p.options),
            () => animatedOwned(p.element.ownerDocument),
            snapsReferenceBox(p.element.ownerDocument),
            style,
            readTransform(style)
        )
        if (measured.unsupported !== null) return null
        const engine = engineState()
        let expectedX = 1
        let expectedY = 1
        for (const a of chainOf(p)) {
            const apose = engine.poses.get(a) ?? IDENTITY_POSE
            const ag = a.geometry
            if (ag) {
                expectedX *= apose.sx * ag.inner.x.k
                expectedY *= apose.sy * ag.inner.y.k
                continue
            }
            const astyle = readComputedStyle(a.element)
            stats.styles += 1
            const at = readTransform(astyle)
            if (typeof at === 'string') return null
            expectedX *= apose.sx * at.scale[0] * at.matrix.a
            expectedY *= apose.sy * at.scale[1] * at.matrix.d
        }
        const pose = engine.poses.get(p) ?? writtenPose(p.drive)
        const ownX = (measured.scale[0] * measured.matrix.a) / (pose.sx || 1)
        const ownY = (measured.scale[1] * measured.matrix.d) / (pose.sy || 1)
        if (!(ownX > 0) || !(ownY > 0)) return null
        const check = supportCheck(
            [
                {
                    parent: -1,
                    rect,
                    offset,
                    pose: {
                        sx: expectedX * pose.sx,
                        sy: expectedY * pose.sy,
                    },
                },
            ],
            () => ({ sx: ownX, sy: ownY }),
            () => {
                const exact = borderSize(style)
                return exact
                    ? { w: exact[0], h: exact[1] }
                    : { w: Number.NaN, h: Number.NaN }
            }
        )
        return check.supported[0] === true ? measured : null
    }

    /**
     * A held node's current A from one take read: resolve the CSS box with
     * the written pose and the current parent map divided out, exactly as
     * `take` does (P4-C9). Used when a supported re-layout changes A while
     * the node is held, so the release/landing target is the new box.
     */
    function heldTakeGeometry(
        p: Participant,
        rect: Box,
        measured: Measured
    ): Geometry {
        let parentFull: Map2 = IDENTITY_MAP
        let parentRest: Map2 = IDENTITY_MAP
        if (p.parent) {
            parentRest = p.parent.geometry?.rest ?? IDENTITY_MAP
            if (frame.length > 0) {
                const nodes = solveNodes(frame)
                const solved = solve(nodes)
                const i = frame.findIndex((node) => node.p === p.parent)
                parentFull =
                    i >= 0 ? (solved[i]!.map ?? parentRest) : parentRest
            } else {
                parentFull = parentRest
            }
        }
        const doc = p.element.ownerDocument
        const dpr = doc.defaultView?.devicePixelRatio ?? 1
        const read = unposedRead(p, rect, measured, parentFull, dpr)
        return resolveGeometry(
            p,
            read.rect,
            read.measured,
            parentFull,
            parentRest,
            dpr
        ).geometry
    }

    /**
     * P4-C9: a driven node's rect is drawn under the pose layout wrote last.
     * Divide the parent's map and that pose out, about the transform origin
     * of the box as it is now, and give resolveGeometry the authored map only
     * (the measured computed translate/scale include the pose as well). After
     * a re-layout (a resize in place, a centred move) the origin moved with
     * the box: the origin of the box the pose was written for misplaces A.
     * A rest node's rect is its box.
     */
    function unposedRead(
        p: Participant,
        rect: Box,
        measured: Measured,
        parentFull: Map2,
        dpr: number
    ): { readonly rect: Box; readonly measured: Measured } {
        if (!p.drive || !p.geometry) return { rect, measured }
        const written = writtenPose(p.drive)
        const kx = measured.scale[0] * measured.matrix.a
        const ky = measured.scale[1] * measured.matrix.d
        if (!(written.sx > 0 && written.sy > 0 && kx > 0 && ky > 0)) {
            return { rect, measured }
        }
        const local = mapBox(invert(parentFull), rect)
        const w = local.w / kx
        const h = local.h / ky
        const [originX, originY] = usedOrigin(
            measured.origin,
            measured.originPct,
            w,
            h,
            dpr
        )
        // the transform origin, local frame: the rect is drawn about it
        const ox =
            local.x -
            resolveLen(measured.translate[0], w) -
            measured.scale[0] * measured.matrix.e +
            kx * originX
        const oy =
            local.y -
            resolveLen(measured.translate[1], h) -
            measured.scale[1] * measured.matrix.f +
            ky * originY
        const unposed = {
            x: ox + (local.x - ox - written.tx) / written.sx,
            y: oy + (local.y - oy - written.ty) / written.sy,
            w: local.w / written.sx,
            h: local.h / written.sy,
        }
        const authored = p.drive.authored
        return {
            rect: mapBox(parentFull, unposed),
            measured: {
                ...measured,
                translate: [
                    { px: authored.tx, pct: 0 },
                    { px: authored.ty, pct: 0 },
                ],
                scale: [authored.sx, authored.sy],
            },
        }
    }

    /** Adopts a held node's re-resolved geometry in its frame node too. */
    function adoptHeldGeometry(p: Participant, g: Geometry): void {
        p.geometry = g
        const i = frame.findIndex((node) => node.p === p)
        if (i < 0) return
        frame = frame.map((node, j) =>
            j === i ? { ...node, geometry: g } : node
        )
    }

    /**
     * A held read found the layout changed under the hold (§5.10): A and the
     * presented size are taken from that one read, through the geometry the
     * flush uses, so a release lands at the re-laid-out box. Every held read
     * that adopts a layout (a re-layout move, a resize in place, the read
     * before a release) goes through here.
     */
    function adoptPresented(
        p: Participant,
        hold: DriveHold,
        rect: Box,
        measured: Measured
    ): Geometry {
        const g = heldTakeGeometry(p, rect, measured)
        adoptHeldGeometry(p, g)
        // §5.10: the presented layout box is the rect with the written pose
        // divided out (g.a), not the rect, which still shows the new layout
        // through the old pose's scale. A changed layout size is a resize in
        // place, taken in at rest; a re-layout that keeps the size leaves the
        // size channel (a continuation, or a constant) going toward it
        if (
            Math.abs(g.a.w - hold.size.targetW) > HOLD_SIZE_TOL ||
            Math.abs(g.a.h - hold.size.targetH) > HOLD_SIZE_TOL
        ) {
            hold.size.settleAt(g.a.w, g.a.h)
        } else {
            hold.size.retarget(g.a.w, g.a.h)
        }
        return g
    }

    /** The two layout-offset reads a hold needs; counted in `stats`. */
    function readLayoutOffset(element: HTMLElement): [number, number] {
        stats.layoutOffsets += 2
        return readLayoutOffsets(element)
    }

    /**
     * Camera motion since the last write, from one held read (§5.10). The
     * rect's origin point moved by the camera and by the element's own
     * re-layout as drawn through the pose it was written with. The drawn
     * origin is fixed under any scale about it, so the re-layout moves it by
     * the layout origin's own change: the integer offset change `(dx, dy)`
     * and the origin's place in the resized box (`fx` of each box), both
     * through the parent's current scale. A left edge would also move with
     * the written scale and the size change, which is not camera motion.
     */
    function heldCameraShift(
        p: Participant,
        rect: Box,
        last: Box,
        dx: number,
        dy: number,
        was: { readonly fx: number; readonly fy: number },
        now: { readonly fx: number; readonly fy: number }
    ): { x: number; y: number } {
        const d = p.drive
        const pose = writtenPose(d)
        const sx = (d?.authored.sx ?? 1) * pose.sx
        const sy = (d?.authored.sy ?? 1) * pose.sy
        const i = frame.findIndex((node) => node.p === p)
        const parent = i >= 0 ? frame[i]!.parent : -1
        const map = parent >= 0 ? frame[parent]!.solved?.map : undefined
        const mx = map?.x.k ?? 1
        const my = map?.y.k ?? 1
        const originX = rect.x + now.fx * rect.w - (last.x + was.fx * last.w)
        const originY = rect.y + now.fy * rect.h - (last.y + was.fy * last.h)
        return {
            x: originX - mx * dx - (now.fx * rect.w - was.fx * last.w) / sx,
            y: originY - my * dy - (now.fy * rect.h - was.fy * last.h) / sy,
        }
    }

    /**
     * §5.8 Nested pairs: a pair that starts inside a fading pair (its lead in
     * that pair's lead, its followers in that pair's followers) takes the
     * enclosing pair's fade clock, so the multiplied layers keep coverage 1.
     */
    function alignNestedFades(
        list: readonly Participant[],
        parents: readonly number[],
        index: ReadonlyMap<Participant, number>,
        actions: readonly {
            readonly kind: string
            readonly fadeLead?: boolean
        }[]
    ): void {
        let nested = false
        const nodes: FadeNode[] = list.map((p, i) => {
            const fade = p.drive?.fade
            const role = fade && !fadeEnded(fade) ? fade.role : null
            const action = actions[i]!
            const fresh =
                role === 'lead' &&
                action.kind === 'track' &&
                action.fadeLead === true
            if (fresh && parents[i]! >= 0) nested = true
            const lead = p.drive?.kind === 'follow' ? p.drive.lead : null
            return {
                parent: parents[i]!,
                role,
                leadOf: lead ? (index.get(lead) ?? -1) : -1,
                fresh,
            }
        })
        if (!nested) return
        enclosingFades(nodes).forEach((clock, i) => {
            if (clock < 0) return
            const d = list[i]!.drive
            const from = list[clock]!.drive?.fade
            if (!d?.fade || !from) return
            d.fade = {
                ...d.fade,
                elapsed: from.elapsed,
                origin: from.origin,
                law: from.law,
            }
        })
    }

    /** The capture read phase's rect read for one held element (§5.10, §4.5). */
    function readHolds(): void {
        if (participants.closed || !hasDOM()) return
        for (const p of holds) {
            const hold = p.hold
            if (!hold || hold.state !== 'held') continue
            // removal, adoption or an invalid handle stops the read
            if (!p.element.isConnected) {
                markInvalidated(hold)
                hold.releaseTrack = null
                continue
            }
            if (
                participants.document &&
                p.element.ownerDocument !== participants.document
            ) {
                markInvalidated(hold)
                hold.releaseTrack = null
                continue
            }
            // P4-C7: the held read uses the animated-owned probe on the held
            // element, its participant ancestors and its subtree.
            let animatedOwnedNow = ownedAnimationIn(p.element, true)
            for (let a = p.parent; a && !animatedOwnedNow; a = a.parent) {
                animatedOwnedNow = ownedAnimationIn(a.element, false)
            }
            if (animatedOwnedNow) {
                markInvalidated(hold)
                hold.invalidReason = 'unsupported'
                hold.releaseTrack = null
                continue
            }
            const rect = viewRect(p.element)
            stats.rects += 1
            const last = hold.lastDrawn
            // a key restore since the last frame is not camera motion (R6)
            const rebase = hold.keyRebase
            hold.keyRebase = false
            if (!last) {
                hold.lastDrawn = rect
                hold.shiftX = 0
                hold.shiftY = 0
                continue
            }
            // H18-C: a pending `move` changes H, not the presented rect, so
            // the presented screen delta is the only thing that can have
            // changed. A layout offset is read only when the screen moved: a
            // flush has already recorded the offset it adopted, so a
            // flush-compensated move is not re-detected here (and adds no
            // held-frame read: H18-F).
            const deltaX = rect.x - last.x
            const deltaY = rect.y - last.y
            const was = p.geometry ?? { fx: 0.5, fy: 0.5 }
            if (Math.abs(deltaX) > 0.01 || Math.abs(deltaY) > 0.01) {
                const [layoutLeft, layoutTop] = readLayoutOffset(p.element)
                if (
                    layoutLeft !== hold.layoutLeft ||
                    layoutTop !== hold.layoutTop
                ) {
                    const measured = heldRectSupported(p, rect)
                    if (measured !== null) {
                        // a re-layout that moves the box can resize it too
                        // (a centred element): the hold takes the presented
                        // size like a resize in place
                        const g = adoptPresented(p, hold, rect, measured)
                        const dx = layoutLeft - hold.layoutLeft
                        const dy = layoutTop - hold.layoutTop
                        hold.layoutLeft = layoutLeft
                        hold.layoutTop = layoutTop
                        // only the camera shift is removed from H: the
                        // drawn origin stays at H through the re-layout
                        const shift = heldCameraShift(
                            p,
                            rect,
                            last,
                            dx,
                            dy,
                            was,
                            g
                        )
                        hold.shiftX = rebase ? 0 : shift.x
                        hold.shiftY = rebase ? 0 : shift.y
                        continue
                    }
                }
            }
            let dx = 0
            let dy = 0
            if (!hold.size.near(rect.w, rect.h)) {
                const measured = heldRectSupported(p, rect)
                if (measured === null) {
                    markInvalidated(hold)
                    hold.invalidReason = 'unsupported'
                    hold.releaseTrack = null
                    continue
                }
                // H13-02R: adopt the new A too, not only the presented size;
                // a release must land at the re-laid-out box and restore it
                adoptPresented(p, hold, rect, measured)
                const [layoutLeft, layoutTop] = readLayoutOffset(p.element)
                dx = layoutLeft - hold.layoutLeft
                dy = layoutTop - hold.layoutTop
                hold.layoutLeft = layoutLeft
                hold.layoutTop = layoutTop
            } else if (!hold.size.track) {
                // one hold size tolerance: a sub-threshold presented size is
                // snapped into the state (A stays the target, so a size
                // frozen at the take keeps its continuation for the release)
                hold.size.adoptPresented(rect.w, rect.h)
                // a re-layout in place within that tolerance: the rect's size
                // moved since the frame drew it. A size frozen away from A is
                // drawn as the last frame drew it and costs no further read
                if (
                    Math.abs(rect.w - last.w) > 0.01 ||
                    Math.abs(rect.h - last.h) > 0.01
                ) {
                    const measured = heldRectSupported(p, rect)
                    if (measured !== null) {
                        adoptPresented(p, hold, rect, measured)
                        const [layoutLeft, layoutTop] = readLayoutOffset(
                            p.element
                        )
                        dx = layoutLeft - hold.layoutLeft
                        dy = layoutTop - hold.layoutTop
                        hold.layoutLeft = layoutLeft
                        hold.layoutTop = layoutTop
                    }
                }
            }
            const shift = heldCameraShift(
                p,
                rect,
                last,
                dx,
                dy,
                was,
                p.geometry ?? was
            )
            hold.shiftX = rebase ? 0 : shift.x
            hold.shiftY = rebase ? 0 : shift.y
        }
    }

    /** The participant ancestors of `p` at the last flush, root first. */
    function chainOf(p: Participant): Participant[] {
        const chain: Participant[] = []
        for (let q = p.parent; q; q = q.parent) chain.unshift(q)
        return chain
    }

    /**
     * Adds `p` and its participant ancestors to the frame, so a hold can be
     * solved every frame even when nothing has a track. Existing nodes keep
     * the geometry they were planned with.
     */
    function ensureFrameFor(p: Participant): void {
        if (p.drive === null || p.geometry === null) return
        if (frame.some((node) => node.p === p)) return
        const wanted = new Set<Participant>([...frame.map((n) => n.p)])
        for (const q of [p, ...chainOf(p)]) {
            if (q.geometry !== null && !q.removed) wanted.add(q)
        }
        const depth = new Map<Participant, number>()
        const depthOf = (q: Participant): number => {
            const known = depth.get(q)
            if (known !== undefined) return known
            const value =
                q.parent && wanted.has(q.parent) ? depthOf(q.parent) + 1 : 0
            depth.set(q, value)
            return value
        }
        const nodes = [...wanted].map((q) => ({ q, depth: depthOf(q) }))
        nodes.sort((a, b) => a.depth - b.depth || a.q.order - b.q.order)
        const index = new Map<Participant, number>()
        nodes.forEach(({ q }, i) => index.set(q, i))
        const kept = new Map(frame.map((node) => [node.p, node]))
        frame = nodes.map(({ q }) => {
            const was = kept.get(q)
            if (was) {
                return {
                    p: q,
                    parent:
                        q.parent && index.has(q.parent)
                            ? index.get(q.parent)!
                            : -1,
                    geometry: was.geometry,
                    ancestry: was.ancestry,
                    solveNode: was.solveNode,
                    solved: was.solved,
                }
            }
            const ancestry = new Map<Participant, Matrix>()
            for (const a of chainOf(q)) {
                const g = a.geometry
                if (g) ancestry.set(a, g.matrix)
            }
            return {
                p: q,
                parent:
                    q.parent && index.has(q.parent) ? index.get(q.parent)! : -1,
                geometry: q.geometry!,
                ancestry: ancestry.size > 0 ? ancestry : NO_ANCESTRY,
                solveNode: null,
                solved: null,
            }
        })
    }

    /**
     * Re-plans one descendant's residual from its presented `(B − h, v − ḣ)`
     * toward its A (§5.10). `drawn` and `velocity` are the descendant's
     * absolute presented state; `h` and `dh` the held node's displacement
     * and its rate.
     */
    function planResidual(
        p: Participant,
        drawn: Box | null,
        velocity: BoxVelocity | null,
        h: { x: number; y: number },
        dh: { x: number; y: number },
        reduced: 'jump' | 'clamp' | 'none',
        anchorParent: Participant | null = null,
        parentVelocity: BoxVelocity | null = null,
        parentDrawn: { readonly w: number; readonly h: number } | null = null,
        restOrigin: number | null | undefined = undefined
    ): void {
        const d = p.drive
        const g = p.geometry
        if (!d || !g) return
        const a = g.a
        if (!drawn || !velocity) return
        const before: Box = {
            x: drawn.x - h.x,
            y: drawn.y - h.y,
            w: drawn.w,
            h: drawn.h,
        }
        if (reduced === 'jump') {
            // P4-C8/H13-10R: the jump policy settles a residual at its own A;
            // it stays a rider, so h still carries it with the parent
            d.track = null
            d.timeline = null
            d.target = a
            d.kind = 'static'
            d.elapsed = 0
            d.origin = config.clock.now()
            d.mode = reduced
            return
        }
        const residual: BoxVelocity = {
            x: velocity.x - dh.x,
            y: velocity.y - dh.y,
            w: velocity.w,
            h: velocity.h,
        }
        // §4.5 l.491: a residual no frame has drawn since it was planned from
        // rest (its time origin is still pending and its track is not a
        // moving one; a static residual is A, at rest) re-plans from rest and
        // keeps that origin: its analytic rate was never presented (5.A R12).
        // An undrawn moving residual keeps its start velocity below. A retake
        // passes the state it took before the caught landing settled
        const pendingRest =
            restOrigin === undefined
                ? d.origin !== null && !(d.track?.moving ?? false)
                    ? d.origin
                    : null
                : restOrigin
        const undrawnFromRest = pendingRest !== null
        const moving =
            !undrawnFromRest &&
            (Math.abs(residual.x) > 1e-6 ||
                Math.abs(residual.y) > 1e-6 ||
                Math.abs(residual.w) > 1e-6 ||
                Math.abs(residual.h) > 1e-6)
        const motion = config.motionOf(p, reduced)
        // H13-08/P4-C10: preserve an anchored child's layoutAnchor in the
        // residual frame; the solve then rides the parent's drawn anchor
        const anchor = p.options.layoutAnchor
        const pg = anchor && anchorParent ? anchorParent.geometry : null
        let path: AnchorPath | null = null
        if (anchor && pg) {
            const parentResidualV = parentVelocity
                ? {
                      x: parentVelocity.x - dh.x,
                      y: parentVelocity.y - dh.y,
                      w: parentVelocity.w,
                      h: parentVelocity.h,
                  }
                : ZERO_VELOCITY
            const point = (box: Box) => ({
                x: box.x + anchor.x * box.w,
                y: box.y + anchor.y * box.h,
            })
            const from = point(before)
            const to = point(a)
            const parentPoint = point(pg.a)
            // H13-08R: `before` is displaced by the held origin h, but an
            // anchor offset is measured from the parent's drawn anchor, not
            // its origin. A parent size change under the hold contributes
            // (u − fx)·Δw at the anchor; without it the child jumps by that
            // amount when the parent reflows.
            const anchorDX = parentDrawn
                ? (anchor.x - pg.fx) * (parentDrawn.w - pg.a.w)
                : 0
            const anchorDY = parentDrawn
                ? (anchor.y - pg.fy) * (parentDrawn.h - pg.a.h)
                : 0
            path = {
                u: anchor.x,
                v: anchor.y,
                fromX: from.x - parentPoint.x - anchorDX,
                fromY: from.y - parentPoint.y - anchorDY,
                toX: to.x - parentPoint.x,
                toY: to.y - parentPoint.y,
                velocity: moving
                    ? {
                          x:
                              residual.x +
                              anchor.x * residual.w -
                              (parentResidualV.x +
                                  anchor.x * parentResidualV.w),
                          y:
                              residual.y +
                              anchor.y * residual.h -
                              (parentResidualV.y +
                                  anchor.y * parentResidualV.h),
                      }
                    : null,
            }
        }
        const refusal: { settle: number | null } = { settle: null }
        const track = createTrack(
            before,
            a,
            moving ? residual : null,
            g.fx,
            g.fy,
            p.options.layout ?? true,
            moving ? { ...motion, delay: 0 } : motion,
            path,
            refusal
        )
        if (typeof track === 'string') {
            // H13-30: a refused residual is not silently ignored. Keep the
            // child riding h at its own A (a residual jump) and report the
            // typed refusal; the hold itself continues.
            if (track === 'spring-timeout') {
                diagnostics.diagnose('spring-timeout', 'snap', {
                    element: p.element,
                    reason: 'unsupported',
                    springSettleMs:
                        refusal.settle === null ? null : refusal.settle * 1000,
                })
            } else {
                warn(
                    'ANI_DEV_LAYOUT_REDUCED_NO_FIT',
                    p.element,
                    DEV
                        ? 'reduced motion found no residual path that fits maxDuration; the descendant residual jumps to its layout.'
                        : ''
                )
                diagnostics.diagnose('reduced-no-fit', 'snap', {
                    element: p.element,
                    reason: 'reduced',
                })
            }
            d.track = null
            d.timeline = null
            d.target = a
            d.kind = 'static'
            d.elapsed = 0
            d.origin = config.clock.now()
            d.mode = reduced
            return
        }
        // §4.5: a moving residual continues its drive's time (the last painted
        // frame, or the origin of a track no frame has drawn yet); one at
        // rest starts from rest now
        const origin: TimeOrigin = moving
            ? d.origin
            : undrawnFromRest
              ? pendingRest
              : config.clock.now()
        if (d.run) {
            const old = d.run
            old.nodes.delete(p)
            d.run = null
            runLedger.interrupt(old)
        }
        d.kind = 'track'
        d.track = track
        d.timeline = null
        d.target = a
        d.elapsed = 0
        d.origin = origin
        d.mode = reduced
        d.lead = null
        d.fade = null
        d.radiusBlend = null
    }

    /** Every registered participant under `element` in the flat tree. */
    function descendantsOf(element: HTMLElement): Participant[] {
        const found: Participant[] = []
        for (const q of participants.values()) {
            if (q.removed || !q.element.isConnected || q.element === element)
                continue
            if (containsFlat(element, q.element)) found.push(q)
        }
        return found
    }

    /** The landing cannot erase a descendant's independent residual motion. */
    function hasLiveResiduals(hold: DriveHold): boolean {
        for (const rider of hold.rides) {
            const drive = rider.drive
            const fade = drive?.fade
            if (runs(drive) || (fade && !fadeEnded(fade))) return true
        }
        return false
    }

    /**
     * Ends a hold at its end state: every handle terminal, every drive
     * settled, its completion settled with `result` (§5.10).
     */
    function finishHold(hold: DriveHold, result: LayoutDriveResult): void {
        hold.outcome.settle(result)
        const p = hold.owner
        holds.delete(p)
        if (p.hold === hold) p.hold = null
        hold.releaseTrack = null
        // the owner first: its riders rest only under an ancestor that still
        // animates after it settled (its own track ends when it settles)
        settleOrRest(p)
        for (const rider of hold.rides) {
            if (rider.ride === hold) rider.ride = null
            settleOrRest(rider)
        }
        hold.rides.clear()
        pruneFrame()
        stats.tracks = countTracks()
        if (
            !frame.some(
                (node) => node.p.drive !== null && node.p.drive.kind !== 'held'
            )
        ) {
            realizer.stop()
        }
        // a release that lands at once happens outside a flush/frame: its
        // byte-exact restores must reach the DOM now, not in a later commit
        if (!runLedger.deferring) writes.commit()
    }

    /** A held element's take: validates, reads, freezes the origin channels and starts frames. */
    function takeDrive(element: HTMLElement): LayoutDriveHandle {
        const p = participants.get(element)
        if (!p || p.removed) {
            throw invalidOptions(
                'type',
                DEV
                    ? 'take: the element is not registered in this layout group.'
                    : ''
            )
        }
        if (!element.isConnected) {
            throw invalidOptions(
                'type',
                DEV ? 'take: the element is not connected.' : ''
            )
        }
        participants.assertDocument(element)
        if (participants.closed) {
            throw invalidOptions(
                'type',
                DEV ? 'take: the layout group is disposed.' : ''
            )
        }
        // P4-C1: a released/cancelled landing may be caught again, but only
        // after every precondition and the current take geometry validate.
        // Nothing below may mutate the old landing before the new hold is
        // certain to be created.
        const existingHold = p.hold
        if (existingHold !== null) {
            if (
                existingHold.state !== 'released' &&
                existingHold.state !== 'cancelled'
            ) {
                throw invalidOptions(
                    'type',
                    DEV ? 'take: the element is already held or landing.' : ''
                )
            }
        }
        if (p.drive?.kind === 'follow' || p.drive?.kind === 'held') {
            // P4-C2: an exiting follower is inert and being removed; the
            // internal follower hold is not a drive hold
            warn(
                'ANI_DEV_DRIVE_FOLLOWER_TAKE',
                element,
                DEV
                    ? 'take refused an exiting crossfade follower: it is inert and being removed.'
                    : ''
            )
            diagnostics.diagnose('drive-rejected', 'none', { element })
            throw invalidOptions(
                'type',
                DEV
                    ? 'take: an exiting crossfade follower is inert and cannot be taken.'
                    : ''
            )
        }
        // no held ancestor or descendant
        for (const q of participants.values()) {
            const other = q.hold
            if (!other || q === p) continue
            if (!isLiveHold(other)) continue
            if (
                containsFlat(q.element, element) ||
                containsFlat(element, q.element)
            ) {
                throw invalidOptions(
                    'type',
                    DEV
                        ? 'take: a held element cannot have a held ancestor or descendant.'
                        : ''
                )
            }
        }
        if (layoutRuntime.mode === 'snap') {
            diagnostics.diagnose('runtime-disabled', 'snap', {
                element,
                reason: 'disabled',
            })
            return terminalHandle()
        }
        if (config.waapi) {
            throw invalidOptions(
                'type',
                DEV
                    ? "the 'waapi' engine cannot take a drive hold; use engine: 'raf'."
                    : ''
            )
        }
        // H18-D: take may run before the first flush (the scene starts at rest
        // and takes immediately). Resolve the current participant parentage
        // so a nested held node and its riders are solved under their real
        // parents, not as top-level nodes whose pose the browser composes
        // again under the parent (the nested held title's double h).
        const current = treeReader.pass()
        current.list.forEach((q, i) => {
            const parent = current.parents[i]!
            q.parent = parent >= 0 ? current.list[parent]! : null
        })
        const doc = element.ownerDocument
        const snappedReference = snapsReferenceBox(doc)
        // the support check on the presented box (§4.2): one rect, one
        // layout-size pair and one computed style, all before any write
        const rect = viewRect(element)
        stats.rects += 1
        const offset = readOffsetSize(element)
        stats.offsets += 1
        const style = readComputedStyle(element)
        stats.styles += 1
        const measured = measure(
            element,
            ownsRadius(p.options),
            () => animatedOwned(doc),
            snappedReference,
            style,
            readTransform(style)
        )
        if (measured.unsupported) {
            throw invalidOptions(
                'type',
                DEV
                    ? `take: the element cannot be driven (${measured.unsupported}).`
                    : ''
            )
        }
        if (!(rect.w > 0) || !(rect.h > 0)) {
            throw invalidOptions(
                'type',
                DEV ? 'take: the element is zero-sized.' : ''
            )
        }
        // E = E_π · p · q: fold the participant ancestors' exact scales into
        // this node's pose and run the §4.2 comparison once for this element
        const engine = engineState()
        let expectedX = 1
        let expectedY = 1
        for (const a of chainOf(p)) {
            const apose = engine.poses.get(a) ?? writtenPose(a.drive)
            const ag = a.geometry
            if (ag) {
                expectedX *= apose.sx * ag.inner.x.k
                expectedY *= apose.sy * ag.inner.y.k
                continue
            }
            // an undriven participant ancestor has no geometry: its computed
            // scale is its inner map (the §4.2 check would read it too)
            const astyle = readComputedStyle(a.element)
            stats.styles += 1
            const at = readTransform(astyle)
            if (typeof at === 'string') {
                throw invalidOptions(
                    'type',
                    DEV
                        ? `take: a participant ancestor cannot be measured (${at}).`
                        : ''
                )
            }
            expectedX *= apose.sx * at.scale[0] * at.matrix.a
            expectedY *= apose.sy * at.scale[1] * at.matrix.d
        }
        const pose = engine.poses.get(p) ?? writtenPose(p.drive)
        // the computed scale holds the pose the engine wrote: q is divided out
        const ownX = (measured.scale[0] * measured.matrix.a) / (pose.sx || 1)
        const ownY = (measured.scale[1] * measured.matrix.d) / (pose.sy || 1)
        if (!(ownX > 0) || !(ownY > 0)) {
            throw invalidOptions(
                'type',
                DEV ? 'take: the element has a zero or negative scale.' : ''
            )
        }
        const support = supportCheck(
            [
                {
                    parent: -1,
                    rect,
                    offset,
                    pose: {
                        sx: expectedX * pose.sx,
                        sy: expectedY * pose.sy,
                    },
                },
            ],
            () => ({ sx: ownX, sy: ownY }),
            () => {
                const exact = borderSize(style)
                return exact
                    ? { w: exact[0], h: exact[1] }
                    : { w: Number.NaN, h: Number.NaN }
            }
        )
        if (!support.supported[0]) {
            throw invalidOptions(
                'type',
                DEV ? 'take: the element geometry is not supported.' : ''
            )
        }
        const frameNodes = frame.length > 0 ? solveNodes(frame) : []
        const frameSolved = frameNodes.length > 0 ? solve(frameNodes) : []
        const frameMaps = new Map<Participant, Map2>()
        const drawnMap = new Map<Participant, Box>()
        frame.forEach((node, i) => {
            frameMaps.set(node.p, frameSolved[i]!.map)
            drawnMap.set(node.p, frameSolved[i]!.drawn)
        })
        // a rest participant has no measured geometry; take measures it now,
        // through the same resolveGeometry the flush uses, so its A and
        // frame maps are exact without adding a read to any frame
        let parentFull: Map2 = IDENTITY_MAP
        let parentRest: Map2 = IDENTITY_MAP
        if (p.parent) {
            const parent = p.parent
            parentFull =
                frame.findIndex((node) => node.p === parent) >= 0
                    ? (frameMaps.get(parent) ?? IDENTITY_MAP)
                    : (parent.geometry?.rest ?? IDENTITY_MAP)
            parentRest = parent.geometry?.rest ?? IDENTITY_MAP
        }
        const dpr = doc.defaultView?.devicePixelRatio ?? 1
        // P4-C9: take reads, not the stale last-flush geometry. A driven
        // node's rect is under its last written pose; divide parent and pose
        // out before resolving the CSS box. A rest node's rect is its box.
        const read = unposedRead(p, rect, measured, parentFull, dpr)
        const g = resolveGeometry(
            p,
            read.rect,
            read.measured,
            parentFull,
            parentRest,
            dpr
        ).geometry

        // Everything validated: now the old landing may be settled. Its
        // presented state is captured first so the new hold starts exactly
        // where the finger caught it.
        let retake: RetakeState | null = null
        if (existingHold !== null) {
            const drawn0 = new Map<Participant, Box>()
            const rate0 = new Map<Participant, BoxVelocity>()
            const tracked0 = new Set<Participant>()
            const restOrigins0 = new Map<Participant, number>()
            const rates0 =
                frameNodes.length > 0 ? drawnRates(frameNodes).velocities : []
            frame.forEach((node, i) => {
                drawn0.set(node.p, frameSolved[i]!.drawn)
                rate0.set(node.p, rates0[i]!)
                if (
                    node.p !== p &&
                    node.p.drive?.kind === 'track' &&
                    runs(node.p.drive)
                ) {
                    tracked0.add(node.p)
                    const o = node.p.drive.origin
                    if (o !== null && !(node.p.drive.track?.moving ?? false))
                        restOrigins0.set(node.p, o)
                }
            })
            const pRate = rate0.get(p) ?? ZERO_VELOCITY
            retake = {
                takeX: rect.x + g.fx * rect.w,
                takeY: rect.y + g.fy * rect.h,
                velocity: originVelocity(pRate, g.fx, g.fy),
                size: existingHold.size.clone(),
                painted: existingHold.painted,
                drawn: drawn0,
                rates: rate0,
                tracked: tracked0,
                restOrigins: restOrigins0,
            }
            // §5.10: a landing caught by a new take ends 'interrupted'
            existingHold.outcome.settle('interrupted')
            markInvalidated(existingHold)
            existingHold.releaseTrack = null
            invalidateHold(p)
            if (p.drive) settle(p)
            pruneFrame()
            if (!runLedger.deferring) {
                // a fault in these restores aborts the boundary cleanly and
                // leaves no new hold behind
                const ok = frameBoundary(
                    () => {
                        writes.commit()
                        return true
                    },
                    false,
                    null
                )
                if (!ok) return terminalHandle()
            }
            p.geometry = null
        }
        // the take read is the node's A from now on, in its frame node too: a
        // node already in the frame (a rider, a running track) would keep the
        // geometry of the flush that planned it, and its landing would aim at
        // an A the release does not use (§5.10)
        adoptHeldGeometry(p, g)
        // the baseline the first held read measures camera motion against:
        // the last solve's analytic drawn box, unless none is current (the
        // node is not in the frame, or a key restore since the last frame
        // changed it or an ancestor): then the take's own read (5.A R6)
        const restored = [p, ...chainOf(p)].some((q) => keyRestored.has(q))
        const analytic = (restored ? undefined : drawnMap.get(p)) ?? rect
        const takeX = retake ? retake.takeX : rect.x + g.fx * rect.w
        const takeY = retake ? retake.takeY : rect.y + g.fy * rect.h
        const drawnVelocity = engine.rates.get(p) ?? ZERO_VELOCITY
        // A trackless child under an animating participant ancestor is
        // counter-projected to its own A, so its own drawn rate is zero. The
        // handle must still carry the ancestor's drawn origin velocity
        // (P4-C10): the finger catches that motion.
        const ownTrack =
            p.drive?.kind === 'track' &&
            p.drive.track !== null &&
            p.drive.timeline === null &&
            !trackEnded(p.drive.track, p.drive.elapsed)
        let ancestorVX = 0
        let ancestorVY = 0
        if (!retake && !ownTrack && p.drive?.timeline === null) {
            const chain = chainOf(p)
            for (let i = chain.length - 1; i >= 0; i--) {
                const ancestor = chain[i]!
                const rate = engine.rates.get(ancestor)
                if (!rate) continue
                const v = originVelocity(
                    rate,
                    ancestor.geometry?.fx ?? 0.5,
                    ancestor.geometry?.fy ?? 0.5
                )
                if (Math.hypot(v.x, v.y) > 1e-6) {
                    ancestorVX = v.x
                    ancestorVY = v.y
                    break
                }
            }
        }
        const own = originVelocity(drawnVelocity, g.fx, g.fy)
        const velocity: LayoutDriveVector = retake
            ? retake.velocity
            : { x: own.x + ancestorVX, y: own.y + ancestorVY }
        // a running track is the size continuation. A kept pose timeline has
        // no single size track: its size continues from the presented size
        // and the timeline's size rate (continuous at the take, 5.A R7)
        const running =
            p.drive?.kind === 'track' &&
            p.drive.track !== null &&
            p.drive.timeline === null &&
            !trackEnded(p.drive.track, p.drive.elapsed)
        const kept =
            p.drive?.kind === 'track' &&
            p.drive.timeline !== null &&
            !timelineEnded(p.drive.timeline)
        const sizeTrack = running ? p.drive!.track : null
        const size =
            retake?.size ??
            new HeldSize({
                track: sizeTrack,
                elapsed: p.drive?.elapsed ?? 0,
                origin: p.drive ? p.drive.origin : config.clock.now(),
                ...(sizeTrack
                    ? trackSize(sizeTrack, p.drive!.elapsed)
                    : {
                          w: rect.w,
                          h: rect.h,
                          vw: kept ? drawnVelocity.w : 0,
                          vh: kept ? drawnVelocity.h : 0,
                      }),
                targetW: g.a.w,
                targetH: g.a.h,
            })
        size.retarget(g.a.w, g.a.h)
        // §5.10: the size channels keep a track aimed at the take read's A; a
        // continuation that ends elsewhere (5.A R1) or a kept timeline's size
        // (R7) continues toward it, ending when its motion would have ended
        if ((size.track !== null || kept) && !size.near(g.a.w, g.a.h)) {
            aimHeldSize(
                p,
                size,
                g.a,
                g.fx,
                g.fy,
                size.origin,
                config.reducedMode,
                size.track
                    ? trackEndTime(size.track) - size.elapsed
                    : kept
                      ? timelineRemaining(p.drive!.timeline!)
                      : null
            )
        }
        if (!p.drive) {
            ensureDrive(
                p,
                'static',
                g,
                [],
                config.reducedMode,
                knownTransformAnchoring(doc) === true && !config.waapi
            )
        }
        const [holdLayoutLeft, holdLayoutTop] = readLayoutOffset(element)
        const hold: DriveHold = {
            handle: undefined as unknown as LayoutDriveHandle,
            owner: p,
            state: 'held',
            outcome: new DriveOutcome(),
            hx: takeX,
            hy: takeY,
            takeX,
            takeY,
            velocity,
            shiftX: retake ? 0 : rect.x - analytic.x,
            shiftY: retake ? 0 : rect.y - analytic.y,
            lastDrawn: { ...(retake ? rect : analytic) },
            paintedBox: { ...(retake ? rect : analytic) },
            layoutLeft: holdLayoutLeft,
            layoutTop: holdLayoutTop,
            size,
            releaseTrack: null,
            releaseElapsed: 0,
            releaseOrigin: null,
            releaseDrawn: false,
            keyRebase: false,
            // a node presented moving was drawn so by its last painted frame
            painted:
                (retake?.painted ?? false) ||
                Math.hypot(velocity.x, velocity.y) > 1e-9,
            releaseTarget: null,
            releaseMode: config.reducedMode,
            lastHX: 0,
            lastHY: 0,
            rides: new Set(),
            invalidReason: null,
            override: null,
        }
        const handle = makeHandle(hold)
        hold.handle = handle
        p.hold = hold
        holds.add(p)
        ensureFrameFor(p)
        // descendants ride one common displacement from the take (§5.10)
        const h = {
            x: takeX - (g.a.x + g.fx * g.a.w),
            y: takeY - (g.a.y + g.fy * g.a.h),
        }
        const anchorDrawnOf = (
            parent: Participant | null
        ): { w: number; h: number } | null => {
            if (!parent) return null
            if (parent === p) {
                return retake ? (retake.drawn.get(p) ?? rect) : rect
            }
            const b = retake ? retake.drawn.get(parent) : drawnMap.get(parent)
            if (b) return b
            if (parent.hold) {
                return { w: parent.hold.size.w, h: parent.hold.size.h }
            }
            return parent.geometry?.a ?? null
        }
        for (const q of descendantsOf(element)) {
            const qg = measureGeometry(stats, q, frameMaps)
            if (!qg) continue
            if (!q.drive) {
                ensureDrive(
                    q,
                    'static',
                    qg,
                    [],
                    config.reducedMode,
                    knownTransformAnchoring(doc) === true && !config.waapi
                )
            }
            q.ride = hold
            hold.rides.add(q)
            ensureFrameFor(q)
            if (retake) {
                const b = retake.drawn.get(q) ?? null
                const v = retake.rates.get(q) ?? null
                if (retake.tracked.has(q) && b && v) {
                    planResidual(
                        q,
                        b,
                        v,
                        h,
                        velocity,
                        config.reducedMode,
                        q.parent,
                        q.parent
                            ? (retake.rates.get(q.parent) ?? ZERO_VELOCITY)
                            : null,
                        anchorDrawnOf(q.parent),
                        retake.restOrigins.get(q) ?? null
                    )
                }
            } else if (q.drive?.kind === 'track' && runs(q.drive)) {
                const b = drawnMap.get(q) ?? qg.a
                const v = engine.rates.get(q) ?? ZERO_VELOCITY
                planResidual(
                    q,
                    b,
                    v,
                    h,
                    velocity,
                    config.reducedMode,
                    q.parent,
                    q.parent
                        ? (engine.rates.get(q.parent) ?? ZERO_VELOCITY)
                        : null,
                    anchorDrawnOf(q.parent)
                )
            }
        }
        hold.lastHX = h.x
        hold.lastHY = h.y
        realizer.start()
        // H13-05R2: the old landing's restores were committed in this task;
        // write the new hold's t = 0 pose before returning, so a synchronous
        // read after take is the drawn box B, not the restored layout A
        if (retake !== null && !runLedger.deferring) {
            frameBoundary(
                () => {
                    step(null)
                    writes.commit()
                    return true
                },
                false,
                null
            )
        }
        return handle
    }

    /** The handle object shared by the live hold and the terminal snap result. */
    function makeHandle(hold: DriveHold): LayoutDriveHandle {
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
                    warnReleaseOrder(hold)
                    releaseHold(hold, velocity, 'released')
                }
                return hold.outcome.completion()
            },
            cancel() {
                if (hold.state === 'held') {
                    warnReleaseOrder(hold)
                    releaseHold(hold, { x: 0, y: 0 }, 'cancelled')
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
    function warnReleaseOrder(hold: DriveHold): void {
        if (!DEV || captureController.current === null) return
        warn(
            'ANI_DEV_DRIVE_RELEASE_ORDER',
            hold,
            DEV
                ? 'release() or cancel() ran while a capture was open and not flushed: the landing starts toward the old layout and the flush retargets it. Commit first (group.update(commit), or let the framework flush), then release.'
                : ''
        )
    }

    function terminalHandle(): LayoutDriveHandle {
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
     * Release or cancel (§5.10): the held origin starts its own track toward
     * the current A with the supplied velocity exactly once; the release
     * velocity never enters a descendant's residual. `'jump'` lands at A with
     * no motion.
     */
    /**
     * §5.10 "size channels keep their track": a held node's size continuation
     * is a track aimed at its size target. One that ends elsewhere (a contract
     * miss moved A under a running track), or a size a kept pose timeline
     * draws with no single size track, continues from the current size and
     * rate toward `target`, ending when the motion it continues would have
     * ended (`remaining` seconds, when known). No read. An aimed continuation
     * is left alone; a constant size starts from rest under the full motion.
     */
    function aimHeldSize(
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

    function releaseHold(
        hold: DriveHold,
        velocity: LayoutDriveVector,
        state: 'released' | 'cancelled'
    ): void {
        const p = hold.owner
        const d = p.drive
        let g = p.geometry
        if (!d || !g) {
            markInvalidated(hold)
            hold.releaseTrack = null
            return
        }
        // one last read before the release: the current screen shift, the
        // current A and a final support check (outside a frame, so no write
        // precedes it)
        let presented: Box | null = null
        const was = { fx: g.fx, fy: g.fy }
        if (p.element.isConnected) {
            const rect = viewRect(p.element)
            stats.rects += 1
            presented = rect
            const last = hold.lastDrawn
            // the element's own re-layout (its integer offset, its size) is
            // not camera motion, so the offsets are read when the rect moved
            let dx = 0
            let dy = 0
            if (
                last !== null &&
                (Math.abs(rect.x - last.x) > 0.01 ||
                    Math.abs(rect.y - last.y) > 0.01 ||
                    Math.abs(rect.w - last.w) > 0.01 ||
                    Math.abs(rect.h - last.h) > 0.01)
            ) {
                const [layoutLeft, layoutTop] = readLayoutOffset(p.element)
                dx = layoutLeft - hold.layoutLeft
                dy = layoutTop - hold.layoutTop
                hold.layoutLeft = layoutLeft
                hold.layoutTop = layoutTop
            }
            const sizeMoved = last !== null && !hold.size.near(rect.w, rect.h)
            // a re-layout that moves the box at its size (as the held read
            // takes it): the release lands at the new A. Under an open
            // capture that re-layout is the commit's, which the flush adopts
            // and retargets the landing to (§5.10 "Commit before release")
            const layoutMoved =
                captureController.current === null && (dx !== 0 || dy !== 0)
            const layoutDelta = Math.max(
                Math.abs(rect.w - g.a.w),
                Math.abs(rect.h - g.a.h)
            )
            if (
                sizeMoved ||
                layoutMoved ||
                (!hold.size.track && layoutDelta > 0.01)
            ) {
                const measured = heldRectSupported(p, rect)
                if (measured === null) {
                    markInvalidated(hold)
                    hold.invalidReason = 'unsupported'
                    hold.releaseTrack = null
                    warn(
                        'ANI_DEV_DRIVE_HOLD_UNSUPPORTED',
                        p.element,
                        DEV
                            ? 'a held element cannot be drawn exactly any more; the hold ends and the element snaps to its layout.'
                            : ''
                    )
                    diagnostics.diagnose('unsupported-geometry', 'snap', {
                        element: p.element,
                        reason: 'unsupported',
                    })
                    finishHold(hold, 'invalidated')
                    return
                }
                // H13-02R: release/landing target from the take read
                g = adoptPresented(p, hold, rect, measured)
            }
            if (last) {
                // camera motion since the last write
                const shift = heldCameraShift(p, rect, last, dx, dy, was, g)
                hold.shiftX = shift.x
                hold.shiftY = shift.y
            }
        }
        hold.state = state
        const reduced = config.reducedMode
        const target = g.a
        // §4.5: a hold a frame has drawn continues that frame's time; one no
        // frame has drawn starts from rest at this instant. Its size
        // continuation starts in step with it.
        const origin: TimeOrigin = hold.painted ? null : config.clock.now()
        // H18-E, §4.5: the release starts at the presented origin of the last
        // painted frame, moved by the camera since, not at the last finger
        // target H and not at a pose written since without a frame (a flush,
        // a resize in place in this task): neither was ever on screen. `H` is
        // only the fallback when the element could not be read.
        const painted = presented ? hold.paintedBox : null
        const originX = painted
            ? painted.x + g.fx * painted.w + hold.shiftX
            : hold.hx - hold.shiftX
        const originY = painted
            ? painted.y + g.fy * painted.h + hold.shiftY
            : hold.hy - hold.shiftY
        if (reduced === 'jump') {
            // jump: land at A with no motion; the size snaps too
            hold.size.settleAt(target.w, target.h)
            hold.releaseTrack = null
            hold.releaseTarget = target
            finishHold(hold, 'ended')
            return
        }
        // the size continuation is independent of the release origin: plan it
        // now if the presented size differs from A beyond the hold tolerance,
        // or re-aim one that ends elsewhere (5.A R1), so the landing settles
        if (hold.size.near(target.w, target.h)) {
            hold.size.settleAt(target.w, target.h)
        } else {
            const continued = hold.size.track
            aimHeldSize(
                p,
                hold.size,
                target,
                g.fx,
                g.fy,
                origin,
                reduced,
                continued ? trackEndTime(continued) - hold.size.elapsed : null
            )
        }
        const size = { w: hold.size.w, h: hold.size.h }
        const before: Box = {
            x: originX - g.fx * size.w,
            y: originY - g.fy * size.h,
            w: size.w,
            h: size.h,
        }
        const distance = Math.max(
            Math.abs(before.x + g.fx * before.w - (target.x + g.fx * target.w)),
            Math.abs(before.y + g.fy * before.h - (target.y + g.fy * target.h))
        )
        const sizeDistance = Math.max(
            Math.abs(before.w - target.w),
            Math.abs(before.h - target.h)
        )
        const speed = Math.hypot(velocity.x, velocity.y)
        if (
            speed < 1e-9 &&
            distance <= HOLD_ORIGIN_TOL &&
            sizeDistance <= HOLD_SIZE_TOL &&
            !hasLiveResiduals(hold)
        ) {
            hold.releaseTrack = null
            hold.releaseTarget = target
            finishHold(hold, 'ended')
            return
        }
        const moving =
            speed > 1e-9 ||
            Math.abs(hold.size.vw) > 1e-6 ||
            Math.abs(hold.size.vh) > 1e-6
        const motion = config.motionOf(p, reduced)
        const refusal: { settle: number | null } = { settle: null }
        const track = createTrack(
            before,
            target,
            {
                x: velocity.x,
                y: velocity.y,
                w: 0,
                h: 0,
            },
            g.fx,
            g.fy,
            true,
            moving ? { ...motion, delay: 0 } : motion,
            null,
            refusal
        )
        if (typeof track === 'string') {
            // P4-C8: a reduced no-fit is a released jump, not invalidation;
            // a spring refusal is a typed snap
            if (track === 'spring-timeout') {
                diagnostics.diagnose('spring-timeout', 'snap', {
                    element: p.element,
                    reason: 'unsupported',
                    springSettleMs:
                        refusal.settle === null ? null : refusal.settle * 1000,
                })
            } else {
                warn(
                    'ANI_DEV_LAYOUT_REDUCED_NO_FIT',
                    p.element,
                    DEV
                        ? 'reduced motion found no release path that fits maxDuration; the element lands at its layout.'
                        : ''
                )
                diagnostics.diagnose('reduced-no-fit', 'snap', {
                    element: p.element,
                    reason: 'reduced',
                })
            }
            hold.releaseTrack = null
            hold.releaseTarget = target
            hold.size.settleAt(target.w, target.h)
            finishHold(hold, 'ended')
            return
        }
        hold.releaseTrack = track
        hold.releaseElapsed = 0
        hold.releaseOrigin = origin
        hold.releaseDrawn = false
        hold.releaseTarget = target
        hold.releaseMode = reduced
        d.kind = 'track'
        d.track = track
        d.timeline = null
        d.target = target
        d.elapsed = 0
        d.origin = origin
        d.mode = reduced
        if (
            trackEnded(track, 0) &&
            !runLedger.deferring &&
            !config.clock.inFrame
        ) {
            // An explicit jump needs no clock time. Re-solve the scene so
            // live ancestors and descendant residuals keep their projection;
            // finishing the entire hold here would incorrectly erase them.
            runLedger.defer()
            try {
                const running = frameBoundary(
                    () => {
                        const active = step(null)
                        writes.commit()
                        return active
                    },
                    false,
                    null
                )
                if (running) realizer.start()
                else realizer.stop()
            } finally {
                if (runLedger.undefer()) runLedger.flushDeferred()
            }
        } else {
            realizer.start()
        }
    }

    /* ───────────────────────── WAAPI (§10) ───────────────────────── */

    function stopAnimation(p: Participant): void {
        const running = animations.get(p)
        if (!running) return
        animations.delete(p)
        running.animation.cancel()
    }

    /** Each WAAPI track's elapsed time is its animation's. */
    function syncAnimations(): void {
        for (const [p, { animation }] of animations) {
            if (p.drive) p.drive.elapsed = elapsedOf(animation)
        }
    }

    /**
     * One animation per track that does not have one: from the track's start
     * pose to the authored translate, keeping the running ones.
     */
    function playTracks(): void {
        // §4.5: every WAAPI track starts from rest at this flush (§10)
        const origin = now()
        let settled = false
        for (const node of frame) {
            const p = node.p
            const d = p.drive
            if (d?.kind !== 'track' || !d.track) continue
            if (animations.get(p)?.track === d.track) continue
            stopAnimation(p)
            const track = d.track
            if (trackEnded(track, d.elapsed)) {
                // A zero-delay timing jump is already at A. Do not create a
                // paused native animation that would need another frame.
                settle(p)
                settled = true
                continue
            }
            // the WAAPI engine rejects springs at validation (§10)
            const law = track.law as Extract<TrackLaw, { kind: 'timing' }>
            const start = drawnBoxes(solveNodes([{ ...node, parent: -1 }]))[0]!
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
                    if (animations.get(p)?.animation !== animation) return
                    d.elapsed = trackEndTime(track)
                    settle(p)
                    writes.commit()
                    pruneFrame()
                    stats.tracks = animations.size
                }
            )
            animations.set(p, { animation, track })
        }
        if (settled) {
            writes.commit()
            pruneFrame()
        }
        stats.tracks = animations.size
    }

    function restoreOpacity(element: HTMLElement, d: Drive): void {
        if (!d.saved.has('opacity')) return
        writes.queueRestore(element, d, OPACITY_PROPERTIES)
        d.written.delete('opacity')
    }

    /** Ends a crossfade: the lead owns no opacity any more, a follower stays invisible. */
    function endFade(p: Participant): void {
        const d = p.drive!
        const fade = d.fade!
        if (fade.role === 'lead') {
            d.fade = null
            restoreOpacity(p.element, d)
            return
        }
        if (fade.finished) return
        // The follower's opacity and presence release end at `p = 1` (§5.8);
        // its pose keeps following the lead's clamped track to its own end so
        // the pair never draws at two different timelines (§9.4). A jump
        // converts this drive to `held` at the caller.
        fade.finished = true
        writes.writeValue(p.element, d, 'opacity', '0')
        d.release?.()
        d.release = null
    }

    /**
     * §5.8/§9.1: when the scope settles for a cause that is not the author's
     * removal, a live crossfade still ends as a completed fade. The exiting
     * follower belongs to presence, so it is held invisible and inert at its
     * last pose until presence unmounts it; `settle` must not restore its
     * authored opacity and `inert` while it is still mounted.
     */
    function holdFinishedFollower(p: Participant): void {
        const d = p.drive
        if (!d || d.kind === 'held' || d.fade?.role !== 'follower') return
        endFade(p)
        d.kind = 'held'
    }

    /**
     * What one clock update advances a time by (§4.5): a running time the
     * frame's `dt`, a pending origin the clock's start delta from it.
     */
    function advanceOf(origin: TimeOrigin, dt: number): number {
        return origin === null ? dt : config.clock.startDelta(origin)
    }

    /**
     * Solves the current frame; `dt === null` writes the current time without
     * advancing (the flush's t = 0 pose). Returns whether anything animates.
     */
    function step(dt: number | null): boolean {
        // a clock frame re-solves every presented box (5.A R6)
        if (dt !== null) keyRestored.clear()
        // a held read (or a lifecycle event) invalidated a hold: its event
        // rule runs now, after every read of this frame
        for (const p of holds) {
            const hold = p.hold
            if (!hold || hold.state !== 'invalidated') continue
            if (hold.invalidReason === 'unsupported') {
                warn(
                    'ANI_DEV_DRIVE_HOLD_UNSUPPORTED',
                    p.element,
                    DEV
                        ? 'a held element cannot be drawn exactly any more (a map the engine does not own or a box resize); the hold ends and the element snaps to its layout.'
                        : ''
                )
                diagnostics.diagnose('unsupported-geometry', 'snap', {
                    element: p.element,
                    reason: 'unsupported',
                })
            }
            invalidateHold(p)
            if (p.drive) settle(p)
            holds.delete(p)
        }
        if (dt !== null) {
            for (const node of frame) {
                const d = node.p.drive
                if (!d || d.kind === 'held') continue
                d.elapsed += advanceOf(d.origin, dt)
                d.origin = null
                // a fade kept across a retarget stays in step with its pair
                if (d.fade) {
                    d.fade.elapsed += advanceOf(d.fade.origin, dt)
                    d.fade.origin = null
                }
            }
            // a held node's size continuation has its own clock, because the
            // release replaces the drive's origin track while the size goes on
            for (const node of frame) {
                const hold = node.p.hold
                if (!hold) continue
                hold.painted = true
                if (hold.size.track) {
                    hold.size.elapsed += advanceOf(hold.size.origin, dt)
                    hold.size.origin = null
                }
                if (hold.releaseTrack) {
                    hold.releaseElapsed += advanceOf(hold.releaseOrigin, dt)
                    hold.releaseOrigin = null
                    hold.releaseDrawn = true
                }
            }
            // every ghost a kept pose timeline reads runs on the same clock,
            // each node by its own rule, as its frame would have
            const ghosts = new Set<Ghost>()
            for (const node of frame) {
                const t = node.p.drive?.timeline
                if (t) collectGhosts(t, ghosts)
            }
            for (const ghost of ghosts) {
                ghost.origins.forEach((origin, j) => {
                    ghost.elapsed[j] = ghost.elapsed[j]! + advanceOf(origin, dt)
                    ghost.origins[j] = null
                })
            }
            tick += 1
        }
        for (const node of frame) {
            const hold = node.p.hold
            if (hold) hold.size.sample()
        }
        // a follower whose lead left the frame stays where it is
        for (const node of frame) {
            const d = node.p.drive
            if (d?.kind === 'follow' && (!d.lead || d.lead.removed)) {
                // The DOM already draws the follower at its last box; freeze
                // that box in view space so its subtree keeps a valid map
                // (§5.8, §5.10).
                const box = node.solved?.drawn ?? node.geometry?.a ?? null
                if (box) {
                    d.frozen ??= {
                        box: { ...box },
                        velocity: ZERO_VELOCITY,
                    }
                }
                // F5: the pair has no track any more. Complete the fade so
                // the follower is not a partially visible ghost until
                // presence unmounts it; it stays held at that frozen box.
                if (d.fade?.role === 'follower') endFade(node.p)
                d.kind = 'held'
                d.release?.()
                d.release = null
            }
        }
        const solveInput = solveNodes(frame)
        const solved = solve(
            solveInput,
            frame.map((node) => node.solved)
        )
        frame.forEach((node, i) => {
            node.solved = solved[i]!
        })
        // the held read compares its next rect with the box this solve wrote:
        // a copy, because a held node's drawn box is its reused override
        // object, which the next solve (a take's, a held read's) rewrites
        frame.forEach((node, i) => {
            const hold = node.p.hold
            const g = node.geometry
            if (!hold || !g) return
            if (!isLiveHold(hold)) return
            const drawn = solved[i]!.drawn
            hold.lastDrawn = { x: drawn.x, y: drawn.y, w: drawn.w, h: drawn.h }
            if (dt !== null) hold.paintedBox = hold.lastDrawn
            hold.lastHX =
                solved[i]!.drawn.x +
                g.fx * solved[i]!.drawn.w -
                (g.a.x + g.fx * g.a.w)
            hold.lastHY =
                solved[i]!.drawn.y +
                g.fy * solved[i]!.drawn.h -
                (g.a.y + g.fy * g.a.h)
        })
        const animating: boolean[] = []
        /** A finished follower (and its subtree) is a latched map: it is drawn but does not keep the clock. */
        const latched: boolean[] = []
        const lives: boolean[] = []
        let running = false
        for (const node of frame) {
            const own = ownLive(node.p)
            const latch = fadeLatched(node.p)
            const parent = node.parent >= 0 && animating[node.parent]!
            animating.push(own || latch || parent)
            latched.push(latch || (node.parent >= 0 && latched[node.parent]!))
            lives.push(own)
        }
        frame.forEach((node, i) => {
            const p = node.p
            if (!p.drive || p.drive.kind === 'held') return
            // a lead gives its opacity back; a follower is drawn at the lead
            // one last time, then stays invisible at the lead's track
            if (p.drive.fade && fadeEnded(p.drive.fade)) {
                if (p.drive.fade.role === 'follower') {
                    queuePose(node, solved[i]!)
                    endFade(p)
                    return
                }
                endFade(p)
            }
            const d = p.drive
            if (d.kind === 'held') return
            const hold = p.hold
            if (hold) {
                // direct manipulation owns the origin; it never settles from
                // the frame's own track because its size keeps going
                if (hold.state === 'held') {
                    // normalize a sub-threshold size so release can finish
                    const target = node.geometry.a
                    if (hold.size.near(target.w, target.h)) {
                        hold.size.settleAt(target.w, target.h)
                    }
                    queuePose(node, solved[i]!)
                    running = true
                    return
                }
                // released: h and the residuals have to settle, and no
                // ancestor may still animate (the pose is counter-projected)
                const g = node.geometry
                const target = g.a
                const releaseEnded =
                    !hold.releaseTrack ||
                    trackEnded(hold.releaseTrack, hold.releaseElapsed)
                // one hold size tolerance: snap a sub-threshold difference and
                // let the same value decide the finish, so the clock can stop
                if (hold.size.near(target.w, target.h)) {
                    hold.size.settleAt(target.w, target.h)
                }
                const sizeEnded =
                    !hold.size.track ||
                    trackEnded(hold.size.track, hold.size.elapsed)
                const hx =
                    solved[i]!.drawn.x +
                    g.fx * solved[i]!.drawn.w -
                    (target.x + g.fx * target.w)
                const hy =
                    solved[i]!.drawn.y +
                    g.fy * solved[i]!.drawn.h -
                    (target.y + g.fy * target.h)
                const ancestor = node.parent >= 0 && animating[node.parent]!
                if (
                    releaseEnded &&
                    sizeEnded &&
                    Math.abs(hx) <= HOLD_ORIGIN_TOL &&
                    Math.abs(hy) <= HOLD_ORIGIN_TOL &&
                    Math.abs(hold.size.w - target.w) <= HOLD_ORIGIN_TOL &&
                    Math.abs(hold.size.h - target.h) <= HOLD_ORIGIN_TOL &&
                    !ancestor &&
                    !hasLiveResiduals(hold)
                ) {
                    finishHold(hold, 'ended')
                    return
                }
                queuePose(node, solved[i]!)
                running = true
                return
            }
            const ride = p.ride
            if (isLiveHold(ride)) {
                // a residual that ended first stays at A + h until h settles.
                // An anchored residual keeps its track so it stays on the
                // parent's drawn anchor while the parent is still resizing
                // (H13-08R); its own channels are at their end.
                if (
                    d.track &&
                    trackEnded(d.track, d.elapsed) &&
                    !d.track.anchor
                ) {
                    d.track = null
                    d.timeline = null
                    d.target = null
                    d.kind = 'static'
                }
                queuePose(node, solved[i]!)
                running = true
                return
            }
            if (!animating[i]) {
                settle(p)
                return
            }
            queuePose(node, solved[i]!)
            if (!latched[i] || lives[i]) running = true
        })
        stats.tracks = countTracks()
        return running
    }

    const realizer = createRaf(config.clock, {
        read() {
            frameBoundary(readHolds, undefined, runLedger.activeRunId(frame))
        },
        update(dt) {
            runLedger.defer()
            const active = runLedger.activeRunId(frame)
            frameRunId = active
            return frameBoundary(() => step(dt), false, active)
        },
        commit: () => {
            try {
                frameBoundary(
                    () => {
                        writes.commit()
                        runLedger.flushDeferred()
                    },
                    undefined,
                    frameRunId
                )
            } finally {
                frameRunId = null
                if (runLedger.undefer()) runLedger.flushDeferred()
            }
        },
    })

    /* ───────────────────────── capture ───────────────────────── */

    /**
     * The engine's own state now: the pose it last wrote to each frame node
     * and the analytic velocity of each drawn box, both at the instant its
     * last writes describe (§4.1). No DOM read.
     */
    function engineState(): EngineState {
        const poses = new Map<Participant, Pose>()
        const rates = new Map<Participant, BoxVelocity>()
        const moving = new Set<Participant>()
        if (frame.length === 0)
            return {
                poses,
                rates,
                poseRates: new Map(),
                moving,
            }
        if (config.waapi) syncAnimations()
        const frameAt = frame
        const nodes = solveNodes(frameAt)
        const velocities = drawnVelocities(nodes)
        // a WAAPI track writes no declaration: its pose is its animation's value
        const solved = config.waapi ? solve(nodes) : null
        frameAt.forEach((node, i) => {
            const d = node.p.drive
            poses.set(node.p, solved ? solved[i]!.pose : writtenPose(d))
            rates.set(node.p, velocities[i]!)
            if (
                runs(d) &&
                (d!.timeline !== null || d!.elapsed >= d!.track!.delay)
            ) {
                moving.add(node.p)
            }
        })
        let poseRates: Map<Participant, Pose> | null = null
        return {
            poses,
            rates,
            moving,
            get poseRates() {
                if (poseRates) return poseRates
                const { poses: poseRate } = drawnRates(nodes)
                const computed = new Map<Participant, Pose>()
                frameAt.forEach((node, i) => computed.set(node.p, poseRate[i]!))
                poseRates = computed
                return computed
            },
        }
    }

    /* ───────────────────────── flush ───────────────────────── */

    /**
     * `v` of a driven node is its analytic velocity at `t_k` as the user sees
     * it: through the presence layers as they are at this flush, not as they
     * were frozen with its track (§5.7). B is measured through those layers;
     * the rate is carried to them here. Each pose is recovered with its rate
     * from the analytic drawn box and its velocity, then composed through the
     * current layers (maps with time derivatives compose exactly by the
     * product rule), so a parent's motion stays a translation of the child
     * whatever the child's own scale became.
     */
    function carryRates(
        index: ReadonlyMap<Participant, number>,
        geometry: readonly (Geometry | null)[],
        velocity: Map<Participant, BoxVelocity>
    ): void {
        if (frame.length === 0) return
        const current = new Map<Participant, Matrix>()
        for (const node of frame) {
            const i = index.get(node.p)
            const m = i === undefined ? null : geometry[i]?.matrix
            if (m) current.set(node.p, m)
        }
        // a layer changed since a node's flush: its own or an ancestor's
        const moved = (p: Participant, m: Matrix) => {
            const now = current.get(p)
            return now !== undefined && !sameMatrix(now, m)
        }
        const changed = frame.some((node) => {
            if (moved(node.p, node.geometry.matrix)) return true
            // an absent entry means identity (§3.1): compare every ancestor's
            // current matrix with the one the track was planned with
            for (let k = node.parent; k >= 0; k = frame[k]!.parent) {
                const a = frame[k]!.p
                const now = current.get(a)
                const was = node.ancestry.get(a) ?? IDENTITY_MATRIX
                if (now !== undefined && !sameMatrix(now, was)) return true
            }
            return false
        })
        if (!changed) return
        // each node's full map as solved, with its rate (taken before any is carried)
        const drawn = drawnBoxes(solveNodes(frame))
        const ontos = frame.map((node, k) => {
            const g = node.geometry
            return movingOnto(
                mapBox(invert(g.inner), g.box),
                drawn[k]!,
                velocity.get(node.p) ?? ZERO_VELOCITY
            )
        })
        /** The parent map a node was solved with: its ancestors at its flush's layers. */
        const parentWas = movingParents(
            layersOf(frame).map((layers, k) => ({
                parent: frame[k]!.parent,
                layers,
            })),
            (k) =>
                ontos[k] ??
                composeMoving(parentWas(k), still(frame[k]!.geometry.inner))
        )
        const after: MovingMap[] = []
        frame.forEach((node, k) => {
            const g = node.geometry
            const m = current.get(node.p) ?? g.matrix
            const au = node.p.drive?.authored ?? g.authored
            const inner = innerOf(au, m, g.ox, g.oy)
            const parentNow =
                node.parent >= 0 ? after[node.parent]! : STILL_IDENTITY
            const onto = ontos[k]
            if (!onto) {
                after.push(composeMoving(parentNow, still(inner)))
                return
            }
            // `onto` is the full map parent ∘ pose ∘ inner: the pose, with its rate
            const pose = composeMoving(
                invertMoving(parentWas(k)),
                composeMoving(onto, still(invert(g.inner)))
            )
            const next = composeMoving(
                composeMoving(parentNow, pose),
                still(inner)
            )
            after.push(next)
            if (!node.p.drive) return
            const seen = carry(
                next,
                mapBox(invert(g.inner), g.box),
                ZERO_VELOCITY
            )
            velocity.set(node.p, seen.velocity)
        })
    }

    /**
     * §9.2: one idempotent boundary around the whole flush. It never
     * rejects; an internal fault restores every owned declaration, ends
     * every listener and subscription, resolves every affected report
     * `'failed'` and reports `internal-error`.
     */
    function flush(): Promise<LayoutReport> {
        if (participants.closed) return resolved('disposed')
        const id = nextLayoutRunId()
        diagnostics.enterRun(id)
        readStats.mark()
        diagnostics.countMovers(0)
        diagnostics.open()
        runLedger.defer()
        runLedger.beginTouching()
        if (frame.length > 0) {
            for (const p of participants.values()) {
                if (p.drive) runLedger.touch(p)
            }
        }
        diagnostics.stageSnaps([])
        try {
            const report = flushBody(id)
            runLedger.flushDeferred()
            const snaps = diagnostics.takeStagedSnaps()
            diagnostics.deliver()
            // no user callback runs while the transaction is open (§9.2);
            // a reentrant flush/dispose/setMode here sees consistent state
            if (!participants.closed) diagnostics.notifySnaps(snaps)
            return report
        } catch (error) {
            const affected = runLedger.touchedList() ?? []
            diagnostics.discard()
            abort(error, id, affected)
            return resolved('failed', failedSnaps(affected))
        } finally {
            if (runLedger.undefer()) runLedger.flushDeferred()
            runLedger.endTouching()
            diagnostics.close()
            diagnostics.countMovers(0)
            writes.avertFocus(null)
            diagnostics.restoreRun(null)
            // the capture that saw a departure is consumed (§9.5 Retention)
            if (participants.size === 0) releaseScratch()
            else if (readScratch.holdsDeparted) forgetDeparted()
        }
    }

    function flushBody(id: number): Promise<LayoutReport> {
        if (participants.closed) return resolved('disposed')
        const flushScratch = readScratch.flush
        evictAdopted()
        const cap = captureController.consume()
        dev?.flushStart()
        if (!hasDOM()) return resolved('no-change')
        /**
         * Only a fresh capture is a valid measurement of what was presented
         * (§4.1); without one the flush degrades as §4.4 states, and an aged
         * capture is a node's last known box.
         */
        const fresh = cap !== null && !cap.aged && !cap.capped ? cap : null
        const measured = fresh !== null
        /**
         * The frame as it is drawn at t_k, before any drive changes: a nested
         * kept track reads its pose timeline from it (§5.7 path 1, §4.4).
         */
        const drawnFrame = frame
        // H18-B's ghost is needed only when a nested kept track actually reads
        // a pose timeline; solving the whole frame eagerly costs every flush.
        let drawnNodes: SolveNode[] | null = null
        const drawnState = frame.map((node) => {
            const d = node.p.drive
            return {
                origin: d ? d.origin : null,
                timeline: d?.kind === 'track' ? d.timeline : null,
            }
        })

        // drives of participants that left the document end here (their
        // restores are written with the others, after every read); the author's
        // inline changes to owned properties are taken in (§6)
        if (frame.length > 0)
            for (const p of participants.values()) {
                if (!p.drive) continue
                if (p.element.isConnected) {
                    adoptAuthored(p.element, p.drive.saved, p.drive.written)
                } else settle(p, true)
            }
        const { list, parents, index, flat, tree } = treeReader.pass(cap?.tree)
        diagnostics.setParticipants(list.length)
        if (list.length === 0) {
            frame = []
            writes.commit()
            realizer.stop()
            stats.tracks = 0
            return resolved('no-change')
        }
        // §4.3 gate 1, §9.1: a capture that counted over the participant cap
        // latches, even if the scope shrank before the flush; read nothing
        // and snap the whole scope (N3)
        if (cap?.capped || list.length > config.maxParticipants) {
            if (runLedger.touching) for (const p of list) runLedger.touch(p)
            return cappedFlush(list)
        }
        /**
         * §8: the focused element's flat-ancestor chain, computed after the
         * cap gate (N2: no non-measurement DOM reads before a capped flush)
         * and before any inert re-assert (H12-04). Containment by identity
         * keeps a deep participant chain linear.
         */
        const doc = list[0]!.element.ownerDocument
        const focusChain =
            rootWatch.sharedCount > 0 ? rootWatch.focusedChain(doc, tree) : null
        writes.avertFocus(focusChain)
        // layout owns the exiting follower's `inert` (§6, §8); an author
        // removal is re-asserted only when focus is not inside it
        if (frame.length > 0)
            for (const p of participants.values()) {
                if (!p.drive || p.drive.inert === null) continue
                writes.assertInert(p.element, p.drive)
            }
        const hasChild = flushScratch.hasChild
        hasChild.length = list.length
        hasChild.fill(false)
        /** Some drive in the participant's own subtree: it may be drawn/counter-projected. */
        const subtreeDriven = flushScratch.subtreeDriven
        subtreeDriven.length = 0
        for (const p of list) subtreeDriven.push(p.drive !== null)
        for (let i = list.length - 1; i >= 0; i--) {
            const parent = parents[i]!
            if (parent < 0) continue
            hasChild[parent] = true
            if (subtreeDriven[i]) subtreeDriven[parent] = true
        }
        /**
         * Per node, no valid B (§4.4): no fresh capture, or a fresh capture
         * without its B (it was disconnected at capture, or an owned
         * declaration was replaced by the author), and its participant
         * subtree. Such a node follows the §4.4 table; the rest of the flush
         * plans normally.
         */
        const unmeasured = flushScratch.unmeasured
        unmeasured.length = 0
        const beforeRects = flushScratch.beforeRects
        beforeRects.length = 0
        let anyHold = false
        let anyRide = false
        let anyDrive = false
        list.forEach((p, i) => {
            if (isLiveHold(p.hold)) anyHold = true
            if (p.ride !== null) anyRide = true
            if (p.drive !== null) anyDrive = true
            const parent = parents[i]!
            const registered =
                fresh !== null &&
                (p.order <= fresh.registeredThrough || fresh.added.has(p))
            const b = fresh?.rects.get(p) ?? null
            // a participant that mounts under a presence enter is animated by
            // that enter; layout has no B and must not add a stale report
            const newPresence =
                fresh !== null &&
                !registered &&
                presenceOf(p.element) !== undefined
            const un =
                !fresh ||
                (parent >= 0 && unmeasured[parent]!) ||
                (!newPresence &&
                    (!fresh || !registered || (!p.keyChanged && b === null)))
            unmeasured.push(un)
            beforeRects.push(p.keyChanged || un ? null : b)
        })
        /** Each node's A at its previous flush, before this one replaces it. */
        const stale = unmeasured.some(Boolean)
        let lastBoxes: (Box | null)[] | null = null
        /** Each node's geometry and participant parent at its previous flush. */
        let lastGeometry: (Geometry | null)[] | null = null
        let lastParent: (Participant | null)[] | null = null
        if (stale) {
            lastBoxes = flushScratch.lastBoxes
            lastGeometry = flushScratch.lastGeometry
            lastParent = flushScratch.lastParent
            for (let i = 0; i < list.length; i++) {
                const p = list[i]!
                lastBoxes[i] = p.lastBox
                lastGeometry[i] = p.geometry
                lastParent[i] = p.parent
            }
            lastBoxes.length = list.length
            lastGeometry.length = list.length
            lastParent.length = list.length
        }

        // the engine's own state at t_k: the fresh capture's, or now when there
        // is none (its last writes describe the presented frame either way)
        const engine = fresh?.engine ?? engineState()
        /** Each frame node as its running track was planned. */
        const frozen = new Map<Participant, FrameNode>()
        if (frame.length > 0) for (const node of frame) frozen.set(node.p, node)

        // 1. reads: every rect and layout size, then computed styles of what
        // the support check and the plan need
        // `doc` and the focus chain were computed before the inert re-assert
        if (doc === null) return resolved('no-change')
        // probed when the scope was created; another document is probed here
        const snapsReference = snapsReferenceBox(doc)
        // §11.4 S2: the anchoring probe, once per document, at the start of
        // the first flush that may write a pose, with either engine (a fresh
        // capture can start a track, a running frame writes its poses) and
        // before its first rect read; counted in `stats.probes`
        if (
            knownTransformAnchoring(doc) === undefined &&
            config.reducedMode !== 'jump' &&
            (fresh !== null || frame.length > 0)
        ) {
            probeTransformAnchoring(doc)
            stats.probes += 1
        }
        /**
         * A transform moves the scroll anchor here: every driven participant,
         * scroll containers included, is kept from being the anchor (§6).
         */
        const anchorFallback = knownTransformAnchoring(doc) === true
        const dpr = doc.defaultView?.devicePixelRatio ?? 1
        const rects = flushScratch.rects
        rects.length = 0
        for (const p of list) rects.push(viewRect(p.element))
        const offsets = flushScratch.offsets
        fillOffsets(list, offsets)
        stats.rects += list.length
        stats.offsets += list.length
        dev?.flushRead(list)
        const viewport = viewportBox(doc)
        const styleOf = styleReader(stats, list)

        const geometry = resetNulls(flushScratch.geometry, list.length)
        const fulls = resetNulls(flushScratch.fulls, list.length)
        let animated: Set<Element> | null = null
        const animatedNow = () => {
            animated ??= animatedOwned(doc)
            return animated
        }
        /** Measures the wanted nodes and their ancestors; returns the new ones. */
        const measureNodes = (wanted: boolean[]): number[] => {
            // ancestors of every wanted node are wanted
            for (let i = list.length - 1; i >= 0; i--) {
                if (wanted[i] && parents[i]! >= 0) wanted[parents[i]!] = true
            }
            const added: number[] = []
            for (let i = 0; i < list.length; i++) {
                if (!wanted[i] || geometry[i]) continue
                const p = list[i]!
                runLedger.touch(p)
                let m = measure(
                    p.element,
                    ownsRadius(p.options),
                    animatedNow,
                    snapsReference,
                    styleOf(i),
                    styleOf.transform(i)
                )
                // the Typed OM origin, where the browser snaps the reference box
                if (
                    snapsReference &&
                    typeof p.element.computedStyleMap === 'function'
                ) {
                    stats.styles += 1
                }
                if (m.radius && p.drive?.radius) {
                    const radius = [...m.radius]
                    RADIUS_PROPERTIES.forEach((property, corner) => {
                        if (!p.drive!.written.has(property)) return
                        radius[corner * 2] = p.drive!.radius![corner * 2]!
                        radius[corner * 2 + 1] =
                            p.drive!.radius![corner * 2 + 1]!
                    })
                    m = { ...m, radius }
                }
                if (p.drive && ownsRadius(p.options)) p.drive.radius = m.radius
                const parent = parents[i]!
                const { geometry: g, full } = resolveGeometry(
                    p,
                    rects[i]!,
                    m,
                    parent >= 0 ? fulls[parent]! : IDENTITY_MAP,
                    parent >= 0 ? geometry[parent]!.rest : IDENTITY_MAP,
                    dpr
                )
                geometry[i] = g
                fulls[i] = full
                added.push(i)
            }
            return added
        }
        // every node with a driven node at or above it divides out poses
        const chained = flushScratch.chained
        chained.length = 0
        list.forEach((p, i) => {
            const parent = parents[i]!
            chained.push(p.drive !== null || (parent >= 0 && chained[parent]!))
        })
        if (anyDrive) measureNodes(chained)
        // the support check (§4.2) on this flush's reads, and on the fresh
        // capture's: a map the engine does not own snaps its subtree. Every
        // active node's computed values read in this flush are its q; the
        // check runs again when the plan measures more of them (no new read)
        let noFailures: (string | null)[] | null = null
        const reusableSupport = (): (string | null)[] | null => {
            const s = fresh?.support
            if (
                !s ||
                !s.readFree ||
                !supportMatches(s, list, parents, rects, offsets, engine.poses)
            ) {
                return null
            }
            // §4.2, §4.3: an active node's computed values are its q at this
            // flush. The capture's read-free pass assumed q = 1; it may be
            // reused only while every value this flush read is still 1 (the
            // only case in which the pass would have reached the same result).
            for (let i = 0; i < list.length; i++) {
                if (!styleOf.has(i)) continue
                const g = geometry[i]
                if (!g || g.inner.x.k !== 1 || g.inner.y.k !== 1) return null
            }
            return (noFailures ??= new Array<string | null>(list.length).fill(
                null
            ))
        }
        const supportNow = () => {
            const reused = reusableSupport()
            if (reused) return reused
            const flushed = supportOf(
                list,
                parents,
                rects,
                offsets,
                engine.poses,
                styleOf
            )
            return list.map(
                (p, i) => fresh?.unsupported.get(p) ?? flushed[i] ?? null
            )
        }
        let unowned = supportNow()

        // v: the analytic velocity at t_k, through this flush's layers
        const velocity = new Map(engine.rates)
        if (measured) carryRates(index, geometry, velocity)

        /**
         * A measured jump of at least `threshold` on every running track
         * proves the keep test fails: with no presence layer and no anchor, the
         * new A cannot equal the presented layout box. In that case the
         * presentation maps, `L_k` recovery and keep-path machinery are not
         * needed; every track retargets from its measured B. This is exact for
         * the same reason `keepPath` says 'retarget' for the measured jump.
         */
        let skipsKeeps = false
        if (fresh && frame.length > 0 && !stale) {
            // Scroll and retained-lead runs use the presented/scroll paths;
            // a shared id can hand a track over. None is a plain top-level
            // retarget, so the measured-jump shortcut stays off.
            skipsKeeps =
                fresh.scrolling.size === 0 &&
                !leadHistory.hasRetained &&
                rootWatch.sharedCount === 0
            if (skipsKeeps) {
                for (const node of frame) {
                    const p = node.p
                    const i = index.get(p)
                    const d = p.drive
                    const b =
                        i === undefined ? null : (fresh.rects.get(p) ?? null)
                    if (
                        i === undefined ||
                        b === null ||
                        unmeasured[i] ||
                        unowned[i] !== null ||
                        p.keyChanged ||
                        node.ancestry.size !== 0 ||
                        p.hold !== null ||
                        p.ride !== null ||
                        d === null ||
                        d.kind !== 'track' ||
                        d.timeline !== null ||
                        d.fade !== null ||
                        d.radiusBlend !== null ||
                        d.lead !== null ||
                        d.track === null ||
                        d.track.anchor !== null
                    ) {
                        skipsKeeps = false
                        break
                    }
                    const r = rects[i]!
                    // A size change moves the transform origin relative to the
                    // layout box; keep the full path rather than assuming the
                    // jump is an exact translation.
                    if (
                        Math.abs(r.w - b.w) >= config.threshold ||
                        Math.abs(r.h - b.h) >= config.threshold
                    ) {
                        skipsKeeps = false
                        break
                    }
                    // A nested node may skip only when its participant parent
                    // is itself a plain running track. An undriven or held
                    // parent keeps the full path.
                    if (node.parent >= 0) {
                        const parent = frame[node.parent]!
                        const pd = parent.p.drive
                        if (
                            parent.ancestry.size !== 0 ||
                            parent.p.hold !== null ||
                            parent.p.ride !== null ||
                            pd === null ||
                            pd.kind !== 'track' ||
                            pd.timeline !== null ||
                            pd.fade !== null ||
                            pd.radiusBlend !== null ||
                            pd.lead !== null ||
                            pd.track === null ||
                            pd.track.anchor !== null
                        ) {
                            skipsKeeps = false
                            break
                        }
                    }
                    if (
                        Math.abs(r.x - b.x) < config.threshold &&
                        Math.abs(r.y - b.y) < config.threshold
                    ) {
                        skipsKeeps = false
                        break
                    }
                }
            }
        }

        lastKeepShortcut = skipsKeeps
        const retargetOnly = skipsKeeps && !anyHold && !anyRide

        /**
         * `L_k` per node with a fresh B (§4.2): the capture's rect with the
         * poses the engine had written divided out top-down, through the
         * inner maps of what was presented (a fresh capture shares this
         * flush's presence matrices: no rendering opportunity lies between).
         * Each is kept as its CSS box with its origin offset, so the keep
         * test can draw it through the matrices its track was planned with
         * about its own origin (§5.7), not about A's.
         */
        const presented = resetNulls(flushScratch.presented, list.length)
        if (fresh && frame.length > 0 && !skipsKeeps) {
            const nodes: PresentedNode[] = []
            const of: number[] = []
            const slot = new Map<number, number>()
            /** Each node's total scale at capture, top-down (origin-free). */
            const scales: { x: number; y: number }[] = []
            list.forEach((p, i) => {
                const g = geometry[i]
                const rect = fresh.rects.get(p)
                const parent = parents[i]!
                if (!g || !rect || (parent >= 0 && !slot.has(parent))) return
                const css = mapBox(invert(g.inner), g.box)
                const pose = engine.poses.get(p) ?? IDENTITY_POSE
                const inner = innerPose(g.authored, g.matrix)
                const above = parent >= 0 ? scales[slot.get(parent)!]! : null
                const kx = (above ? above.x : 1) * pose.sx * inner.sx
                const ky = (above ? above.y : 1) * pose.sy * inner.sy
                // the pose last written was applied about the origin of the
                // box presented at capture (§4.2): its fractions (a driven
                // node's as its pose was planned) of that box, not A's offset
                const f = frozen.get(p)?.geometry ?? g
                const w = rect.w / kx
                const h = rect.h / ky
                const origin: readonly [number, number] = [
                    Number.isFinite(w) ? f.fx * w : g.ox - css.x,
                    Number.isFinite(h) ? f.fy * h : g.oy - css.y,
                ]
                slot.set(i, nodes.length)
                of.push(i)
                scales.push({ x: kx, y: ky })
                nodes.push({
                    parent: parent >= 0 ? slot.get(parent)! : -1,
                    rect,
                    pose,
                    inner,
                    origin,
                })
            })
            // L_k = R_parent ∘ Q about L_k's origin: divide the inner maps
            // back out top-down to recover each L_k's CSS box
            const rests: Map2[] = []
            presentedLayoutBoxes(nodes).forEach((box, k) => {
                const node = nodes[k]!
                const parentRest =
                    node.parent >= 0 ? rests[node.parent]! : IDENTITY_MAP
                const [ox, oy] = node.origin
                const q = node.inner
                const css = unmapOwn(mapBox(invert(parentRest), box), {
                    kx: q.sx,
                    ky: q.sy,
                    tx: q.tx,
                    ty: q.ty,
                    ox,
                    oy,
                })
                rests.push(
                    compose(parentRest, aboutOrigin(q, css.x + ox, css.y + oy))
                )
                presented[of[k]!] = { css, origin: node.origin }
            })
            // v is the presented box's true velocity: the product rule
            // through every presented parent map, applied to the presented
            // CSS box (§4.2 Velocity), not the track's own box alone; each
            // map about the origin applied at capture, as for L_k
            presentedVelocities(
                nodes,
                of.map((i) => engine.poseRates.get(list[i]!) ?? null)
            ).forEach((v, k) => {
                velocity.set(list[of[k]!]!, v)
            })
        }

        const reduced = config.reducedMode
        const ids = new Map<string, IdHistory>()
        // retention runs on the group's clock, as every other time here
        const at = config.clock.now()
        leadHistory.expire(at)
        const idsOf = (): Map<string, IdHistory> => {
            ids.clear()
            if (rootWatch.sharedCount === 0) return ids
            for (const p of list) {
                const id = p.options.layoutId
                if (id === undefined || ids.has(id)) continue
                const previous = leadHistory.lead(id)
                const lead =
                    previous && !previous.removed
                        ? index.get(previous)
                        : undefined
                const kept =
                    lead === undefined ? leadHistory.retained(id) : undefined
                ids.set(id, {
                    lead: lead ?? null,
                    retained: kept?.box ?? null,
                    retainedVelocity: kept?.velocity ?? null,
                })
            }
            return ids
        }

        /**
         * Every running track's A and `L_k`, and its parent's, under the
         * presence matrices frozen with the track (§3.2): the keep test
         * compares them there (§5.7), so a presence layer changed since is
         * not a move. Parents first.
         */
        const plannedBoxes = (): ({
            own: Box
            parent: Box | null
            presented: Box | null
            parentPresented: Box | null
        } | null)[] => {
            const rests: (Map2 | null)[] = []
            const matrices: (Matrix | null)[] = []
            /** The rest map of `i`'s ancestors under the matrices of its own flush. */
            const epochRest = (
                i: number,
                ancestry: ReadonlyMap<Participant, Matrix>,
                fallback: Map2
            ): Map2 => {
                const chain: number[] = []
                for (let k = parents[i]!; k >= 0; k = parents[k]!)
                    chain.unshift(k)
                const differs = chain.some((k) => {
                    const m = ancestry.get(list[k]!) ?? IDENTITY_MATRIX
                    return matrices[k] && !sameMatrix(m, matrices[k]!)
                })
                if (!differs) return fallback
                let rest = IDENTITY_MAP
                for (const k of chain) {
                    const ga = geometry[k]
                    const m = ancestry.get(list[k]!) ?? IDENTITY_MATRIX
                    if (!ga || !m) return fallback
                    const au = list[k]!.drive?.authored ?? ga.authored
                    rest = compose(rest, innerOf(au, m, ga.ox, ga.oy))
                }
                return rest
            }
            /**
             * The rest map of `i`'s ancestors' `L_k` under the matrices of
             * its own flush, each about its `L_k`'s origin; null when one has
             * no `L_k`.
             */
            const presentedRest = (
                i: number,
                ancestry: ReadonlyMap<Participant, Matrix>
            ): Map2 | null => {
                const chain: number[] = []
                for (let k = parents[i]!; k >= 0; k = parents[k]!)
                    chain.unshift(k)
                let rest = IDENTITY_MAP
                for (const k of chain) {
                    const ga = geometry[k]
                    const lk = presented[k]
                    const m = ancestry.get(list[k]!) ?? IDENTITY_MATRIX
                    if (!ga || !lk || !m) return null
                    const au = list[k]!.drive?.authored ?? ga.authored
                    rest = compose(
                        rest,
                        innerOf(
                            au,
                            m,
                            lk.css.x + lk.origin[0],
                            lk.css.y + lk.origin[1]
                        )
                    )
                }
                return rest
            }
            return list.map((p, i) => {
                const g = geometry[i]
                const parent = parents[i]!
                const parentRest =
                    parent >= 0
                        ? (rests[parent] ??
                          geometry[parent]?.rest ??
                          IDENTITY_MAP)
                        : IDENTITY_MAP
                if (!g) {
                    rests.push(null)
                    matrices.push(null)
                    return null
                }
                const was = frozen.get(p)
                const m = (was?.geometry ?? g).matrix
                const au = p.drive?.authored ?? g.authored
                const inner = innerOf(au, m, g.ox, g.oy)
                rests.push(compose(parentRest, inner))
                matrices.push(m)
                if (!was) return null
                const css = mapBox(invert(g.inner), g.box)
                const base = epochRest(i, was.ancestry, parentRest)
                const gp = parent >= 0 ? geometry[parent] : null
                // L_k through the same matrices, each about L_k's own origin
                const lk = presented[i]
                const lkBase = lk ? presentedRest(i, was.ancestry) : null
                const lkParent = parent >= 0 ? presented[parent] : null
                return {
                    own: mapBox(base, mapBox(inner, css)),
                    // the parent's CSS box through the same ancestors
                    parent: gp
                        ? mapBox(base, mapBox(invert(gp.inner), gp.box))
                        : null,
                    presented:
                        lk && lkBase
                            ? mapBox(
                                  lkBase,
                                  mapBox(
                                      innerOf(
                                          au,
                                          m,
                                          lk.css.x + lk.origin[0],
                                          lk.css.y + lk.origin[1]
                                      ),
                                      lk.css
                                  )
                              )
                            : null,
                    parentPresented:
                        lkParent && lkBase
                            ? mapBox(lkBase, lkParent.css)
                            : null,
                }
            })
        }

        /** A frame node's participant ancestors when its track was planned, nearest first. */
        const frameChainOf = (node: FrameNode): Participant[] => {
            const chain: Participant[] = []
            for (let k = node.parent; k >= 0; k = frame[k]!.parent)
                chain.push(frame[k]!.p)
            return chain
        }
        const planned = frame.length === 0 || skipsKeeps ? [] : plannedBoxes()

        /**
         * Per running track, its re-expression (§5.7): `δ = A_new − A_old` of
         * its origin channels (both rest boxes, each in its own flush's view
         * space), whether translating by it is exact (path 2's condition),
         * and the path, decided by the measured jump `J = D − B`: `D` this
         * flush's rect, read before any write under the pose last written,
         * `B` the fresh capture's. Without a B there is no J and no path
         * (§4.4 decides). A track whose ancestors changed since it was
         * planned retargets.
         */
        const reexpress =
            frame.length === 0 || skipsKeeps
                ? []
                : list.map((p, i) => {
                      const d = p.drive
                      const was = frozen.get(p)
                      const own = planned[i]?.own
                      if (!runs(d) || !was || !own) return null
                      const track = d!.track!
                      const dx = own.x + track.fx * own.w - track.a[0]
                      const dy = own.y + track.fy * own.h - track.a[1]
                      const before = frameChainOf(was)
                      const ancestors: KeepAncestor[] = []
                      let same = true
                      let n = 0
                      for (let k = parents[i]!; k >= 0; k = parents[k]!, n++) {
                          const a = list[k]!
                          const ga = geometry[k]
                          const fa = frozen.get(a)
                          if (a !== before[n] || !ga || !fa) {
                              same = false
                              break
                          }
                          const pose = engine.poses.get(a) ?? IDENTITY_POSE
                          const innerNow = innerPose(ga.authored, ga.matrix)
                          const innerPlanned = innerPose(
                              fa.geometry.authored,
                              was.ancestry.get(a) ?? IDENTITY_MATRIX
                          )
                          ancestors.push({
                              pose: { sx: pose.sx, sy: pose.sy },
                              innerNow: { sx: innerNow.sx, sy: innerNow.sy },
                              innerPlanned: {
                                  sx: innerPlanned.sx,
                                  sy: innerPlanned.sy,
                              },
                          })
                      }
                      if (n !== before.length) same = false
                      const b = fresh?.rects.get(p)
                      const raw = rects[i]!
                      // the parent's drawn frame at capture and now, from the
                      // rects already read (no read): its rest box onto its rect
                      const k = parents[i]!
                      const parentCaptured =
                          k >= 0 ? fresh?.rects.get(list[k]!) : undefined
                      const inFrame =
                          b &&
                          parentCaptured &&
                          planned[i]?.parent &&
                          planned[i]?.parentPresented
                              ? frameJump({
                                    raw,
                                    captured: b,
                                    parentRaw: rects[k]!,
                                    parentCaptured,
                                    parentNow: planned[i]!.parent!,
                                    parentThen: planned[i]!.parentPresented!,
                                })
                              : null
                      const path: KeepPath | null = b
                          ? same
                              ? keepPath({
                                    jump: {
                                        x: raw.x - b.x,
                                        y: raw.y - b.y,
                                        w: raw.w - b.w,
                                        h: raw.h - b.h,
                                    },
                                    ancestors,
                                    inFrame,
                                })
                              : 'retarget'
                          : null
                      const exact = same && translationExact(ancestors)
                      return { dx, dy, exact, path }
                  })

        /** The last known box of an undriven node (§4.4). */
        const lastKnownOf = (i: number): Box | null =>
            (fresh ? null : cap?.rects.get(list[i]!)) ?? lastBoxes?.[i] ?? null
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
        const bounds = flushScratch.bounds
        bounds.length = list.length
        bounds.fill(undefined)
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
            const pose = engine.poses.get(p) ?? IDENTITY_POSE
            let parentInput: ScreenBoundInput['parent'] = null
            if (parent >= 0) {
                const [ow, oh] = offsets[parent]!
                const exact =
                    ow > 1 && oh > 1 ? null : borderSize(styleOf(parent))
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

        /** Why each node cannot be animated exactly, for its warning. */
        const why = resetNulls(flushScratch.why, list.length)
        /** Each node's exiting presence, walked once for the whole plan. */
        const exitingMemo = new Map<Element, PresenceLink | null>()
        const exitingNow = (p: Participant): boolean =>
            exitingPresence(p.element, tree, exitingMemo) !== null
        const planNodes = (): (PlanNode | null)[] => {
            return list.map((p, i) => {
                const g = geometry[i]
                const a = g?.a ?? rects[i]!
                const d = p.drive
                // B is a measurement of what was presented, driven or not
                const before = beforeRects[i] ?? null
                /**
                 * A top-level participant with no drive anywhere in its
                 * subtree, no shared id (the scope has none), no hold, a valid
                 * measurement and a box that did not move cannot animate,
                 * snap or report: the plan's action for it is `none`. It is
                 * left out of the plan array entirely; every consumer uses
                 * the index-aligned list, so the shape is unchanged.
                 */
                if (
                    rootWatch.sharedCount === 0 &&
                    d === null &&
                    parents[i]! < 0 &&
                    !hasChild[i] &&
                    !subtreeDriven[i] &&
                    !p.keyChanged &&
                    !unmeasured[i] &&
                    p.hold === null &&
                    !scrollActive[i] &&
                    unowned[i] === null &&
                    (g === null || g === undefined || g.unsupported === null) &&
                    before !== null &&
                    Math.abs(before.x - a.x) < config.threshold &&
                    Math.abs(before.y - a.y) < config.threshold &&
                    Math.abs(before.w - a.w) < config.threshold &&
                    Math.abs(before.h - a.h) < config.threshold
                ) {
                    why[i] = null
                    return null
                }
                const moving = runs(d)
                const holding =
                    moving && !d!.timeline && d!.elapsed < d!.track!.delay
                const options = p.options
                // the node's own classified cause names the failure first
                let unsupported = g?.unsupported ?? unowned[i] ?? null
                if (config.waapi && !unsupported) {
                    if (parents[i]! >= 0 || hasChild[i])
                        unsupported = DEV
                            ? "a nested participant (the 'waapi' engine)"
                            : 'unsupported'
                    else if (!supportsLinearEasing())
                        unsupported = DEV
                            ? 'no CSS linear() easing'
                            : 'unsupported'
                }
                if (!unsupported && (a.w <= 0 || a.h <= 0))
                    unsupported = 'zero size'
                if (!unsupported && before) {
                    const rx = before.w / a.w
                    const ry = before.h / a.h
                    if (
                        before.w <= 0 ||
                        before.h <= 0 ||
                        rx < MIN_SCALE ||
                        rx > MAX_SCALE ||
                        ry < MIN_SCALE ||
                        ry > MAX_SCALE
                    ) {
                        unsupported = DEV
                            ? 'a size change beyond 50×'
                            : 'unsupported'
                    }
                }
                const hasDependency = 'layoutDependency' in options
                const presence =
                    rootWatch.sharedCount === 0
                        ? undefined
                        : presenceOf(p.element)
                let underHold = p.hold !== null
                if (anyHold && !underHold) {
                    for (let a = p.parent; a && !underHold; a = a.parent) {
                        const h = a.hold
                        underHold = h !== null && isLiveHold(h)
                    }
                }
                why[i] = unsupported
                const node = (p.planNode ??=
                    {} as PlanNode) as Mutable<PlanNode>
                node.parent = parents[i]!
                node.order = p.order
                node.a = a
                node.fx = g?.fx ?? 0.5
                node.fy = g?.fy ?? 0.5
                node.before = before
                node.velocity = carriesDrawnVelocity({
                    waapi: config.waapi,
                    ownTrack: moving,
                    delayed: holding,
                    underHold,
                    held: p.hold !== null,
                })
                    ? (velocity.get(p) ?? null)
                    : null
                node.moving = moving
                node.track = moving ? d!.track : null
                node.trackTarget = moving ? d!.target : null
                node.planned = moving ? (planned[i]?.own ?? null) : null
                node.parentPlanned = moving
                    ? (planned[i]?.parent ?? null)
                    : null
                node.presented = moving ? (planned[i]?.presented ?? null) : null
                node.parentPresented = moving
                    ? (planned[i]?.parentPresented ?? null)
                    : null
                node.path = moving
                    ? skipsKeeps
                        ? 'retarget'
                        : (reexpress[i]?.path ?? 'retarget')
                    : null
                node.mode = options.layout ?? true
                node.anchor = options.layoutAnchor ?? null
                node.motion = config.motionOf(p, reduced)
                node.layoutId = p.keyChanged ? null : (options.layoutId ?? null)
                node.crossfade = options.layoutCrossfade ?? true
                node.exiting =
                    rootWatch.sharedCount === 0 ? false : exitingNow(p)
                node.presenceOpacity = presence?.opacity ?? false
                node.focusInside = focusChain?.has(p.element) ?? false
                node.unsupported = unsupported !== null
                node.skip =
                    p.keyChanged ||
                    p.hold !== null ||
                    underHold ||
                    (hasDependency &&
                        p.dependency !== null &&
                        Object.is(p.dependency.value, options.layoutDependency))
                // a changed reduced-motion mode re-plans a running track
                node.optionsChanged =
                    p.changed || (moving && d!.mode !== reduced)
                node.following =
                    d?.kind === 'follow' && d.lead
                        ? (index.get(d.lead) ?? -1)
                        : -1
                node.measured = !unmeasured[i]
                node.lateRegistered = lateRegisteredNow[i]!
                node.scrollActive = scrollActive[i]!
                return node
            })
        }

        /**
         * §5.8: whether each node would fly from a box measured inside an
         * actively scrolling container that it is outside of now. A handoff
         * takes over the departing node's box (measured at this flush's
         * capture, or retained from the capture before its removal); a
         * reparent takes the node out of a container. Reads (the fixed test of
         * a lead against the document scroller) happen before any write.
         */
        /**
         * H18-A: a late registrant is measured for handoff purposes when its
         * parent is measured, or is itself a late registrant under the same
         * rule (walked parents first). The new detail frame and its nested
         * image mount in one commit; the frame takes the departing frame's
         * box, so the image's parent is measured in this plan. The same
         * eligibility decides the scroll-active handoff check below.
         */
        const lateRegisteredNow = flushScratch.lateRegisteredNow
        lateRegisteredNow.length = 0
        list.forEach((p, i) => {
            const parent = parents[i]!
            const registered =
                fresh !== null &&
                (p.order <= fresh.registeredThrough || fresh.added.has(p))
            lateRegisteredNow.push(
                fresh !== null &&
                    !p.keyChanged &&
                    !registered &&
                    (parent < 0 ||
                        !unmeasured[parent] ||
                        lateRegisteredNow[parent]!)
            )
        })
        const scrollActive = flushScratch.scrollActive
        scrollActive.length = list.length
        scrollActive.fill(false)
        if (
            fresh &&
            (fresh.scrolling.size > 0 ||
                [...leadHistory.retainedValues()].some(
                    (r) => r.scrolling.length > 0
                ))
        ) {
            // every container a departing node was inside, but the document
            const departed = new Set<EventTarget>()
            for (const containers of fresh.scrolling.values()) {
                for (const c of containers) departed.add(c)
            }
            for (const r of leadHistory.retainedValues()) {
                for (const c of r.scrolling) departed.add(c)
            }
            departed.delete(participants.document!)
            /** Each node's containers now: one walk per DOM node for the flush. */
            const around = ancestorsAmong(departed, tree)
            const now: (readonly EventTarget[] | undefined)[] = []
            const fixed: (boolean | undefined)[] = []
            /**
             * `containers` holds node `i` no longer: a container that is not a
             * proper flat-tree ancestor now, or the document scroller when the
             * node is viewport-fixed (an `offsetParent` walk, run once).
             */
            const outside = (
                containers: readonly EventTarget[] | undefined,
                i: number
            ) =>
                containers?.some((c) => {
                    if (c === participants.document) {
                        fixed[i] ??= viewportFixed(list[i]!.element, stats)
                        return fixed[i]!
                    }
                    now[i] ??= around(flat[i]!)
                    return !now[i]!.includes(c)
                }) ?? false
            const changes = leadChanges(
                list.map((p) => ({
                    layoutId: p.keyChanged
                        ? null
                        : (p.options.layoutId ?? null),
                    exiting: exitingNow(p),
                    order: p.order,
                })),
                idsOf()
            )
            for (const { id, index: i, from } of changes) {
                // without a valid B on either side nothing is handed over; a
                // node registered after the capture may still take the
                // departing lead's box (OPS-10)
                // the same late-registrant cascade as the plan (H18-A)
                const lateWithHandoff = lateRegisteredNow[i]!
                if (from === null || (unmeasured[i] && !lateWithHandoff)) {
                    continue
                }
                if (from !== 'retained' && unmeasured[from]) continue
                const departing =
                    from === 'retained'
                        ? leadHistory.retained(id)?.scrolling
                        : fresh.scrolling.get(list[from]!)
                if (outside(departing, i)) scrollActive[i] = true
            }
            // a reparent: the participant as captured departs, the same one
            // at this flush is the new lead; it can leave the document
            // scroller only by a change of its flat parent since the capture
            list.forEach((p, i) => {
                if (scrollActive[i] || unmeasured[i] || p.keyChanged) return
                const containers = fresh.scrolling.get(p)
                if (!containers) return
                const reparented = fresh.flat.get(p) !== flat[i]
                if (
                    outside(
                        reparented
                            ? containers
                            : containers.filter(
                                  (c) => c !== participants.document
                              ),
                        i
                    )
                ) {
                    scrollActive[i] = true
                }
            })
        }

        // 2. plan; measure what it animates; plan again until nothing new
        let nodes = planNodes()
        let result = plan({
            nodes,
            ids: idsOf(),
            viewport,
            threshold: config.threshold,
            maxNodes: config.maxNodes,
            leadless: rootWatch.sharedCount === 0,
            retargetOnly,
        })
        for (;;) {
            const wanted = flushScratch.wanted
            wanted.length = list.length
            for (let i = 0; i < list.length; i++)
                wanted[i] = result.actions[i]!.kind !== 'none'
            const added = measureNodes(wanted)
            let verdicts = false
            if (added.length > 0) {
                const now = supportNow()
                verdicts = now.some((r, i) => r !== unowned[i])
                unowned = now
            }
            // the plan assumed a centred origin and support for every node it
            // had not measured; it is redone only when that assumption failed
            const assumed =
                !verdicts &&
                added.every((i) => {
                    const g = geometry[i]!
                    return (
                        g.unsupported === null && g.fx === 0.5 && g.fy === 0.5
                    )
                })
            if (assumed) break
            nodes = planNodes()
            result = plan({
                nodes,
                ids: idsOf(),
                viewport,
                threshold: config.threshold,
                maxNodes: config.maxNodes,
                leadless: rootWatch.sharedCount === 0,
                retargetOnly,
            })
        }

        // bookkeeping that does not depend on the outcome
        list.forEach((p, i) => {
            p.parent = parents[i]! >= 0 ? list[parents[i]!]! : null
            if (geometry[i]) p.geometry = geometry[i]
            p.lastBox = geometry[i]?.a ?? rects[i]!
            p.changed = false
            p.keyChanged = false
            p.dependency =
                'layoutDependency' in p.options
                    ? { value: p.options.layoutDependency }
                    : null
        })
        for (const [id, lead] of result.leads)
            leadHistory.setLead(id, list[lead]!)
        if (rootWatch.sharedCount > 0)
            for (const p of list) {
                const id = p.options.layoutId
                if (id === undefined || result.leads.has(id) || exitingNow(p)) {
                    continue
                }
                const current = leadHistory.lead(id)
                if (!current || current.removed || p.order >= current.order) {
                    leadHistory.setLead(id, p)
                }
            }
        for (const warning of result.warnings) {
            if (warning.kind === 'duplicate-id') {
                warn(
                    'ANI_DEV_LAYOUT_DUPLICATE_ID',
                    devKey(diagnostics.subject, warning.id),
                    DEV
                        ? `two live participants share layoutId "${warning.id}"; the newest leads and the other animates on its own.`
                        : ''
                )
            } else if (warning.kind === 'spring-timeout') {
                const m = list[warning.index]!.motion?.value
                warn(
                    'ANI_DEV_LAYOUT_SPRING_TIMEOUT',
                    list[warning.index]!.element,
                    DEV
                        ? `a spring would take longer than 10 s to settle${m?.kind === 'spring' ? ` (duration ${m.duration} s, bounce ${m.bounce})` : ''}, so the node snaps 'unsupported'. Lower the bounce or the duration.`
                        : ''
                )
            } else {
                warn(
                    'ANI_DEV_LAYOUT_PRESENCE_OPACITY',
                    list[warning.index]!.element,
                    DEV
                        ? 'presence animates opacity on a layoutId participant, so it hands off without a crossfade. Animate opacity on a child instead.'
                        : ''
                )
            }
        }
        // §5.8 degradations are not snaps: `report.snapped` does not list
        // them; their reason names the diagnostic
        // §5.8 degradations are not snaps: `report.snapped` does not list
        // them; their diagnostic names the degradation (emitted at outcome)

        /**
         * P4-C4: a held node and its riding descendants are visible movers.
         * The plan does not count them (their origin is outside the track
         * plan), so fold them into the mover cap here; exceeding it caps the
         * whole flush and invalidates every hold.
         */
        const holdMoverIndices = new Set<number>()
        if (anyHold)
            for (let i = 0; i < list.length; i++) {
                const held = isLiveHold(list[i]!.hold)
                if (!held) continue
                holdMoverIndices.add(i)
                for (const q of descendantsOf(list[i]!.element)) {
                    const qi = index.get(q)
                    if (qi !== undefined) holdMoverIndices.add(qi)
                }
            }
        const actionMovers = result.actions.filter(
            (action) =>
                action.kind === 'track' ||
                action.kind === 'keep' ||
                action.kind === 'follow'
        ).length
        if (
            result.status !== 'capped' &&
            holdMoverIndices.size > 0 &&
            actionMovers + holdMoverIndices.size > config.maxNodes
        ) {
            const cappedSnaps = [...result.snapped]
            const seen = new Set(cappedSnaps.map((entry) => entry.index))
            for (let i = 0; i < result.actions.length; i++) {
                const kind = result.actions[i]!.kind
                if (
                    (kind === 'track' ||
                        kind === 'keep' ||
                        kind === 'follow') &&
                    !seen.has(i)
                ) {
                    seen.add(i)
                    cappedSnaps.push({ index: i, reason: 'capped' })
                }
            }
            for (const i of holdMoverIndices) {
                if (seen.has(i)) continue
                seen.add(i)
                cappedSnaps.push({ index: i, reason: 'capped' })
            }
            result = {
                ...result,
                status: 'capped',
                actions: list.map(() => ({ kind: 'none' as const })),
                snapped: cappedSnaps,
                degraded: [],
            }
        }

        // §9.1: the visible movers this flush counted against maxNodes (the
        // plan's and the held ones), and its headroom
        diagnostics.countMovers(result.movers + holdMoverIndices.size)
        stats.lastMovers = diagnostics.movers
        if (
            DEV &&
            result.status !== 'capped' &&
            diagnostics.movers > 0 &&
            diagnostics.movers >= MOVER_HEADROOM * config.maxNodes
        ) {
            warn(
                'ANI_DEV_LAYOUT_MOVER_HEADROOM',
                diagnostics.subject,
                DEV
                    ? `a flush moved ${diagnostics.movers} visible participants, at least 80 % of maxNodes (${config.maxNodes}); past ${config.maxNodes} the whole change jumps instead of animating. Narrow the scope (one LayoutGroup per region) or raise maxNodes after measuring on your slowest device.`
                    : ''
            )
        }

        // 3. outcome
        const snapped: { element: HTMLElement; reason: SnapReason }[] =
            result.snapped.map(({ index: i, reason }) => ({
                element: list[i]!.element,
                reason,
            }))
        let actions: readonly Action[] = result.actions
        /** §4.3 gate 1: mode `'snap'` disables every mover of this flush. */
        const disabledMovers: number[] = []
        if (layoutRuntime.mode === 'snap') {
            if (result.status === 'capped') {
                // the plan capped movers; `'disabled'` precedes `'capped'` (§9.3)
                for (const entry of result.snapped) {
                    if (entry.reason === 'capped')
                        disabledMovers.push(entry.index)
                }
            } else {
                result.actions.forEach((action, i) => {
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
                actions = result.actions.map(() => ({ kind: 'none' }) as const)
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
        const capped = result.status === 'capped' && !disabled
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
                invalidateHold(p)
                if (p.drive) settle(p)
            }
            for (const p of list) {
                if (!p.ride) continue
                p.ride = null
                if (p.drive) settle(p)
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
        if (fresh) {
            for (const i of result.handoffs.keys()) unmeasured[i] = false
            // a scroll-degraded handoff appears at A/its enter, reported
            // handoff-scroll-active, never stale
            for (const { index } of result.degraded) unmeasured[index] = false
        }
        /** §4.4: the nodes reported `'stale'`, with the flush's diagnostic code. */
        const staleReportedAt: number[] = []
        if (!capped && reduced === 'jump' && !disabled) {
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
        if (stale) {
            // §4.4: every node without a valid B that may have jumped is
            // reported, once
            const reported = list.map(() => false)
            const already = new Set(snapped.map((s) => s.element))
            result.actions.forEach((action, i) => {
                const p = list[i]!
                const node = nodes[i]!
                if (!unmeasured[i] || already.has(p.element) || node.skip)
                    return
                const r = reexpress[i]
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
            result.actions.forEach((action, i) => {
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
        for (const warning of result.warnings) {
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
        if (capped && result.status === 'capped') {
            diagnostics.diagnose('mover-cap', 'snap')
        }
        for (const i of disabledMovers) {
            diagnostics.diagnose('runtime-disabled', 'snap', {
                element: list[i]!.element,
                reason: 'disabled',
            })
        }
        for (const { index: i, reason } of result.degraded) {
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
                cap === null || cap.capped
                    ? 'capture-less-flush'
                    : cap.aged
                      ? 'capture-aged'
                      : 'capture-less-flush'
            for (const i of staleReportedAt) {
                diagnostics.diagnose(code, 'snap', {
                    element: list[i]!.element,
                    reason: 'stale',
                })
            }
        } else if (cap === null || cap.capped || cap.aged) {
            diagnostics.diagnose(
                cap === null || cap.capped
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
                    id,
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
            ensureDrive(
                p,
                kind,
                g,
                properties,
                reduced,
                anchorFallback && !config.waapi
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
                        source = fresh?.radius.get(previous) ?? null
                    } else {
                        const id = list[i]!.options.layoutId
                        source =
                            id === undefined
                                ? null
                                : (leadHistory.retained(id)?.radius ?? null)
                    }
                } else if (list[i]!.drive?.radiusBlend) {
                    // A retarget of a running blend starts from what is painted.
                    source = fresh?.radius.get(list[i]!) ?? null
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
            drawnFrame.forEach((node, j) => drawnIndex.set(node.p, j))
            const wanted: [number, number][] = []
            actions.forEach((action, i) => {
                const d = list[i]!.drive
                if (
                    action.kind !== 'keep' ||
                    parents[i]! < 0 ||
                    !d ||
                    d.timeline ||
                    !runs(d) ||
                    (reexpress[i]?.path === 'translate' && !unmeasured[i])
                ) {
                    return
                }
                const j = drawnIndex.get(list[i]!)
                if (j !== undefined) wanted.push([i, j])
            })
            if (wanted.length > 0) {
                const ghostNodes = (drawnNodes ??= solveNodes(drawnFrame))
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
                    timelines: order.map((j) => drawnState[j]!.timeline),
                    elapsed: order.map((j) => ghostNodes[j]!.elapsed),
                    origins: order.map((j) => drawnState[j]!.origin),
                    solved: null,
                }
                for (const [i, j] of wanted) {
                    const deps = new Set<number>()
                    closure(j, deps)
                    const g = drawnFrame[j]!.geometry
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
        for (const degraded of result.degraded) {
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
        for (const p of focusChain === null ? [] : list) {
            const d = p.drive
            const id = p.options.layoutId
            if (!d || id === undefined || !focusChain?.has(p.element)) continue
            if (planFocus.has(index.get(p)!)) continue
            const leadIndex = result.leads.get(id)
            if (leadIndex === undefined || !d.lead) continue
            if (index.get(d.lead) !== leadIndex) continue
            if (
                !(d.kind === 'follow' && d.fade?.role === 'follower') &&
                d.kind !== 'held'
            ) {
                continue
            }
            const leadDrive = d.lead.drive
            if (leadDrive?.fade?.role === 'lead') dropCrossfade(d.lead)
            diagnostics.diagnose('focus-in-follower', 'none', {
                element: p.element,
            })
            focusSettled.add(p)
            settle(p)
        }

        const dropFocus = (p: Participant): void => {
            const d = p.drive
            if (d?.kind === 'held') {
                focusSettled.add(p)
                settle(p)
                return
            }
            dropCrossfade(p)
        }
        for (const degraded of result.degraded) {
            if (degraded.reason !== 'focus-in-follower') continue
            const follower = list[degraded.index]!
            dropFocus(follower)
            const id = follower.options.layoutId
            const lead = id === undefined ? undefined : result.leads.get(id)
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
                invalidateHold(p)
                if (p.drive) settle(p)
            }
        }
        // a new view space: the held point is screen space again, and a
        // released path is re-expressed by the fresh capture below
        if (anyHold)
            for (const p of list) {
                const hold = liveHoldOf(p)
                if (!hold) continue
                hold.shiftX = 0
                hold.shiftY = 0
                // H18-C/F: the flush's A read is the support proof and the
                // current layout offset. The next held read must not treat
                // this already-adopted move as a new layout move (which would
                // re-apply its delta and read an offset pair + style again).
                const [layoutLeft, layoutTop] = readLayoutOffset(p.element)
                hold.layoutLeft = layoutLeft
                hold.layoutTop = layoutTop
                hold.rides.clear()
                const g = geometry[index.get(p)!]
                if (!g || unowned[index.get(p)!] || g.unsupported) {
                    // the node follows the failed support check's rule; its
                    // diagnostic comes from the plan's snapped list, once
                    if (!snapped.some((entry) => entry.element === p.element)) {
                        snapped.push({
                            element: p.element,
                            reason: 'unsupported',
                        })
                    }
                    invalidateHold(p)
                    settle(p)
                    continue
                }
                const i = index.get(p)!
                const reducedNow = config.reducedMode
                // a released landing follows a policy change at the next flush;
                // a held phase never does (§5.10, §9.4)
                // a cancelled landing is a release with zero velocity (§5.10)
                if (hold.state !== 'held' && reducedNow === 'jump') {
                    finishHold(hold, 'ended')
                    continue
                }
                const planNode = nodes[i]!
                // §5.10: a held node's own resize in place before this commit
                // (its capture already presents another size than the hold
                // last drew) is real CSS size, taken into the hold as the
                // held read takes it, with the written pose divided out;
                // only a change after the capture retargets the size channel
                const captured = fresh?.rects.get(p) ?? null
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
                            : (fresh?.rects.get(p) ?? null)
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
                            : (velocity.get(p) ?? null)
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
        if (anyHold)
            for (const p of list) {
                const hold = liveHoldOf(p)
                const g = geometry[index.get(p)!]
                if (!hold || !g) continue
                const originX = g.a.x + g.fx * g.a.w
                const originY = g.a.y + g.fy * g.a.h
                const drawn = fresh?.rects.get(p) ?? null
                const measured = drawn
                    ? {
                          x: drawn.x + g.fx * drawn.w - originX,
                          y: drawn.y + g.fy * drawn.h - originY,
                      }
                    : { x: hold.lastHX, y: hold.lastHY }
                const v = velocity.get(p) ?? ZERO_VELOCITY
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
        if (anyHold || anyRide)
            for (const p of list) {
                const i = index.get(p)!
                const g = geometry[i]
                const hold = p.hold === null ? holdAncestor(p) : null
                if (!hold) {
                    if (p.ride) {
                        p.ride = null
                        if (p.drive) settle(p)
                    }
                    continue
                }
                if (!g) continue
                if (!p.drive) {
                    ensureDrive(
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
                const b = fresh?.rects.get(p) ?? null
                // a rider's drawn velocity is its residual's plus ḣ (§5.10):
                // its pose is solved to ride h, so the product rule through
                // its parent's presented map does not describe it (5.A R12)
                const v = engine.rates.get(p) ?? velocity.get(p) ?? null
                if (!b || !v) {
                    // H13-10R/S3: under jump a capture-less flush has no B/v, but
                    // the stale residual must still settle at its own A
                    const d = p.drive
                    if (reduced === 'jump' && d) {
                        d.track = null
                        d.timeline = null
                        d.target = g.a
                        d.kind = 'static'
                        d.elapsed = 0
                        d.origin = config.clock.now()
                        d.mode = reduced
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
                const lk = nodes[i]!.presented
                const residualKeeps =
                    running &&
                    reduced !== 'jump' &&
                    !nodes[i]!.optionsChanged &&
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
                    nodes[i]!.optionsChanged ||
                    reduced === 'jump'
                ) {
                    planResidual(
                        p,
                        b,
                        v,
                        presentedH,
                        dh,
                        reduced,
                        p.parent,
                        p.parent ? (velocity.get(p.parent) ?? null) : null,
                        p.parent
                            ? (fresh?.rects.get(p.parent) ??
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
            const presented = fresh?.rects.get(p) ?? null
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
            invalidateHold(p)
            holds.delete(p)
        })

        actions.forEach((action, i) => {
            const p = list[i]!
            const g = geometry[i]
            const d = p.drive
            // a quiescent node: no drive, no hold and no id (the plan left it
            // null); it can have no action, no report and no write
            if (
                nodes[i] === null &&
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
                    if (reduced === 'jump' && d?.fade) {
                        const follower = d.fade.role === 'follower'
                        const target = follower
                            ? (d.radiusBlend?.to ??
                              (d.lead
                                  ? geometry[index.get(d.lead)!]?.radius
                                  : null) ??
                              null)
                            : null
                        endFade(p)
                        // §9.4: jump ends the fade at once; the exiting
                        // follower stays held invisible at its presented box
                        if (follower) {
                            d.kind = 'held'
                            if (g) writeJumpRadius(p, target, d, g)
                        }
                    }
                    // a crossfade follower stays invisible until presence removes it
                    if (d && (d.kind !== 'held' || !nodes[i]?.exiting))
                        settle(p)
                    return
                case 'keep': {
                    if (!d?.track || !d.target || !g) return
                    const r = reexpress[i]
                    const was = frozen.get(p)?.geometry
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
                    const playing = animations.get(p)
                    if (playing) {
                        animations.set(p, {
                            animation: playing.animation,
                            track: d.track,
                        })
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
                        if (!nodes[i]?.exiting) settle(p)
                        return
                    }
                    if (d?.run) {
                        finishRunNode(p)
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
                        if (!action.fadeLead) restoreOpacity(p.element, drive)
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
                    drive.target = nodes[i]!.a
                    drive.elapsed = 0
                    drive.origin = origin
                    drive.mode = reduced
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
                    if (reduced === 'jump') {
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
            const kept = continues ? frozen.get(p) : undefined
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
                      nodes[i]?.planned ?? kept.geometry.a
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
        frame = next

        if (config.waapi) {
            writes.commit()
            playTracks()
        } else {
            // the pose at each node's current time (t = 0 for a new track)
            const running = frame.length > 0 && step(null)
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

    /* ─────────────────── transactional boundary (§9.2) ─────────────────── */

    /** Every affected node as `'failed'` (§9.2 step 4). */
    function failedSnaps(at: readonly Participant[]): LayoutReport['snapped'] {
        return at.map((p) => ({
            element: p.element,
            reason: 'failed' as const,
        }))
    }

    /**
     * §9.2, once: restore every owned declaration byte-identically (a drive
     * settled earlier in this transaction included), cancel WAAPI animations,
     * clear pending writes, invalidate holds, release presence holds, disarm
     * the marker and listeners, stop the realizer, resolve every affected
     * report `'failed'`, report `internal-error`. Every step is guarded: a
     * secondary cleanup failure never skips the remaining steps. Never throws.
     */
    function abort(
        error: unknown,
        id: number | null,
        affected?: readonly Participant[]
    ): void {
        if (aborting) return
        aborting = true
        const affectedSet = new Set(
            affected ?? runLedger.touchedList() ?? participants.connected()
        )
        const runReport = failedSnaps([...affectedSet])
        let callbacks = false
        try {
            captureController.discard()
            // clear writes, then restore every owned declaration below
            writes.discardPending()
            for (const p of participants.values()) {
                const d = p.drive
                if (!d) continue
                try {
                    stopAnimation(p)
                } catch {
                    // a browser animation that cannot cancel must not stop us
                }
                try {
                    d.release?.()
                } catch {
                    // presence's hold is already resolved at worst
                }
                d.release = null
                invalidateHold(p)
                p.drive = null
                if (p.geometry) p.lastBox = p.geometry.a
                try {
                    writes.rememberResting(p.element, d.saved)
                    writes.queueRestore(p.element, d)
                } catch {
                    // the direct saved write below still runs
                }
                writes.releaseInert(p.element, d)
            }
            // every drive that settled earlier in this transaction
            for (const [element, saved] of writes.restingSaved) {
                try {
                    writes.queueSaved(element, saved)
                } catch {
                    // a failing element must not hide the others
                }
            }
            // an inert restore queued by a follower settled earlier must land
            // even though its drive is gone (H12-02)
            for (const [element, saved] of writes.restingInertSaved) {
                try {
                    writes.queueInertRestore(element, saved)
                } catch {
                    // a failing element must not hide the others
                }
            }
            writes.drainBestEffort()
            frame = []
            stats.tracks = 0
            try {
                rootWatch.disarm()
            } catch {
                // listeners are best effort too
            }
            try {
                realizer.stop()
            } catch {
                // no clock subscription can survive a failed stop anyway
            }
            // every affected report resolves `'failed'`; report only its
            // affected run nodes, never every connected participant (§9.2)
            const report = runReport
            for (const run of runLedger.unresolved()) {
                if (run.resolved) continue
                const nodes = [...run.all].filter((p) => affectedSet.has(p))
                const at = nodes.length > 0 ? nodes : [...run.all]
                runLedger.resolveNow(run, 'failed', failedSnaps(at))
            }
            diagnostics.setParticipants(participants.connected().length)
            // state is consistent and this transaction's state is closed
            // before any user callback can re-enter the engine
            runLedger.endTouching()
            writes.clearResting()
            aborting = false
            callbacks = true
            const previous = diagnostics.enterRun(id)
            try {
                diagnostics.diagnose('internal-error', 'abort', { error })
            } catch {
                // a listener failure is isolated by the stream
            }
            try {
                diagnostics.notifySnaps(report)
            } catch {
                // onSnap is isolated; this is only a last-resort guard
            }
            diagnostics.restoreRun(previous)
        } finally {
            if (!callbacks) {
                runLedger.endTouching()
                writes.clearResting()
                aborting = false
            }
        }
    }

    /** `flush()` and every frame callback: one idempotent boundary (§9.2). */
    function frameBoundary<T>(
        work: () => T,
        fallback: T,
        hint?: number | null
    ): T {
        readStats.mark()
        const active = hint === undefined ? runLedger.activeRunId(frame) : hint
        if (hint === undefined) frameRunId = active
        const previous = diagnostics.enterRun(active)
        try {
            return work()
        } catch (error) {
            abort(
                error,
                active ?? frameRunId,
                frame.map((node) => node.p)
            )
            return fallback
        } finally {
            diagnostics.restoreRun(previous)
        }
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
        for (const p of participants.values()) holdFinishedFollower(p)
        for (const p of participants.values()) {
            const d = p.drive
            if (!d || d.kind === 'held') continue
            settle(p)
        }
        writes.commit()
        pruneFrame()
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

    function countTracks(): number {
        let tracks = 0
        for (const node of frame) {
            const d = node.p.drive
            if (runs(d)) tracks += 1
        }
        return tracks
    }

    /** An ancestor of `p` in the frame keeps animating (§4.5). */
    function ancestorAnimates(p: Participant): boolean {
        const i = frame.findIndex((node) => node.p === p)
        if (i < 0) return false
        for (let k = frame[i]!.parent; k >= 0; k = frame[k]!.parent) {
            const q = frame[k]!.p
            if (ownLive(q) || fadeLatched(q)) return true
        }
        return false
    }

    /**
     * A node whose hold ended (§4.5): it settles when no ancestor still
     * animates; otherwise it rests at A, counter-projected through its
     * ancestors' poses, and the frame settles it once they stop.
     */
    function settleOrRest(p: Participant): void {
        const d = p.drive
        if (!d) return
        if (!ancestorAnimates(p)) {
            settle(p)
            return
        }
        d.kind = 'static'
        d.track = null
        d.timeline = null
        d.target = p.geometry?.a ?? null
        d.elapsed = 0
        d.origin = config.clock.now()
    }

    /**
     * Drops the frame nodes nothing draws any more. The frame is every driven
     * node and its participant ancestors (the flush builds it so): a node
     * stays while it has a drive or a frame descendant that has one, and every
     * survivor's parent index is re-linked to its parent's new position. A
     * plain filter would shift the indices under a drive-less ancestor and
     * leave a node naming another node, or itself, as its parent.
     */
    function pruneFrame(): void {
        const keep = frame.map((node) => node.p.drive !== null)
        for (let i = 0; i < frame.length; i++) {
            if (frame[i]!.p.drive === null) continue
            for (
                let k = frame[i]!.parent;
                k >= 0 && !keep[k];
                k = frame[k]!.parent
            )
                keep[k] = true
        }
        if (keep.every(Boolean)) return
        const position: number[] = []
        const next: FrameNode[] = []
        frame.forEach((node, i) => {
            position[i] = keep[i] ? next.length : -1
            if (keep[i]) next.push(node)
        })
        for (const node of next)
            node.parent = node.parent >= 0 ? position[node.parent]! : -1
        frame = next
    }

    function rebuildFrame(): void {
        const kept = frame.filter((node) => !node.p.removed)
        const position = new Map<Participant, number>()
        frame = kept.map((node, i) => {
            position.set(node.p, i)
            let parent = node.p.parent
            while (parent && (parent.removed || !position.has(parent)))
                parent = parent.parent
            return {
                p: node.p,
                parent: parent ? position.get(parent)! : -1,
                geometry: node.geometry,
                ancestry: node.ancestry,
                solveNode: node.solveNode,
                solved: node.solved,
            }
        })
        // a stopped node and its settled subtree leave the frame with their
        // stale geometry: a later take or hold reads the node afresh
        pruneFrame()
    }

    function finishAll(status: 'ended' | 'disposed' | 'disabled'): void {
        const nested = runLedger.deferring
        if (!nested) runLedger.defer()
        try {
            // §5.10: a dispose ends every hold 'disposed'; finish() and the
            // kill switch end them without landing ('invalidated')
            for (const p of holds) {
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
                for (const node of frame) invalidateHold(node.p)
            }
            // every track jumps to A
            for (const node of frame) {
                const d = node.p.drive
                if (!d || d.kind === 'held') continue
                if (d.timeline) d.timeline.done = true
                if (d.track) d.elapsed = trackEndTime(d.track)
                if (d.fade) d.fade.elapsed = d.fade.law.duration
            }
            if (status === 'ended' && !config.waapi) {
                step(null)
                writes.commit()
            }
            if (status === 'disabled') {
                // a crossfade ends as a completed fade: the lead gets its
                // opacity back, the exiting follower is held at 0 until
                // presence removes it
                for (const node of frame) {
                    const d = node.p.drive
                    if (d?.fade) {
                        const follower = d.fade.role === 'follower'
                        endFade(node.p)
                        if (follower) d.kind = 'held'
                    }
                }
            } else if (status === 'ended') {
                // F1: `step(null)` above ended every live fade at p = 1; the
                // still-mounted followers must not be settled back to their
                // authored opacity and interactive state (§5.8).
                for (const node of frame) holdFinishedFollower(node.p)
            }
            for (const node of frame) {
                const d = node.p.drive
                if (!d) continue
                if (status === 'disposed' || d.kind !== 'held') settle(node.p)
            }
            writes.commit()
            pruneFrame()
            realizer.stop()
            stats.tracks = 0
            // §7.2: the kill switch also disarms the scroll listeners;
            // setMode('animate') re-arms them through resume()
            if (status === 'disabled') rootWatch.disarm()
            holds.clear()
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
        for (const node of frame) {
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
            abort(
                error,
                affected,
                frame.map((node) => node.p)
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
            abort(error, runLedger.activeRunId(frame), affected)
        } finally {
            if (!nested) runLedger.undefer()
        }
    }

    function stopParticipantDrive(p: Participant, cancelled: boolean): void {
        const d = p.drive
        if (!d) return
        writeLifecycle(() => {
            writes.discardFor(p.element)
            settle(p, cancelled)
            writes.commit()
            rebuildFrame()
            stats.tracks = countTracks()
            if (
                !frame.some(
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
        invalidateHold(p)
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
        invalidateHold(p)
        // §5.10 l.961: the restore below is not camera motion. Live holds in
        // the subtree take no camera shift at their next read (a re-layout is
        // still taken in), and a take before the next frame baselines from
        // its own read (5.A R6)
        keyRestored.add(p)
        for (const q of holds) {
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
        dropStaleLayers()
        if (participants.size === 0 && !diagnostics.buffering) releaseScratch()
    }

    /**
     * §9.5 (FINAL-J-001): the key-restore bookkeeping (5.A R6) owns no
     * departed participant. Its restore still changed what its registered
     * descendants present until the next frame, so they inherit the mark: a
     * take of one of them still baselines from its own read.
     */
    function forgetKeyRestored(p: Participant): void {
        if (!keyRestored.delete(p)) return
        for (const q of participants.values()) {
            for (let a = q.parent; a; a = a.parent) {
                if (a === p) {
                    keyRestored.add(q)
                    break
                }
            }
        }
    }

    /** The layer memo of a frame array that is no longer the frame is dead. */
    function dropStaleLayers(): void {
        if (epochs !== null && epochs.at !== frame) epochs = null
    }

    /** Deletes departed participants from both capture scratch slots. */
    function forgetDeparted(): void {
        dropStaleLayers()
        readScratch.forgetDeparted()
    }

    /** Drops every scratch and cache reference to participants. */
    function releaseScratch(): void {
        readScratch.release()
        keyRestored.clear()
        treeReader.invalidate()
        epochs = null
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
                  [...holds]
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
        engine: engineState,
        evict: evictAdopted,
        mismatch: documentMismatch,
        microtask,
    })

    // Keep the root entry-point anchors (R14 / S-14).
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
                        settle(self, true)
                        holds.delete(self)
                        writes.commit()
                        rebuildFrame()
                        stats.tracks = countTracks()
                        // unsubscribe once this task's microtasks have run,
                        // unless a flush among them (a handoff) started a run
                        queueMicrotask(() => {
                            if (
                                !frame.some(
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
            const affected = frame.map((node) => node.p)
            try {
                finishAll('ended')
            } catch (error) {
                abort(error, runLedger.activeRunId(frame), affected)
            }
        },

        dispose() {
            if (participants.closed) return
            const affected = frame.map((node) => node.p)
            try {
                finishAll('disposed')
            } catch (error) {
                abort(error, runLedger.activeRunId(frame), affected)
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
                frame = []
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
        value: () => lastKeepShortcut,
        enumerable: false,
    })
    return group
}
