import type { Clock } from '@freestylejs/ani-core'
import { ANCHOR_PROPERTY, RADIUS_PROPERTIES } from '../../dom'
import { DEV } from '../../env'
import type { TimeOrigin } from '../../held_size'
import {
    type Solved,
    type SolveNode,
    solve,
    trackEnded,
    ZERO_VELOCITY,
} from '../../solve'
import type { LayoutDriveResult } from '../../types'
import { HOLD_ORIGIN_TOL } from '../constants'
import type { ReadCounts } from '../ledger/read_stats'
import type { Drive, DriveHold, FrameNode, Ghost, Participant } from '../model'
import {
    collectGhosts,
    fadeEnded,
    fadeLatched,
    format,
    isLiveHold,
    ownLive,
    runs,
} from '../track_math'

interface StepFrame {
    readonly nodes: readonly FrameNode[]
    readonly holding: ReadonlySet<Participant>
    readonly tracks: number
    clearKeyRestored(): void
    release(p: Participant): void
    advanceTick(): void
    solveNodes(at: readonly FrameNode[], into?: SolveNode[]): SolveNode[]
    prune(): void
    ancestorAnimates(p: Participant): boolean
}

interface StepSettling {
    settle(p: Participant): void
    invalidateHold(p: Participant): void
}

interface StepFades {
    endFade(p: Participant): void
}

interface StepWrites {
    writeValue(
        element: HTMLElement,
        d: Drive,
        property: string,
        value: string
    ): void
    commit(): void
}

interface StepDiagnostics {
    diagnose(
        code: 'unsupported-geometry',
        action: 'snap',
        detail: {
            readonly element: HTMLElement
            readonly reason: 'unsupported'
        }
    ): void
}

interface StepRuns {
    readonly deferring: boolean
}

interface StepRealizer {
    stop(): void
}

interface StepPromotion {
    write(p: Participant, d: Drive): void
}

