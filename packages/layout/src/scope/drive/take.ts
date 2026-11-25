import {
    animatedOwned,
    borderSize,
    containsFlat,
    type Measured,
    measure,
    readComputedStyle,
    readOffsetSize,
    readTransform,
    viewRect,
} from '../../dom'
import { originVelocity } from '../../drawn_velocity'
import { DriveOutcome } from '../../drive_outcome'
import { DEV } from '../../env'
import { knownTransformAnchoring, snapsReferenceBox } from '../../feature'
import { type Box, IDENTITY_MAP, type Map2 } from '../../geometry'
import { HeldSize } from '../../held_size'
import { supportCheck } from '../../measure'
import { invalidOptions, type Motion, ownsRadius } from '../../motion'
import { layoutRuntime } from '../../runtime'
import {
    type BoxVelocity,
    drawnRates,
    type Solved,
    type SolveNode,
    solve,
    trackEnded,
    trackEndTime,
    trackSize,
    ZERO_VELOCITY,
} from '../../solve'
import type { LayoutDriveHandle, LayoutDriveVector } from '../../types'
import { chainOf, unposedRead } from '../execution/held_reads'
import { markInvalidated } from '../execution/settling'
import type { ReadCounts } from '../ledger/read_stats'
import type {
    Drive,
    DriveHold,
    EngineState,
    FrameNode,
    Geometry,
    Participant,
    ParticipantTree,
    RetakeState,
} from '../model'
import { measureGeometry, resolveGeometry } from '../read/geometry'
import {
    isLiveHold,
    runs,
    timelineEnded,
    timelineRemaining,
    writtenPose,
} from '../track_math'
import { aimHeldSize, createHandle, terminalHandle } from './handle'
import { descendantsOf } from './residual'

interface TakeParticipants {
    get(element: HTMLElement): Participant | undefined
    assertDocument(element: HTMLElement): void
    readonly closed: boolean
    values(): IterableIterator<Participant>
}

interface TakeTree {
    pass(): Pick<ParticipantTree, 'list' | 'parents'>
}

type TakeEngine = Pick<EngineState, 'poses' | 'rates'>

interface TakeFrame {
    readonly nodes: readonly FrameNode[]
    engineState(): TakeEngine
    solveNodes(at: readonly FrameNode[]): SolveNode[]
    prune(): void
    isKeyRestored(chain: readonly Participant[]): boolean
    hold(p: Participant): void
}

interface TakeHeldReads {
    adoptHeldGeometry(p: Participant, g: Geometry): void
    readLayoutOffset(element: HTMLElement): [number, number]
    ensureFrameFor(p: Participant): void
}

interface TakeSettling {
    invalidateHold(p: Participant): void
    settle(p: Participant): void
}

interface TakeRuns {
    readonly deferring: boolean
}

interface TakeWrites {
    commit(): void
}

interface TakeDiagnostics {
    diagnose(
        code: 'drive-rejected' | 'runtime-disabled',
        action: 'none' | 'snap',
        detail: {
            readonly element: HTMLElement
            readonly reason?: 'disabled'
        }
    ): void
}

interface TakeConfig {
    readonly waapi: boolean
    readonly reducedMode: 'jump' | 'clamp' | 'none'
    motionOf(p: Participant, reduced: 'jump' | 'clamp' | 'none'): Motion
    readonly clock: { now(): number }
}

interface TakeTransaction {
    frameBoundary<T>(work: () => T, fallback: T, hint?: number | null): T
}

interface TakeStepper {
    step(dt: number | null): boolean
}

interface TakeRealizer {
    start(): void
}

interface TakeStarter {
    ensure(
        p: Participant,
        kind: Drive['kind'],
        g: Geometry,
        properties: readonly string[],
        reduced: 'jump' | 'clamp' | 'none',
        anchor: boolean
    ): Drive
}

interface TakeResidual {
    plan(
        p: Participant,
        drawn: Box | null,
        velocity: BoxVelocity | null,
        h: { x: number; y: number },
        dh: { x: number; y: number },
        reduced: 'jump' | 'clamp' | 'none',
        anchorParent?: Participant | null,
        parentVelocity?: BoxVelocity | null,
        parentDrawn?: { readonly w: number; readonly h: number } | null,
        restOrigin?: number | null
    ): void
}

interface TakeHandleOperations {
    readonly captureOpen: boolean
    release(
        hold: DriveHold,
        velocity: LayoutDriveVector,
        state: 'released' | 'cancelled'
    ): void
}

