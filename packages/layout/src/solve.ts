/**
 * Per frame: tracks → drawn boxes → poses (and crossfade opacities, corner
 * radii), top-down. Pure: no DOM, no clock.
 */

import {
    physics,
    type Spring,
    sharedSpring,
} from '@freestylejs/ani-core/adapter'
import {
    type Box,
    carry,
    compose,
    composeMoving,
    IDENTITY_MAP,
    IDENTITY_POSE,
    invert,
    invertMoving,
    type Map2,
    type MovingMap,
    mapBox,
    type Pose,
    poseFor,
    STILL_IDENTITY,
    still,
} from './geometry'
import type { Curve, LayoutMode, Motion } from './motion'
import { SettleQueries } from './settle'

/** Origin point x, origin point y, width, height. */
export type Channels = readonly [number, number, number, number]

/**
 * `layoutAnchor`: an offset from the parent's anchor point, moving
 * `from → to` on the node's own timeline like a channel. `seedX`/`seedY` are
 * the law's velocity term (§5.6): the momentum `k` of a timing track, the
 * incoming relative velocity `v₀` of a spring track.
 */
export interface AnchorRule {
    readonly u: number
    readonly v: number
    readonly fromX: number
    readonly fromY: number
    readonly toX: number
    readonly toY: number
    readonly seedX: number
    readonly seedY: number
}

/** An anchor offset path before its law is known: the incoming relative velocity, or `null` at rest. */
export interface AnchorPath {
    readonly u: number
    readonly v: number
    readonly fromX: number
    readonly fromY: number
    readonly toX: number
    readonly toY: number
    readonly velocity: { readonly x: number; readonly y: number } | null
}

/**
 * How a track moves from B to A: a timing curve over `duration`, or a
 * physical spring of perceptual `duration` that ends at `settle` (§5.2,
 * §5.3).
 */
export type TrackLaw =
    | {
          readonly kind: 'timing'
          readonly duration: number
          readonly curve: Curve
      }
    | {
          readonly kind: 'spring'
          /** Perceptual duration: where crossfade, radius and presence release end. */
          readonly duration: number
          readonly spring: Spring
          /** Seconds after the delay at which every channel is settled. */
          readonly settle: number
      }

export interface Track {
    readonly b: Channels
    readonly a: Channels
    /**
     * Per channel, the law's velocity term: the momentum `k` of a timing
     * track (`c′(0) = v` through `k = v·D + (B − A)·e′(0)`), the incoming
     * velocity `v₀` of a spring track.
     */
    readonly seed: Channels
    /** Origin point as a fraction of the box. */
    readonly fx: number
    readonly fy: number
    readonly delay: number
    readonly law: TrackLaw
    readonly anchor: AnchorRule | null
    /**
     * Planned for a node moving at the flush (with its velocity): its time
     * continues from the last painted frame (§4.5).
     */
    readonly moving: boolean
}

/** A law that is over at once: a fade without a lead track ends immediately. */
export const INSTANT_LAW: TrackLaw = {
    kind: 'timing',
    duration: 0,
    curve: {
        value: (tau) => Math.min(1, Math.max(0, tau)),
        slope: () => 1,
        slope0: 1,
    },
}

/** A crossfade timeline, started with the lead's law at the handoff. */
export interface Fade {
    readonly role: 'lead' | 'follower'
    /** This layer's opacity at the start: lead 0/follower 1 for a new handoff, current opacity on reversal. */
    readonly from: number
    readonly elapsed: number
    /** The lead track's law: its progress drives the opacities (§5.8). */
    readonly law: TrackLaw
}

export interface RadiusBlend {
    /** Departing node's on-screen radii at the handoff. */
    readonly from: readonly number[]
    /** New lead's authored on-screen radii at A. */
    readonly to: readonly number[]
    /** The lead track whose progress drives the blend. */
    readonly track: Track
    readonly elapsed: number
}

export interface SolveNode {
    /** Index of the nearest participant ancestor, or -1. Parents come first. */
    readonly parent: number
    /** Visual box at rest (every pose identity): the track target, and where a node without a track is drawn. */
    readonly a: Box
    /** The CSS box through the node's own inner map, in its local frame: what its pose moves. */
    readonly box: Box
    /** Transform origin point in the local frame. */
    readonly ox: number
    readonly oy: number
    /** Transform origin as fractions of the box (the track's origin channels). */
    readonly fx?: number
    readonly fy?: number
    /** The node's own inner map (authored translate/scale, presence transform) about its origin, local frame, frozen at the flush. */
    readonly inner: Map2
    readonly track: Track | null
    /** Seconds since the track started. */
    readonly elapsed: number
    /** Index of the lead this node draws at (crossfade follower), or -1. */
    readonly follow: number
    readonly fade: Fade | null
    /** Corner radii at A: tl-x, tl-y, tr-x, tr-y, br-x, br-y, bl-x, bl-y. */
    readonly radius: readonly number[] | null
    /** Shared-handoff on-screen radius blend (§5.7). */
    readonly radiusBlend?: RadiusBlend | null
    /**
     * The ancestors (root first) whose presence matrix at the flush that
     * planned this node differs from the one frozen with their own geometry:
     * its track lives in that flush's visual space (§3.1).
     */
    readonly layers?: readonly Layer[] | null
    /**
     * A kept pose timeline (§5.7 path 1, §4.4): the node's own pose now, with
     * its rate, as a map of its local frame about its origin. The node is
     * drawn through its parent's map with this pose, whatever its parent
     * does; `track` is ignored.
     */
    readonly posed?: MovingMap | null
    /**
     * A held or landing node's exact drawn box and analytic velocity in view
     * space (§5.10): the origin channels come from the hold or its release
     * path, the size channels from the node's own size continuation. It
     * replaces the track's box.
     */
    readonly override?: {
        readonly box: Box
        readonly velocity: BoxVelocity
    } | null
    /**
     * Index of the held ancestor whose inherited displacement `h(t)` this
     * node adds to its own residual box (§5.10), or -1. Every descendant
     * participant rides one common `h`; an anchored own track already rides
     * its parent's drawn box and does not add it again.
     */
    readonly ride?: number
}

