import { WARNINGS } from '../../dev/warnings'
import { containsFlat, readOffsetSize, viewRect } from '../../dom'
import { isStill, originVelocity } from '../../drawn_velocity'
import { DriveOutcome } from '../../drive_outcome'
import { DEV } from '../../env'
import { snapsReferenceBox } from '../../feature'
import { type Box, IDENTITY_MAP, type Map2 } from '../../geometry'
import { HeldSize, HOLD_SIZE_TOL } from '../../held_size'
import { invalidOptions } from '../../motion'
import { moved } from '../../plan'
import type { Realizer } from '../../realize/raf'
import { layoutRuntime } from '../../runtime'
import {
    type BoxVelocity,
    drawnRates,
    type Solved,
    type SolveNode,
    solve,
    trackEndTime,
    trackSize,
    ZERO_VELOCITY,
} from '../../solve'
import type { LayoutDriveHandle, LayoutDriveVector } from '../../types'
import type { FrameList } from '../execution/frame_list'
import type { FrameStepper } from '../execution/frame_stepper'
import type { HeldReads } from '../execution/held_reads'
import {
    chainOf,
    presentedGeometry,
    unsupportedNow,
} from '../execution/held_reads'
import type { Settling } from '../execution/settling'
import { dropHold } from '../execution/settling'
import type { Transaction } from '../execution/transaction'
import type { ConfigView } from '../ledger/config'
import type { DetailedDiagnostics, warn } from '../ledger/diagnostics'
import type { Participants } from '../ledger/participants'
import type { ReadCounts } from '../ledger/read_stats'
import type { RunLedger } from '../ledger/runs'
import type { OwnedWrites } from '../ledger/writes'
import type {
    DriveHold,
    EngineState,
    Geometry,
    Participant,
    RetakeState,
    TrackTime,
} from '../model'
import { measureGeometry, measureNow, NO_CAMERA } from '../read/geometry'
import type { TreeReader } from '../read/tree'
import {
    isLiveHold,
    restSize,
    runs,
    timelineRemaining,
    trackTime,
} from '../track_math'
import type { DriveStarter } from './drive_starter'
import { startStatic } from './drive_starter'
import type { DriveHandles } from './handle'
import { aimHeldSize } from './held_size_aim'
import type { ResidualPlanner } from './residual'
import { descendantsOf } from './residual'

type Origin = Pick<Geometry, 'fx' | 'fy'>
type TakeEngine = Pick<EngineState, 'poses' | 'rates'>

interface TakePorts {
    readonly participants: Pick<
        Participants,
        'get' | 'assertDocument' | 'closed' | 'values'
    >
    readonly tree: Pick<TreeReader, 'pass'>
    readonly frame: Pick<
        FrameList,
        | 'nodes'
        | 'engineState'
        | 'solveNodes'
        | 'prune'
        | 'isKeyRestored'
        | 'hold'
    >
    readonly heldReads: Pick<
        HeldReads,
        'adoptHeldGeometry' | 'readLayoutOffset' | 'ensureFrameFor'
    >
    readonly settling: Pick<Settling, 'invalidateHold' | 'settle'>
    readonly runs: Pick<RunLedger, 'deferring'>
    readonly writes: Pick<OwnedWrites, 'commit'>
    readonly diagnostics: DetailedDiagnostics<'element'>
    readonly config: ConfigView<
        'waapi' | 'reducedMode' | 'motionOf' | 'threshold'
    >
    readonly stats: Pick<ReadCounts, 'rects' | 'offsets' | 'styles'>
    readonly transaction: Pick<Transaction, 'frameBoundary'>
    readonly stepper: Pick<FrameStepper, 'step'>
    readonly realizer: Pick<Realizer, 'start'>
    readonly starter: Pick<DriveStarter, 'ensure'>
    readonly residual: Pick<ResidualPlanner, 'plan'>
    readonly handles: Pick<DriveHandles, 'live' | 'terminal'>
    readonly warn: typeof warn
}

function refused(why: string): Error {
    return invalidOptions('type', DEV ? `take: ${why}` : '')
}

const sameSize = (a: Box, b: Box): boolean =>
    Math.abs(a.w - b.w) <= HOLD_SIZE_TOL && Math.abs(a.h - b.h) <= HOLD_SIZE_TOL

/** How far a box's origin point moved from `last` to `now`. */
function originMotion(
    last: Box,
    was: Origin,
    now: Box,
    at: Origin
): LayoutDriveVector {
    return {
        x: now.x + at.fx * now.w - (last.x + was.fx * last.w),
        y: now.y + at.fy * now.h - (last.y + was.fy * last.h),
    }
}

/** Owns the ordered transition from a presented element to a drive hold. */
export class DriveTake {
    readonly #ports: TakePorts

