import type { Clock } from '@freestylejs/ani-core'
import { type FlatTree, readRadius, replacedOwned, viewRect } from '../../dom'
import { DEV } from '../../env'
import { hasDOM } from '../../feature'
import { ownsRadius } from '../../motion'
import { presenceOf } from '../../presence_link'
import { IDENTITY_POSE, NO_FLAT, NO_WANTED } from '../constants'
import { warn } from '../ledger/diagnostics'
import type { ReadCounts } from '../ledger/read_stats'
import type {
    Capture,
    EngineState,
    Participant,
    ParticipantTree,
    StyleReader,
} from '../model'
import { noop } from '../platform'
import {
    type CaptureScratch,
    fillOffsets,
    resetNulls,
    resetWanted,
} from './scratch'
import { styleReader, supportMatches, supportOf } from './support'

interface Registry {
    readonly closed: boolean
    readonly document: Document | null
    readonly sequence: number
    get(element: HTMLElement): Participant | undefined
    connected(): Participant[]
}

interface Config {
    readonly clock: Pick<Clock, 'inFrame' | 'read'>
    readonly maxParticipants: number
}

interface Tree {
    readonly last: ParticipantTree | null
    pass(previous?: ParticipantTree | null): ParticipantTree
}

interface Roots {
    readonly sharedCount: number
    scrollingAround(
        list: readonly Participant[],
        flat: readonly (HTMLElement | null)[],
        tree: FlatTree,
        into?: Map<Participant, readonly EventTarget[]>
    ): Map<Participant, readonly EventTarget[]>
}

interface Scratch {
    readonly support: Capture['support']
    nextCapture(): CaptureScratch
    retainSupport(support: NonNullable<Capture['support']>, slot: number): void
    dropSupport(): void
}

interface Reads {
    readonly counts: Pick<
        ReadCounts,
        'captures' | 'rects' | 'offsets' | 'styles'
    >
    mark(): void
}

interface DiagnosticsPort {
    readonly subject: object
    setParticipants(count: number): void
}

interface CaptureDev {
    captureRead(list: readonly Participant[]): void
}