/**
 * Ancestor `at` as a node's flush saw it: `map` undoes the ancestor's own
 * inner map and applies the one of that flush, `Qₐ⁻¹ ∘ Qₐ′`.
 */
export interface Layer {
    readonly at: number
    readonly map: Map2
}

export interface Solved {
    readonly drawn: Box
    readonly pose: Pose
    /** Full view-space map of this node: parent's map ∘ pose ∘ inner map. */
    readonly map: Map2
    readonly opacity: number | null
    readonly radius: readonly number[] | null
}

/** A record's values before it is first solved. */
const IDENTITY_BOX: Box = { x: 0, y: 0, w: 0, h: 0 }

type MutableBox = { -readonly [K in keyof Box]: Box[K] }
type MutablePose = { -readonly [K in keyof Pose]: Pose[K] }
type MutableAffine = { k: number; b: number }

/**
 * A solved record. `solve` rewrites the records it is handed in place, and
 * the plain flat path writes a track's drawn box, the full map and the pose
 * into storage the record owns, so a steady frame allocates no per-node
 * object. Readers take a frame's values within that frame (or copy them):
 * the next solve into the same record rewrites them.
 */
class SolvedRecord implements Solved {
    public drawn: Box = IDENTITY_BOX
    public pose: Pose = IDENTITY_POSE
    public map: Map2 = IDENTITY_MAP
    public opacity: number | null = null
    public radius: readonly number[] | null = null
    private ownedBox: MutableBox | null = null
    private ownedMap: { x: MutableAffine; y: MutableAffine } | null = null
    private ownedPose: MutablePose | null = null

    /** The record's own drawn box. */
    public box(): MutableBox {
        return (this.ownedBox ??= { x: 0, y: 0, w: 0, h: 0 })
    }

    /** The record's own full map, set and returned. */
    public setMap(kx: number, bx: number, ky: number, by: number): Map2 {
        const m = (this.ownedMap ??= { x: { k: 1, b: 0 }, y: { k: 1, b: 0 } })
        m.x.k = kx
        m.x.b = bx
        m.y.k = ky
        m.y.b = by
        return m
    }

    /** The record's own pose, set and returned. */
    public setPose(tx: number, ty: number, sx: number, sy: number): Pose {
        const p = (this.ownedPose ??= { tx: 0, ty: 0, sx: 1, sy: 1 })
        p.tx = tx
        p.ty = ty
        p.sx = sx
        p.sy = sy
        return p
    }
}

/** Velocity of a drawn box, px per second for x, y, w, h. */
export type BoxVelocity = Box

export const ZERO_VELOCITY: BoxVelocity = { x: 0, y: 0, w: 0, h: 0 }

const NO_CHANNELS: Channels = [0, 0, 0, 0]

export function channelsOf(box: Box, fx: number, fy: number): Channels {
    return [box.x + fx * box.w, box.y + fy * box.h, box.w, box.h]
}

/** A spring track longer than this snaps `'unsupported'` (§5.3). */
export const SPRING_SETTLE_CAP = 10
/** Reduced motion `{ maxDuration }`: the factors tried for a spring (§9.4). */
const REDUCED_GRID = [1, 0.85, 0.7, 0.55, 0.4, 0.3, 0.2, 0.1] as const

/** The one settle question of a spring plan, refilled per plan (not re-entrant). */
const QUERIES = new SettleQueries()

/** Why no track could be planned: reduced motion found no fit, or a spring is too long. */
export type TrackRefusal = 'reduced' | 'spring-timeout'

/**
 * An optional report of a refused spring's settle time, for the
 * `spring-timeout` diagnostic's `springSettleMs` metric: seconds, or `null`
 * when it was not computed.
 */
export interface TrackRefusalDetail {
    settle: number | null
}

/** A refusal's settle time as the `springSettleMs` of its diagnostic. */
export function settleMs({ settle }: TrackRefusalDetail): number | null {
    return settle === null ? null : settle * 1000
}

/** An anchor offset's velocity as a spring takes it, and as one that starts from rest does. */
const carried = (_from: number, _to: number, velocity: number): number =>
    velocity
const dropped = (): number => 0

/**
 * When a spring track is settled: when every channel is (the anchor offset
 * replaces the origin channels), and every visible edge: §5.3 and the oracle
 * judge the edges too, since a composed edge can still be 0.1 px off its target
 * when both of its channels are inside their own tolerances (a fractional
 * transform origin). The edges start at the track's own size: a pinned
 * channel starts at A's, not at B's.
 */
function settleOf(
    spring: Spring,
    start: Channels,
    to: Channels,
    v0: Channels,
    fx: number,
    fy: number,
    anchor: AnchorPath | null,
    carry: boolean
): number {
    QUERIES.clear()
    QUERIES.add(start[0] - to[0], v0[0])
    QUERIES.add(start[1] - to[1], v0[1])
    QUERIES.add(start[2] - to[2], v0[2])
    QUERIES.add(start[3] - to[3], v0[3])
    addEdges(start[0], to[0], start[2], to[2], v0[0], v0[2], fx)
    addEdges(start[1], to[1], start[3], to[3], v0[1], v0[3], fy)
    if (anchor) {
        const av = carry ? anchor.velocity : null
        QUERIES.add(anchor.fromX - anchor.toX, av ? av.x : 0)
        QUERIES.add(anchor.fromY - anchor.toY, av ? av.y : 0)
    }
    return QUERIES.latest(spring)
}

