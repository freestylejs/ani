import {
    animatedOwned,
    borderSize,
    type Measured,
    measure,
    ownedAnimationIn,
    readComputedStyle,
    readLayoutOffsets,
    readOffsetSize,
    readTransform,
    resolveLen,
    viewRect,
} from '../../dom'
import { enclosingFades, type FadeNode } from '../../fade_nesting'
import { hasDOM, snapsReferenceBox } from '../../feature'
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
import { ownsRadius } from '../../motion'
import { type SolveNode, solve } from '../../solve'
import { IDENTITY_POSE, NO_ANCESTRY } from '../constants'
import type { ReadCounts } from '../ledger/read_stats'
import type {
    DriveHold,
    EngineState,
    FrameNode,
    Geometry,
    Matrix,
    Participant,
} from '../model'
import { resolveGeometry } from '../read/geometry'
import { fadeEnded, writtenPose } from '../track_math'
import { markInvalidated } from './settling'

interface HeldFrame {
    readonly nodes: readonly FrameNode[]
    readonly holding: ReadonlySet<Participant>
    replace(next: FrameNode[]): void
    solveNodes(at: readonly FrameNode[]): SolveNode[]
    engineState(): Pick<EngineState, 'poses'>
}

interface HeldParticipants {
    readonly closed: boolean
    readonly document: Document | null
}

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
        const style = readComputedStyle(p.element)
        this.#stats.styles += 1
        const measured = measure(
            p.element,
            ownsRadius(p.options),
            () => animatedOwned(p.element.ownerDocument),
            snapsReferenceBox(p.element.ownerDocument),
            style,
            readTransform(style)
        )
        if (measured.unsupported !== null) return null
        const engine = this.#frame.engineState()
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
            this.#stats.styles += 1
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
    #heldTakeGeometry(p: Participant, rect: Box, measured: Measured): Geometry {
        let parentFull: Map2 = IDENTITY_MAP
        let parentRest: Map2 = IDENTITY_MAP
        if (p.parent) {
            parentRest = p.parent.geometry?.rest ?? IDENTITY_MAP
            if (this.#frame.nodes.length > 0) {
                const nodes = this.#frame.solveNodes(this.#frame.nodes)
                const solved = solve(nodes)
                const i = this.#frame.nodes.findIndex(
                    (node) => node.p === p.parent
                )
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
     * before a release) goes through here.
     */
    adoptPresented(
        p: Participant,
        hold: DriveHold,
        rect: Box,
        measured: Measured
    ): Geometry {
        const g = this.#heldTakeGeometry(p, rect, measured)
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
     * Camera motion since the last write, from one held read (§5.10). The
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
        was: { readonly fx: number; readonly fy: number },
        now: { readonly fx: number; readonly fy: number }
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
            if (!hold || hold.state !== 'held') continue
            // removal, adoption or an invalid handle stops the read
            if (!p.element.isConnected) {
                markInvalidated(hold)
                hold.releaseTrack = null
                continue
            }
            if (
                this.#participants.document &&
                p.element.ownerDocument !== this.#participants.document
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
            this.#stats.rects += 1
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
                const [layoutLeft, layoutTop] = this.readLayoutOffset(p.element)
                if (
                    layoutLeft !== hold.layoutLeft ||
                    layoutTop !== hold.layoutTop
                ) {
                    const measured = this.heldRectSupported(p, rect)
                    if (measured !== null) {
                        // a re-layout that moves the box can resize it too
                        // (a centred element): the hold takes the presented
                        // size like a resize in place
                        const g = this.adoptPresented(p, hold, rect, measured)
                        const dx = layoutLeft - hold.layoutLeft
                        const dy = layoutTop - hold.layoutTop
                        hold.layoutLeft = layoutLeft
                        hold.layoutTop = layoutTop
                        // only the camera shift is removed from H: the
                        // drawn origin stays at H through the re-layout
                        const shift = this.heldCameraShift(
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
                const measured = this.heldRectSupported(p, rect)
                if (measured === null) {
                    markInvalidated(hold)
                    hold.invalidReason = 'unsupported'
                    hold.releaseTrack = null
                    continue
                }
                // H13-02R: adopt the new A too, not only the presented size;
                // a release must land at the re-laid-out box and restore it
                this.adoptPresented(p, hold, rect, measured)
                const [layoutLeft, layoutTop] = this.readLayoutOffset(p.element)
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
                    const measured = this.heldRectSupported(p, rect)
                    if (measured !== null) {
                        this.adoptPresented(p, hold, rect, measured)
                        const [layoutLeft, layoutTop] = this.readLayoutOffset(
                            p.element
                        )
                        dx = layoutLeft - hold.layoutLeft
                        dy = layoutTop - hold.layoutTop
                        hold.layoutLeft = layoutLeft
                        hold.layoutTop = layoutTop
                    }
                }
            }
            const shift = this.heldCameraShift(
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

    /**
     * Adds `p` and its participant ancestors to the frame, so a hold can be
     * solved every frame even when nothing has a track. Existing nodes keep
     * the geometry they were planned with.
     */
    ensureFrameFor(p: Participant): void {
        if (p.drive === null || p.geometry === null) return
        if (this.#frame.nodes.some((node) => node.p === p)) return
        const wanted = new Set<Participant>([
            ...this.#frame.nodes.map((n) => n.p),
        ])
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
        const kept = new Map(this.#frame.nodes.map((node) => [node.p, node]))
        this.#frame.replace(
            nodes.map(({ q }) => {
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
                        q.parent && index.has(q.parent)
                            ? index.get(q.parent)!
                            : -1,
                    geometry: q.geometry!,
                    ancestry: ancestry.size > 0 ? ancestry : NO_ANCESTRY,
                    solveNode: null,
                    solved: null,
                }
            })
        )
    }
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
