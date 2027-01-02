import type { LayoutDevChecks } from '../../dev'
import { WARNINGS } from '../../dev/warnings'
import {
    type FlatTree,
    readRadius,
    replacedOwned,
    viewRect,
} from '../../dom'
import { DEV } from '../../env'
import { hasDOM } from '../../feature'
import { ownsRadius } from '../../motion'
import { exitingPresence, presenceOf } from '../../presence_link'
import { IDENTITY_POSE, NO_FLAT } from '../constants'
import type { ConfigView } from '../ledger/config'
import type { Diagnostics } from '../ledger/diagnostics'
import { warn } from '../ledger/diagnostics'
import type { LeadHistory } from '../ledger/leads'
import type { Participants } from '../ledger/participants'
import type { ReadCounts, ReadStats } from '../ledger/read_stats'
import type { Capture, EngineState, Participant, StyleReader } from '../model'
import { noop } from '../platform'
import type { RootWatch } from './root_watch'
import type { ReadScratch } from './scratch'
import { fillOffsets, resetNulls, resetWanted } from './scratch'
import { styleReader, supportMatches, supportOf } from './support'
import type { TreeReader } from './tree'

interface CapturePorts {
    readonly participants: Pick<
        Participants,
        'closed' | 'document' | 'sequence' | 'get' | 'connected'
    >
    readonly config: ConfigView<
        'maxParticipants',
        'inFrame' | 'read' | 'now'
    >
    readonly tree: Pick<TreeReader, 'last' | 'pass'>
    readonly roots: Pick<RootWatch, 'sharedCount' | 'scrollingAround'>
    readonly history: Pick<
        LeadHistory,
        'lead' | 'setLead' | 'retained' | 'expire'
    >
    readonly scratch: Pick<
        ReadScratch,
        'support' | 'nextCapture' | 'retainSupport' | 'dropSupport'
    >
    readonly reads: Pick<ReadStats, 'mark'> & {
        readonly counts: Pick<
            ReadCounts,
            'captures' | 'rects' | 'offsets' | 'styles'
        >
    }
    readonly diagnostics: Pick<Diagnostics, 'subject' | 'setParticipants'>
    readonly dev: Pick<LayoutDevChecks, 'captureRead'> | null
    engine(): EngineState
    evict(): void
    mismatch(p: Participant): void
    microtask(fn: () => void): void
}

/** Owns the open capture, marker target and pending clock-read registration. */
export class CaptureController {
    #capture: Capture | null = null
    readonly #ports: CapturePorts

    constructor(ports: CapturePorts) {
        this.#ports = ports
    }

    get current(): Capture | null {
        return this.#capture
    }

    /** A flush consumes the open capture before disarming its marker. */
    consume(): Capture | null {
        const cap = this.#capture
        this.#capture = null
        cap?.disarm()
        return cap
    }

    /** A throwing update disarms its capture before dropping it. */
    abandon(): void {
        this.#capture?.disarm()
        this.#capture = null
    }

    /** Abort/dispose must drop both references even when the marker fails. */
    discard(): void {
        try {
            this.#capture?.disarm()
        } catch {
            // a marker failure must not stop the boundary
        }
        this.#capture = null
        this.#markerTarget = null
    }