/** The two edges of an axis whose origin point goes from `at` to `to`, its size from `size` to `end`. */
function addEdges(
    at: number,
    to: number,
    size: number,
    end: number,
    v: number,
    vw: number,
    f: number
): void {
    const x = at - to
    const low = at - f * size
    const lowEnd = to - f * end
    const near = low - lowEnd
    const far = low + size - (lowEnd + end)
    const nearV = v - f * vw
    const farV = v + (1 - f) * vw
    // an edge of an unchanged size is its origin channel, already asked
    if (near !== x || nearV !== v) QUERIES.add(near, nearV)
    if (far !== x || farV !== v) QUERIES.add(far, farV)
}

/**
 * A track from visual box `b` to visual box `a`, interpolating the point at
 * fractions `(fx, fy)` of the box (its transform origin) and the size. A node
 * at rest (`velocity === null`) starts at rest; a moving node carries its
 * velocity exactly (`c′(0) = v`). An anchored node moves its offset from the
 * parent's anchor point instead of its origin point (`anchor`).
 */
export function createTrack(
    b: Box,
    a: Box,
    velocity: BoxVelocity | null,
    fx: number,
    fy: number,
    mode: LayoutMode,
    motion: Motion,
    anchor: AnchorPath | null,
    refusal?: TrackRefusalDetail
): Track | TrackRefusal {
    const from = channelsOf(b, fx, fy)
    const to = channelsOf(a, fx, fy)
    const v = velocity ? channelsOf(velocity, fx, fy) : NO_CHANNELS
    const pinOrigin = mode === 'size' || anchor !== null
    const pinSize = mode === 'position'
    const start: Channels = [
        pinOrigin ? to[0] : from[0],
        pinOrigin ? to[1] : from[1],
        pinSize ? to[2] : from[2],
        pinSize ? to[3] : from[3],
    ]
    if (motion.kind === 'timing') {
        // k = v·D + (B − A)·e′(0) for a moving node; zero for a pinned channel
        // or a node at rest, whose path is exactly the curve
        const { duration, curve } = motion
        const k = (x: number, target: number, w: number) =>
            w * duration + (x - target) * curve.slope0
        return {
            b: start,
            a: to,
            seed: velocity
                ? [
                      pinOrigin ? 0 : k(start[0], to[0], v[0]),
                      pinOrigin ? 0 : k(start[1], to[1], v[1]),
                      pinSize ? 0 : k(start[2], to[2], v[2]),
                      pinSize ? 0 : k(start[3], to[3], v[3]),
                  ]
                : NO_CHANNELS,
            fx,
            fy,
            delay: motion.delay,
            law: { kind: 'timing', duration, curve },
            anchor: anchor && anchorRule(anchor, k),
            moving: velocity !== null,
        }
    }
    const incoming: Channels =
        velocity === null
            ? NO_CHANNELS
            : [
                  pinOrigin ? 0 : v[0],
                  pinOrigin ? 0 : v[1],
                  pinSize ? 0 : v[2],
                  pinSize ? 0 : v[3],
              ]
    const max = motion.maxDuration
    if (max === null) {
        const s = sharedSpring(motion.duration, motion.bounce)
        const settle = settleOf(s, start, to, incoming, fx, fy, anchor, true)
        if (!(settle <= SPRING_SETTLE_CAP)) {
            if (refusal) refusal.settle = settle
            return 'spring-timeout'
        }
        return {
            b: start,
            a: to,
            seed: incoming,
            fx,
            fy,
            delay: motion.delay,
            law: {
                kind: 'spring',
                duration: motion.duration,
                spring: s,
                settle,
            },
            anchor: anchor && anchorRule(anchor, carried),
            moving: velocity !== null,
        }
    }
    // reduced motion: no overshoot, then the largest grid factor that fits,
    // first carrying the velocity, then from rest; otherwise a jump
    const bounce = Math.min(motion.bounce, 0)
    for (const carry of [true, false]) {
        for (const f of REDUCED_GRID) {
            const duration = motion.duration * f
            const s = sharedSpring(duration, bounce)
            const settle = settleOf(
                s,
                start,
                to,
                carry ? incoming : NO_CHANNELS,
                fx,
                fy,
                anchor,
                carry
            )
            if (motion.delay * f + settle <= max) {
                if (!(settle <= SPRING_SETTLE_CAP)) {
                    if (refusal) refusal.settle = settle
                    return 'spring-timeout'
                }
                return {
                    b: start,
                    a: to,
                    seed: carry ? incoming : NO_CHANNELS,
                    fx,
                    fy,
                    delay: motion.delay * f,
                    law: { kind: 'spring', duration, spring: s, settle },
                    anchor:
                        anchor && anchorRule(anchor, carry ? carried : dropped),
                    // `moving` keeps its meaning (time continues from the last
                    // painted frame) even when the carried velocity is dropped
                    moving: velocity !== null,
                }
            }
        }
    }
    return 'reduced'
}

/** An anchor path under its law: `seed` turns an incoming velocity into the law's term. */
function anchorRule(
    { u, v, fromX, fromY, toX, toY, velocity }: AnchorPath,
    seed: (from: number, to: number, velocity: number) => number
): AnchorRule {
    return {
        u,
        v,
        fromX,
        fromY,
        toX,
        toY,
        seedX: velocity ? seed(fromX, toX, velocity.x) : 0,
        seedY: velocity ? seed(fromY, toY, velocity.y) : 0,
    }
}

