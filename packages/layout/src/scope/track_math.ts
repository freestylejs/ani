import { decimal } from '@freestylejs/ani-core/adapter'
import {
    aboutOrigin,
    type Box,
    compose,
    IDENTITY_MAP,
    invert,
    type Map2,
    type MovingMap,
    mapBox,
    type Pose,
    STILL_IDENTITY,
} from '../geometry'
import {
    fadeEnded,
    fadeOpacity,
    type Layer,
    poseMotion,
    type Track,
    trackEnded,
    trackEndTime,
} from '../solve'
import { IDENTITY_MATRIX, IDENTITY_POSE } from './constants'
import type {
    Authored,
    Drive,
    DriveFade,
    DriveHold,
    FrameNode,
    Geometry,
    Ghost,
    Matrix,
    Participant,
    Timeline,
    TrackTime,
} from './model'

/** Puts a drive at rest on `a`: no track, still projected under what moves around it. */
function rest(d: Drive, a: Box | null, now: number): void {
    d.kind = 'static'
    d.track = null
    d.timeline = null
    d.target = a
    d.elapsed = 0
    d.origin = now
}

/** A participant's size with no frame to draw it: its hold's, else its A's. */
function restSize({
    hold,
    geometry,
}: Participant): { readonly w: number; readonly h: number } | null {
    return hold ? { w: hold.size.w, h: hold.size.h } : (geometry?.a ?? null)
}

/** Whether any node of a frame still needs the clock. */
function needsClock(nodes: readonly FrameNode[]): boolean {
    return nodes.some(({ p }) => p.drive !== null && p.drive.kind !== 'held')
}

/** A hold whose direct manipulation or landing is still live (§5.10). */
function isLiveHold(hold: DriveHold | null | undefined): hold is DriveHold {
    return (
        hold !== null &&
        hold !== undefined &&
        (hold.state === 'held' ||
            hold.state === 'released' ||
            hold.state === 'cancelled')
    )
}

/** Deletes the participants that left from a participant-keyed scratch. */
function deleteRemoved(
    keyed: Map<Participant, unknown> | Set<Participant>
): void {
    for (const p of keyed.keys()) if (p.removed) keyed.delete(p)
}

function sameMatrix(a: Matrix, b: Matrix): boolean {
    return a.a === b.a && a.d === b.d && a.e === b.e && a.f === b.f
}

function isIdentityMap(m: Map2): boolean {
    return (
        m === IDENTITY_MAP ||
        (m.x.k === 1 && m.x.b === 0 && m.y.k === 1 && m.y.b === 0)
    )
}

/** The inner map `Q` (§3.2) as a pose: authored translate/scale with a presence matrix. */
function innerPose(au: Authored, m: Matrix): Pose {
    if (au === IDENTITY_POSE && sameMatrix(m, IDENTITY_MATRIX)) return au
    return {
        tx: au.tx + au.sx * m.e,
        ty: au.ty + au.sy * m.f,
        sx: au.sx * m.a,
        sy: au.sy * m.d,
    }
}

/** The inner map `Q` (§3.2) about the origin. */
function innerOf(au: Authored, m: Matrix, ox: number, oy: number): Map2 {
    return aboutOrigin(innerPose(au, m), ox, oy)
}

/**
 * A kept track re-expressed by `δ` (§5.7 path 2): its B and A origin
 * channels move, its shape, timing, seeds, size channels and anchor offset
 * (relative to the parent's anchor point) stay.
 */
function translated(track: Track, dx: number, dy: number): Track {
    const [bx, by, bw, bh] = track.b
    const [ax, ay, aw, ah] = track.a
    return {
        ...track,
        b: [bx + dx, by + dy, bw, bh],
        a: [ax + dx, ay + dy, aw, ah],
    }
}

/**
 * A kept top-level track in a new flush's geometry (§5.7): the same pose
 * timeline about the new origin, so every pose it writes is the one it would
 * have written, and it lands on the new A.
 *
 * With the pose `x ↦ o + t + s·(x − o)` and `q` the box's point at the track's
 * fractions, a channel is `c = o + t + s·(q − o)` and a size `c_w = s·w`. In
 * the new geometry `c′ = c + Δo + c_w·Δ(q − o)/w` and `c′_w = c_w·w′/w`: a
 * linear map of the channels, which every law carries exactly (its path is
 * linear in the endpoints and the seed).
 */
function rebased(track: Track, was: Geometry, now: Geometry): Track {
    const axis = (
        o: number,
        q: number,
        w: number,
        o2: number,
        q2: number,
        w2: number
    ) => {
        if (!(w > 0)) return { shift: o2 - o, mix: 0, scale: 1 }
        return { shift: o2 - o, mix: (q2 - o2 - (q - o)) / w, scale: w2 / w }
    }
    const fx = track.fx
    const fy = track.fy
    const x = axis(
        was.ox,
        was.box.x + fx * was.box.w,
        was.box.w,
        now.ox,
        now.box.x + fx * now.box.w,
        now.box.w
    )
    const y = axis(
        was.oy,
        was.box.y + fy * was.box.h,
        was.box.h,
        now.oy,
        now.box.y + fy * now.box.h,
        now.box.h
    )
    const map = (c: Track['b'], shift: number): Track['b'] => [
        c[0] + x.shift * shift + x.mix * c[2],
        c[1] + y.shift * shift + y.mix * c[3],
        c[2] * x.scale,
        c[3] * y.scale,
    ]
    return {
        ...track,
        b: map(track.b, 1),
        a: map(track.a, 1),
        // the seed is the law's velocity term: no constant part
        seed: map(track.seed, 0),
    }
}

