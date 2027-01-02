import type {
    FlatTree,
    Len,
    Measured,
    readTransform,
    Saved,
    SavedInert,
} from '../dom'
import type { DriveOutcome } from '../drive_outcome'
import type { Box, Map2, MovingMap, Pose } from '../geometry'
import type { HeldSize, TimeOrigin } from '../held_size'
import type { LayoutOptions, Motion } from '../motion'
import type { LayoutStatus, PlanNode } from '../plan'
import type {
    BoxVelocity,
    RadiusBlend,
    Solved,
    SolveNode,
    Track,
    TrackLaw,
} from '../solve'
import type {
    LayoutDriveHandle,
    LayoutDriveState,
    LayoutDriveVector,
    LayoutReport,
} from '../types'

type ReducedMode = 'jump' | 'clamp' | 'none'

interface Authored {
    readonly tx: number
    readonly ty: number
    readonly sx: number
    readonly sy: number
}

/** A participant's frame of reference, frozen at a flush (§3.1). */
interface Geometry {
    /** Visual box at rest. */
    readonly a: Box
    /** `X = Q(L)` in the local frame. */
    readonly box: Box
    /** Transform origin, local frame. */
    readonly ox: number
    readonly oy: number
    /** Inner map `Q`, local frame. */
    readonly inner: Map2
    /** View-space map at rest: the parent's rest map ∘ `Q` (`a = rest(L)`). */
    readonly rest: Map2
    /** Origin as fractions of the CSS box. */
    readonly fx: number
    readonly fy: number
    readonly authored: Authored
    /** Corner radii at A in px (x/y per corner), when `radius: true`. */
    readonly radius: readonly number[] | null
    /** Authored radius lengths whose percentages resolve against this flush's CSS box. */
    readonly radiusSource: readonly Len[] | null
    /** The presence part of the computed `transform` at this flush. */
    readonly matrix: Measured['matrix']
    readonly unsupported: string | null
}

interface DriveFade {
    readonly role: 'lead' | 'follower'
    /** This layer's opacity at the start (§5.6). */
    readonly from: number
    elapsed: number
    /** Its time origin (§4.5), taken from its pair's track, independent of it afterwards. */
    origin: TimeOrigin
    /** The lead track's law (§5.8). */
    readonly law: TrackLaw
    /**
     * A follower's fade endpoint has been applied (opacity 0, presence
     * released): it keeps drawing at the lead's track until that track ends,
     * then stays invisible at the lead's A until presence unmounts it (§5.8,
     * §9.4). The lead layer clears its fade instead.
     */
    finished?: boolean
}

/**
 * The frame a kept pose timeline was drawn in (§5.7 path 1, §4.4): the nodes
 * its pose depends on, as they stood at the flush that kept it, each with its
 * own clock. It is solved for poses only and writes nothing.
 */
interface Ghost {
    /** Parents first; `elapsed` and `posed` are filled in when solved. */
    readonly nodes: readonly SolveNode[]
    /** Per node, the pose timeline it was itself drawn with, if any. */
    readonly timelines: readonly (Timeline | null)[]
    readonly elapsed: number[]
    readonly origins: TimeOrigin[]
    /** The poses solved at `tick`. */
    solved: {
        readonly tick: number
        readonly pose: (i: number) => MovingMap
    } | null
}

/**
 * A kept pose timeline: the node's own pose as a function of time, with its
 * rate, read from the ghost of the frame it was drawn in (§5.7 path 1).
 */
interface Timeline {
    readonly ghost: Ghost
    readonly at: number
    /** The node's origin in the ghost's frame: the pose is about it. */
    readonly ox: number
    readonly oy: number
    /** The ghost nodes its pose depends on: itself, its ancestors, their leads. */
    readonly deps: readonly number[]
    /** `finish()`: the pose is identity. */
    done: boolean
}