/** Seconds of the track's own time (after its delay) at `elapsed`. */
function localTime(track: Track, elapsed: number): number {
    return elapsed - track.delay
}

/** Track-local seconds at which the track reaches A. */
function lawEnd(law: TrackLaw): number {
    return law.kind === 'timing' ? law.duration : law.settle
}

/** `elapsed` at which the track reaches A (its delay included). */
export function trackEndTime(track: Track): number {
    return track.delay + lawEnd(track.law)
}

/** Whether the track has reached A. */
export function trackEnded(track: Track, elapsed: number): boolean {
    const t = localTime(track, elapsed)
    // A zero timing law ends at its boundary, not at the next clock tick.
    // Physical springs retain their existing first-frame contract.
    return (
        t >= lawEnd(track.law) &&
        (t > 0 || (t === 0 && track.law.kind === 'timing'))
    )
}

/**
 * Progress 0–1 of a law at track-local time `t`: the clamped eased progress
 * of a timing curve, the perceptual timeline of a spring (§5.3). It drives
 * crossfade opacities, the radius blend and presence's release.
 */
export function lawProgress(law: TrackLaw, t: number): number {
    if (law.kind === 'spring') return physics.perceptual(t, law.duration)
    if (t < 0) return 0
    if (law.duration <= 0) return 1
    return Math.min(
        1,
        Math.max(0, law.curve.value(Math.min(1, t / law.duration)))
    )
}

/** The progress that drives a shared fade and radius handoff from this track. */
export function trackProgress(track: Track, elapsed: number): number {
    return lawProgress(track.law, localTime(track, elapsed))
}

/** Timing progress τ in [0, 1]. */
function tauOf(law: { readonly duration: number }, t: number): number {
    if (t < 0) return 0
    if (law.duration <= 0) return 1
    return Math.min(1, t / law.duration)
}

/** One scalar path `from → to` with its seed, under the track's law, at local time `t`. */
function pathAt(
    track: Track,
    from: number,
    to: number,
    seed: number,
    t: number
): number {
    // a channel with nowhere to go (a size that does not change) needs no law
    if (t < 0 || (from === to && seed === 0)) return from
    const law = track.law
    if (law.kind === 'timing') {
        const tau = tauOf(law, t)
        if (tau >= 1) return to
        const e = law.curve.value(tau)
        return to + (from - to) * (1 - e) + seed * tau * (1 - tau) * (1 - tau)
    }
    if (t === 0) return from
    if (t >= law.settle) return to
    return to + law.spring.at(t, from - to, seed)
}

function pathVelocity(
    track: Track,
    from: number,
    to: number,
    seed: number,
    t: number
): number {
    if (t < 0 || (from === to && seed === 0)) return 0
    // §4.5: a from-rest track that no frame has advanced is still at rest. The
    // slope of its curve at the start was never presented
    if (t === 0 && !track.moving) return 0
    const law = track.law
    if (law.kind === 'timing') {
        if (law.duration <= 0) return 0
        const tau = tauOf(law, t)
        if (tau >= 1) return 0
        const d =
            -(from - to) * law.curve.slope(tau) +
            seed * (1 - tau) * (1 - 3 * tau)
        return d / law.duration
    }
    if (t >= law.settle) return 0
    return law.spring.velocity(t, from - to, seed)
}

function channelAt(track: Track, i: number, t: number): number {
    const b = track.b[i]!
    const a = track.a[i]!
    const c = pathAt(track, b, a, track.seed[i]!, t)
    // size floor: one pixel, or the smaller endpoint when that is below it
    return i < 2 ? c : Math.max(c, Math.min(1, a, b))
}

function channelVelocity(track: Track, i: number, t: number): number {
    const b = track.b[i]!
    const a = track.a[i]!
    if (i >= 2 && t > 0 && channelAt(track, i, t) <= Math.min(1, a, b)) {
        return 0
    }
    return pathVelocity(track, b, a, track.seed[i]!, t)
}

/**
 * A track's origin point and its velocity at `elapsed` (§5.10): the origin
 * channels a held node's release path rides, irrespective of the track's
 * size channels.
 */
export function trackOrigin(
    track: Track,
    elapsed: number
): { x: number; y: number; vx: number; vy: number } {
    const t = localTime(track, elapsed)
    return {
        x: channelAt(track, 0, t),
        y: channelAt(track, 1, t),
        vx: channelVelocity(track, 0, t),
        vy: channelVelocity(track, 1, t),
    }
}

/** A track's size channels and their velocities at `elapsed` (§5.10). */
export function trackSize(
    track: Track,
    elapsed: number
): { w: number; h: number; vw: number; vh: number } {
    const t = localTime(track, elapsed)
    return {
        w: channelAt(track, 2, t),
        h: channelAt(track, 3, t),
        vw: channelVelocity(track, 2, t),
        vh: channelVelocity(track, 3, t),
    }
}

/** The velocity of a track's own box; zero during its delay and at its end. */
function ownVelocity(track: Track, elapsed: number): BoxVelocity {
    const t = localTime(track, elapsed)
    const w = channelVelocity(track, 2, t)
    const h = channelVelocity(track, 3, t)
    return {
        x: channelVelocity(track, 0, t) - track.fx * w,
        y: channelVelocity(track, 1, t) - track.fy * h,
        w,
        h,
    }
}

