import type { Clock } from '@freestylejs/ani-core'
import { WARNINGS } from '../../dev/warnings'
import { ANCHOR_PROPERTY, RADIUS_PROPERTIES } from '../../dom'
import { DEV } from '../../env'
import type { Box } from '../../geometry'
import type { TimeOrigin } from '../../held_size'
import type { Realizer } from '../../realize/raf'
import {
    type Solved,
    type SolveNode,
    solve,
    trackEnded,
    ZERO_VELOCITY,
} from '../../solve'
import type { LayoutDriveResult } from '../../types'
import { HOLD_ORIGIN_TOL } from '../constants'
import type { Promotion } from '../drive/promotion'
import type { Diagnostics, warn } from '../ledger/diagnostics'
import type { ReadCounts } from '../ledger/read_stats'
import type { RunLedger } from '../ledger/runs'
import type { OwnedWrites } from '../ledger/writes'
import type { Drive, DriveHold, FrameNode, Ghost, Participant } from '../model'
import {
    collectGhosts,
    fadeEnded,
    fadeLatched,
    format,
    isLiveHold,
    needsClock,
    ownLive,
    rest,
    runs,
} from '../track_math'
import type { Fades } from './fades'
import type { FrameList } from './frame_list'
import type { Settling } from './settling'

interface StepPorts {
    readonly frame: Pick<
        FrameList,
        | 'nodes'
        | 'holding'
        | 'tracks'
        | 'clearKeyRestored'
        | 'release'
        | 'advanceTick'
        | 'solveNodes'
        | 'prune'
        | 'ancestorAnimates'
    >
    readonly settling: Pick<Settling, 'settle' | 'invalidateHold'>
    readonly fades: Pick<Fades, 'endFade'>
    readonly writes: Pick<OwnedWrites, 'writeValue' | 'commit'>
    readonly promotion: Pick<Promotion, 'write'>
    readonly diagnostics: Pick<Diagnostics, 'diagnose'>
    readonly stats: Pick<ReadCounts, 'tracks'>
    readonly clock: Pick<Clock, 'now' | 'startDelta'>
    readonly runs: Pick<RunLedger, 'deferring'>
    readonly realizer: Pick<Realizer, 'stop'>
    readonly warn: typeof warn
}

/** The landing cannot erase a descendant's independent residual motion. */
export function hasLiveResiduals(hold: DriveHold): boolean {
    for (const rider of hold.rides) {
        const drive = rider.drive
        const fade = drive?.fade
        if (runs(drive) || (fade && !fadeEnded(fade))) return true
    }
    return false
}

const EMPTY_FLAGS = new Uint8Array(0)
/** A step's flags of one frame node, one bit each in its byte. */
const ANIMATING = 1
/** A finished follower (and its subtree) is a latched map: it is drawn but does not keep the clock. */
const LATCHED = 2
const LIVE = 4

/** Advances and solves the current frame, queues its poses and completes hold landings. */
export class FrameStepper {
    readonly #ports: StepPorts
    /**
     * The frame's solved records by node, handed to `solve` to rewrite in
     * place. A step checks the array out while it reads it (as it does the
     * flags), so a step re-entered from a settle callback gets its own.
     */
    #solved: (Solved | null)[] | null = []
    /** The solve input array, refilled in place each frame. */
    readonly #input: SolveNode[] = []
    /**
     * Per frame node: `ANIMATING`, `LATCHED` and `LIVE`, one byte. Grown,
     * never shrunk, so a steady frame allocates no flag arrays. A step checks
     * it out while it reads it, so a step re-entered from a settle callback
     * gets its own.
     */
    #flags = new Uint8Array(0)

    constructor(ports: StepPorts) {
        this.#ports = ports
    }