interface Drive {
    kind: 'track' | 'static' | 'follow' | 'held'
    track: Track | null
    /**
     * Kept by §5.7 path 1 or §4.4 under a participant ancestor: the pose
     * timeline it writes, in place of `track` (which keeps its targets).
     */
    timeline: Timeline | null
    /** The A its track runs to. */
    target: Box | null
    elapsed: number
    /** Its track's time origin (§4.5). */
    origin: TimeOrigin
    fade: DriveFade | null
    /** A follower held after its lead left: the last drawn box, view space. */
    frozen: { readonly box: Box; readonly velocity: BoxVelocity } | null
    /** On-screen radii mixed across a shared handoff (§5.7). */
    radiusBlend: Pick<RadiusBlend, 'from' | 'to'> | null
    lead: Participant | null
    readonly saved: Saved
    readonly authored: Authored
    /** Authored corner-radius lengths frozen while layout owns their declarations. */
    radius: readonly Len[] | null
    /** The reduced-motion mode its track was planned under. */
    mode: string
    run: Run | null
    release: (() => void) | null
    /** Last written value per owned property. */
    readonly written: Map<string, string>
    /** The authored `inert` attribute it owns (§6), or `null`. */
    inert: SavedInert | null
}

interface Participant {
    readonly element: HTMLElement
    options: LayoutOptions
    readonly order: number
    changed: boolean
    /** `layoutKey` changed since the previous flush (§4.7). */
    keyChanged: boolean
    /** `layoutDependency` at the previous flush, when given. */
    dependency: { readonly value: unknown } | null
    /** Visual box at rest at the previous flush. */
    lastBox: Box | null
    drive: Drive | null
    /** A live direct-manipulation hold on this element (§5.10). */
    hold: DriveHold | null
    /** The held ancestor whose inherited displacement this participant rides (§5.10). */
    ride: DriveHold | null
    /** Geometry from the last flush that measured it. */
    geometry: Geometry | null
    /** Nearest participant ancestor at the last flush. */
    parent: Participant | null
    removed: boolean
    /** Resolved motion for a reduced-motion mode, until its options change. */
    motion: { readonly mode: string; readonly value: Motion } | null
    /** Every shadow root containing it, innermost first (§4.6, §8). */
    roots: ShadowRoot[]
    /** The tree pass that last computed its depth (one pass, no maps). */
    treePass: number
    treeDepth: number
    treeParent: Participant | null
    treeFlat: HTMLElement | null
    /** Its index in the current frame, or -1 when it has no drive. */
    frameIndex: number
    /** Reusable frame node for this participant (one allocation per drive). */
    frameNode: FrameNode | null
    /** Reused plan input (one allocation per participant). */
    planNode: Mutable<PlanNode> | null
}

/**
 * One drive hold (§5.10). It is an orthogonal field on the node, not a new
 * motion kind: the drive keeps owning `translate`/`scale`; the hold replaces
 * the held node's origin channels while its size channels keep their track.
 */