function ownBox(track: Track, elapsed: number): Box {
    return ownBoxInto(track, elapsed, { x: 0, y: 0, w: 0, h: 0 })
}

/** `ownBox`, written into `out` (the same values to the bit). */
function ownBoxInto(track: Track, elapsed: number, out: MutableBox): Box {
    const t = localTime(track, elapsed)
    const w = channelAt(track, 2, t)
    const h = channelAt(track, 3, t)
    out.x = channelAt(track, 0, t) - track.fx * w
    out.y = channelAt(track, 1, t) - track.fy * h
    out.w = w
    out.h = h
    return out
}

function anchorOffset(rule: AnchorRule, track: Track, elapsed: number) {
    const t = localTime(track, elapsed)
    return {
        x: pathAt(track, rule.fromX, rule.toX, rule.seedX, t),
        y: pathAt(track, rule.fromY, rule.toY, rule.seedY, t),
    }
}

/** A node of the epoch recurrence: its parent and its layers. */
export type EpochNode = Pick<SolveNode, 'parent' | 'layers'>

/** Maps of one frame, plain or with their time derivative. */
interface Algebra<M> {
    readonly id: M
    compose(outer: M, inner: M): M
    invert(map: M): M
    lift(map: Map2): M
}

const PLAIN: Algebra<Map2> = {
    id: IDENTITY_MAP,
    compose,
    invert,
    lift: (map) => map,
}

const MOVING: Algebra<MovingMap> = {
    id: STILL_IDENTITY,
    compose: composeMoving,
    invert: invertMoving,
    lift: still,
}

/**
 * The map each node's parent is drawn with in the node's own epoch (§3.1),
 * from every node's full map `full(i)`, which carries its CSS box onto its
 * drawn box whatever epoch it was solved in. `Ωₐ`, the full map of `a` under
 * every ancestor's own inner map, is `corrₐ⁻¹ ∘ fullₐ`; a node sees its
 * parent through `corr ∘ Ω_parent` with `corr = Π (Ωₐ ∘ Γₐ ∘ Ωₐ⁻¹)` over its
 * layers, root first. One map per node and one per layer (§5.3).
 */
function epochs<M>(
    nodes: readonly EpochNode[],
    full: (i: number) => M,
    alg: Algebra<M>
) {
    const omegas: (M | undefined)[] = new Array(nodes.length)
    const corrs: (M | null | undefined)[] = new Array(nodes.length)
    /** The correction of a run of layers, root first: `Π (Ωₐ ∘ Γₐ ∘ Ωₐ⁻¹)`. */
    const through = (layers: readonly Layer[]): M | null => {
        let c: M | null = null
        for (const layer of layers) {
            const o = omega(layer.at)
            const step = alg.compose(
                alg.compose(o, alg.lift(layer.map)),
                alg.invert(o)
            )
            c = c === null ? step : alg.compose(c, step)
        }
        return c
    }
    const corr = (i: number): M | null => {
        let c = corrs[i]
        if (c === undefined) {
            c = through(nodes[i]!.layers ?? [])
            corrs[i] = c
        }
        return c
    }
    const omega = (i: number): M => {
        let o = omegas[i]
        if (o === undefined) {
            const c = corr(i)
            o = c === null ? full(i) : alg.compose(alg.invert(c), full(i))
            omegas[i] = o
        }
        return o
    }
    return {
        corr,
        through,
        parent(i: number): M {
            const parent = nodes[i]!.parent
            if (parent < 0) return alg.id
            const c = corr(i)
            return c === null ? omega(parent) : alg.compose(c, omega(parent))
        },
    }
}

/** Pre-order ranks at which each node's subtree is entered and left. */
function treeSpans(nodes: readonly EpochNode[]): {
    enter: number[]
    exit: number[]
} {
    const children: number[][] = nodes.map(() => [])
    const stack: number[] = []
    nodes.forEach((node, i) => {
        if (node.parent >= 0) children[node.parent]!.push(i)
        else stack.push(i)
    })
    const enter: number[] = new Array(nodes.length)
    const exit: number[] = new Array(nodes.length)
    let rank = 0
    while (stack.length > 0) {
        const k = stack.pop()!
        // `~k`: the subtree of `k` is done
        if (k < 0) {
            exit[~k] = rank++
            continue
        }
        enter[k] = rank++
        stack.push(~k, ...children[k]!)
    }
    return { enter, exit }
}

/** `epochs` over moving maps: carries a box with its velocity (§5.5). */
export function movingParents(
    nodes: readonly EpochNode[],
    full: (i: number) => MovingMap
): (i: number) => MovingMap {
    return epochs(nodes, full, MOVING).parent
}

/** The CSS box `L = Q⁻¹(X)`, local frame. */
function cssOf(node: SolveNode): Box {
    return mapBox(invert(node.inner), node.box)
}

/** The map carrying `css` onto `drawn`; identity on an empty axis. */
function onto(css: Box, drawn: Box): Map2 {
    const kx = css.w > 0 ? drawn.w / css.w : 1
    const ky = css.h > 0 ? drawn.h / css.h : 1
    return {
        x: { k: kx, b: drawn.x - kx * css.x },
        y: { k: ky, b: drawn.y - ky * css.y },
    }
}

/** `onto`, with its rate as `drawn` moves at `velocity`. */
function movingFull(css: Box, drawn: Box, velocity: BoxVelocity): MovingMap {
    const kx = css.w > 0 ? velocity.w / css.w : 0
    const ky = css.h > 0 ? velocity.h / css.h : 0
    return {
        map: onto(css, drawn),
        rate: {
            x: { k: kx, b: velocity.x - kx * css.x },
            y: { k: ky, b: velocity.y - ky * css.y },
        },
    }
}