interface TakePorts {
    readonly participants: TakeParticipants
    readonly tree: TakeTree
    readonly frame: TakeFrame
    readonly heldReads: TakeHeldReads
    readonly settling: TakeSettling
    readonly runs: TakeRuns
    readonly writes: TakeWrites
    readonly diagnostics: TakeDiagnostics
    readonly config: TakeConfig
    readonly stats: Pick<ReadCounts, 'rects' | 'offsets' | 'styles'>
    readonly transaction: TakeTransaction
    readonly stepper: TakeStepper
    readonly realizer: TakeRealizer
    readonly starter: TakeStarter
    readonly residual: TakeResidual
    readonly handleOps: TakeHandleOperations
    warn(
        code:
            | 'ANI_DEV_DRIVE_FOLLOWER_TAKE'
            | 'ANI_DEV_DRIVE_TERMINAL_MOVE'
            | 'ANI_DEV_DRIVE_RELEASE_ORDER',
        subject: object,
        message: string
    ): void
}

/** Owns the ordered transition from a presented element to a drive hold. */
export class DriveTake {
    readonly #ports: TakePorts

    constructor(ports: TakePorts) {
        this.#ports = ports
    }

    /** A held element's take: validates, reads, freezes the origin channels and starts frames. */
    take(element: HTMLElement): LayoutDriveHandle {
        const p = this.#ports.participants.get(element)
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
        this.#ports.participants.assertDocument(element)
        if (this.#ports.participants.closed) {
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
            this.#ports.warn(
                'ANI_DEV_DRIVE_FOLLOWER_TAKE',
                element,
                DEV
                    ? 'take refused an exiting crossfade follower: it is inert and being removed.'
                    : ''
            )
            this.#ports.diagnostics.diagnose('drive-rejected', 'none', {
                element,
            })
            throw invalidOptions(
                'type',
                DEV
                    ? 'take: an exiting crossfade follower is inert and cannot be taken.'
                    : ''
            )
        }
        this.#assertNoNestedHold(p, element)
        if (layoutRuntime.mode === 'snap') {
            this.#ports.diagnostics.diagnose('runtime-disabled', 'snap', {
                element,
                reason: 'disabled',
            })
            return terminalHandle(this.#ports.warn)
        }
        if (this.#ports.config.waapi) {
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
        const current = this.#ports.tree.pass()
        current.list.forEach((q, i) => {
            const parent = current.parents[i]!
            q.parent = parent >= 0 ? current.list[parent]! : null
        })
        const doc = element.ownerDocument
        const snappedReference = snapsReferenceBox(doc)
        // the support check on the presented box (§4.2): one rect, one
        // layout-size pair and one computed style, all before any write
        const rect = viewRect(element)
        this.#ports.stats.rects += 1
        const offset = readOffsetSize(element)
        this.#ports.stats.offsets += 1
        const style = readComputedStyle(element)
        this.#ports.stats.styles += 1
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
        const engine = this.#ports.frame.engineState()
        this.#compareSupport(p, rect, offset, style, measured, engine)
        const frameNodes =
            this.#ports.frame.nodes.length > 0
                ? this.#ports.frame.solveNodes(this.#ports.frame.nodes)
                : []
        const frameSolved = frameNodes.length > 0 ? solve(frameNodes) : []
        const frameMaps = new Map<Participant, Map2>()
        const drawnMap = new Map<Participant, Box>()
        this.#ports.frame.nodes.forEach((node, i) => {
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
                this.#ports.frame.nodes.findIndex(
                    (node) => node.p === parent
                ) >= 0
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
            retake = this.#snapshotLanding(
                p,
                existingHold,
                rect,
                g,
                frameNodes,
                frameSolved
            )
            if (!this.#settleLanding(p, existingHold))
                return terminalHandle(this.#ports.warn)
            p.geometry = null
        }
        // the take read is the node's A from now on, in its frame node too: a
        // node already in the frame (a rider, a running track) would keep the
        // geometry of the flush that planned it, and its landing would aim at
        // an A the release does not use (§5.10)
        this.#ports.heldReads.adoptHeldGeometry(p, g)
        // the baseline the first held read measures camera motion against:
        // the last solve's analytic drawn box, unless none is current (the
        // node is not in the frame, or a key restore since the last frame
        // changed it or an ancestor): then the take's own read (5.A R6)
        const restored = this.#ports.frame.isKeyRestored([p, ...chainOf(p)])
        const analytic = (restored ? undefined : drawnMap.get(p)) ?? rect
        const takeX = retake ? retake.takeX : rect.x + g.fx * rect.w
        const takeY = retake ? retake.takeY : rect.y + g.fy * rect.h
        const drawnVelocity = engine.rates.get(p) ?? ZERO_VELOCITY
        const velocity = this.#takeVelocity(p, g, retake, engine, drawnVelocity)
        const size = this.#continueSize(p, g, rect, retake, drawnVelocity)
        if (!p.drive) {
            this.#ports.starter.ensure(
                p,
                'static',
                g,
                [],
                this.#ports.config.reducedMode,
                knownTransformAnchoring(doc) === true &&
                    !this.#ports.config.waapi
            )
        }
        const [holdLayoutLeft, holdLayoutTop] =
            this.#ports.heldReads.readLayoutOffset(element)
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
            releaseMode: this.#ports.config.reducedMode,
            lastHX: 0,
            lastHY: 0,
            rides: new Set(),
            invalidReason: null,
            override: null,
        }
        const handle = createHandle(
            hold,
            this.#ports.handleOps,
            this.#ports.warn
        )
        hold.handle = handle
        p.hold = hold
        this.#ports.frame.hold(p)
        this.#ports.heldReads.ensureFrameFor(p)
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
        for (const q of descendantsOf(element, this.#ports.participants)) {
            const qg = measureGeometry(this.#ports.stats, q, frameMaps)
            if (!qg) continue
            if (!q.drive) {
                this.#ports.starter.ensure(
                    q,
                    'static',
                    qg,
                    [],
                    this.#ports.config.reducedMode,
                    knownTransformAnchoring(doc) === true &&
                        !this.#ports.config.waapi
                )
            }
            q.ride = hold
            hold.rides.add(q)
            this.#ports.heldReads.ensureFrameFor(q)
            if (retake) {
                const b = retake.drawn.get(q) ?? null
                const v = retake.rates.get(q) ?? null
                if (retake.tracked.has(q) && b && v) {
                    this.#ports.residual.plan(
                        q,
                        b,
                        v,
                        h,
                        velocity,
                        this.#ports.config.reducedMode,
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
                this.#ports.residual.plan(
                    q,
                    b,
                    v,
                    h,
                    velocity,
                    this.#ports.config.reducedMode,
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
        this.#ports.realizer.start()
        // H13-05R2: the old landing's restores were committed in this task;
        // write the new hold's t = 0 pose before returning, so a synchronous
        // read after take is the drawn box B, not the restored layout A
        if (retake !== null && !this.#ports.runs.deferring) {
            this.#ports.transaction.frameBoundary(
                () => {
                    this.#ports.stepper.step(null)
                    this.#ports.writes.commit()
                    return true
                },
                false,
                null
            )
        }
        return handle
    }

    #assertNoNestedHold(p: Participant, element: HTMLElement): void {
        // no held ancestor or descendant
        for (const q of this.#ports.participants.values()) {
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
    }

    #compareSupport(
        p: Participant,
        rect: Box,
        offset: [number, number],
        style: CSSStyleDeclaration,
        measured: Measured,
        engine: TakeEngine
    ): void {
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
            this.#ports.stats.styles += 1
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
    }

    #snapshotLanding(
        p: Participant,
        existingHold: DriveHold,
        rect: Box,
        g: Geometry,
        frameNodes: readonly SolveNode[],
        frameSolved: readonly Solved[]
    ): RetakeState {
        const drawn0 = new Map<Participant, Box>()
        const rate0 = new Map<Participant, BoxVelocity>()
        const tracked0 = new Set<Participant>()
        const restOrigins0 = new Map<Participant, number>()
        const rates0 =
            frameNodes.length > 0 ? drawnRates(frameNodes).velocities : []
        this.#ports.frame.nodes.forEach((node, i) => {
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
        return {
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
    }

    #settleLanding(p: Participant, existingHold: DriveHold): boolean {
        // §5.10: a landing caught by a new take ends 'interrupted'
        existingHold.outcome.settle('interrupted')
        markInvalidated(existingHold)
        existingHold.releaseTrack = null
        this.#ports.settling.invalidateHold(p)
        if (p.drive) this.#ports.settling.settle(p)
        this.#ports.frame.prune()
        if (!this.#ports.runs.deferring) {
            // a fault in these restores aborts the boundary cleanly and
            // leaves no new hold behind
            const ok = this.#ports.transaction.frameBoundary(
                () => {
                    this.#ports.writes.commit()
                    return true
                },
                false,
                null
            )
            if (!ok) return false
        }
        return true
    }

    #takeVelocity(
        p: Participant,
        g: Geometry,
        retake: RetakeState | null,
        engine: TakeEngine,
        drawnVelocity: BoxVelocity
    ): LayoutDriveVector {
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
        return retake
            ? retake.velocity
            : { x: own.x + ancestorVX, y: own.y + ancestorVY }
    }

    #continueSize(
        p: Participant,
        g: Geometry,
        rect: Box,
        retake: RetakeState | null,
        drawnVelocity: BoxVelocity
    ): HeldSize {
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
                origin: p.drive
                    ? p.drive.origin
                    : this.#ports.config.clock.now(),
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
                this.#ports.config,
                p,
                size,
                g.a,
                g.fx,
                g.fy,
                size.origin,
                this.#ports.config.reducedMode,
                size.track
                    ? trackEndTime(size.track) - size.elapsed
                    : kept
                      ? timelineRemaining(p.drive!.timeline!)
                      : null
            )
        }
        return size
    }
}