interface StepPorts {
    readonly frame: StepFrame
    readonly settling: StepSettling
    readonly fades: StepFades
    readonly writes: StepWrites
    readonly promotion: StepPromotion
    readonly diagnostics: StepDiagnostics
    readonly stats: Pick<ReadCounts, 'tracks'>
    readonly clock: Pick<Clock, 'now' | 'startDelta'>
    readonly runs: StepRuns
    readonly realizer: StepRealizer
    warn(
        code: 'ANI_DEV_DRIVE_HOLD_UNSUPPORTED',
        subject: object,
        message: string
    ): void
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
        const d = node.p.drive!
        const { pose } = solved
        const a = d.authored
        const element = node.p.element
        // in the same mutation as its first pose write (§11.4 S2)
        if (d.saved.has(ANCHOR_PROPERTY)) {
            this.#ports.writes.writeValue(element, d, ANCHOR_PROPERTY, 'none')
        }
        this.#ports.promotion.write(node.p, d)
        this.#ports.writes.writeValue(
            element,
            d,
            'translate',
            `${format(pose.tx + pose.sx * a.tx)}px ${format(pose.ty + pose.sy * a.ty)}px`
        )
        this.#ports.writes.writeValue(
            element,
            d,
            'scale',
            `${format(pose.sx * a.sx)} ${format(pose.sy * a.sy)}`
        )
        // only while it owns a fade: a lead gives its opacity back at the end
        if (solved.opacity !== null && d.fade !== null) {
            this.#ports.writes.writeValue(
                element,
                d,
                'opacity',
                format(solved.opacity)
            )
        }
        if (solved.radius) {
            RADIUS_PROPERTIES.forEach((property, corner) => {
                this.#ports.writes.writeValue(
                    element,
                    d,
                    property,
                    `${format(solved.radius![corner * 2]!)}px ${format(solved.radius![corner * 2 + 1]!)}px`
                )
            })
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
        if (
            !this.#ports.frame.nodes.some(
                (node) => node.p.drive !== null && node.p.drive.kind !== 'held'
            )
        ) {
            this.#ports.realizer.stop()
        }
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
        d.kind = 'static'
        d.track = null
        d.timeline = null
        d.target = p.geometry?.a ?? null
        d.elapsed = 0
        d.origin = this.#ports.clock.now()
    }

    /**
     * What one clock update advances a time by (§4.5): a running time the
     * frame's `dt`, a pending origin the clock's start delta from it.
     */
    #advanceOf(origin: TimeOrigin, dt: number): number {
        return origin === null ? dt : this.#ports.clock.startDelta(origin)
    }

    /**
     * Solves the current frame; `dt === null` writes the current time without
     * advancing (the flush's t = 0 pose). Returns whether anything animates.
     */
    step(dt: number | null): boolean {
        // a clock frame re-solves every presented box (5.A R6)
        if (dt !== null) this.#ports.frame.clearKeyRestored()
        /** A drive settled in this step: its node leaves the frame after it (L3). */
        let settled = false
        // a held read (or a lifecycle event) invalidated a hold: its event
        // rule runs now, after every read of this frame
        for (const p of this.#ports.frame.holding) {
            const hold = p.hold
            if (!hold || hold.state !== 'invalidated') continue
            if (hold.invalidReason === 'unsupported') {
                this.#ports.warn(
                    'ANI_DEV_DRIVE_HOLD_UNSUPPORTED',
                    p.element,
                    DEV
                        ? 'a held element cannot be drawn exactly any more (a map the engine does not own or a box resize); the hold ends and the element snaps to its layout.'
                        : ''
                )
                this.#ports.diagnostics.diagnose(
                    'unsupported-geometry',
                    'snap',
                    {
                        element: p.element,
                        reason: 'unsupported',
                    }
                )
            }
            this.#ports.settling.invalidateHold(p)
            if (p.drive) {
                this.#ports.settling.settle(p)
                settled = true
            }
        }
        if (dt !== null) {
            for (const node of this.#ports.frame.nodes) {
                const d = node.p.drive
                if (!d || d.kind === 'held') continue
                d.elapsed += this.#advanceOf(d.origin, dt)
                d.origin = null
                // a fade kept across a retarget stays in step with its pair
                if (d.fade) {
                    d.fade.elapsed += this.#advanceOf(d.fade.origin, dt)
                    d.fade.origin = null
                }
            }
            // a held node's size continuation has its own clock, because the
            // release replaces the drive's origin track while the size goes on
            for (const node of this.#ports.frame.nodes) {
                const hold = node.p.hold
                if (!hold) continue
                hold.painted = true
                if (hold.size.track) {
                    hold.size.elapsed += this.#advanceOf(hold.size.origin, dt)
                    hold.size.origin = null
                }
                if (hold.releaseTrack) {
                    hold.releaseElapsed += this.#advanceOf(
                        hold.releaseOrigin,
                        dt
                    )
                    hold.releaseOrigin = null
                    hold.releaseDrawn = true
                }
            }
            // every ghost a kept pose timeline reads runs on the same clock,
            // each node by its own rule, as its frame would have
            // (a frame without a kept pose timeline allocates no set)
            let ghosts: Set<Ghost> | null = null
            for (const node of this.#ports.frame.nodes) {
                const t = node.p.drive?.timeline
                if (t) collectGhosts(t, (ghosts ??= new Set<Ghost>()))
            }
            if (ghosts !== null) {
                for (const ghost of ghosts) {
                    ghost.origins.forEach((origin, j) => {
                        ghost.elapsed[j] =
                            ghost.elapsed[j]! + this.#advanceOf(origin, dt)
                        ghost.origins[j] = null
                    })
                }
            }
            this.#ports.frame.advanceTick()
        }
        for (const node of this.#ports.frame.nodes) {
            const hold = node.p.hold
            if (hold) hold.size.sample()
        }
        // a follower whose lead left the frame stays where it is
        for (const node of this.#ports.frame.nodes) {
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
                if (d.fade?.role === 'follower')
                    this.#ports.fades.endFade(node.p)
                d.kind = 'held'
                d.release?.()
                d.release = null
            }
        }
        const nodes = this.#ports.frame.nodes
        const solveInput = this.#ports.frame.solveNodes(nodes, this.#input)
        // each node's record, rewritten in place: written by index, so a
        // steady frame neither grows nor drops the array's storage
        const solved = this.#solved ?? []
        this.#solved = null
        for (let i = 0; i < nodes.length; i++) solved[i] = nodes[i]!.solved
        if (solved.length !== nodes.length) solved.length = nodes.length
        solve(solveInput, solved)
        for (let i = 0; i < nodes.length; i++) nodes[i]!.solved = solved[i]!
        // the held read compares its next rect with the box this solve wrote:
        // a copy, because a held node's drawn box is its reused override
        // object, which the next solve (a take's, a held read's) rewrites
        this.#ports.frame.nodes.forEach((node, i) => {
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
        const count = this.#ports.frame.nodes.length
        let flags = this.#flags
        this.#flags = EMPTY_FLAGS
        if (flags.length < count) flags = new Uint8Array(2 * count)
        // a parent's flags are set before its children's
        let running = false
        for (let i = 0; i < count; i++) {
            const node = this.#ports.frame.nodes[i]!
            const own = ownLive(node.p)
            const latch = fadeLatched(node.p)
            const parent = node.parent >= 0 ? flags[node.parent]! : 0
            flags[i] =
                (own || latch || (parent & ANIMATING) !== 0 ? ANIMATING : 0) |
                (latch || (parent & LATCHED) !== 0 ? LATCHED : 0) |
                (own ? LIVE : 0)
        }
        this.#ports.frame.nodes.forEach((node, i) => {
            const p = node.p
            if (!p.drive || p.drive.kind === 'held') return
            // a lead gives its opacity back; a follower is drawn at the lead
            // one last time, then stays invisible at the lead's track
            if (p.drive.fade && fadeEnded(p.drive.fade)) {
                if (p.drive.fade.role === 'follower') {
                    this.#queuePose(node, solved[i]!)
                    this.#ports.fades.endFade(p)
                    return
                }
                this.#ports.fades.endFade(p)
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
                    this.#queuePose(node, solved[i]!)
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
                const ancestor =
                    node.parent >= 0 && (flags[node.parent]! & ANIMATING) !== 0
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
                    this.finishHold(hold, 'ended')
                    return
                }
                this.#queuePose(node, solved[i]!)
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
                this.#queuePose(node, solved[i]!)
                running = true
                return
            }
            if ((flags[i]! & ANIMATING) === 0) {
                this.#ports.settling.settle(p)
                settled = true
                return
            }
            this.#queuePose(node, solved[i]!)
            if ((flags[i]! & (LATCHED | LIVE)) !== LATCHED) running = true
        })
        this.#flags = flags
        this.#solved = solved
        // A settled node costs a solve every frame until it leaves the frame,
        // and a node settles for good: its next motion is a new flush. Pruning
        // re-indexes the frame and drops the layer memo of the old array, so
        // it runs once per step in which something settled, not every frame.
        if (settled) this.#ports.frame.prune()
        this.#ports.stats.tracks = this.#ports.frame.tracks
        return running
    }
}