/** The own pose of a node with its rate: `parent⁻¹ ∘ full ∘ inner⁻¹`. */
function movingPose(node: SolveNode, parent: MovingMap, full: MovingMap) {
    return composeMoving(
        composeMoving(invertMoving(parent), full),
        still(invert(node.inner))
    )
}

/** A pose's rate as written: about its origin, x ↦ s·(x − o) + o + t, so t′ = b′ + s′·o. */
function writtenRate({ ox, oy }: SolveNode, { rate }: MovingMap): Pose {
    return {
        tx: rate.x.b + rate.x.k * ox,
        ty: rate.y.b + rate.y.k * oy,
        sx: rate.x.k,
        sy: rate.y.k,
    }
}

/**
 * Drawn boxes of every node and, with `rates`, their analytic velocities. A
 * follower is drawn at its lead and an anchored node relative to its parent,
 * whatever their order in `nodes`, each as its own epoch draws the other
 * (§5.4, §5.6).
 */
function drawnMotion(
    nodes: readonly SolveNode[],
    rates: boolean
): {
    boxes: Box[]
    velocities: BoxVelocity[]
    pose: (i: number) => MovingMap
} {
    const boxes: (Box | undefined)[] = new Array(nodes.length)
    const velocities: (BoxVelocity | undefined)[] = new Array(nodes.length)
    const sources: ({ box: Box; velocity: Box } | undefined)[] = new Array(
        nodes.length
    )
    let maps: ReturnType<typeof epochs<MovingMap>> | null = null
    const full = (i: number): MovingMap => {
        const box = boxAt(i)
        const v = rates ? velocityAt(i) : ZERO_VELOCITY
        return movingFull(cssOf(nodes[i]!), box, v)
    }
    let spans: ReturnType<typeof treeSpans> | null = null
    /** Whether `a` is `j` or one of its ancestors. */
    const encloses = (a: number, j: number): boolean => {
        spans ??= treeSpans(nodes)
        return (
            spans.enter[a]! <= spans.enter[j]! &&
            spans.exit[j]! <= spans.exit[a]!
        )
    }
    /** The correction of a non-empty root-first run of node `i`'s layers. */
    const shift = (i: number, layers: readonly Layer[]): MovingMap => {
        maps ??= epochs(nodes, full, MOVING)
        return (
            layers.length === nodes[i]!.layers!.length
                ? maps.corr(i)
                : maps.through(layers)
        )!
    }
    /**
     * The drawn box and velocity of `j` (an anchored node's parent, or a
     * follower's lead) as node `i`'s epoch draws them: every ancestor of `i`
     * as `i`'s flush saw it, every other presence as `j` was drawn with. Only
     * the layers at the ancestors of `i` that draw `j` (or at `j` itself)
     * convert: `corrᵢ ∘ corrⱼ⁻¹` over those (§5.4, §5.6).
     */
    const seenFrom = (i: number, j: number): { box: Box; velocity: Box } => {
        const known = sources[i]
        if (known) return known
        const box = boxAt(j)
        const velocity = rates ? velocityAt(j) : ZERO_VELOCITY
        let seen = { box, velocity }
        // both runs are the root-first part of each chain down to where the
        // two part: a deeper layer of `j` (at `i` itself too) is kept as is
        const own = nodes[i]!.layers?.filter((layer) => encloses(layer.at, j))
        const theirs = nodes[j]!.layers?.filter(
            (layer) => layer.at !== i && encloses(layer.at, i)
        )
        if (own?.length || theirs?.length) {
            let map = own?.length ? shift(i, own) : STILL_IDENTITY
            if (theirs?.length)
                map = composeMoving(map, invertMoving(shift(j, theirs)))
            seen = carry(map, box, velocity)
        }
        sources[i] = seen
        return seen
    }
    /** The parent map of `i` in `i`'s epoch, with its rate. */
    const parentOf = (i: number): MovingMap => {
        maps ??= epochs(nodes, full, MOVING)
        return maps.parent(i)
    }
    /**
     * The inherited displacement `h` of a node riding a held ancestor
     * (§5.10): the held node's drawn origin minus the origin of its current
     * A, both in view space.
     */
    const rideOffset = (i: number): { x: number; y: number } => {
        const held = nodes[i]!.ride!
        const node = nodes[held]!
        const drawn = boxAt(held)
        const rest = node.a
        const fx = node.fx ?? 0.5
        const fy = node.fy ?? 0.5
        return {
            x: drawn.x + fx * drawn.w - (rest.x + fx * rest.w),
            y: drawn.y + fy * drawn.h - (rest.y + fy * rest.h),
        }
    }
    /** `ḣ` of the same offset: the held node's analytic origin velocity. */
    const rideVelocity = (i: number): { x: number; y: number } => {
        const held = nodes[i]!.ride!
        const node = nodes[held]!
        const drawn = velocityAt(held)
        const fx = node.fx ?? 0.5
        const fy = node.fy ?? 0.5
        return {
            x: drawn.x + fx * drawn.w,
            y: drawn.y + fy * drawn.h,
        }
    }
    /**
     * Whether a descendant of a held node adds the common displacement: a
     * kept pose and a follower whose lead is inside the same hold already
     * include h through the parent/lead map (H13-09).
     */
    const addsRide = ({ ride = -1, posed, follow }: SolveNode): boolean => {
        if (ride < 0 || posed) return false
        const lead = follow >= 0 ? nodes[follow]! : null
        return lead === null || (!lead.override && lead.ride !== ride)
    }
    const boxAt = (i: number): Box => {
        const known = boxes[i]
        if (known) return known
        const node = nodes[i]!
        const track = node.track
        let box: Box
        let anchored = false
        if (node.override) {
            box = node.override.box
        } else if (node.follow >= 0) {
            box = seenFrom(i, node.follow).box
        } else if (node.posed) {
            box = mapBox(compose(parentOf(i).map, node.posed.map), node.box)
        } else if (track) {
            box = ownBox(track, node.elapsed)
            if (track.anchor && node.parent >= 0) {
                anchored = true
                const parent = seenFrom(i, node.parent).box
                const off = anchorOffset(track.anchor, track, node.elapsed)
                const { u, v } = track.anchor
                box = {
                    x: parent.x + u * parent.w - u * box.w + off.x,
                    y: parent.y + v * parent.h - v * box.h + off.y,
                    w: box.w,
                    h: box.h,
                }
            }
        } else {
            box = node.a
        }
        // an anchored own track already rides the parent's drawn anchor point
        if (!anchored && addsRide(node)) {
            const h = rideOffset(i)
            box = { ...box, x: box.x + h.x, y: box.y + h.y }
        }
        boxes[i] = box
        return box
    }
    const velocityAt = (i: number): BoxVelocity => {
        const known = velocities[i]
        if (known) return known
        const node = nodes[i]!
        const track = node.track
        let v: BoxVelocity
        if (node.override) {
            v = node.override.velocity
        } else if (node.follow >= 0) {
            v = seenFrom(i, node.follow).velocity
        } else if (node.posed) {
            v = carry(
                composeMoving(parentOf(i), node.posed),
                node.box,
                ZERO_VELOCITY
            ).velocity
        } else if (track) {
            v = ownVelocity(track, node.elapsed)
            const rule = track.anchor
            if (rule && node.parent >= 0) {
                // an anchored track rides its parent's drawn anchor point
                const { w, h } = v
                const parent = seenFrom(i, node.parent).velocity
                const t = localTime(track, node.elapsed)
                v = {
                    x:
                        parent.x +
                        rule.u * parent.w -
                        rule.u * w +
                        pathVelocity(
                            track,
                            rule.fromX,
                            rule.toX,
                            rule.seedX,
                            t
                        ),
                    y:
                        parent.y +
                        rule.v * parent.h -
                        rule.v * h +
                        pathVelocity(
                            track,
                            rule.fromY,
                            rule.toY,
                            rule.seedY,
                            t
                        ),
                    w,
                    h,
                }
                velocities[i] = v
                return v
            }
        } else {
            v = ZERO_VELOCITY
        }
        if (addsRide(node)) {
            const hv = rideVelocity(i)
            v = { ...v, x: v.x + hv.x, y: v.y + hv.y }
        }
        velocities[i] = v
        return v
    }
    for (let i = 0; i < nodes.length; i++) {
        boxAt(i)
        if (rates) velocityAt(i)
    }
    return {
        boxes: boxes as Box[],
        velocities: velocities as BoxVelocity[],
        pose: (i) => movingPose(nodes[i]!, parentOf(i), full(i)),
    }
}