/**
 * A pose map about the origin `from` re-expressed about `to`: the same
 * translate and scale (`x ↦ o + t + s·(x − o)`), with its rate.
 */
function aboutNewOrigin(m: MovingMap, dx: number, dy: number): MovingMap {
    return {
        map: {
            x: { k: m.map.x.k, b: m.map.x.b + dx * (1 - m.map.x.k) },
            y: { k: m.map.y.k, b: m.map.y.b + dy * (1 - m.map.y.k) },
        },
        rate: {
            x: { k: m.rate.x.k, b: m.rate.x.b - dx * m.rate.x.k },
            y: { k: m.rate.y.k, b: m.rate.y.b - dy * m.rate.y.k },
        },
    }
}

/** The ghosts a timeline's pose is read from, its own and the ones they need. */
function collectGhosts(timeline: Timeline, into: Set<Ghost>): void {
    if (into.has(timeline.ghost)) return
    into.add(timeline.ghost)
    for (const t of timeline.ghost.timelines) if (t) collectGhosts(t, into)
}

/** The pose timeline has reached identity: every node it depends on is at rest. */
function timelineEnded(timeline: Timeline): boolean {
    if (timeline.done) return true
    const ghost = timeline.ghost
    return timeline.deps.every((j) => {
        const own = ghost.timelines[j]
        if (own) return timelineEnded(own)
        const track = ghost.nodes[j]!.track
        return track === null || trackEnded(track, ghost.elapsed[j]!)
    })
}

/** Seconds until every track a kept timeline depends on has ended (5.A R7). */
function timelineRemaining(timeline: Timeline): number {
    if (timeline.done) return 0
    const ghost = timeline.ghost
    let left = 0
    for (const j of timeline.deps) {
        const own = ghost.timelines[j]
        const track = ghost.nodes[j]!.track
        const rest = own
            ? timelineRemaining(own)
            : track === null
              ? 0
              : trackEndTime(track) - ghost.elapsed[j]!
        if (rest > left) left = rest
    }
    return left
}

/** The pose a timeline writes at `tick`, about the node's origin `(ox, oy)` now. */
function timelinePose(
    timeline: Timeline,
    tick: number,
    ox: number,
    oy: number
): MovingMap {
    if (timelineEnded(timeline)) return STILL_IDENTITY
    const ghost = timeline.ghost
    if (ghost.solved?.tick !== tick) {
        const nodes = ghost.nodes.map((node, j) => {
            const own = ghost.timelines[j]
            return {
                ...node,
                elapsed: ghost.elapsed[j]!,
                track: own ? null : node.track,
                posed: own ? timelinePose(own, tick, node.ox, node.oy) : null,
            }
        })
        ghost.solved = { tick, pose: poseMotion(nodes) }
    }
    return aboutNewOrigin(
        ghost.solved.pose(timeline.at),
        ox - timeline.ox,
        oy - timeline.oy
    )
}

/**
 * A participant keeps itself and its subtree from settling (§4.5): its own
 * track or fade runs, or a hold is live on it or under it.
 */
function ownLive(p: Participant): boolean {
    const d = p.drive
    if (d !== null && d.kind !== 'held') {
        if (runs(d)) return true
        if (d.fade !== null && !fadeEnded(d.fade)) return true
    }
    return isLiveHold(p.hold) || isLiveHold(p.ride)
}

/**
 * A follower whose opacity timeline ended keeps drawing at the lead's track
 * until that track ends; its subtree must not settle into the follower's
 * frozen map before presence unmounts it (§5.8).
 */
function fadeLatched(p: Participant): boolean {
    const d = p.drive
    return (
        d !== null &&
        d.kind !== 'held' &&
        d.fade !== null &&
        d.fade.role === 'follower' &&
        fadeEnded(d.fade)
    )
}

/** A drive whose own motion still runs: a track before its end, or a timeline. */
function runs(d: Drive | null): boolean {
    if (d?.kind !== 'track') return false
    if (d.timeline) return !timelineEnded(d.timeline)
    return d.track !== null && !trackEnded(d.track, d.elapsed)
}

/** How far a drive's track has come (§4.5). */
function trackTime({ origin, track }: Drive): TrackTime {
    return { origin, resting: origin !== null && !track?.moving }
}

/**
 * The second space-separated component of a declaration layout wrote, as
 * `split(' ')[1]` parses it, without the array; `undefined` when there is
 * none.
 */
