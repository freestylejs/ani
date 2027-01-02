import {
    type Measured,
    ownedAnimationIn,
    readComputedStyle,
    readLayoutOffsets,
    readOffsetSize,
    readTransform,
    resolveLen,
    viewRect,
} from '../../dom'
import { DEV } from '../../env'
import { enclosingFades, type FadeNode } from '../../fade_nesting'
import { hasDOM } from '../../feature'
import type { Pose } from '../../geometry'
import {
    type Box,
    IDENTITY_MAP,
    invert,
    type Map2,
    mapBox,
    usedOrigin,
} from '../../geometry'
import { HOLD_SIZE_TOL } from '../../held_size'
import { supportCheck } from '../../measure'
import { solve } from '../../solve'
import { NO_ANCESTRY } from '../constants'
import type { Participants } from '../ledger/participants'
import type { ReadCounts } from '../ledger/read_stats'
import type { DriveHold, Geometry, Matrix, Participant } from '../model'
import { measureNow, resolveGeometry } from '../read/geometry'
import { exactSize } from '../read/support'
import { fadeEnded, writtenPose } from '../track_math'
import type { FrameList } from './frame_list'
import { dropHold } from './settling'

type HeldFrame = Pick<
    FrameList,
    'nodes' | 'holding' | 'replace' | 'solveNodes' | 'engineState'
>
type HeldParticipants = Pick<Participants, 'closed' | 'document'>
type OriginFractions = Pick<Geometry, 'fx' | 'fy'>

const CENTRED: OriginFractions = { fx: 0.5, fy: 0.5 }

/** Reads held geometry and adopts it in the live frame without writing the DOM. */
export class HeldReads {
    readonly #frame: HeldFrame
    readonly #participants: HeldParticipants
    readonly #stats: Pick<
        ReadCounts,
        'offsets' | 'styles' | 'rects' | 'layoutOffsets'
    >

    constructor(
        frame: HeldFrame,
        participants: HeldParticipants,
        stats: Pick<
            ReadCounts,
            'offsets' | 'styles' | 'rects' | 'layoutOffsets'
        >
    ) {
        this.#frame = frame
        this.#participants = participants
        this.#stats = stats
    }