/**
 * Each node's own pose with its rate, as a map of its local frame about its
 * origin: what its pose timeline is at this instant (§5.7).
 */
export function poseMotion(
    nodes: readonly SolveNode[]
): (i: number) => MovingMap {
    return drawnMotion(nodes, true).pose
}

/** Drawn boxes of every node (see `drawnMotion`). */
export function drawnBoxes(nodes: readonly SolveNode[]): Box[] {
    return drawnMotion(nodes, false).boxes
}

/** The simple drawn-rate path: no layers, followers, poses, rides or anchors. */
function simpleRates(nodes: readonly SolveNode[]): boolean {
    return nodes.every(
        (node) =>
            (node.layers === null || node.layers === undefined) &&
            node.follow < 0 &&
            (node.posed === undefined || node.posed === null) &&
            (node.override === undefined || node.override === null) &&
            (node.ride === undefined || node.ride < 0) &&
            !node.track?.anchor
    )
}

/** Analytic velocity of every node's drawn box (see `drawnMotion`). */
export function drawnVelocities(nodes: readonly SolveNode[]): BoxVelocity[] {
    if (!simpleRates(nodes)) return drawnMotion(nodes, true).velocities
    return simpleVelocities(nodes)
}

function simpleVelocities(nodes: readonly SolveNode[]): BoxVelocity[] {
    return nodes.map(({ track, elapsed }) =>
        track ? ownVelocity(track, elapsed) : ZERO_VELOCITY
    )
}

/**
 * The analytic velocity of every drawn box, and the time derivative of every
 * node's own pose as written (`tx`, `ty` about its origin, `sx`, `sy`).
 */
export function drawnRates(nodes: readonly SolveNode[]): {
    velocities: BoxVelocity[]
    poses: Pose[]
} {
    if (simpleRates(nodes)) {
        const velocities = simpleVelocities(nodes)
        const fulls = nodes.map((node, i) => {
            const { track, elapsed, a } = node
            const box = track ? ownBox(track, elapsed) : a
            return movingFull(cssOf(node), box, velocities[i]!)
        })
        const poses = nodes.map((node, i) => {
            const parent =
                node.parent >= 0 ? fulls[node.parent]! : STILL_IDENTITY
            return writtenRate(node, movingPose(node, parent, fulls[i]!))
        })
        return { velocities, poses }
    }
    const { velocities, pose } = drawnMotion(nodes, true)
    return {
        velocities,
        poses: nodes.map((node, i) => writtenRate(node, pose(i))),
    }
}