function secondComponent(value: string): number | undefined {
    const space = value.indexOf(' ')
    if (space < 0) return undefined
    const next = value.indexOf(' ', space + 1)
    return Number.parseFloat(
        next < 0 ? value.slice(space + 1) : value.slice(space + 1, next)
    )
}

/**
 * Below this, `n·10⁶` is under 2⁵⁰: every half-integer around it is a double
 * and its rounded integer part is exact.
 */
const FAST_FORMAT_LIMIT = 1e9

/**
 * `n` to six decimals, as `String(Number(n.toFixed(6)))` writes it, without
 * the decimal string round trip on the frame path. `toFixed` rounds the exact
 * value of `n·10⁶` to the nearest integer `k` (a tie away from zero), and
 * `k/10⁶`, correctly rounded, is the double that parsing its string gives.
 * Rounding is monotone and the half-integer `k + ½` is a double, so the
 * computed `m = n·10⁶`, and its fraction `m − ⌊m⌋`, lie on the same side of
 * `k + ½` as the exact product, or on it: only a fraction that rounds to ½
 * itself is undecided, and `toFixed` decides it, as it does a large `n`.
 */
function format(n: number): string {
    // avoid exponent notation, which CSS lengths do not accept
    if (n === 0) return '0'
    // integer channels (the t = 0 translation of an integer layout delta, a
    // scale of 1) need no decimal formatting
    if (Number.isInteger(n)) return String(n)
    if (n < FAST_FORMAT_LIMIT && n > -FAST_FORMAT_LIMIT) {
        const m = n * 1e6
        const floor = Math.floor(m)
        const fraction = m - floor
        if (fraction !== 0.5) {
            const rounded = (fraction < 0.5 ? floor : floor + 1) / 1e6
            // `toFixed` writes a negative value that rounds to zero as
            // `-0.000000`, which parses to −0 and prints as `0`
            return rounded === 0 ? '0' : decimal(rounded)
        }
    }
    return String(Number(n.toFixed(6)))
}

/** The pose last written to a node: its own declarations, read back exactly. */
function writtenPose(d: Drive | null): Pose {
    if (!d) return IDENTITY_POSE
    // what is applied: a declaration the author took back (adoptAuthored)
    // contributes nothing of layout's, the other one still does
    const translate = d.written.get('translate')
    const scale = d.written.get('scale')
    if (translate === undefined && scale === undefined) return IDENTITY_POSE
    const au = d.authored
    let px = 1
    let py = 1
    if (scale !== undefined) {
        const sx = Number.parseFloat(scale)
        const sy = secondComponent(scale)
        px = sx / au.sx
        py = (sy ?? sx) / au.sy
    }
    if (translate === undefined) return { tx: 0, ty: 0, sx: px, sy: py }
    const tx = Number.parseFloat(translate)
    const ty = secondComponent(translate)
    return {
        tx: tx - px * au.tx,
        ty: (ty ?? 0) - py * au.ty,
        sx: px,
        sy: py,
    }
}

/**
 * Per frame node, its ancestors (root first) whose presence matrix at the
 * flush that planned it differs from the one frozen with their own geometry
 * (§3.1), or `null` when there are none.
 */
function epochLayers(at: readonly FrameNode[]): (Layer[] | null)[] {
    return at.map((node) => {
        let layers: Layer[] | null = null
        for (let k = node.parent; k >= 0; k = at[k]!.parent) {
            const g = at[k]!.geometry
            const m = node.ancestry.get(at[k]!.p) ?? IDENTITY_MATRIX
            if (sameMatrix(m, g.matrix)) continue
            layers ??= []
            layers.unshift({
                at: k,
                map: compose(
                    invert(g.inner),
                    innerOf(g.authored, m, g.ox, g.oy)
                ),
            })
        }
        return layers
    })
}

/**
 * A kept track's geometry at a new flush: the CSS box and origin as they are
 * now, under the presence matrix frozen with the track (§3.1, §5.5), at rest
 * on `a`, its A in that space.
 */
function keptGeometry(was: Geometry, now: Geometry, a: Box): Geometry {
    const css = mapBox(invert(now.inner), now.box)
    const inner = innerOf(now.authored, was.matrix, now.ox, now.oy)
    return { ...now, a, box: mapBox(inner, css), inner, matrix: was.matrix }
}

function currentFadeOpacity(fade: DriveFade): number {
    return fadeOpacity({
        role: fade.role,
        from: fade.from,
        elapsed: Math.max(0, fade.elapsed),
        law: fade.law,
    })
}

export {
    aboutNewOrigin,
    collectGhosts,
    currentFadeOpacity,
    deleteRemoved,
    epochLayers,
    fadeEnded,
    fadeLatched,
    format,
    innerOf,
    innerPose,
    isIdentityMap,
    isLiveHold,
    keptGeometry,
    needsClock,
    ownLive,
    rebased,
    rest,
    restSize,
    runs,
    sameMatrix,
    secondComponent,
    timelineEnded,
    timelinePose,
    timelineRemaining,
    trackTime,
    translated,
    writtenPose,
}