interface DriveHold {
    handle: LayoutDriveHandle
    readonly owner: Participant
    state: LayoutDriveState
    /** How the hold ended: `release()`/`cancel()` return its completion (§5.10). */
    readonly outcome: DriveOutcome
    /** H = take point + offset, view-space CSS px (§5.10). */
    hx: number
    hy: number
    /** The take point, view-space CSS px. */
    readonly takeX: number
    readonly takeY: number
    /** The drawn origin velocity at take (px/s), also `handle.velocity`. */
    readonly velocity: LayoutDriveVector
    /**
     * How far the screen has shifted (scroll, sticky, toolbars) since the frame
     * was planned, as the last held read measured it. Every box of the hold
     * (A, `lastDrawn`, `paintedBox`, the release path) is in the view space the
     * frame was planned in, as its other nodes' are; only `H` and the take
     * point are where the screen is now.
     */
    shiftX: number
    shiftY: number
    /** The last solved drawn box, view space (the frame the shift is measured against). */
    lastDrawn: Box | null
    /**
     * The drawn box of the last clock frame (§4.5: the presented state of a
     * painted hold), or the presented box at take. A write outside a frame (a
     * flush, a take) is not painted, so it moves `lastDrawn` but not this.
     */
    paintedBox: Box | null
    /** The element's layout offset at the last geometry read. */
    layoutLeft: number
    layoutTop: number
    /** The held node's size channel: its continuation or a constant size (§5.10). */
    readonly size: HeldSize
    /** The release origin path; its size channels are unused (the size continuation is). */
    releaseTrack: Track | null
    /** The release origin's own clock, independent of the drive and the size. */
    releaseElapsed: number
    releaseOrigin: TimeOrigin
    /**
     * A clock frame has drawn the release origin path. Until one has, its
     * start box and incoming velocity are the landing's presented state: a
     * pose written without a frame was never on screen (§4.5, §5.10; 5.A R8).
     */
    releaseDrawn: boolean
    /**
     * A `layoutKey` restore in an ancestor moved the presented boxes outside
     * a frame: the next held read takes no camera shift from it (§5.10; 5.A R6).
     */
    keyRebase: boolean
    /**
     * The presented state is a painted frame: a clock frame drew the hold, or
     * it was taken from a node presented moving. A release continues that
     * frame's time (§4.5, §5.10).
     */
    painted: boolean
    /** The A the release origin is aimed at (may move on a flush). */
    releaseTarget: Box | null
    /** The reduced-motion mode the release origin was planned under. */
    releaseMode: string
    /** `h` at the last flush, to re-express residual tracks in a new view space. */
    lastHX: number
    lastHY: number
    /** Every descendant participant riding this hold's h. */
    readonly rides: Set<Participant>
    /** Why a held read failed, when it did: a diagnostic, then invalidation. */
    invalidReason: 'unsupported' | null
    /** Reused per-frame override object (one allocation per hold). */
    override: { box: Mutable<Box>; velocity: Mutable<Box> } | null
}

/** A released/cancelled landing caught again by `take` (P4-C1). */
interface RetakeState {
    readonly takeX: number
    readonly takeY: number
    readonly velocity: LayoutDriveVector
    /** The caught hold's size channel, handed to the new hold. */
    readonly size: HeldSize
    /** The caught hold's presented state is a painted frame. */
    readonly painted: boolean
    readonly drawn: ReadonlyMap<Participant, Box>
    readonly rates: ReadonlyMap<Participant, BoxVelocity>
    /**
     * The time of each residual that runs, taken before the landing settles
     * (that drops its drive): what the finger caught goes on from there
     * (§4.5).
     */
    readonly times: ReadonlyMap<Participant, TrackTime>
}

/** How far a track's time has come (§4.5). */
interface TrackTime {
    readonly origin: TimeOrigin
    /**
     * No frame has drawn it since it was planned from rest: it is still at
     * rest whatever its analytic rate says.
     */
    readonly resting: boolean
}

interface Run {
    readonly id: number
    /** Nodes still animating in the run. */
    readonly nodes: Set<Participant>
    /** Every node that ever joined it (for a failed report). */
    readonly all: Set<Participant>
    readonly snapped: LayoutReport['snapped']
    readonly resolve: (report: LayoutReport) => void
    done: boolean
    resolved: boolean
    /** A terminal status waiting for the transaction's commit. */
    pending: {
        readonly status: LayoutStatus
        readonly snapped: LayoutReport['snapped']
    } | null
}

/** The engine's own state at an instant: what its last writes describe (§4.1). */
interface EngineState {
    /** Per frame node, the pose the engine last wrote (identity where it wrote none). */
    readonly poses: Map<Participant, Pose>
    /** Per frame node, its analytic drawn-box velocity. */
    readonly rates: Map<Participant, BoxVelocity>
    /** Per frame node, the time derivative of the pose it last wrote. */
    readonly poseRates: Map<Participant, Pose>
    /** Nodes whose own track moves them (running, past its delay, not still). */
    readonly moving: Set<Participant>
}