interface CapturePorts {
    readonly participants: Registry
    readonly config: Config
    readonly tree: Tree
    readonly roots: Roots
    readonly scratch: Scratch
    readonly reads: Reads
    readonly diagnostics: DiagnosticsPort
    readonly dev: CaptureDev | null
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
        if (!this.#capture?.live || this.#capture.aged || this.#capture.capped)
            return
        const p = this.#ports.participants.get(element)
        if (!p) return
        // Adoption ends document-affine ownership before any geometry read,
        // just as capture()/flush() do for the established participants.
        if (
            this.#ports.participants.document &&
            element.ownerDocument !== this.#ports.participants.document
        ) {
            this.#ports.mismatch(p)
            return
        }
        if (!element.isConnected) return
        // an existing participant at the capture is never re-read here; a
        // presence enter owns the mount's first frame, and an author-replaced
        // declaration keeps its §4.4 path
        if (
            p.order <= this.#capture.registeredThrough ||
            this.#capture.added.has(p) ||
            presenceOf(element) !== undefined
        )
            return
        // §9.1: count connected participants before any read; over the cap the
        // mount takes no B and the flush snaps the whole scope (N2)
        if (
            this.#ports.participants.connected().length >
            this.#ports.config.maxParticipants
        )
            return
        this.#capture.rects.set(p, viewRect(element))
        this.#capture.added.add(p)
        this.#capture.support = null
        this.#ports.reads.counts.rects += 1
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
            this.#capture = capped
            this.#ports.reads.counts.captures += 1
            this.#ports.microtask(() => {
                capped.live = false
            })
            return
        }
        const scratch = this.#ports.scratch.nextCapture()
        const engine = this.#ports.engine()
        // 1. one rect and one layout size per connected participant
        const rects = scratch.rects
        const offsets = scratch.offsets
        for (const p of list) rects.push(viewRect(p.element))
        fillOffsets(list, offsets)
        this.#ports.reads.counts.rects += list.length
        this.#ports.reads.counts.offsets += list.length
        this.#ports.dev?.captureRead(list)
        // 2. the support check on what was presented. A plain driven/static
        // box is re-checked at flush; capture-time exactness is needed for a
        // transformed bounding box (rect != layout size), presence and
        // degenerate boxes (C-6b, L_MEAS-12).
        const wanted = resetWanted(scratch.wanted, list.length)
        let captureWanted: boolean[] | null = null
        for (let i = 0; i < list.length; i++) {
            const p = list[i]!
            if (
                presenceOf(p.element) !== undefined ||
                offsets[i]![0] <= 1 ||
                offsets[i]![1] <= 1 ||
                Math.abs(rects[i]!.w - offsets[i]![0]) > 0.5 ||
                Math.abs(rects[i]!.h - offsets[i]![1]) > 0.5
            ) {
                wanted[i] = true
                captureWanted = wanted
            }
        }
        if (captureWanted) {
            for (let i = list.length - 1; i >= 0; i--) {
                if (captureWanted[i] && parents[i]! >= 0)
                    captureWanted[parents[i]!] = true
            }
        }
        const stylesBefore = this.#ports.reads.counts.styles
        let styleOf: StyleReader | null = null
        const styles = (): StyleReader =>
            (styleOf ??= styleReader(this.#ports.reads.counts, list))
        const reused =
            this.#ports.scratch.support !== null &&
            supportMatches(
                this.#ports.scratch.support,
                list,
                parents,
                rects,
                offsets,
                engine.poses
            )
        const unsupported = reused
            ? resetNulls(scratch.unsupported, list.length)
            : supportOf(
                  list,
                  parents,
                  rects,
                  offsets,
                  engine.poses,
                  styles(),
                  captureWanted ?? NO_WANTED
              )
        const readFree = this.#ports.reads.counts.styles === stylesBefore
        // 3. after every rect: shared corner radii at B, on screen (a driven
        // node's own declarations are drawn at its poses' scale)
        const radius = scratch.radiusMap
        let hasRadius = false
        if (this.#ports.roots.sharedCount > 0)
            for (const p of list) {
                if (p.options.layoutId !== undefined && ownsRadius(p.options)) {
                    hasRadius = true
                    break
                }
            }
        if (hasRadius) {
            const kx: number[] = []
            const ky: number[] = []
            list.forEach((p, i) => {
                const pose = engine.poses.get(p) ?? IDENTITY_POSE
                const parent = parents[i]!
                kx.push((parent >= 0 ? kx[parent]! : 1) * pose.sx)
                ky.push((parent >= 0 ? ky[parent]! : 1) * pose.sy)
                if (p.options.layoutId === undefined || !ownsRadius(p.options))
                    return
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
        const support =
            failing.size === 0
                ? {
                      list,
                      index: pass.index,
                      parents,
                      rects,
                      offsets,
                      poses: (() => {
                          const poses = scratch.poses
                          poses.length = 0
                          for (const p of list)
                              poses.push(engine.poses.get(p) ?? IDENTITY_POSE)
                          return poses
                      })(),
                      readFree,
                  }
                : null
        if (captureWanted || support === null) {
            this.#ports.scratch.dropSupport()
        } else {
            this.#ports.scratch.retainSupport(support, scratch.slot)
        }
        const scrolling = this.#ports.roots.scrollingAround(
            list,
            flat,
            tree,
            scratch.scrolling
        )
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
            flat:
                scrolling.size > 0
                    ? (() => {
                          for (let i = 0; i < list.length; i++)
                              scratch.flat.set(list[i]!, flat[i]!)
                          return scratch.flat
                      })()
                    : NO_FLAT,
        }
        if (inFrame) {
            warn(
                'ANI_DEV_LAYOUT_IN_FRAME_CAPTURE',
                this.#ports.diagnostics.subject,
                DEV
                    ? 'capture() or update() ran while the clock runs a frame (a requestAnimationFrame callback), so its capture is aged and the change does not animate. Call it from an ordinary task: an event handler, a timer or a promise callback.'
                    : ''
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
        this.#capture = current
        this.#ports.reads.counts.captures += 1
        this.#ports.microtask(() => {
            current.live = false
        })
    }

    /** A participant whose identity ended has no B in the open capture. */
    forgetCaptured(p: Participant): void {
        this.#capture?.rects.delete(p)
        this.#capture?.radius.delete(p)
        this.#capture?.unsupported.delete(p)
    }
}