    #queuePose(node: FrameNode, solved: Solved): void {
        const { writes, promotion } = this.#ports
        const d = node.p.drive!
        const { pose } = solved
        const a = d.authored
        const element = node.p.element
        // in the same mutation as its first pose write (§11.4 S2)
        if (d.saved.has(ANCHOR_PROPERTY)) {
            writes.writeValue(element, d, ANCHOR_PROPERTY, 'none')
        }
        promotion.write(node.p, d)
        writes.writeValue(
            element,
            d,
            'translate',
            `${format(pose.tx + pose.sx * a.tx)}px ${format(pose.ty + pose.sy * a.ty)}px`
        )
        const sx = pose.sx * a.sx
        const sy = pose.sy * a.sy
        // most only change place
        const scale =
            sx === 1 && sy === 1 ? '1 1' : `${format(sx)} ${format(sy)}`
        writes.writeValue(element, d, 'scale', scale)
        // only while it owns a fade: a lead gives its opacity back at the end
        if (solved.opacity !== null && d.fade !== null) {
            writes.writeValue(element, d, 'opacity', format(solved.opacity))
        }
        if (solved.radius) {
            for (let corner = 0; corner < 4; corner++)
                writes.writeValue(
                    element,
                    d,
                    RADIUS_PROPERTIES[corner]!,
                    `${format(solved.radius[corner * 2]!)}px ${format(solved.radius[corner * 2 + 1]!)}px`
                )
        }
    }

    /**
     * Ends a hold at its end state: every handle terminal, every drive
     * settled, its completion settled with `result` (§5.10).
     */
    finishHold(hold: DriveHold, result: LayoutDriveResult): void {
        hold.outcome.settle(result)
        const p = hold.owner
        this.#ports.frame.release(p)
        if (p.hold === hold) p.hold = null
        hold.releaseTrack = null
        // the owner first: its riders rest only under an ancestor that still
        // animates after it settled (its own track ends when it settles)
        this.#settleOrRest(p)
        for (const rider of hold.rides) {
            if (rider.ride === hold) rider.ride = null
            this.#settleOrRest(rider)
        }
        hold.rides.clear()
        this.#ports.frame.prune()
        this.#ports.stats.tracks = this.#ports.frame.tracks
        if (!needsClock(this.#ports.frame.nodes)) this.#ports.realizer.stop()
        // a release that lands at once happens outside a flush/frame: its
        // byte-exact restores must reach the DOM now, not in a later commit
        if (!this.#ports.runs.deferring) this.#ports.writes.commit()
    }

    /**
     * A node whose hold ended (§4.5): it settles when no ancestor still
     * animates; otherwise it rests at A, counter-projected through its
     * ancestors' poses, and the frame settles it once they stop.
     */
    #settleOrRest(p: Participant): void {
        const d = p.drive
        if (!d) return
        if (!this.#ports.frame.ancestorAnimates(p)) {
            this.#ports.settling.settle(p)
            return
        }
        rest(d, p.geometry?.a ?? null, this.#ports.clock.now())
    }

    /**
     * What one clock update advances a time by (§4.5): a running time the
     * frame's `dt`, a pending origin the clock's start delta from it.
     */
    #advanceOf(origin: TimeOrigin, dt: number): number {
        return origin === null ? dt : this.#ports.clock.startDelta(origin)
    }

    /** Runs the event rule of every hold a held read (or a lifecycle event) invalidated. */
    #endInvalidated(): boolean {
        const { frame, settling, diagnostics, warn } = this.#ports
        let settled = false
        for (const p of frame.holding) {
            const hold = p.hold
            if (hold?.state !== 'invalidated') continue
            const { element } = p
            if (hold.invalidReason === 'unsupported') {
                if (DEV)
                    warn(
                        'ANI_DEV_DRIVE_HOLD_UNSUPPORTED',
                        element,
                        WARNINGS.ANI_DEV_DRIVE_HOLD_UNSUPPORTED()
                    )
                diagnostics.diagnose('unsupported-geometry', 'snap', {
                    element,
                    reason: 'unsupported',
                })
            }
            settling.invalidateHold(p)
            if (p.drive) {
                settling.settle(p)
                settled = true
            }
        }
        return settled
    }

    /** Advances every clock of the frame by one clock update. */
    #advance(dt: number): void {
        // every ghost a kept pose timeline reads runs on the same clock,
        // each node by its own rule, as its frame would have
        // (a frame without a kept pose timeline allocates no set)
        let ghosts: Set<Ghost> | null = null
        for (const { p } of this.#ports.frame.nodes) {
            const { drive: d, hold } = p
            if (d && d.kind !== 'held') {
                d.elapsed += this.#advanceOf(d.origin, dt)
                d.origin = null
                // a fade kept across a retarget stays in step with its pair
                if (d.fade) {
                    d.fade.elapsed += this.#advanceOf(d.fade.origin, dt)
                    d.fade.origin = null
                }
            }
            if (d?.timeline) collectGhosts(d.timeline, (ghosts ??= new Set()))
            if (!hold) continue
            hold.painted = true
            // a held node's size continuation has its own clock, because the
            // release replaces the drive's origin track while the size goes on
            if (hold.size.track) {
                hold.size.elapsed += this.#advanceOf(hold.size.origin, dt)
                hold.size.origin = null
            }
            if (hold.releaseTrack) {
                hold.releaseElapsed += this.#advanceOf(hold.releaseOrigin, dt)
                hold.releaseOrigin = null
                hold.releaseDrawn = true
            }
        }
        if (ghosts === null) return
        for (const { elapsed, origins } of ghosts) {
            for (let j = 0; j < origins.length; j++) {
                elapsed[j] = elapsed[j]! + this.#advanceOf(origins[j]!, dt)
                origins[j] = null
            }
        }
    }

    /**
     * Freezes a follower whose lead left the frame. The DOM already draws it
     * at its last box, so that box keeps a valid map for its subtree, in view
     * space (§5.8, §5.10). F5: the pair has no track any more, so its fade
     * completes: it is not a partially visible ghost until presence unmounts it.
     */
    #freeze({ p, solved, geometry }: FrameNode, d: Drive): void {
        const box = solved?.drawn ?? geometry?.a
        if (box) d.frozen ??= { box: { ...box }, velocity: ZERO_VELOCITY }
        if (d.fade?.role === 'follower') this.#ports.fades.endFade(p)
        d.kind = 'held'
        d.release?.()
        d.release = null
    }

    /**
     * Solves the current frame; `dt === null` writes the current time without
     * advancing (the flush's t = 0 pose). Returns whether anything animates.
     */
    step(dt: number | null): boolean {
        const { frame, settling, fades, stats } = this.#ports
        // a clock frame re-solves every presented box (5.A R6)
        if (dt !== null) frame.clearKeyRestored()
        /** A drive settled in this step: its node leaves the frame after it (L3). */
        let settled = this.#endInvalidated()
        if (dt !== null) {
            this.#advance(dt)
            frame.advanceTick()
        }
        const { nodes } = frame
        for (const node of nodes) {
            const { drive: d, hold } = node.p
            if (hold) hold.size.sample()
            if (d?.kind === 'follow' && (!d.lead || d.lead.removed))
                this.#freeze(node, d)
        }
        const count = nodes.length
        const solveInput = frame.solveNodes(nodes, this.#input)
        // each node's record, rewritten in place: written by index, so a
        // steady frame neither grows nor drops the array's storage
        const solved = this.#solved ?? []
        this.#solved = null
        for (let i = 0; i < count; i++) solved[i] = nodes[i]!.solved
        if (solved.length !== count) solved.length = count
        solve(solveInput, solved)
        let flags = this.#flags
        this.#flags = EMPTY_FLAGS
        if (flags.length < count) flags = new Uint8Array(2 * count)
        for (let i = 0; i < count; i++) {
            const node = nodes[i]!
            const { p, geometry: g } = node
            const record = solved[i]!
            node.solved = record
            const { hold } = p
            if (isLiveHold(hold) && g) {
                // the held read compares its next rect with the box this solve
                // wrote: a copy, because a held node's drawn box is its reused
                // override object, which the next solve (a take's, a held
                // read's) rewrites
                const { x, y, w, h } = record.drawn
                hold.lastDrawn = { x, y, w, h }
                if (dt !== null) hold.paintedBox = hold.lastDrawn
                hold.lastHX = x + g.fx * w - (g.a.x + g.fx * g.a.w)
                hold.lastHY = y + g.fy * h - (g.a.y + g.fy * g.a.h)
            }
            // a parent's flags are set before its children's
            const own = ownLive(p)
            const latch = fadeLatched(p)
            const parent = node.parent >= 0 ? flags[node.parent]! : 0
            flags[i] =
                (own || latch || (parent & ANIMATING) !== 0 ? ANIMATING : 0) |
                (latch || (parent & LATCHED) !== 0 ? LATCHED : 0) |
                (own ? LIVE : 0)
        }
        let running = false
        for (let i = 0; i < count; i++) {
            const node = nodes[i]!
            const { p } = node
            let d = p.drive
            if (!d || d.kind === 'held') continue
            const record = solved[i]!
            // a lead gives its opacity back; a follower is drawn at the lead
            // one last time, then stays invisible at the lead's track
            if (d.fade && fadeEnded(d.fade)) {
                const follower = d.fade.role === 'follower'
                if (follower) this.#queuePose(node, record)
                fades.endFade(p)
                if (follower) continue
                d = p.drive
                if (!d || d.kind === 'held') continue
            }
            const flag = flags[i]!
            const { hold, ride } = p
            if (hold) {
                const ancestor =
                    node.parent >= 0 && (flags[node.parent]! & ANIMATING) !== 0
                if (this.#landed(hold, node.geometry.a, ancestor)) {
                    this.finishHold(hold, 'ended')
                    continue
                }
                running = true
            } else if (isLiveHold(ride)) {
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
                running = true
            } else if ((flag & ANIMATING) === 0) {
                settling.settle(p)
                settled = true
                continue
            } else if ((flag & (LATCHED | LIVE)) !== LATCHED) running = true
            this.#queuePose(node, record)
        }
        this.#flags = flags
        this.#solved = solved
        // A settled node costs a solve every frame until it leaves the frame,
        // and a node settles for good: its next motion is a new flush. Pruning
        // re-indexes the frame and drops the layer memo of the old array, so
        // it runs once per step in which something settled, not every frame.
        if (settled) frame.prune()
        stats.tracks = frame.tracks
        return running
    }

    /**
     * Whether a released hold has landed on `a`: h and the residuals are
     * settled, and no ancestor still animates (the pose is counter-projected).
     * Direct manipulation owns the origin, so a held node never has.
     */
    #landed(hold: DriveHold, a: Box, underMotion: boolean): boolean {
        const { size, releaseTrack } = hold
        // one hold size tolerance: snap a sub-threshold difference and let the
        // same value decide the finish, so the clock can stop
        if (size.near(a.w, a.h)) size.settleAt(a.w, a.h)
        return (
            hold.state !== 'held' &&
            (!releaseTrack || trackEnded(releaseTrack, hold.releaseElapsed)) &&
            (!size.track || trackEnded(size.track, size.elapsed)) &&
            Math.abs(hold.lastHX) <= HOLD_ORIGIN_TOL &&
            Math.abs(hold.lastHY) <= HOLD_ORIGIN_TOL &&
            Math.abs(size.w - a.w) <= HOLD_ORIGIN_TOL &&
            Math.abs(size.h - a.h) <= HOLD_ORIGIN_TOL &&
            !underMotion &&
            !hasLiveResiduals(hold)
        )
    }
}