    /**
     * The held read's support check for a presented rect: a supported layout
     * resize passes (and is taken into the hold); a map the engine does not
     * own, an owned CSS animation, or a mismatched scale fails (P4-C7).
     */
    heldRectSupported(p: Participant, rect: Box): Measured | null {
        const offset = readOffsetSize(p.element)
        this.#stats.offsets += 1
        const { style, measured } = measureNow(this.#stats, p)
        if (measured.unsupported !== null) return null
        const { poses } = this.#frame.engineState()
        return unsupportedNow(
            this.#stats,
            p,
            rect,
            offset,
            style,
            measured,
            poses
        ) === null
            ? measured
            : null
    }

    /**
     * A held node's current A from one take read: resolve the CSS box with
     * the written pose and the current parent map divided out, exactly as
     * `take` does (P4-C9). Used when a supported re-layout changes A while
     * the node is held, so the release/landing target is the new box.
     */
    #heldTakeGeometry(p: Participant, rect: Box, measured: Measured): Geometry {
        let parentFull = p.parent?.geometry?.rest ?? IDENTITY_MAP
        if (p.parent && this.#frame.nodes.length > 0) {
            const solved = solve(this.#frame.solveNodes(this.#frame.nodes))
            const i = this.#frame.nodes.findIndex((n) => n.p === p.parent)
            if (i >= 0) parentFull = solved[i]!.map
        }
        return presentedGeometry(p, rect, measured, parentFull)
    }

    /** Adopts a held node's re-resolved geometry in its frame node too. */
    adoptHeldGeometry(p: Participant, g: Geometry): void {
        p.geometry = g
        const i = this.#frame.nodes.findIndex((node) => node.p === p)
        if (i < 0) return
        this.#frame.replace(
            this.#frame.nodes.map((node, j) =>
                j === i ? { ...node, geometry: g } : node
            )
        )
    }

    /**
     * A held read found the layout changed under the hold (§5.10): A and the
     * presented size are taken from that one read, through the geometry the
     * flush uses, so a release lands at the re-laid-out box. Every held read
     * that adopts a layout (a re-layout move, a resize in place, the read
     * before a release) goes through here. The rect is this instant's; A is
     * kept in the view space the frame was planned in, as every other box of
     * it is, so the camera since (`shift`, which this read sets) is taken out.
     */
    adoptPresented(
        p: Participant,
        hold: DriveHold,
        rect: Box,
        measured: Measured,
        rebase: boolean,
        [dx, dy]: readonly [number, number]
    ): Geometry {
        const was = p.geometry ?? CENTRED
        let g = this.#heldTakeGeometry(p, rect, measured)
        this.readCamera(p, hold, rect, rebase, dx, dy, was, g)
        const { shiftX, shiftY } = hold
        if (shiftX !== 0 || shiftY !== 0)
            g = this.#heldTakeGeometry(
                p,
                { ...rect, x: rect.x - shiftX, y: rect.y - shiftY },
                measured
            )
        this.adoptHeldGeometry(p, g)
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
    readLayoutOffset(element: HTMLElement): [number, number] {
        this.#stats.layoutOffsets += 2
        return readLayoutOffsets(element)
    }

    /**
     * Sets a hold's `shift` from one read of its rect. After a key restore
     * the rect says nothing of the camera: the last shift stands.
     */
    readCamera(
        p: Participant,
        hold: DriveHold,
        rect: Box,
        rebase: boolean,
        dx: number,
        dy: number,
        was: OriginFractions,
        now: OriginFractions
    ): void {
        const last = hold.lastDrawn
        if (rebase || last === null) return
        const shift = this.heldCameraShift(p, rect, last, dx, dy, was, now)
        hold.shiftX = shift.x
        hold.shiftY = shift.y
    }

    /**
     * Camera motion since the frame was planned, from one held read (§5.10):
     * `last` is the box the last write drew, in that frame's view space. The
     * rect's origin point moved by the camera and by the element's own
     * re-layout as drawn through the pose it was written with. The drawn
     * origin is fixed under any scale about it, so the re-layout moves it by
     * the layout origin's own change: the integer offset change `(dx, dy)`
     * and the origin's place in the resized box (`fx` of each box), both
     * through the parent's current scale. A left edge would also move with
     * the written scale and the size change, which is not camera motion.
     */
    heldCameraShift(
        p: Participant,
        rect: Box,
        last: Box,
        dx: number,
        dy: number,
        was: OriginFractions,
        now: OriginFractions
    ): { x: number; y: number } {
        const d = p.drive
        const pose = writtenPose(d)
        const sx = (d?.authored.sx ?? 1) * pose.sx
        const sy = (d?.authored.sy ?? 1) * pose.sy
        const i = this.#frame.nodes.findIndex((node) => node.p === p)
        const parent = i >= 0 ? this.#frame.nodes[i]!.parent : -1
        const map =
            parent >= 0 ? this.#frame.nodes[parent]!.solved?.map : undefined
        const mx = map?.x.k ?? 1
        const my = map?.y.k ?? 1
        const originX = rect.x + now.fx * rect.w - (last.x + was.fx * last.w)
        const originY = rect.y + now.fy * rect.h - (last.y + was.fy * last.h)
        return {
            x: originX - mx * dx - (now.fx * rect.w - was.fx * last.w) / sx,
            y: originY - my * dy - (now.fy * rect.h - was.fy * last.h) / sy,
        }
    }

    /** The capture read phase's rect read for one held element (§5.10, §4.5). */
    readHolds(): void {
        if (this.#participants.closed || !hasDOM()) return
        for (const p of this.#frame.holding) {
            const hold = p.hold
            if (hold?.state === 'held') this.#readHold(p, hold)
        }
    }

    #readHold(p: Participant, hold: DriveHold): void {
        const { element } = p
        const { document } = this.#participants
        // removal or adoption stops the read
        if (
            !element.isConnected ||
            (document && element.ownerDocument !== document)
        ) {
            dropHold(hold)
            return
        }
        // P4-C7: the held read uses the animated-owned probe on the held
        // element, its participant ancestors and its subtree.
        let animated = ownedAnimationIn(element, true)
        for (let a = p.parent; a && !animated; a = a.parent) {
            animated = ownedAnimationIn(a.element, false)
        }
        if (animated) {
            dropHold(hold, 'unsupported')
            return
        }
        const rect = viewRect(element)
        this.#stats.rects += 1
        const last = hold.lastDrawn
        // a key restore since the last frame is not camera motion (R6)
        const rebase = hold.keyRebase
        hold.keyRebase = false
        if (!last) {
            hold.lastDrawn = rect
            hold.shiftX = 0
            hold.shiftY = 0
            return
        }
        /** Takes in the element's re-layout and the camera; `false` when unsupported. */
        const adopt = (offset?: [number, number]): boolean => {
            const measured = this.heldRectSupported(p, rect)
            if (measured === null) return false
            // H13-02R: A too, not only the presented size: a release must
            // land at the re-laid-out box and restore it
            this.adoptPresented(
                p,
                hold,
                rect,
                measured,
                rebase,
                rebaseLayout(hold, offset ?? this.readLayoutOffset(element))
            )
            return true
        }
        let adopted = false
        // H18-C: a pending `move` changes H, not the presented rect, so
        // the presented screen delta is the only thing that can have
        // changed. A layout offset is read only when the screen moved: a
        // flush has already recorded the offset it adopted, so a
        // flush-compensated move is not re-detected here (and adds no
        // held-frame read: H18-F).
        if (
            Math.abs(rect.x - last.x) > 0.01 ||
            Math.abs(rect.y - last.y) > 0.01
        ) {
            const offset = this.readLayoutOffset(element)
            if (offset[0] !== hold.layoutLeft || offset[1] !== hold.layoutTop)
                adopted = adopt(offset)
        }
        if (!adopted && !hold.size.near(rect.w, rect.h)) {
            adopted = adopt()
            if (!adopted) {
                dropHold(hold, 'unsupported')
                return
            }
        } else if (!adopted && !hold.size.track) {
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
            )
                adopted = adopt()
        }
        // only the camera shift is removed from H: the drawn origin stays at
        // H through a re-layout
        if (adopted) return
        const g = p.geometry ?? CENTRED
        this.readCamera(p, hold, rect, rebase, 0, 0, g, g)
    }

    /**
     * Adds `p` and its participant ancestors to the frame, so a hold can be
     * solved every frame even when nothing has a track. Existing nodes keep
     * the geometry they were planned with.
     */
    ensureFrameFor(p: Participant): void {
        if (p.drive === null || p.geometry === null) return
        if (this.#frame.nodes.some((node) => node.p === p)) return
        const wanted = new Set(this.#frame.nodes.map((n) => n.p))
        for (const q of [p, ...chainOf(p)]) {
            if (q.geometry !== null && !q.removed) wanted.add(q)
        }
        const depth = new Map<Participant, number>()
        const depthOf = (q: Participant): number => {
            let known = depth.get(q)
            if (known === undefined) {
                known =
                    q.parent && wanted.has(q.parent) ? depthOf(q.parent) + 1 : 0
                depth.set(q, known)
            }
            return known
        }
        const list = [...wanted].sort(
            (a, b) => depthOf(a) - depthOf(b) || a.order - b.order
        )
        const index = new Map(list.map((q, i) => [q, i]))
        const kept = new Map(this.#frame.nodes.map((node) => [node.p, node]))
        this.#frame.replace(
            list.map((q) => {
                const parent = (q.parent && index.get(q.parent)) ?? -1
                const was = kept.get(q)
                if (was) return { ...was, parent }
                const ancestry = new Map<Participant, Matrix>()
                for (const a of chainOf(q))
                    if (a.geometry) ancestry.set(a, a.geometry.matrix)
                return {
                    p: q,
                    parent,
                    geometry: q.geometry!,
                    ancestry: ancestry.size > 0 ? ancestry : NO_ANCESTRY,
                    solveNode: null,
                    solved: null,
                }
            })
        )
    }
}

/** Records a hold's layout offset as read now; returns how far it moved. */
export function rebaseLayout(
    hold: DriveHold,
    [left, top]: [number, number]
): [number, number] {
    const moved: [number, number] = [
        left - hold.layoutLeft,
        top - hold.layoutTop,
    ]
    hold.layoutLeft = left
    hold.layoutTop = top
    return moved
}

/**
 * Why one element cannot be driven as it is presented now (§4.2), or `null`:
 * its rect against `E = E_π · p · q`, the exact scales of its participant
 * ancestors folded into its own pose.
 */
export function unsupportedNow(
    stats: Pick<ReadCounts, 'styles'>,
    p: Participant,
    rect: Box,
    offset: [number, number],
    style: CSSStyleDeclaration,
    measured: Measured,
    poses: ReadonlyMap<Participant, Pose>
): string | null {
    const poseOf = (q: Participant) => poses.get(q) ?? writtenPose(q.drive)
    let ex = 1
    let ey = 1
    for (const a of chainOf(p)) {
        const pose = poseOf(a)
        if (a.geometry) {
            const { inner } = a.geometry
            ex *= pose.sx * inner.x.k
            ey *= pose.sy * inner.y.k
            continue
        }
        // an undriven ancestor has no geometry: its computed scale is its
        // inner map (the §4.2 check would read it too)
        const at = readTransform(readComputedStyle(a.element))
        stats.styles += 1
        if (typeof at === 'string') {
            return DEV
                ? `a participant ancestor cannot be measured (${at})`
                : 'unsupported'
        }
        ex *= pose.sx * at.scale[0] * at.matrix.a
        ey *= pose.sy * at.scale[1] * at.matrix.d
    }
    const pose = poseOf(p)
    // the computed scale holds the pose the engine wrote: q is divided out
    const sx = (measured.scale[0] * measured.matrix.a) / (pose.sx || 1)
    const sy = (measured.scale[1] * measured.matrix.d) / (pose.sy || 1)
    if (!(sx > 0) || !(sy > 0))
        return DEV ? 'the element has a zero or negative scale' : 'unsupported'
    const { supported } = supportCheck(
        [
            {
                parent: -1,
                rect,
                offset,
                pose: { sx: ex * pose.sx, sy: ey * pose.sy },
            },
        ],
        () => ({ sx, sy }),
        () => exactSize(style)
    )
    return supported[0]
        ? null
        : DEV
          ? 'the element geometry is not supported'
          : 'unsupported'
}

/** The geometry of a node read as it is presented: its pose and `parentFull` are divided out (P4-C9). */
export function presentedGeometry(
    p: Participant,
    rect: Box,
    measured: Measured,
    parentFull: Map2
): Geometry {
    const dpr = p.element.ownerDocument.defaultView?.devicePixelRatio ?? 1
    const read = unposedRead(p, rect, measured, parentFull, dpr)
    return resolveGeometry(
        p,
        read.rect,
        read.measured,
        parentFull,
        p.parent?.geometry?.rest ?? IDENTITY_MAP,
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
export function unposedRead(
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

/**
 * §5.8 Nested pairs: a pair that starts inside a fading pair (its lead in
 * that pair's lead, its followers in that pair's followers) takes the
 * enclosing pair's fade clock, so the multiplied layers keep coverage 1.
 */
export function alignNestedFades(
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

/** The participant ancestors of `p` at the last flush, root first. */
export function chainOf(p: Participant): Participant[] {
    const chain: Participant[] = []
    for (let q = p.parent; q; q = q.parent) chain.unshift(q)
    return chain
}