    constructor(ports: TakePorts) {
        this.#ports = ports
    }

    /** A held element's take: validates, reads, freezes the origin channels and starts frames. */
    take(element: HTMLElement): LayoutDriveHandle {
        const { participants, frame, heldReads, config, stats } = this.#ports
        const p = participants.get(element)
        if (!p || p.removed) {
            throw refused(
                DEV ? 'the element is not registered in this layout group.' : ''
            )
        }
        if (!element.isConnected) {
            throw refused(DEV ? 'the element is not connected.' : '')
        }
        participants.assertDocument(element)
        if (participants.closed) {
            throw refused(DEV ? 'the layout group is disposed.' : '')
        }
        // P4-C1: a released/cancelled landing may be caught again, but only
        // after every precondition and the current take geometry validate.
        // Nothing below may mutate the old landing before the new hold is
        // certain to be created.
        const existingHold = p.hold
        if (
            existingHold !== null &&
            existingHold.state !== 'released' &&
            existingHold.state !== 'cancelled'
        ) {
            throw refused(DEV ? 'the element is already held or landing.' : '')
        }
        if (p.drive?.kind === 'follow' || p.drive?.kind === 'held') {
            // P4-C2: an exiting follower is inert and being removed; the
            // internal follower hold is not a drive hold
            if (DEV)
                this.#ports.warn(
                    'ANI_DEV_DRIVE_FOLLOWER_TAKE',
                    element,
                    WARNINGS.ANI_DEV_DRIVE_FOLLOWER_TAKE()
                )
            this.#ports.diagnostics.diagnose('drive-rejected', 'none', {
                element,
            })
            throw refused(
                DEV
                    ? 'an exiting crossfade follower is inert and cannot be taken.'
                    : ''
            )
        }
        this.#assertNoNestedHold(p, element)
        if (layoutRuntime.mode === 'snap') {
            this.#ports.diagnostics.diagnose('runtime-disabled', 'snap', {
                element,
                reason: 'disabled',
            })
            return this.#ports.handles.terminal()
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
        stats.rects += 1
        const offset = readOffsetSize(element)
        stats.offsets += 1
        const { style, measured } = measureNow(stats, p)
        if (measured.unsupported) {
            throw refused(
                DEV
                    ? `the element cannot be driven (${measured.unsupported}).`
                    : ''
            )
        }
        if (!(rect.w > 0) || !(rect.h > 0)) {
            throw refused(DEV ? 'the element is zero-sized.' : '')
        }
        const engine = frame.engineState()
        const unsupported = unsupportedNow(
            stats,
            p,
            rect,
            offset,
            style,
            measured,
            engine.poses
        )
        if (unsupported !== null) throw refused(DEV ? `${unsupported}.` : '')
        const frameNodes =
            frame.nodes.length > 0 ? frame.solveNodes(frame.nodes) : []
        const frameSolved = solve(frameNodes)
        const frameMaps = new Map<Participant, Map2>()
        const drawnMap = new Map<Participant, Box>()
        frame.nodes.forEach((node, i) => {
            frameMaps.set(node.p, frameSolved[i]!.map)
            drawnMap.set(node.p, frameSolved[i]!.drawn)
        })
        // P4-C9: take reads, not the stale last-flush geometry (a rest
        // participant has none): its A and frame maps are exact without
        // adding a read to any frame
        const { parent } = p
        const geometryAt = (box: Box) =>
            presentedGeometry(
                p,
                box,
                measured,
                (parent && frame.nodes.some((node) => node.p === parent)
                    ? frameMaps.get(parent)
                    : parent?.geometry?.rest) ?? IDENTITY_MAP
            )
        let g = geometryAt(rect)
        // the camera since the frame was planned (§5.10): its nodes' boxes and
        // maps are all in that view space, so what the take reads now joins
        // them there. It is how far the element's origin is from where the last
        // solve drew it, unless a key restore since the last frame moved it or
        // an ancestor, which is not camera motion (5.A R6).
        const chain = chainOf(p)
        const solved = frame.isKeyRestored([p, ...chain])
            ? undefined
            : drawnMap.get(p)
        /** The author resized it since the last solve, without a capture. */
        const resized = solved !== undefined && !sameSize(solved, rect)
        let camera = NO_CAMERA
        if (solved) {
            const own = originMotion(solved, p.geometry ?? g, rect, g)
            if (!resized) camera = own
            // a re-layout of its own since then, with no capture, looks the
            // same: an ancestor drawn by the frame tells the two apart
            const root = chain.find((q) => drawnMap.has(q))
            if (root && (resized || own.x !== 0 || own.y !== 0)) {
                const seen = viewRect(root.element)
                stats.rects += 1
                const last = drawnMap.get(root)!
                if (sameSize(last, seen))
                    camera = originMotion(
                        last,
                        root.geometry!,
                        seen,
                        root.geometry!
                    )
            }
        }
        const planned = {
            ...rect,
            x: rect.x - camera.x,
            y: rect.y - camera.y,
        }
        if (camera.x !== 0 || camera.y !== 0) g = geometryAt(planned)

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
                return this.#ports.handles.terminal()
            p.geometry = null
        }
        // the take read is the node's A from now on, in its frame node too: a
        // node already in the frame (a rider, a running track) would keep the
        // geometry of the flush that planned it, and its landing would aim at
        // an A the release does not use (§5.10)
        heldReads.adoptHeldGeometry(p, g)
        const takeX = retake ? retake.takeX : rect.x + g.fx * rect.w
        const takeY = retake ? retake.takeY : rect.y + g.fy * rect.h
        const drawnVelocity = engine.rates.get(p) ?? ZERO_VELOCITY
        const velocity = this.#takeVelocity(p, g, retake, engine, drawnVelocity)
        const size = this.#continueSize(
            p,
            g,
            rect,
            retake,
            drawnVelocity,
            resized
        )
        if (!p.drive) startStatic(this.#ports.starter, config, p, g)
        const [holdLayoutLeft, holdLayoutTop] =
            heldReads.readLayoutOffset(element)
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
            shiftX: camera.x,
            shiftY: camera.y,
            lastDrawn: planned,
            paintedBox: planned,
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
        const handle = this.#ports.handles.live(hold)
        hold.handle = handle
        p.hold = hold
        frame.hold(p)
        heldReads.ensureFrameFor(p)
        // descendants ride one common displacement from the take (§5.10)
        const h = {
            x: takeX - camera.x - (g.a.x + g.fx * g.a.w),
            y: takeY - camera.y - (g.a.y + g.fy * g.a.h),
        }
        const drawn = retake ? retake.drawn : drawnMap
        const rates = retake ? retake.rates : engine.rates
        const anchorDrawnOf = (
            parent: Participant
        ): { w: number; h: number } | null =>
            parent === p
                ? ((retake && drawn.get(p)) ?? rect)
                : (drawn.get(parent) ?? restSize(parent))
        for (const q of descendantsOf(element, participants)) {
            const qg = measureGeometry(stats, q, frameMaps, camera)
            if (!qg) continue
            if (!q.drive) startStatic(this.#ports.starter, config, q, qg)
            q.ride = hold
            hold.rides.add(q)
            heldReads.ensureFrameFor(q)
            const time =
                (retake
                    ? retake.times.get(q)
                    : runs(q.drive) && trackTime(q.drive!)) ||
                this.#displacedTime(q, qg, drawn.get(q), h, velocity)
            if (!time) continue
            const { parent } = q
            this.#ports.residual.plan(
                q,
                drawn.get(q) ?? qg.a,
                rates.get(q) ?? ZERO_VELOCITY,
                h,
                velocity,
                config.reducedMode,
                parent,
                parent && (rates.get(parent) ?? ZERO_VELOCITY),
                parent && anchorDrawnOf(parent),
                time
            )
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

    /**
     * The time of a residual for a descendant with no track that the take would
     * displace: under a flying parent it was drawn at its A, and from the take it
     * rides `h`. Its residual starts at `A − h` and carries `−ḣ`, in the time of
     * the flight the take caught; `null` when it is drawn at `A + h` already.
     */
    #displacedTime(
        q: Participant,
        { a, fx, fy }: Geometry,
        drawn: Box | undefined,
        h: LayoutDriveVector,
        dh: LayoutDriveVector
    ): TrackTime | null {
        const { config } = this.#ports
        const channels = {
            mode: q.options.layout ?? true,
            anchor: null,
            fx,
            fy,
        }
        if (
            !drawn ||
            moved(
                { ...drawn, x: drawn.x - h.x, y: drawn.y - h.y },
                a,
                channels
            ) < config.threshold
        )
            return null
        return isStill({ ...dh, w: 0, h: 0 })
            ? { origin: config.clock.now(), resting: true }
            : { origin: null, resting: false }
    }

    #assertNoNestedHold(p: Participant, element: HTMLElement): void {
        // no held ancestor or descendant
        for (const q of this.#ports.participants.values()) {
            const { hold } = q
            if (q === p || !isLiveHold(hold)) continue
            if (
                containsFlat(q.element, element) ||
                containsFlat(element, q.element)
            ) {
                throw refused(
                    DEV
                        ? 'a held element cannot have a held ancestor or descendant.'
                        : ''
                )
            }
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
        const drawn = new Map<Participant, Box>()
        const rates = new Map<Participant, BoxVelocity>()
        const times = new Map<Participant, TrackTime>()
        const { velocities } = drawnRates(frameNodes)
        this.#ports.frame.nodes.forEach(({ p: q }, i) => {
            drawn.set(q, frameSolved[i]!.drawn)
            rates.set(q, velocities[i]!)
            const d = q.drive
            if (q === p || !d || !runs(d)) return
            times.set(q, trackTime(d))
        })
        return {
            takeX: rect.x + g.fx * rect.w,
            takeY: rect.y + g.fy * rect.h,
            velocity: originVelocity(rates.get(p) ?? ZERO_VELOCITY, g.fx, g.fy),
            size: existingHold.size.clone(),
            painted: existingHold.painted,
            drawn,
            rates,
            times,
        }
    }

    #settleLanding(p: Participant, existingHold: DriveHold): boolean {
        // §5.10: a landing caught by a new take ends 'interrupted'
        existingHold.outcome.settle('interrupted')
        // Keep the captured hold snapshot invalidated even if a tree callback
        // has already replaced p.hold; the live pointer is released below.
        dropHold(existingHold)
        this.#ports.settling.invalidateHold(p)
        if (p.drive) this.#ports.settling.settle(p)
        this.#ports.frame.prune()
        if (this.#ports.runs.deferring) return true
        // a fault in these restores aborts the boundary cleanly and leaves no
        // new hold behind
        return this.#ports.transaction.frameBoundary(
            () => {
                this.#ports.writes.commit()
                return true
            },
            false,
            null
        )
    }

    #takeVelocity(
        p: Participant,
        g: Geometry,
        retake: RetakeState | null,
        engine: TakeEngine,
        drawnVelocity: BoxVelocity
    ): LayoutDriveVector {
        if (retake) return retake.velocity
        // A trackless child under an animating participant ancestor is
        // counter-projected to its own A, so its own drawn rate is zero. The
        // handle must still carry the ancestor's drawn origin velocity
        // (P4-C10): the finger catches that motion.
        const d = p.drive
        let from = { x: 0, y: 0 }
        if (d?.timeline === null && !runs(d)) {
            for (let a = p.parent; a; a = a.parent) {
                const rate = engine.rates.get(a)
                if (!rate) continue
                const { fx, fy } = a.geometry ?? { fx: 0.5, fy: 0.5 }
                const v = originVelocity(rate, fx, fy)
                if (!isStill({ ...v, w: 0, h: 0 })) {
                    from = v
                    break
                }
            }
        }
        const own = originVelocity(drawnVelocity, g.fx, g.fy)
        return { x: own.x + from.x, y: own.y + from.y }
    }

    #continueSize(
        p: Participant,
        g: Geometry,
        rect: Box,
        retake: RetakeState | null,
        drawnVelocity: BoxVelocity,
        /** The author resized it since the last solve, without a capture. */
        resized: boolean
    ): HeldSize {
        // a running track is the size continuation. A kept pose timeline has
        // no single size track: its size continues from the presented size
        // and the timeline's size rate (continuous at the take, 5.A R7)
        const { config } = this.#ports
        const d = p.drive
        const kept = runs(d) ? d!.timeline : null
        const track = runs(d) && !kept ? d!.track : null
        const sampled = track && trackSize(track, d!.elapsed)
        // the presented size, where the track no longer says it
        const { w, h } = sampled && !resized ? sampled : rect
        const size =
            retake?.size ??
            new HeldSize({
                track,
                elapsed: d ? d.elapsed : 0,
                origin: d ? d.origin : config.clock.now(),
                w,
                h,
                vw: (sampled?.vw ?? (kept && drawnVelocity.w)) || 0,
                vh: (sampled?.vh ?? (kept && drawnVelocity.h)) || 0,
                targetW: g.a.w,
                targetH: g.a.h,
            })
        size.retarget(g.a.w, g.a.h)
        if (resized) {
            // the presented size is the state: a track that still ends at the
            // size the author left would draw it back there on the next frame
            size.w = rect.w
            size.h = rect.h
            if (size.near(g.a.w, g.a.h)) size.settleAt(g.a.w, g.a.h)
        }
        // §5.10: the size channels keep a track aimed at the take read's A; a
        // continuation that ends elsewhere (5.A R1) or a kept timeline's size
        // (R7) continues toward it, ending when its motion would have ended
        if ((size.track !== null || kept) && !size.near(g.a.w, g.a.h)) {
            aimHeldSize(
                config,
                p,
                size,
                g.a,
                g.fx,
                g.fy,
                size.origin,
                config.reducedMode,
                size.track
                    ? trackEndTime(size.track) - size.elapsed
                    : kept && timelineRemaining(kept)
            )
        }
        return size
    }
}