/** Whether a crossfade's timeline has ended (the lead's perceptual end for a spring). */
export function fadeEnded(fade: Fade): boolean {
    return fade.elapsed >= fade.law.duration
}

/** §5.8 coverage-preserving opacity of one crossfade layer. */
export function fadeOpacity(fade: Fade): number {
    const p = fade.law.duration <= 0 ? 1 : lawProgress(fade.law, fade.elapsed)
    if (fade.role === 'lead') {
        const x = Math.min(1, p / 0.5)
        const incoming = Math.sqrt(1 - (1 - x) ** 2)
        return fade.from + (1 - fade.from) * incoming
    }
    const outgoing = Math.min(1, Math.max(0, (p - 0.5) / 0.45))
    return fade.from * (1 - outgoing)
}

/**
 * Poses, opacities and radii of every node (parents first). Given `into`
 * (the previous frame's records, by node), it rewrites those records in
 * place, writes them back into `into` and returns it; otherwise it returns
 * new records.
 */
export function solve(
    nodes: readonly SolveNode[],
    into?: (Solved | null)[]
): Solved[] {
    const n = nodes.length
    const out = (into ?? new Array(n)) as SolvedRecord[]
    for (let i = 0; i < n; i++) {
        const was = out[i]
        if (!(was instanceof SolvedRecord)) out[i] = new SolvedRecord()
    }
    if (out.length !== n) out.length = n
    // the common flat move: no presence layers, followers, holds, rides,
    // anchors, fades or radii. Every drawn box is its own track's box (or A)
    // and, with no layers, a node's parent map is its parent's full map.
    let simple = true
    for (let i = 0; i < n && simple; i++) {
        const node = nodes[i]!
        simple =
            (node.layers === null || node.layers === undefined) &&
            node.follow < 0 &&
            (node.posed === undefined || node.posed === null) &&
            (node.ride === undefined || node.ride < 0) &&
            !node.track?.anchor &&
            node.fade === null &&
            (node.radius === null || node.radius === undefined) &&
            (node.radiusBlend === null || node.radiusBlend === undefined)
    }
    if (simple) {
        // H18-G: a held frame is usually one node with an override and no
        // layers/rides: draw its exact box without the general epoch algebra.
        // The maps are inlined with the operations of `cssOf`, `onto`,
        // `invert`, `mapBox` and `poseFor` in their order, so every value is
        // bit-identical to theirs; a track's drawn box, the full map and the
        // pose are written into the record's own storage.
        for (let i = 0; i < n; i++) {
            const node = nodes[i]!
            const o = out[i]!
            const box = node.override
                ? node.override.box
                : node.track
                  ? ownBoxInto(node.track, node.elapsed, o.box())
                  : node.a
            // the CSS box Q⁻¹(box) and the map carrying it onto `box`
            const q = node.inner
            const qkx = 1 / q.x.k
            const qky = 1 / q.y.k
            const cssX = qkx * node.box.x + -q.x.b / q.x.k
            const cssY = qky * node.box.y + -q.y.b / q.y.k
            const cssW = qkx * node.box.w
            const cssH = qky * node.box.h
            const kx = cssW > 0 ? box.w / cssW : 1
            const ky = cssH > 0 ? box.h / cssH : 1
            o.drawn = box
            o.map = o.setMap(kx, box.x - kx * cssX, ky, box.y - ky * cssY)
        }
        for (let i = 0; i < n; i++) {
            const node = nodes[i]!
            const o = out[i]!
            const box = o.drawn
            // the drawn box in its parent's frame: parent⁻¹(box); a root's
            // parent is the identity, whose inverse adds −0 and scales by 1
            let lx = box.x
            let ly = box.y
            let lw = box.w
            let lh = box.h
            if (node.parent >= 0) {
                const pm = out[node.parent]!.map
                const pkx = 1 / pm.x.k
                const pky = 1 / pm.y.k
                lx = pkx * box.x + -pm.x.b / pm.x.k
                ly = pky * box.y + -pm.y.b / pm.y.k
                lw = pkx * box.w
                lh = pky * box.h
            }
            const sx = lw / node.box.w
            const sy = lh / node.box.h
            o.pose = o.setPose(
                lx - node.ox - sx * (node.box.x - node.ox),
                ly - node.oy - sy * (node.box.y - node.oy),
                sx,
                sy
            )
            o.opacity = null
            o.radius = null
        }
        return out
    }
    const drawn = drawnBoxes(nodes)
    const fulls = nodes.map((node, i) => onto(cssOf(node), drawn[i]!))
    const parentMap = epochs(nodes, (i) => fulls[i]!, PLAIN).parent
    nodes.forEach((node, i) => {
        const box = drawn[i]!
        const local = mapBox(invert(parentMap(i)), box)
        const pose = poseFor(local, node.box, node.ox, node.oy)
        const opacity = node.fade ? fadeOpacity(node.fade) : null
        let radius: readonly number[] | null = null
        let onScreenRadius = node.radius
        if (node.radiusBlend) {
            const { from, to, track, elapsed } = node.radiusBlend
            const p = trackProgress(track, elapsed)
            onScreenRadius = from.map((r, j) => r + (to[j]! - r) * p)
        }
        if (onScreenRadius) {
            const kx = node.a.w / box.w
            const ky = node.a.h / box.h
            radius = onScreenRadius.map((r, j) => r * (j % 2 === 0 ? kx : ky))
        }
        const o = out[i]!
        o.drawn = box
        o.pose = pose
        o.map = fulls[i]!
        o.opacity = opacity
        o.radius = radius
    })
    return out
}