/** One capture (§4.1): what was presented at `t_k`, read in one batch. */
interface Capture {
    /** The task stamp: reused while true, re-read in a later task. */
    live: boolean
    /** A rendering opportunity passed (or it began in a frame): it supplies no B. */
    aged: boolean
    /** Connected participants exceeded `maxParticipants`: it holds no reads (§9.1). */
    readonly capped: boolean
    /** Releases the frame marker, if it has not fired. */
    disarm: () => void
    /** B per connected participant: the raw rect, nothing divided out. */
    readonly rects: Map<Participant, Box>
    /** Registration order at capture; later mounts are in `added`. */
    readonly registeredThrough: number
    /** Participants registered after capture that were given a B by captureAdded. */
    readonly added: Set<Participant>
    /** Participants that failed the support check, with their subtrees. */
    readonly unsupported: Map<Participant, string>
    /** Shared `radius` participants' on-screen corner radii at B. */
    readonly radius: Map<Participant, readonly number[]>
    /** The engine's state at `t_k`. */
    readonly engine: EngineState
    /**
     * The inputs of a support pass that found no failure: the same participant
     * order, parents, rect sizes, layout sizes and poses. A flush that finds
     * every one byte-identical reuses the pass instead of recomputing it; any
     * change (or a capture that found a failure) runs the check again.
     */
    support: {
        readonly list: readonly Participant[]
        /** `list`'s positions, to tell whether a participant is in the pass. */
        readonly index: ReadonlyMap<Participant, number>
        readonly parents: readonly number[]
        readonly rects: readonly Box[]
        readonly offsets: readonly (readonly [number, number])[]
        readonly poses: readonly Pose[]
        /** The pass made no computed-style read (no verification, no exact size). */
        readonly readFree: boolean
    } | null
    /** Per participant, the actively scrolling containers it was inside (§5.8). */
    readonly scrolling: ReadonlyMap<Participant, readonly EventTarget[]>
    /** Per connected participant, its flat parent at capture (§5.8 reparents). */
    readonly flat: ReadonlyMap<Participant, HTMLElement | null>
    /** The participant-tree pass this capture walked, for the flush to reuse. */
    readonly tree: ParticipantTree | null
}

type Matrix = Geometry['matrix']
type Mutable<T> = { -readonly [K in keyof T]: T[K] }

/**
 * One check's computed styles (`styleReader`): `has` is true once read, and
 * `transform` classifies a node's computed transforms once per check.
 */
type StyleReader = ((i: number) => CSSStyleDeclaration) & {
    readonly has: (i: number) => boolean
    readonly transform: (i: number) => ReturnType<typeof readTransform>
}

interface FrameNode {
    readonly p: Participant
    parent: number
    geometry: Geometry
    /**
     * The presence matrices of its participant ancestors at the flush that
     * planned `geometry`: its track lives in that flush's visual space, so a
     * layer changed since then draws over it (§3.1, §11).
     */
    ancestry: ReadonlyMap<Participant, Matrix>
    /** Reused per-node solve input/output objects (one allocation per drive). */
    solveNode: SolveNode | null
    solved: Solved | null
}

/** One participant-tree pass (§4.6): the list, its parents and flat parents. */
interface ParticipantTree {
    readonly list: Participant[]
    readonly parents: number[]
    readonly index: Map<Participant, number>
    /** Each participant's flat parent, by its index in `list`. */
    readonly flat: (HTMLElement | null)[]
    readonly tree: FlatTree
}

/** A removed lead's last presented state, in view space as measured (§5.8). */
interface Retained {
    readonly box: Box
    readonly velocity: BoxVelocity | null
    /** The removed lead's on-screen radii, when it owned radius. */
    readonly radius: readonly number[] | null
    /** The actively scrolling containers it was inside when its box was measured (§5.8). */
    readonly scrolling: readonly EventTarget[]
    readonly until: number
}

interface Write {
    element: HTMLElement
    property: string
    /** `''` removes the declaration. */
    value: string
    priority: string
}

/** An attribute write queued with the commit phase (§9.2, §6). */
interface AttributeWrite {
    readonly element: HTMLElement
    readonly name: string
    /** `null` removes the attribute. */
    readonly value: string | null
}

export type {
    AttributeWrite,
    Authored,
    Capture,
    Drive,
    DriveFade,
    DriveHold,
    EngineState,
    FrameNode,
    Geometry,
    Ghost,
    Matrix,
    Mutable,
    Participant,
    ParticipantTree,
    ReducedMode,
    Retained,
    RetakeState,
    Run,
    StyleReader,
    Timeline,
    TrackTime,
    Write,
}