    /**
     * The capture the clock's read callback will age, if it is still armed:
     * at most one `clock.read` registration is pending per scope, and it
     * holds no capture once that capture is disarmed or replaced.
     */
    #markerTarget: Capture | null = null
    #markerPending = false
    readonly #onMarkerRead = (): void => {
        this.#markerPending = false
        const target = this.#markerTarget
        this.#markerTarget = null
        if (!target) return
        target.aged = true
        target.disarm()
    }

    /**
     * Arms the capture's frame marker (§4.1): the clock's read callback and
     * the owner window's animation frame, whichever runs first, ages it. The
     * marker reads and writes nothing; the other half is cancelled (the
     * clock's cannot be: the scope's one pending registration is pointed at
     * the newest armed capture, or at none).
     */
    #armMarker(current: Capture, view: Window | null): void {
        let request: number | null = null
        let armed = true
        current.disarm = () => {
            if (!armed) return
            armed = false
            if (request !== null) view?.cancelAnimationFrame(request)
            request = null
            if (this.#markerTarget === current) this.#markerTarget = null
        }
        this.#markerTarget = current
        if (!this.#markerPending) {
            this.#markerPending = true
            this.#ports.config.clock.read(this.#onMarkerRead)
        }
        if (typeof view?.requestAnimationFrame === 'function') {
            request = view.requestAnimationFrame(() => {
                request = null
                if (!armed) return
                current.aged = true
                current.disarm()
            })
        }
    }

    /**
     * Typed post-mount lifecycle: a participant registered after the render's
     * capture is given B = its current box, so it appears at its layout
     * without a false `'stale'`. Only the same task's live capture is eligible;
     * this operation never creates, refreshes or un-ages an epoch.
     */
    added(element: HTMLElement): void {
        const cap = this.#capture
        const { participants, config, reads } = this.#ports
        if (!cap?.live || cap.aged || cap.capped) return
        const p = participants.get(element)
        if (!p) return
        // Adoption ends document-affine ownership before any geometry read,
        // just as capture()/flush() do for the established participants.
        if (
            participants.document &&
            element.ownerDocument !== participants.document
        ) {
            this.#ports.mismatch(p)
            return
        }
        // an existing participant at the capture is never re-read here; a
        // presence enter owns the mount's first frame, and an author-replaced
        // declaration keeps its §4.4 path
        if (
            !element.isConnected ||
            p.order <= cap.registeredThrough ||
            cap.added.has(p) ||
            presenceOf(element) !== undefined ||
            // §9.1: count connected participants before any read; over the cap
            // the mount takes no B and the flush snaps the whole scope (N2)
            participants.connected().length > config.maxParticipants
        )
            return
        cap.rects.set(p, viewRect(element))
        cap.added.add(p)
        cap.support = null
        reads.counts.rects += 1
    }

    /**
     * Who is drawn with a `layoutId` that no flush has recorded (a group that
     * has only been given its participants) leads from here on: what takes its
     * place in this commit flies from it (§5.8). One removed before that is
     * still to be taken over from comes first.
     */
    #lead(list: readonly Participant[], tree: FlatTree): void {
        const { roots, history, config } = this.#ports
        if (roots.sharedCount === 0) return
        history.expire(config.clock.now())
        const first = new Map<string, Participant>()
        for (const p of list) {
            const id = p.options.layoutId
            if (id === undefined || history.lead(id) || history.retained(id))
                continue
            const other = first.get(id)
            if (other && other.order > p.order) continue
            if (!exitingPresence(p.element, tree)) first.set(id, p)
        }
        for (const [id, p] of first) history.setLead(id, p)
    }

    take(arm = true): void {
        if (this.#ports.participants.closed || !hasDOM()) return
        this.#ports.reads.mark()
        this.#ports.evict()
        if (this.#capture?.live) return
        this.#capture?.disarm()
        // a capture that begins inside a rendering-update callback may follow
        // an unpresented change of the same frame: it is aged at once (§4.1)
        const inFrame = this.#ports.config.clock.inFrame
        const pass = this.#ports.tree.pass(this.#ports.tree.last)
        const { list, parents, flat, tree } = pass
        this.#ports.diagnostics.setParticipants(list.length)
        // §4.1, §9.1: count connected participants before any read; over the
        // cap the capture reads nothing and the flush snaps the whole scope
        if (list.length > this.#ports.config.maxParticipants) {
            const capped: Capture = {
                live: true,
                aged: false,
                capped: true,
                disarm: noop,
                rects: new Map(),
                registeredThrough: this.#ports.participants.sequence,
                added: new Set(),
                unsupported: new Map(),
                radius: new Map(),
                engine: {
                    poses: new Map(),
                    rates: new Map(),
                    poseRates: new Map(),
                    moving: new Set(),
                },
                scrolling: new Map(),
                flat: NO_FLAT,
                support: null,
                tree: null,
            }
            this.#open(capped)
            return
        }
        const { counts } = this.#ports.reads
        const scratch = this.#ports.scratch.nextCapture()
        const engine = this.#ports.engine()
        this.#lead(list, tree)
        // 1. one rect and one layout size per connected participant
        const rects = scratch.rects
        const offsets = scratch.offsets
        for (const p of list) rects.push(viewRect(p.element))
        fillOffsets(list, offsets)
        counts.rects += list.length
        counts.offsets += list.length
        this.#ports.dev?.captureRead(list)
        // 2. the support check on what was presented. A plain driven/static
        // box is re-checked at flush; capture-time exactness is needed for a
        // transformed bounding box (rect != layout size), presence and
        // degenerate boxes (C-6b, L_MEAS-12).
        let wanted: boolean[] | null = null
        for (let i = 0; i < list.length; i++) {
            const { w, h } = rects[i]!
            const [ow, oh] = offsets[i]!
            if (
                presenceOf(list[i]!.element) !== undefined ||
                ow <= 1 ||
                oh <= 1 ||
                Math.abs(w - ow) > 0.5 ||
                Math.abs(h - oh) > 0.5
            ) {
                wanted ??= resetWanted(scratch.wanted, list.length)
                wanted[i] = true
            }
        }
        const stylesBefore = counts.styles
        let styleOf: StyleReader | null = null
        const styles = (): StyleReader =>
            (styleOf ??= styleReader(counts, list))
        const { support: last } = this.#ports.scratch
        let unsupported: readonly (string | null)[] = resetNulls(
            scratch.unsupported,
            list.length
        )
        if (wanted) {
            for (let i = list.length - 1; i >= 0; i--) {
                if (wanted[i] && parents[i]! >= 0) wanted[parents[i]!] = true
            }
            if (
                !last ||
                !supportMatches(
                    last,
                    list,
                    parents,
                    rects,
                    offsets,
                    engine.poses
                )
            )
                unsupported = supportOf(
                    list,
                    parents,
                    rects,
                    offsets,
                    engine.poses,
                    styles(),
                    wanted
                )
        }
        const readFree = counts.styles === stylesBefore
        // 3. after every rect: shared corner radii at B, on screen (a driven
        // node's own declarations are drawn at its poses' scale)
        const radius = scratch.radiusMap
        const shared = ({ options }: Participant) =>
            options.layoutId !== undefined && ownsRadius(options)
        if (this.#ports.roots.sharedCount > 0 && list.some(shared)) {
            const kx: number[] = []
            const ky: number[] = []
            list.forEach((p, i) => {
                const pose = engine.poses.get(p) ?? IDENTITY_POSE
                const parent = parents[i]!
                kx.push((parent >= 0 ? kx[parent]! : 1) * pose.sx)
                ky.push((parent >= 0 ? ky[parent]! : 1) * pose.sy)
                if (!shared(p)) return
                const value = readRadius(styles()(i))
                if (!value) return
                radius.set(
                    p,
                    value.map((r, j) => r * (j % 2 === 0 ? kx[i]! : ky[i]!))
                )
            })
        }
        // an owned declaration the author replaced inline since layout wrote
        // it is unpresented (the same task): that node and its subtree are
        // not drawn as presented, so they supply no B (§4.1, §6)
        const unpresented = scratch.unpresented
        unpresented.length = 0
        const presentedRects = scratch.rectsMap
        const failing = scratch.unsupportedMap
        list.forEach((p, i) => {
            const parent = parents[i]!
            const un =
                (parent >= 0 && unpresented[parent]!) ||
                (p.drive !== null && replacedOwned(p.element, p.drive.written))
            unpresented.push(un)
            if (un) radius.delete(p)
            else presentedRects.set(p, rects[i]!)
            const reason = unsupported[i]
            if (reason) failing.set(p, reason)
        })
        let support: Capture['support'] = null
        if (failing.size === 0) {
            const { poses } = scratch
            for (const p of list)
                poses.push(engine.poses.get(p) ?? IDENTITY_POSE)
            const { index } = pass
            support = { list, index, parents, rects, offsets, poses, readFree }
        }
        if (wanted || support === null) this.#ports.scratch.dropSupport()
        else this.#ports.scratch.retainSupport(support, scratch.slot)
        const scrolling = this.#ports.roots.scrollingAround(
            list,
            flat,
            tree,
            scratch.scrolling
        )
        if (scrolling.size > 0)
            list.forEach((p, i) => scratch.flat.set(p, flat[i]!))
        const current: Capture = {
            live: true,
            aged: inFrame,
            capped: false,
            disarm: noop,
            rects: presentedRects,
            registeredThrough: this.#ports.participants.sequence,
            added: scratch.added,
            unsupported: failing,
            radius,
            engine,
            scrolling,
            support,
            tree: pass,
            // only a participant inside an active container can be degraded
            flat: scrolling.size > 0 ? scratch.flat : NO_FLAT,
        }
        if (inFrame) {
            if (DEV)
                warn(
                    'ANI_DEV_LAYOUT_IN_FRAME_CAPTURE',
                    this.#ports.diagnostics.subject,
                    WARNINGS.ANI_DEV_LAYOUT_IN_FRAME_CAPTURE()
                )
        } else if (arm) {
            this.#armMarker(
                current,
                (
                    this.#ports.participants.document ??
                    list[0]?.element.ownerDocument ??
                    document
                ).defaultView
            )
        }
        this.#open(current)
    }

    /** Holds a capture for this task (§4.1). */
    #open(capture: Capture): void {
        this.#capture = capture
        this.#ports.reads.counts.captures += 1
        this.#ports.microtask(() => {
            capture.live = false
        })
    }

    /** A participant whose identity ended has no B in the open capture. */
    forgetCaptured(p: Participant): void {
        this.#capture?.rects.delete(p)
        this.#capture?.radius.delete(p)
        this.#capture?.unsupported.delete(p)
    }
}
