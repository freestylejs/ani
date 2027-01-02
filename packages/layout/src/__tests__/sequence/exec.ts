/**
 * The vanilla executor (design note §2): runs one op sequence of contexts
 * K1–K4 against a real `createLayoutGroup` on the manual clock, observes every
 * frame, and checks the invariants (design note §4). Platform-neutral: jsdom
 * supplies a rect model, the browser real layout (`Platform`).
 */
import { ani } from '@freestylejs/ani-core'
import { timing } from '@freestylejs/ani-core/adapter'
import { createManualClock } from '../../../../core/src/testing/index'
import {
    createLayoutGroup,
    createPresence,
    type LayoutDiagnostic,
    type LayoutDriveHandle,
    type LayoutGroup,
    layoutRuntime,
    type PresenceHandle,
    type PresenceMotion,
} from '../../index'
import { settleOracle } from '../oracle'
import { EventLedger } from './events'
import {
    createWorld,
    heldAncestor,
    type PModel,
    type PSpec,
    step,
    type World,
} from './model'
import {
    firstFrame,
    type MotionSpec,
    ORDINARY_LIMIT_MS,
    predict,
    running,
    type Segment,
    segment,
    velocityAt,
} from './oracle_seq'
import {
    type Box,
    FRAME_MS,
    FRAME_OPS,
    type Op,
    RELEASE_V,
    type SequenceResult,
    type Violation,
} from './types'

/** What a platform supplies: geometry, opacity, message capture, settling. */
export interface Platform {
    readonly kind: 'jsdom' | 'browser'
    readonly host: HTMLElement
    /** jsdom: puts the layout box into the rect model; browser: nothing. */
    place(element: HTMLElement, box: Box): void
    /** The painted box in the scene root's frame. */
    painted(element: HTMLElement, root: HTMLElement): Box
    /** The product of the opacities up to the scene root. */
    alpha(element: HTMLElement, root: HTMLElement): number
    /** Console warnings and errors since the last call. */
    messages(): string[]
    /** Lets microtasks (mutation records, promise reactions) run. */
    settle(): Promise<void>
    /** jsdom only (I7b): dev-check measurements outside a flush's read phase. */
    readonly dev?: { evaluations: number }
    /** jsdom only (I4, §4.3): whether a flush read layout after its first write. */
    readonly flushOrder?: {
        begin(elements: HTMLElement[]): void
        end(): boolean
    }
}

export interface RunOptions {
    /** Stop at the first violation (the shrinker's predicate). */
    readonly firstOnly?: boolean
    /** Frames the settle phase may run. */
    readonly settleFrames?: number
}

const TOL = 0.5
/** The ops that change a box at once when no capture waits. */
const MOVES_BOX = new Set<string>(['c.centred', 'c.class', 'c.style', 'c.move'])
/** The ops after which a held size may be at home at once. */
const SNAPS = new Set<string>([
    'c.resize',
    'c.bare',
    'key',
    'reduced',
    'mode',
    'hide',
])
/** A landing's target origin moved by less is the same target (§5.7 on the origin track). */
const LANDING_ORIGIN_TOL = 0.01
/** Measurement switch: every drawn velocity from the painted-frame finite difference. */
const FD_ONLY =
    typeof process !== 'undefined' && process.env.ANI_SEQUENCE_FD === '1'

const ORIGIN_TOL = 1
const I2_FRAMES = 3

export const MOTION: Readonly<Record<'K1' | 'K2' | 'K3' | 'K4', MotionSpec>> = {
    K1: { type: 'timing', duration: 0.3, timing: timing.linear() },
    K2: { type: 'timing', duration: 0.3, timing: timing.linear() },
    K3: { type: 'spring', duration: 0.4, bounce: 0 },
    K4: { type: 'timing', duration: 0.25, timing: timing.linear() },
}

/** ARCHITECTURE §7.5's paint-only longhands (a test-side copy for I7b). */
const PAINT = new Set([
    'transform',
    'translate',
    'scale',
    'rotate',
    'opacity',
    'filter',
    'backdrop-filter',
    'box-shadow',
    'color',
    'visibility',
    'z-index',
    'will-change',
    'overflow-anchor',
    'view-transition-name',
    'clip-path',
])
const isPaint = (longhand: string) =>
    PAINT.has(longhand) ||
    longhand.startsWith('border-') ||
    longhand.startsWith('background-') ||
    longhand.startsWith('-webkit-')

interface Item {
    readonly name: string
    readonly spec: PSpec
    readonly el: HTMLElement
    /** The author's declarations alone, on a detached element (I5). */
    readonly shadow: HTMLElement
    w: number
    h: number
    centred: boolean
    tall: boolean
    filter: number
    remove: (() => void) | null
    presence: PresenceHandle | null
    exited: boolean
    /** The view-space layout box the executor last placed. */
    layout: Box
}

interface Drive {
    readonly name: string
    readonly handle: LayoutDriveHandle
    readonly origin: { x: number; y: number }
    offset: { x: number; y: number }
    /** `held` | `terminal` (any terminal state) | `invalidated` (exactly). */
    expect: 'held' | 'terminal' | 'invalidated'
    /** Clock ms by which a landing must have ended. */
    deadline: number
    /** The frame count at the release (a landing released in this task is live). */
    releasedFrame: number
    /**
     * The release had somewhere to go: an origin away from A's or a velocity.
     * A zero-distance, zero-velocity release or cancel lands at once.
     */
    releasedMoving: boolean
    /**
     * The completion resolved `'ended'` in the release's own task: there was
     * nothing to land, and the node is at rest from that task on (§5.10). Or it
     * ended since, and a later flush moved it again.
     */
    landed: boolean
    /** Taken from a landing that a frame drew: it may have run until then. */
    caughtLanding: boolean
}

interface Check {
    readonly name: string
    seg: Segment
    /**
     * What is right as well: a commit that moves a parent and leaves its
     * child's A where it was keeps the child's track, or, where the parent is
     * drawn scaled, plans it again from what is drawn (§5.7 path 3, J-032).
     * The first frame after the page hid is another such case.
     */
    or?: Segment | undefined
    readonly from: number
    frames: number
    readonly label: string
    /** Origin only: the size channels keep their own track (§5.10 release). */
    readonly originOnly?: boolean
}

const fmt = (v: number) => (v === 0 ? '0' : `${v}px`)

/**
 * A presence handle's own animated declarations: presence never restores the
 * values it animates (the element is the caller's), so I5 judges the layout
 * engine's restore with them set aside.
 */
const PRESENCE_LONGHANDS = new Set(['opacity', 'outline-offset'])

/** `cssText` without the presence-animated longhands (I5). */
function authoredText(el: HTMLElement): string {
    const s = el.style
    const parts: string[] = []
    for (let i = 0; i < s.length; i++) {
        const name = s.item(i)
        if (PRESENCE_LONGHANDS.has(name)) continue
        const priority = s.getPropertyPriority(name)
        parts.push(
            `${name}: ${s.getPropertyValue(name)}${priority ? ` !${priority}` : ''};`
        )
    }
    return parts.join(' ')
}

const DRAW = ({ lift, ...rest }: { lift?: number }) =>
    lift === undefined ? rest : { 'outline-offset': `${lift}px` }

function hash(text: string): string {
    let h = 0x811c9dc5
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i)
        h = Math.imul(h, 0x01000193)
    }
    return (h >>> 0).toString(16)
}

/** One detached document per page for the authored-style shadows (I5). */
const shadowDocs = new WeakMap<Document, Document>()

const r6 = (v: number) => Math.round(v * 1e6) / 1e6
const centre = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })
/** The scope's default `threshold` (§5.1; the scenes set none). */
const THRESHOLD = 1
/** Up to this rate, px/s, a drawn box is at rest (§4.5). */
const STILL = 1e-3
/** §5.7's `moved` distance at a centred origin: its origin and size channels. */
const channelDistance = (a: Box, b: Box) =>
    Math.max(
        Math.abs(a.x + a.w / 2 - (b.x + b.w / 2)),
        Math.abs(a.y + a.h / 2 - (b.y + b.h / 2)),
        Math.abs(a.w - b.w),
        Math.abs(a.h - b.h)
    )
const diff = (a: Box, b: Box) =>
    Math.max(
        Math.abs(a.x - b.x),
        Math.abs(a.y - b.y),
        Math.abs(a.w - b.w),
        Math.abs(a.h - b.h)
    )

export async function runSequence(
    ctx: 'K1' | 'K2' | 'K3' | 'K4',
    ops: readonly Op[],
    platform: Platform,
    options: RunOptions = {}
): Promise<SequenceResult> {
    const violations: Violation[] = []
    const log: string[] = []
    const motion = MOTION[ctx]
    const world: World = createWorld(ctx)
    const mc = createManualClock()
    const root = platform.host.ownerDocument.createElement('div')
    root.setAttribute('data-seq-root', ctx)
    root.style.cssText =
        'position: relative; width: 800px; height: 600px; overflow: hidden'
    platform.host.append(root)
    platform.place(root, { x: 0, y: 0, w: 800, h: 600 })
    shadowDocs.set(
        platform.host.ownerDocument,
        shadowDocs.get(platform.host.ownerDocument) ??
            platform.host.ownerDocument.implementation.createHTMLDocument('')
    )
    const shadowDoc = shadowDocs.get(platform.host.ownerDocument)!
    const group: LayoutGroup = createLayoutGroup({
        clock: mc.clock,
        transition:
            motion.type === 'spring'
                ? ani.spring({
                      duration: motion.duration,
                      bounce: motion.bounce,
                  })
                : ani.curve({ duration: motion.duration, ease: 'linear' }),
    })
    const diagnostics: LayoutDiagnostic[] = []
    const stopDiagnostics = layoutRuntime.onDiagnostic((event) => {
        diagnostics.push(event)
    })
    platform.messages()
    const items = new Map<string, Item>()
    /** Children order per container ('' = the scene root). */
    const order = new Map<string, string[]>()
    const drives = new Map<string, Drive>()
    const segments = new Map<string, Segment>()
    const checks: Check[] = []
    /**
     * R10: held nodes resized in place since the last frame, with their layout
     * before the first such resize (the release's read adopts the CSS size).
     */
    const heldResized = new Map<string, Box>()
    let at = -1
    let lastFrame = mc.now
    let ordinaryMs = 1000 / 60
    /** The latest gap, whole or not: what the frame after a suspension is worth. */
    let latestMs = 1000 / 60
    /** The most the frame being observed gives a track that starts. */
    let frameMs = 1000 / 60
    /** How far the last frame took each size. */
    const sizeStep = new Map<string, { w: number; h: number }>()
    /** An op since that frame gave something a size at once. */
    let sizeSnaps = false
    /** A capture waits for its flush: a change now is one to play. */
    let captured = false
    /** Clock ms of the last frame. */
    let paintedAt = mc.now
    /** Whether that frame is the first after a suspension. */
    let late = false
    let whole = false
    let resumed = false
    let frames = 0
    let scaled = false
    let stop = false
    /** Last painted box per participant (the previous frame's observation). */
    const lastPainted = new Map<string, Box>()
    /**
     * The boxes of the last two drawn frames and their clock times: the
     * painted-frame velocity (design note §4: a backward finite difference of
     * painted frames, never a solver field).
     */
    let frameNow = new Map<string, Box>()
    let framePrev = new Map<string, Box>()
    let frameNowAt = Number.NaN
    let framePrevAt = Number.NaN
    /**
     * A rider of a held or landing participant (§5.10): drawn at
     * `own(t) + h(t)`, where `own` is its residual (`seg`, or its A when null)
     * and `h` the parent's painted origin minus its current rest origin.
     */
    interface Rider {
        readonly parent: string
        seg: Segment | null
        /**
         * The rider's A when the residual was planned. A track is an offset
         * from A: an uncaptured re-layout of a held subtree moves A under it
         * (no flush re-plans it), so the residual is drawn about the current A.
         */
        readonly target: Box
        readonly label: string
    }
    const riders = new Map<string, Rider>()

    const fail = (invariant: string, subject: string, detail: string) => {
        violations.push({ invariant, subject, at, detail })
        if (options.firstOnly) stop = true
    }

    // ── scene ────────────────────────────────────────────────────────────
    // the crossfade owns opacity and layout owns translate: a paint-only key
    // keeps the presence off both (G2)
    const presenceMotion: PresenceMotion =
        ctx === 'K3'
            ? { enter: { lift: 0 }, exit: { lift: 1 } }
            : { enter: { opacity: 1 }, exit: { opacity: 0 } }
    const presenceWay = ani.curve({
        duration: ctx === 'K3' ? 0.01 : 0.2,
        ease: 'linear',
    })

    const containerOf = (item: Item): HTMLElement =>
        item.spec.parent ? items.get(item.spec.parent)!.el : root

    function computeLayout(): Map<string, Box> {
        const out = new Map<string, Box>()
        const visit = (
            container: string,
            origin: { x: number; y: number },
            cw: number
        ) => {
            let y = 0
            for (const name of order.get(container) ?? []) {
                const item = items.get(name)
                const p = world.ps.get(name)
                if (!item || !p?.connected) continue
                if (p.departing) {
                    out.set(name, item.layout)
                    visitChildren(item, item.layout)
                    continue
                }
                const h = item.tall ? item.h + 30 : item.h
                const x = item.centred ? (cw - item.w) / 2 : 0
                const box = { x: origin.x + x, y: origin.y + y, w: item.w, h }
                out.set(name, box)
                y += h + 10
                visitChildren(item, box)
            }
        }
        const visitChildren = (item: Item, box: Box) => {
            if (order.has(item.name))
                visit(item.name, { x: box.x, y: box.y }, item.w)
        }
        visit('', { x: 0, y: 0 }, 800)
        return out
    }

    function styleText(item: Item, box: Box, parent: Box | null): string {
        const lx = box.x - (parent?.x ?? 0)
        const ly = box.y - (parent?.y ?? 0)
        return `position:absolute;box-sizing:border-box;transform-origin:50% 50%;left:${fmt(lx)};top:${fmt(ly)};width:${box.w}px;height:${box.h}px`
    }

    /** Writes the layout as authored styles (inside a commit) and places it. */
    function relayout(): void {
        const boxes = computeLayout()
        for (const [name, box] of boxes) {
            const item = items.get(name)!
            const parent = item.spec.parent
                ? (boxes.get(item.spec.parent) ?? null)
                : null
            const lx = `${box.x - (parent?.x ?? 0)}px`
            const ly = `${box.y - (parent?.y ?? 0)}px`
            for (const target of [item.el, item.shadow]) {
                if (target.style.left !== lx) target.style.left = lx
                if (target.style.top !== ly) target.style.top = ly
                if (target.style.width !== `${box.w}px`)
                    target.style.width = `${box.w}px`
                if (target.style.height !== `${box.h}px`)
                    target.style.height = `${box.h}px`
            }
            item.layout = box
            platform.place(item.el, box)
        }
    }

    function create(spec: PSpec, initial: Box, parentBox: Box | null): Item {
        const el = root.ownerDocument.createElement('div')
        el.setAttribute('data-seq', spec.name)
        // server-serialized form (no spaces, unitless zero): an owned write
        // re-serializes it (L4)
        const text = styleText({ spec } as Item, initial, parentBox)
        el.setAttribute('style', text)
        const shadow = shadowDoc.createElement('div')
        shadow.setAttribute('style', text)
        const item: Item = {
            name: spec.name,
            spec,
            el,
            shadow,
            w: spec.w,
            h: spec.h,
            centred: spec.centred ?? false,
            tall: false,
            filter: 0,
            remove: null,
            presence: null,
            exited: false,
            layout: initial,
        }
        items.set(spec.name, item)
        const key = spec.parent ?? ''
        if (!order.has(key)) order.set(key, [])
        order.get(key)!.push(spec.name)
        return item
    }

    function register(item: Item): void {
        const options = item.spec.layoutId
            ? { layoutId: item.spec.layoutId, radius: false }
            : { radius: false }
        item.remove = group.add(item.el, options)
        if (item.spec.presence) {
            item.presence = createPresence(item.el, presenceMotion, {
                transition: presenceWay,
                clock: mc.clock,
                maxExit: Infinity,
                render: DRAW,
            })
        }
    }

    /** Mounts `specs` (a commit): elements, styles, placement, registration. */
    function mount(specs: readonly PSpec[]): Item[] {
        const made: Item[] = []
        for (const spec of specs) {
            const item = create(
                spec,
                { x: 0, y: 0, w: spec.w, h: spec.h },
                null
            )
            made.push(item)
        }
        const boxes = computeLayout()
        for (const item of made) {
            const box = boxes.get(item.name)!
            const parentBox = item.spec.parent
                ? boxes.get(item.spec.parent)!
                : null
            const text = styleText(item, box, parentBox)
            item.el.setAttribute('style', text)
            item.shadow.setAttribute('style', text)
            item.layout = box
            const container = containerOf(item)
            container.append(item.el)
            platform.place(item.el, box)
        }
        for (const item of made) register(item)
        return made
    }

    // ── observation ──────────────────────────────────────────────────────
    /** I7: the events each op must produce, predicted from the model (design note §4). */
    const ledger = new EventLedger()
    /** The scene root was scaled when the open capture read it. */
    let scaledAtCapture = false
    /** Participants whose ANI_DEV_LAYOUT_UNSUPPORTED printed (once per element), or may have. */
    const warnedUnsupported = new Set<string>()
    const maybeWarnedUnsupported = new Set<string>()

    function drainEvents(context: string): void {
        const messages = platform.messages()
        for (const message of messages) log.push(`warn ${message.slice(0, 60)}`)
        const observed: { code: string; subject: string }[] = []
        for (const event of diagnostics.splice(0)) {
            const subject = event.element?.getAttribute('data-seq') ?? '-'
            log.push(`diag ${event.code} ${subject}`)
            if (
                event.code === 'capture-less-flush' ||
                event.code === 'capture-aged'
            )
                fail('I4', subject, `${context}: ${event.code}`)
            if (event.error) {
                // an abort: never predicted, reported with its stack
                fail(
                    'I7',
                    subject,
                    `${context}: diagnostic ${event.code} (${String(event.error).slice(0, 200)} ${String(
                        (event.error as Error)?.stack ?? ''
                    )
                        .split('\n')
                        .filter(
                            (l) =>
                                /scope(\.ts|\/)/.test(l) ||
                                l.includes('solve') ||
                                l.includes('plan')
                        )
                        .slice(0, 6)
                        .join(' | ')})`
                )
                continue
            }
            observed.push({ code: event.code, subject })
        }
        for (const failure of ledger.settle(messages, observed))
            fail('I7', failure.subject, `${context}: ${failure.detail}`)
    }

    function styleMap(el: HTMLElement): Map<string, string> {
        const out = new Map<string, string>()
        const s = el.style
        for (let i = 0; i < s.length; i++) {
            const name = s.item(i)
            out.set(
                name,
                `${s.getPropertyValue(name)}!${s.getPropertyPriority(name)}`
            )
        }
        return out
    }

    function snapshotStyles(): Map<string, Map<string, string>> {
        const out = new Map<string, Map<string, string>>()
        for (const item of items.values()) out.set(item.name, styleMap(item.el))
        return out
    }

    /** Whether Ani changed a layout-affecting longhand between two snapshots. */
    function nonPaintChanged(
        before: Map<string, Map<string, string>>,
        after: Map<string, Map<string, string>>
    ): boolean {
        for (const [name, now] of after) {
            const was = before.get(name) ?? new Map()
            for (const [k, v] of now)
                if (was.get(k) !== v && !isPaint(k)) return true
            for (const k of was.keys())
                if (!now.has(k) && !isPaint(k)) return true
        }
        return false
    }

    const visible = (item: Item) =>
        item.el.isConnected && platform.alpha(item.el, root) > 0.001

    function observeFrame(): void {
        frames += 1
        heldResized.clear()
        const now = mc.now
        const painted = new Map<string, Box>()
        for (const item of items.values())
            if (item.el.isConnected)
                painted.set(item.name, platform.painted(item.el, root))
        const line: string[] = [`f ${r6(now)}`]
        for (const [name, box] of painted)
            line.push(
                `${name}:${r6(box.x)},${r6(box.y)},${r6(box.w)},${r6(box.h)},${r6(platform.alpha(items.get(name)!.el, root))}`
            )
        line.push(`holds ${group.stats.holds} tracks ${group.stats.tracks}`)
        log.push(line.join(' '))
        const animate =
            world.mode === 'animate' && !world.reduced && !world.hidden

        // I8: a held node is drawn at take + offset, at its presented size;
        // a resting rider keeps its layout offset from its held parent
        for (const drive of drives.values()) {
            const p = world.ps.get(drive.name)!
            if (p.hold !== 'held' || drive.expect !== 'held' || !animate)
                continue
            if (bareStale.has(drive.name)) continue
            const item = items.get(drive.name)!
            const box = painted.get(drive.name)
            if (!box) continue
            const o = centre(box)
            const want = {
                x: drive.origin.x + drive.offset.x,
                y: drive.origin.y + drive.offset.y,
            }
            const e = Math.max(Math.abs(o.x - want.x), Math.abs(o.y - want.y))
            if (!(e <= ORIGIN_TOL))
                fail('I8', drive.name, `held origin off by ${e.toFixed(3)} px`)
            // size channels keep a running track through the take (§5.10)
            const se =
                now <= (busyUntil.get(drive.name) ?? 0)
                    ? 0
                    : Math.max(
                          Math.abs(box.w - item.layout.w),
                          Math.abs(box.h - item.layout.h)
                      )
            if (!(se <= TOL))
                fail(
                    'I8',
                    drive.name,
                    `held size ${box.w.toFixed(2)}×${box.h.toFixed(2)} ≠ presented ${item.layout.w}×${item.layout.h}`
                )
        }

        // I8: nor does its size jump home, held or landing: one that is far
        // from its own goes on at the rate it had
        for (const [name, box] of painted) {
            const was = lastPainted.get(name)
            if (!was) continue
            const step = { w: box.w - was.w, h: box.h - was.h }
            const before = sizeStep.get(name)
            sizeStep.set(name, step)
            const hold = world.ps.get(name)!.hold
            const { layout } = items.get(name)!
            if (
                !animate ||
                !(
                    hold === 'held' ||
                    (hold === 'landing' && landingLive(name))
                ) ||
                now - paintedAt > 17 ||
                sizeSnaps
            )
                continue
            for (const side of ['w', 'h'] as const) {
                const far = Math.abs(was[side] - layout[side])
                const moved = Math.abs(step[side])
                // one that is home already stays there in the hand, but for
                // what the speed it came with takes it past
                if (
                    hold === 'held' &&
                    far <= TOL &&
                    Math.abs(box[side] - layout[side]) > TOL &&
                    moved > 3 * Math.abs(before?.[side] ?? 0)
                )
                    fail(
                        'I8',
                        name,
                        `held ${side} left home ${layout[side]} for ${box[side].toFixed(2)}`
                    )
                if (
                    far > 5 &&
                    // a duration that is nearly over, or one that starts
                    // from rest, may take more of the way than this
                    moved > far * (before ? 0.4 : 0.7) &&
                    moved > 3 * Math.abs(before?.[side] ?? 0)
                )
                    fail(
                        'I8',
                        name,
                        `held ${side} jumped from ${was[side].toFixed(2)} to ${box[side].toFixed(2)}, home at ${layout[side]}`
                    )
            }
        }
        sizeSnaps = false

        // I8 / I2 (§5.10): every rider of a held or landing parent paints at
        // its residual plus the parent's common displacement h, every frame
        for (const [name, rider] of [...riders]) {
            const box = painted.get(name)
            const parent = items.get(rider.parent)
            const pb = parent ? painted.get(rider.parent) : undefined
            const it = items.get(name)
            const rp = world.ps.get(name)
            if (
                !box ||
                !pb ||
                !parent ||
                !it ||
                !animate ||
                !rp?.connected ||
                rp.departing
            ) {
                riders.delete(name)
                continue
            }
            if (rider.seg) firstFrame(rider.seg, now, frameMs, late)
            // a contract miss (c.bare) leaves its track aimed at the old A
            // until the next flush: no geometry is owed for it until then
            if (bareStale.has(name)) continue
            const hx = centre(pb).x - centre(parent.layout).x
            const hy = centre(pb).y - centre(parent.layout).y
            const L = it.layout
            const r = rider.seg ? predict(rider.seg, now) : rider.target
            const own = {
                x: r.x + L.x - rider.target.x,
                y: r.y + L.y - rider.target.y,
                w: r.w + L.w - rider.target.w,
                h: r.h + L.h - rider.target.h,
            }
            const want = { x: own.x + hx, y: own.y + hy, w: own.w, h: own.h }
            const e = diff(box, want)
            if (!(e <= TOL)) {
                const held = world.ps.get(rider.parent)?.hold === 'held'
                fail(
                    held ? 'I8' : 'I2',
                    name,
                    `${rider.label}: rider off residual + h by ${e.toFixed(3)} px (got ${box.x.toFixed(2)},${box.y.toFixed(2)} ${box.w.toFixed(2)}×${box.h.toFixed(2)} want ${want.x.toFixed(2)},${want.y.toFixed(2)} ${want.w.toFixed(2)}×${want.h.toFixed(2)}, h ${hx.toFixed(2)},${hy.toFixed(2)})`
                )
            }
            if (rider.seg && !running(rider.seg, now)) rider.seg = null
            // settled: no residual and no displacement left, nothing held
            if (
                !rider.seg &&
                Math.abs(hx) < 1e-6 &&
                Math.abs(hy) < 1e-6 &&
                world.ps.get(rider.parent)?.hold !== 'held'
            )
                riders.delete(name)
        }

        // I2: the first frames after a re-plan follow the oracle
        // (a clock that idled and started again inside an op has forgotten
        // that the page hid: either is right)
        if (late)
            for (const check of checks)
                if (!check.seg.started && !check.or) {
                    check.or = { ...check.seg }
                    firstFrame(check.or, now, ordinaryMs)
                }
        for (const seg of segments.values()) firstFrame(seg, now, frameMs, late)
        for (const check of checks) {
            firstFrame(check.seg, now, frameMs, late)
            if (check.or) firstFrame(check.or, now, frameMs, late)
        }
        // the oracle keeps a segment only while it matches the drawn boxes:
        // its velocity seeds a later re-plan only when it is still true
        for (const [name, seg] of [...segments]) {
            const box = painted.get(name)
            const want = box ? predict(seg, now) : null
            if (
                !box ||
                !want ||
                !animate ||
                Math.max(
                    Math.abs(centre(box).x - centre(want).x),
                    Math.abs(centre(box).y - centre(want).y)
                ) > TOL
            ) {
                segments.delete(name)
            }
        }
        for (let i = checks.length - 1; i >= 0; i--) {
            const check = checks[i]!
            const box = painted.get(check.name)
            if (!box || !animate) {
                checks.splice(i, 1)
                continue
            }
            const off = (want: Box) =>
                check.originOnly
                    ? Math.max(
                          Math.abs(centre(box).x - centre(want).x),
                          Math.abs(centre(box).y - centre(want).y)
                      )
                    : diff(box, want)
            if (check.or) {
                const other = off(predict(check.or, now))
                if (off(predict(check.seg, now)) > TOL) {
                    // it was the other one
                    check.seg = check.or
                    segments.set(check.name, check.or)
                    check.or = undefined
                } else if (other > TOL) check.or = undefined
            }
            const want = predict(check.seg, now)
            const e = off(want)
            if (!(e <= TOL))
                fail(
                    'I2',
                    check.name,
                    `${check.label}: frame ${check.frames + 1} off the oracle by ${e.toFixed(3)} px (got ${box.x.toFixed(2)},${box.y.toFixed(2)} ${box.w.toFixed(2)}×${box.h.toFixed(2)} want ${want.x.toFixed(2)},${want.y.toFixed(2)} ${want.w.toFixed(2)}×${want.h.toFixed(2)})`
                )
            check.frames += 1
            if (check.frames >= I2_FRAMES) checks.splice(i, 1)
        }

        // I1 and I3 per layoutId
        const ids = new Set<string>()
        for (const item of items.values())
            if (item.spec.layoutId) ids.add(item.spec.layoutId)
        for (const id of ids) {
            const members = [...items.values()].filter(
                (item) => item.spec.layoutId === id && item.el.isConnected
            )
            const leads = members.filter(
                (item) => !world.ps.get(item.name)!.departing
            )
            const shown = leads.filter(visible)
            if (shown.length > 1)
                fail(
                    'I3',
                    id,
                    `${shown.length} visible non-followers: ${shown.map((i) => i.name).join(',')}`
                )
            const lead = leads[0]
            if (!lead || !animate) continue
            const lb = painted.get(lead.name)
            if (!lb) continue
            for (const follower of members) {
                if (follower === lead || !visible(follower)) continue
                if (!world.ps.get(follower.name)!.departing) continue
                // a handoff flushed under the kill switch snaps and pairs nothing
                if (snapDeparted.has(follower.name)) continue
                const fb = painted.get(follower.name)!
                const aL = platform.alpha(lead.el, root)
                const aF = platform.alpha(follower.el, root)
                const offset = diff(fb, lb)
                if (!(offset <= TOL))
                    fail(
                        'I1',
                        follower.name,
                        `follower drawn ${offset.toFixed(2)} px off its lead ${lead.name}`
                    )
                const coverage = 1 - (1 - aL) * (1 - aF)
                if (!(coverage >= 0.99))
                    fail(
                        'I1',
                        lead.name,
                        `shared-pair coverage ${coverage.toFixed(3)}`
                    )
            }
        }

        // I6: hold states and the hold count
        let bound = 0
        for (const drive of drives.values()) {
            const state = drive.handle.state
            if (drive.expect === 'held') {
                bound += 1
                if (state !== 'held')
                    fail('I6', drive.name, `handle ${state}, model held`)
            } else if (drive.expect === 'invalidated') {
                if (state !== 'invalidated')
                    fail('I6', drive.name, `handle ${state}, model invalidated`)
            } else {
                if (state === 'held')
                    fail(
                        'I6',
                        drive.name,
                        'handle still held after its terminal op'
                    )
                // a landing outlives its own way home while a child's
                // residual still rides it (§5.10)
                const ridden = [...items.values()].some(
                    (it) =>
                        it.spec.parent === drive.name &&
                        now <= (busyUntil.get(it.name) ?? 0)
                )
                if (now <= drive.deadline || ridden) bound += 1
            }
        }
        if (group.stats.holds > bound)
            fail(
                'I6',
                '-',
                `stats.holds ${group.stats.holds} > live and landing holds ${bound}`
            )
        for (const [name, box] of painted) lastPainted.set(name, box)
        paintedAt = now
        framePrev = frameNow
        framePrevAt = frameNowAt
        frameNow = painted
        frameNowAt = now
    }

    /** The painted-frame velocity of `name` (px/s per field; 0 without two frames). */
    function paintedVelocity(name: string): Box {
        const a = framePrev.get(name)
        const b = frameNow.get(name)
        const dt = (frameNowAt - framePrevAt) / 1000
        if (!a || !b || !(dt > 0)) return { x: 0, y: 0, w: 0, h: 0 }
        return {
            x: (b.x - a.x) / dt,
            y: (b.y - a.y) / dt,
            w: (b.w - a.w) / dt,
            h: (b.h - a.h) / dt,
        }
    }

    const speed = (v: Box) =>
        Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.w), Math.abs(v.h))

    /**
     * The drawn velocity of `name` at the last painted frame, or null when the
     * oracle does not know its motion. Where it holds a segment that every
     * painted frame since its plan has matched (I2 deletes one that misses),
     * its analytic derivative (an undrawn one: its planned velocity); a
     * rider's is its residual's plus its parent's drawn origin velocity ḣ
     * (§5.10); a held origin is still between moves; a node with no segment
     * that no unplanned track may move (not busy) is at rest. A node whose
     * track the oracle did not plan (a contract miss, a policy change, a
     * layoutKey change) is unknown. `ANI_SEQUENCE_FD=1` replaces every known
     * velocity by the painted-frame finite difference (the measurement behind
     * this rule, cp2_fix_J001_fd.log).
     */
    function drawnVelocity(name: string): Box | null {
        const zero = { x: 0, y: 0, w: 0, h: 0 }
        const known = ((): Box | null => {
            const rider = riders.get(name)
            if (rider) {
                const r = rider.seg
                    ? rider.seg.started
                        ? running(rider.seg, lastFrame)
                            ? velocityAt(rider.seg, lastFrame)
                            : zero
                        : (rider.seg.spec.velocity ?? zero)
                    : zero
                const hv = drawnOriginVelocity(rider.parent)
                if (!hv) return null
                return { x: r.x + hv.x, y: r.y + hv.y, w: r.w, h: r.h }
            }
            // a participant under a held or landing parent with no rider record
            // moves with h, by a residual the oracle did not plan
            const above = items.get(name)?.spec.parent
            if (
                above &&
                (world.ps.get(above)?.hold === 'held' ||
                    (world.ps.get(above)?.hold === 'landing' &&
                        landingLive(above)))
            )
                return null
            const seg = segments.get(name)
            if (seg)
                return seg.started
                    ? running(seg, lastFrame)
                        ? velocityAt(seg, lastFrame)
                        : zero
                    : (seg.spec.velocity ?? zero)
            const d = drives.get(name)
            if (d?.expect === 'held' && world.ps.get(name)?.hold === 'held') {
                // the held origin stays between moves; a size continuation
                // under it is not the oracle's to know
                if (mc.now <= (busyUntil.get(name) ?? 0)) return null
                return zero
            }
            if (mc.now <= (busyUntil.get(name) ?? 0)) return null
            return zero
        })()
        if (FD_ONLY && known) return paintedVelocity(name)
        return known
    }

    /** Whether a track or residual the oracle planned for `name` still runs. */
    function ownRuns(name: string): boolean {
        const rider = riders.get(name)
        const seg = rider ? rider.seg : segments.get(name)
        return seg != null && (!seg.started || running(seg, lastFrame))
    }

    function drawnOriginVelocity(
        name: string
    ): { x: number; y: number } | null {
        const v = drawnVelocity(name)
        return v ? { x: v.x + 0.5 * v.w, y: v.y + 0.5 * v.h } : null
    }

    /**
     * Whether `name`'s landing still runs (its riders ride h): released, not
     * landed at once, and its origin track not settled (or, with no oracle
     * segment, its last painted origin still away from its A).
     */
    function landingLive(name: string): boolean {
        const d = drives.get(name)
        if (!d || d.expect !== 'terminal' || d.landed) return false
        const seg = segments.get(name)
        if (seg) return !seg.started || running(seg, lastFrame)
        const it = items.get(name)
        const last = lastPainted.get(name)
        if (!it || !last) return false
        return (
            Math.max(
                Math.abs(centre(last).x - centre(it.layout).x),
                Math.abs(centre(last).y - centre(it.layout).y)
            ) > 1e-3
        )
    }

    /**
     * Plans `rider`'s residual under its held or landing `parent` (§5.10): from
     * `(drawn − h(t_k), v − ḣ(t_k))` toward its A, h and ḣ from the parent's
     * painted origin and its painted-frame velocity (its rest origin is fixed
     * between flushes). At a take, a rider with no track gets one only when the
     * take would displace it by `threshold` or more (a counter-projected child
     * of a flying parent, drawn at its A and not at A + h); else its residual is
     * A. A moving rider continues the last painted
     * frame's time (§4.5); one at rest starts at the flush.
     */
    function planResidual(
        rider: Item,
        parent: Item,
        drawn: Box,
        parentDrawn: Box,
        at: 'take' | 'flush',
        // the drawn velocities just before the event (a take forgets the
        // subtree's segments, so it measures them first)
        v: Box | null = drawnVelocity(rider.name),
        hv: { x: number; y: number } | null = drawnOriginVelocity(parent.name),
        // a take: whether the rider's own track or residual runs
        tracked = false
    ): void {
        // a rider or parent whose motion the oracle does not know: no residual
        if (!v || !hv) {
            riders.delete(rider.name)
            busyUntil.set(rider.name, mc.now + 2000)
            return
        }
        const hx = centre(parentDrawn).x - centre(parent.layout).x
        const hy = centre(parentDrawn).y - centre(parent.layout).y
        const start = {
            x: drawn.x - hx,
            y: drawn.y - hy,
            w: drawn.w,
            h: drawn.h,
        }
        const rv = { x: v.x - hv.x, y: v.y - hv.y, w: v.w, h: v.h }
        segments.delete(rider.name)
        for (let i = checks.length - 1; i >= 0; i--)
            if (checks[i]!.name === rider.name) checks.splice(i, 1)
        const prior = riders.get(rider.name)?.seg
        if (at === 'flush' && prior && !prior.started) {
            // no frame has drawn the residual: the re-plan keeps its start
            // state and its time origin (§4.5, two flushes in one frame)
            riders.set(rider.name, {
                parent: parent.name,
                seg: segment(
                    motion,
                    start,
                    rider.layout,
                    prior.spec.velocity,
                    prior.t0,
                    prior.cap
                ),
                target: rider.layout,
                label: `${at} ${parent.name}: rider ${rider.name} residual (undrawn)`,
            })
            return
        }
        if (
            at === 'take' &&
            !tracked &&
            channelDistance(start, rider.layout) < THRESHOLD
        ) {
            riders.set(rider.name, {
                parent: parent.name,
                seg: null,
                target: rider.layout,
                label: `take ${parent.name}: rider ${rider.name} at A`,
            })
            return
        }
        const moving = speed(rv) > STILL
        // §5.7 on the residual: at a flush a rider with no running residual
        // re-plans only when its (B − h) is at least `threshold` from its A;
        // below it, it rides h at A (the engine's sub-threshold rule; real
        // layout's sub-px rounding reaches it, K2 seed 97 on WebKit)
        const priorRuns =
            prior != null && (!prior.started || running(prior, lastFrame))
        if (
            (!moving && diff(start, rider.layout) < 1e-6) ||
            (at === 'flush' &&
                !priorRuns &&
                channelDistance(start, rider.layout) < THRESHOLD)
        ) {
            riders.set(rider.name, {
                parent: parent.name,
                seg: null,
                target: rider.layout,
                label: `${at} ${parent.name}: rider ${rider.name} at A`,
            })
            return
        }
        riders.set(rider.name, {
            parent: parent.name,
            seg: segment(
                motion,
                start,
                rider.layout,
                moving ? rv : null,
                moving ? lastFrame : mc.now,
                !moving
            ),
            target: rider.layout,
            label: `${at} ${parent.name}: rider ${rider.name} residual`,
        })
    }

    // ── ops ──────────────────────────────────────────────────────────────
    function item(name: string | undefined): Item {
        const it = name ? items.get(name) : undefined
        if (!it) throw new Error(`no item ${name}`)
        return it
    }

    /** Snapshot of layout boxes before a commit (for I2 re-plans). */
    let commitBefore: Map<string, Box> | null = null
    let capturePainted: Map<string, Box> | null = null
    /** Clock ms until which a participant's own track may run (I8 riders). */
    const busyUntil = new Map<string, number>()
    /** The frame count at the flush that last wrote a held participant's pose. */
    const flushedAt = new Map<string, number>()
    /** Until when size channels that were planned on a landing may run. */
    const sizing = new Map<string, number>()

    function landingDeadline(
        name: string,
        v: { x: number; y: number }
    ): number {
        const it = items.get(name)!
        const from = lastPainted.get(name) ?? heldResized.get(name) ?? it.layout
        const dist = Math.max(
            Math.abs(centre(from).x - centre(it.layout).x),
            Math.abs(centre(from).y - centre(it.layout).y),
            Math.abs(from.w - it.layout.w),
            Math.abs(from.h - it.layout.h)
        )
        const speed = Math.max(Math.abs(v.x), Math.abs(v.y))
        const seconds =
            motion.type === 'spring'
                ? settleOracle(
                      motion.duration,
                      motion.bounce,
                      dist + 1,
                      speed,
                      0.01,
                      0.1
                  )
                : motion.duration
        return mc.now + seconds * 1000 * 1.25 + 100
    }

    function removeExited(): void {
        for (const it of [...items.values()]) {
            if (!it.exited || !it.el.isConnected) continue
            it.remove?.()
            it.presence?.dispose()
            it.el.remove()
            for (const child of items.values())
                if (child.spec.parent === it.name) {
                    child.remove?.()
                    world.ps.get(child.name)!.connected = false
                }
            world.ps.get(it.name)!.connected = false
        }
    }

    /** A departing node: a handoff ends its hold `invalidated` (§5.8/§5.10); a plain exit ends it. */
    /** Old leads handed off under the kill switch: they leave unpaired. */
    const snapDeparted = new Set<string>()

    function departs(name: string, strict: boolean): void {
        const d = drives.get(name)
        if (d) d.expect = strict ? 'invalidated' : 'terminal'
        forget(name)
    }

    /** A policy or mode change: no participant's motion is known until it rests again. */
    function disturb(): void {
        segments.clear()
        riders.clear()
        checks.length = 0
        for (const it of items.values()) busyUntil.set(it.name, mc.now + 2000)
    }

    /** Drops the oracle's segments and pending checks of `name` and its subtree. */
    function forget(name: string): void {
        busyUntil.set(name, Math.max(busyUntil.get(name) ?? 0, mc.now + 2000))
        segments.delete(name)
        riders.delete(name)
        for (let i = checks.length - 1; i >= 0; i--)
            if (checks[i]!.name === name) checks.splice(i, 1)
        for (const child of items.values())
            if (child.spec.parent === name) forget(child.name)
    }

    /** Participants whose `layoutKey` changed since the last flush. */
    const keyed = new Set<string>()
    /** Participants whose c.bare has warned (§7.5 warns once per element). */
    const bareWarned = new Set<string>()
    /** Moving participants changed by c.bare since the last flush (I8 waived). */
    const bareStale = new Set<string>()
    /** The origin last painted of a hold whose release adopted a resize in place. */
    const adoptedShown = new Map<
        string,
        { readonly frames: number; readonly origin: { x: number; y: number } }
    >()
    /** Frames drawn since each take (a painted hold, §4.5). */
    const takenAt = new Map<string, number>()

    /**
     * The events a flush must report (I7), from its movers. Under the scaled
     * root a mover snaps `'unsupported'` with one `unsupported-geometry`, and
     * the element's first such snap prints one ANI_DEV_LAYOUT_UNSUPPORTED
     * (§4.2, §7.5); under the kill switch a mover reports `runtime-disabled`
     * once (§7.2). A measured node whose drawn box changed between the capture
     * and the flush is a mover: every node when the root's scale toggled in
     * between, else a node whose layout moved. A node whose `layoutKey`
     * changed is a fresh baseline and plans nothing (§4.7). Whether another
     * node plans a track (a nested node, a pair, a node a degradation meets) is
     * the planner's to decide: it may report, at most once.
     */
    function predictFlushEvents(before: Map<string, Box> | null): void {
        const connected = [...items.values()].filter((it) => it.el.isConnected)
        const scaled = world.scaled || scaledAtCapture
        const toggled = world.scaled !== scaledAtCapture
        const snap = world.mode === 'snap'
        const code = scaled ? 'unsupported-geometry' : 'runtime-disabled'
        if (!scaled && !snap) return
        let fresh = 0
        let maybe = 0
        for (const it of connected) {
            const p = world.ps.get(it.name)
            const old = before?.get(it.name)
            const measured =
                p !== undefined &&
                !p.departing &&
                old !== undefined &&
                !keyed.has(it.name)
            const moved = measured && (toggled || diff(old, it.layout) > 0.5)
            const definite =
                moved &&
                it.spec.parent === null &&
                // one cause decides the code; both are the planner's precedence
                scaled !== snap &&
                !world.reduced &&
                !world.hidden
            // one whose key changed plans nothing, but its hold or landing, and
            // one it rides, still ends at this flush
            const possible = keyed.has(it.name)
                ? drives.size > 0
                : !measured || toggled || diff(old!, it.layout) > 1e-6
            if (definite) ledger.diagnostic(code, it.name)
            else if (possible || snap) ledger.maybeDiagnostic(code, it.name)
            else continue
            if (!scaled || warnedUnsupported.has(it.name)) continue
            if (definite && !maybeWarnedUnsupported.has(it.name)) {
                fresh += 1
                warnedUnsupported.add(it.name)
            } else {
                maybe += 1
                maybeWarnedUnsupported.add(it.name)
            }
        }
        if (scaled)
            ledger.warning('ANI_DEV_LAYOUT_UNSUPPORTED', fresh, fresh + maybe)
        // under the kill switch with the scaled root, which of the two reasons
        // a mover reports is the planner's precedence: either, at most once
        if (scaled && snap)
            for (const it of connected)
                ledger.maybeDiagnostic('runtime-disabled', it.name)
    }

    async function exec(op: Op): Promise<void> {
        const [name, target, arg] = op
        const p: PModel | undefined = target ? world.ps.get(target) : undefined
        const wasHold = p?.hold
        if (!step(world, op))
            throw new Error(`disabled op ${JSON.stringify(op)}`)
        log.push(`op ${JSON.stringify(op)}`)
        switch (name) {
            case 'capture':
                capturePainted = new Map()
                for (const it of items.values())
                    if (it.el.isConnected)
                        capturePainted.set(
                            it.name,
                            platform.painted(it.el, root)
                        )
                group.capture()
                scaledAtCapture = world.scaled
                commitBefore = new Map(
                    [...items].map(([n, it]) => [n, it.layout])
                )
                removeExited()
                return
            case 'flush': {
                relayout()
                predictFlushEvents(commitBefore)
                const before = commitBefore
                commitBefore = null
                const paintedNow = capturePainted ?? new Map<string, Box>()
                capturePainted = null
                platform.flushOrder?.begin([
                    root,
                    ...[...items.values()].map((it) => it.el),
                ])
                void group.flush()
                if (platform.flushOrder?.end())
                    fail(
                        'I4',
                        '-',
                        'the flush read layout after its first write (§4.3)'
                    )
                await platform.settle()
                planAfterFlush(before, paintedNow)
                bareStale.clear()
                // a flush across a scale change of the root snaps its movers
                // (§4.2): what it presents is the last thing shown, though no
                // frame has drawn since
                if (world.scaled || scaledAtCapture)
                    for (const it of items.values())
                        if (it.el.isConnected)
                            lastPainted.set(
                                it.name,
                                world.scaled
                                    ? platform.painted(it.el, root)
                                    : it.layout
                            )
                // the kill switch snaps at the flush: what is presented is the
                // new layout, though no frame has drawn since. A reduced flush
                // jumps the rest, but never a held node or its riders: the
                // flush moves A, never the held point (§5.10; 5.A ruling R5)
                if (world.mode === 'snap' || world.reduced)
                    for (const it of items.values()) {
                        const q = world.ps.get(it.name)
                        if (
                            world.mode !== 'snap' &&
                            q !== undefined &&
                            (q.hold === 'held' || heldAncestor(world, q))
                        )
                            continue
                        lastPainted.set(it.name, it.layout)
                    }
                for (const d of drives.values())
                    if (d.expect === 'terminal')
                        d.deadline = Math.max(
                            d.deadline,
                            landingDeadline(d.name, { x: 0, y: 0 })
                        )
                return
            }
            case 'c.bare': {
                // R-D: an uncaptured width change (a contract miss): the §7.5
                // check reports it once per participant, and nothing else
                const it = item(target)
                it.w =
                    it.w === it.spec.w
                        ? Math.round(it.spec.w * 0.75)
                        : it.spec.w
                // a contract miss on a moving node leaves its track aimed at
                // the old A until the next flush: no hold geometry is owed
                // for it until then (I8)
                if (mc.now <= (busyUntil.get(it.name) ?? 0))
                    bareStale.add(it.name)
                relayout()
                const busyBefore = new Map(busyUntil)
                forget(it.name)
                // it moves no node: one at rest stays at rest
                for (const q of items.values())
                    if (mc.now > (busyBefore.get(q.name) ?? 0))
                        busyUntil.set(q.name, busyBefore.get(q.name) ?? 0)
                // the DOM change is presented at once, no frame needed: a
                // leaf with no pose at its layout, one that moves or stands
                // under a moving parent at its new layout through the poses
                // last written (measured truth, §4.5)
                lastPainted.set(it.name, platform.painted(it.el, root))
                const want = bareWarned.has(it.name) ? 0 : 1
                bareWarned.add(it.name)
                await platform.settle()
                let count = 0
                for (const message of platform.messages()) {
                    log.push(`warn ${message.slice(0, 60)}`)
                    if (message.includes('ANI_DEV_LAYOUT_UNCAPTURED'))
                        count += 1
                    else
                        fail(
                            'I7',
                            '-',
                            `c.bare: warning ${message.slice(0, 160)}`
                        )
                }
                if (count !== want)
                    fail(
                        'I7',
                        it.name,
                        `c.bare: ${count} ANI_DEV_LAYOUT_UNCAPTURED, the model predicts ${want}`
                    )
                return
            }
            case 'c.style': {
                const it = item(target)
                it.filter = (it.filter + 1) % 3
                const value = it.filter === 0 ? '' : `blur(${it.filter}px)`
                it.el.style.filter = value
                it.shadow.style.filter = value
                return
            }
            case 'c.class': {
                const it = item(target)
                it.tall = !it.tall
                it.el.classList.toggle('seq-tall', it.tall)
                it.shadow.classList.toggle('seq-tall', it.tall)
                return
            }
            case 'c.resize': {
                const it = item(target)
                it.w =
                    it.w === it.spec.w
                        ? Math.round(it.spec.w * 0.75)
                        : it.spec.w
                if (wasHold === 'held') {
                    // a bare in-place resize of a held node: the hold reads it (§5.10)
                    if (!heldResized.has(it.name))
                        heldResized.set(it.name, it.layout)
                    relayout()
                }
                return
            }
            case 'c.centred': {
                const it = item(target)
                it.centred = !it.centred
                it.w =
                    it.w === it.spec.w ? Math.round(it.spec.w * 0.6) : it.spec.w
                if (wasHold === 'held') {
                    // a held node's own centred resize, read into the hold
                    // every frame (§5.10, L-DRIVE-GESTURE): no height change,
                    // so no other participant moves
                    if (!heldResized.has(it.name))
                        heldResized.set(it.name, it.layout)
                    relayout()
                    return
                }
                it.h = it.h === it.spec.h ? it.spec.h + 20 : it.spec.h
                return
            }
            case 'c.move': {
                const it = item(target)
                const list = order.get(it.spec.parent ?? '')!
                list.splice(list.indexOf(it.name), 1)
                list.push(it.name)
                return
            }
            case 'take': {
                const it = item(target)
                const box = platform.painted(it.el, root)
                // one that a flush moved with its pointer is taken from there
                if (flushedAt.get(it.name) === frames)
                    lastPainted.set(it.name, box)
                const handle = group.take(it.el)
                // I8 (§5.10): the handle's velocity is the drawn origin's, the
                // box rate with the size rate at the origin fraction (50 %)
                const own = segments.get(it.name)
                if (
                    world.mode === 'animate' &&
                    !world.reduced &&
                    !world.hidden &&
                    own?.started &&
                    running(own, lastFrame) &&
                    handle.state === 'held'
                ) {
                    const bv =
                        drawnVelocity(it.name) ?? velocityAt(own, lastFrame)
                    const want = { x: bv.x + 0.5 * bv.w, y: bv.y + 0.5 * bv.h }
                    const e = Math.max(
                        Math.abs(handle.velocity.x - want.x),
                        Math.abs(handle.velocity.y - want.y)
                    )
                    if (!(e <= 2 + 0.03 * Math.hypot(want.x, want.y)))
                        fail(
                            'I8',
                            it.name,
                            `take velocity (${handle.velocity.x.toFixed(1)}, ${handle.velocity.y.toFixed(1)}) ≠ drawn origin velocity (${want.x.toFixed(1)}, ${want.y.toFixed(1)}) px/s`
                        )
                }
                // a take ends the node's oracle segments, but its size channels
                // run on only if a track was running (busy from its re-plan):
                // a node taken at rest is drawn at its presented size (I8)
                // §5.10 at take: the riders' drawn velocities and ḣ(t_take⁻),
                // measured before the take forgets the subtree's segments
                const takeAnimate =
                    world.mode === 'animate' && !world.reduced && !world.hidden
                const riderPlans = takeAnimate
                    ? [...items.values()]
                          .filter((child) => {
                              if (child.spec.parent !== it.name) return false
                              const cp = world.ps.get(child.name)
                              return cp?.connected === true && !cp.departing
                          })
                          .map((child) => ({
                              child,
                              drawn: platform.painted(child.el, root),
                              v: drawnVelocity(child.name),
                              runs: ownRuns(child.name),
                          }))
                    : []
                const hvTake = drawnOriginVelocity(it.name)
                const busyBefore = new Map(busyUntil)
                forget(it.name)
                // forget marked the node and its subtree busy: restore them
                for (const [n, until] of busyUntil)
                    if (until !== busyBefore.get(n))
                        busyUntil.set(n, busyBefore.get(n) ?? 0)
                // its size channels may have been planned again with its parent
                const above = it.spec.parent
                if (above !== null && above !== undefined)
                    busyUntil.set(
                        it.name,
                        Math.max(
                            busyUntil.get(it.name) ?? 0,
                            busyUntil.get(above) ?? 0
                        )
                    )
                // §4.5: a landing no frame has drawn since its release keeps the
                // painted state of the hold it came from, unless its key
                // changed: that ended it
                const caught = drives.get(it.name)
                if (
                    wasHold !== 'landing' ||
                    caught?.expect !== 'terminal' ||
                    caught.landed ||
                    caught.releasedFrame !== frames ||
                    !takenAt.has(it.name)
                )
                    takenAt.set(it.name, frames)
                const moving =
                    Math.abs(handle.velocity.x) + Math.abs(handle.velocity.y) >
                    1e-6
                if (moving) takenAt.set(it.name, frames - 1)
                drives.set(it.name, {
                    name: it.name,
                    handle,
                    origin: centre(box),
                    offset: { x: 0, y: 0 },
                    expect: world.mode === 'snap' ? 'invalidated' : 'held',
                    deadline: Number.POSITIVE_INFINITY,
                    releasedFrame: -1,
                    releasedMoving: false,
                    landed: false,
                    caughtLanding:
                        wasHold === 'landing' &&
                        caught?.expect === 'terminal' &&
                        !caught.landed &&
                        caught.releasedFrame !== frames,
                })
                // a take under the kill switch reports its element (§5.10)
                if (world.mode === 'snap')
                    ledger.diagnostic('runtime-disabled', it.name)
                // §5.10 at take: each rider's running track becomes a residual
                // from (drawn − h(t_take), drawn velocity − ḣ(t_take⁻))
                if (handle.state === 'held')
                    for (const plan of riderPlans)
                        planResidual(
                            plan.child,
                            it,
                            plan.drawn,
                            box,
                            'take',
                            plan.v,
                            hvTake,
                            plan.runs
                        )
                return
            }
            case 'move': {
                const d = drives.get(target!)!
                const k = world.ps.get(target!)!.moves
                d.offset = { x: 7 * k, y: 4 * k * (k % 2 === 0 ? 1 : -1) }
                d.handle.move(d.offset)
                return
            }
            case 'release':
            case 'cancel': {
                const d = drives.get(target!)!
                const v =
                    name === 'cancel' ? { x: 0, y: 0 } : RELEASE_V[arg ?? 0]!
                let ended = false
                void (
                    name === 'cancel' ? d.handle.cancel() : d.handle.release(v)
                ).then((result) => {
                    ended = result === 'ended'
                })
                d.expect = 'terminal'
                d.deadline = landingDeadline(target!, v)
                d.releasedFrame = frames
                {
                    const a = centre(item(target).layout)
                    const away = Math.max(
                        Math.abs(d.origin.x + d.offset.x - a.x),
                        Math.abs(d.origin.y + d.offset.y - a.y)
                    )
                    d.releasedMoving = away > 0.5 || Math.hypot(v.x, v.y) > 0
                }
                const it = item(target)
                if (
                    world.mode === 'animate' &&
                    !world.reduced &&
                    !world.hidden &&
                    // a contract miss on a moving node is not predicted
                    // until the next flush (§11.3 I8; 5.A R1)
                    !bareStale.has(it.name)
                ) {
                    // no frame has drawn the node yet: the release starts at
                    // the take point, the origin last presented. A `move`
                    // applies at the next frame, so its offset was never on
                    // screen, nor was a pose written since or a resize in
                    // place (§5.10 release row; 5.A ruling R2)
                    const painted0 = lastPainted.get(it.name) ?? {
                        x: d.origin.x - it.layout.w / 2,
                        y: d.origin.y - it.layout.h / 2,
                        w: it.layout.w,
                        h: it.layout.h,
                    }
                    // R10: an adopted held resize in place lands at its CSS
                    // size, with no size motion; the origin stays the painted
                    // one
                    const c0 = centre(painted0)
                    const from = heldResized.has(it.name)
                        ? {
                              x: c0.x - it.layout.w / 2,
                              y: c0.y - it.layout.h / 2,
                              w: it.layout.w,
                              h: it.layout.h,
                          }
                        : painted0
                    // a painted hold continues its last frame's time; an
                    // unpainted one starts from rest at the release (§4.5)
                    const painted = frames > (takenAt.get(it.name) ?? frames)
                    if (from) {
                        const landing = (on: boolean) =>
                            segment(
                                motion,
                                from,
                                it.layout,
                                { x: v.x, y: v.y, w: 0, h: 0 },
                                on ? lastFrame : mc.now,
                                !on
                            )
                        const seg = landing(painted)
                        segments.set(it.name, seg)
                        checks.push({
                            name: it.name,
                            seg,
                            // a landing caught where it ends was painted
                            // while it ran, and its hold stays so (§4.5)
                            or:
                                !painted && d.caughtLanding
                                    ? landing(true)
                                    : undefined,
                            from: mc.now,
                            frames: 0,
                            label: `${name}(${v.x},${v.y})`,
                            originOnly: true,
                        })
                    }
                }
                // the size channels keep the track they had through the hold
                const sized = busyUntil.get(it.name) ?? 0
                if (mc.now <= sized)
                    sizing.set(
                        it.name,
                        Math.max(sized, sizing.get(it.name) ?? 0)
                    )
                // R10 (5.A ruling): the release's read adopts a held resize in
                // place, which no frame drew: from this task the node is
                // presented at its CSS box under the pose last painted (a
                // translation, and a scale while its size channels run), as a
                // c.bare's is (measured truth, §4.5). The release origin above
                // stays the painted one (§5.10)
                const shown = lastPainted.get(it.name)
                const laidOut = heldResized.get(it.name)
                if (laidOut && shown) {
                    const w = (it.layout.w * shown.w) / laidOut.w
                    const h = (it.layout.h * shown.h) / laidOut.h
                    const from = centre(laidOut)
                    const to = centre(it.layout)
                    const drawn = centre(shown)
                    adoptedShown.set(it.name, { frames, origin: drawn })
                    lastPainted.set(it.name, {
                        x: to.x + drawn.x - from.x - w / 2,
                        y: to.y + drawn.y - from.y - h / 2,
                        w,
                        h,
                    })
                }
                heldResized.delete(it.name)
                await platform.settle()
                const state = d.handle.state
                if (
                    world.mode === 'animate' &&
                    state !== (name === 'cancel' ? 'cancelled' : 'released')
                )
                    fail('I6', it.name, `${name}: handle ${state}`)
                d.landed = ended
                // a reduced 'jump' lands at once at A and restores in the
                // release task: that is what the next paint shows (§5.10
                // 'ended'; 5.A ruling R4, the F18 family)
                if (ended && world.mode === 'animate' && world.reduced)
                    lastPainted.set(it.name, it.layout)
                if (
                    ended &&
                    world.mode === 'animate' &&
                    !world.reduced &&
                    !world.hidden
                ) {
                    // nothing to land: a zero velocity with the presented
                    // origin already at A's (§5.10). The node rests at its
                    // layout from this task, restored here: that is what the
                    // next paint shows, for it and its riders
                    const from = shown
                    const a = centre(it.layout)
                    if (from) {
                        const o = centre(from)
                        const e = Math.max(
                            Math.abs(o.x - a.x),
                            Math.abs(o.y - a.y)
                        )
                        if (Math.hypot(v.x, v.y) > 0 || e > ORIGIN_TOL)
                            fail(
                                'I2',
                                it.name,
                                `${name}(${v.x},${v.y}) landed at once ${e.toFixed(3)} px from the painted origin`
                            )
                    }
                    // (no residual runs either: the oracle knows the
                    // subtree is at rest, so it is not marked busy)
                    for (const q of items.values()) {
                        if (q !== it && q.spec.parent !== it.name) continue
                        segments.delete(q.name)
                        riders.delete(q.name)
                        for (let i = checks.length - 1; i >= 0; i--)
                            if (checks[i]!.name === q.name) checks.splice(i, 1)
                        lastPainted.set(q.name, platform.painted(q.el, root))
                    }
                }
                return
            }
            case 'exit': {
                const it = item(target)
                departs(it.name, false)
                for (const child of items.values())
                    if (child.spec.parent === it.name)
                        departs(child.name, false)
                void it.presence!.exit().then((result) => {
                    if (result === 'exited') it.exited = true
                })
                return
            }
            case 'handoff': {
                const it = item(target)
                const releasing = drives.get(it.name)
                handoffFrom = {
                    name: it.name,
                    // a landing that ended at once left a node at rest
                    released:
                        releasing && wasHold === 'landing' && !releasing.landed
                            ? releasing
                            : null,
                    segments: new Map(segments),
                    // before departs() marks the departing subtree busy
                    busy: new Map(busyUntil),
                    // §4.5: a handoff from a moving node carries its drawn
                    // velocity; measured before departs() forgets the subtree
                    velocity: new Map(
                        [...items.values()]
                            .filter(
                                (q) => q === it || q.spec.parent === it.name
                            )
                            .map((q) => [q.name, drawnVelocity(q.name)])
                    ),
                    frames,
                }
                // a hold that is live in this task ends invalidated (§5.8/§5.10);
                // a landing that may have settled ends in any terminal state
                const live =
                    releasing !== undefined &&
                    (wasHold === 'held' ||
                        (wasHold === 'landing' &&
                            releasing.releasedFrame === frames &&
                            releasing.releasedMoving &&
                            !releasing.landed &&
                            // a reduced-motion change re-plans a landing as a jump
                            !world.reduced))
                departs(it.name, live)
                if (world.mode === 'snap') {
                    snapDeparted.add(it.name)
                    for (const child of items.values())
                        if (child.spec.parent === it.name)
                            snapDeparted.add(child.name)
                }
                void it.presence!.exit().then((result) => {
                    if (result === 'exited') it.exited = true
                })
                const n = `L${world.serial}`
                mount([world.ps.get(n)!.spec, world.ps.get(`${n}p`)!.spec])
                return
            }
            case 'mount': {
                const n = `x${world.serial}`
                mount([world.ps.get(n)!.spec])
                return
            }
            case 'enter': {
                const n = `e${world.serial}`
                const [made] = mount([world.ps.get(n)!.spec])
                void made!.presence!.enter()
                return
            }
            case 'unmount': {
                const it = item(target)
                const d = drives.get(it.name)
                if (d) d.expect = 'invalidated'
                it.remove?.()
                it.el.remove()
                forget(it.name)
                return
            }
            case 'key': {
                const it = item(target)
                const options = it.spec.layoutId
                    ? {
                          layoutId: it.spec.layoutId,
                          radius: false,
                          layoutKey: p!.layoutKey,
                      }
                    : { radius: false, layoutKey: p!.layoutKey }
                group.set(it.el, options)
                const d = drives.get(it.name)
                if (d && wasHold === 'held') d.expect = 'invalidated'
                forget(it.name)
                keyed.add(it.name)
                // the change restores owned styles in this task (§4.7): what the
                // next paint shows is the restored box, not the last frame's,
                // and so what stands under it (a held one is put back at its
                // held point)
                for (const q of items.values())
                    if (
                        q === it ||
                        (q.spec.parent === it.name &&
                            world.ps.get(q.name)?.hold !== 'held')
                    )
                        lastPainted.set(q.name, platform.painted(q.el, root))
                return
            }
            case 'kill': {
                disturb()
                layoutRuntime.setMode(world.mode)
                if (world.mode === 'snap') {
                    // setMode('snap') reports every live mover once (§7.2): a
                    // live hold is one, and so is a node on a running oracle
                    // segment (its track is live); another track or a fade
                    // may have ended
                    const live = new Set(
                        [...drives.values()]
                            .filter((d) => d.expect === 'held')
                            .map((d) => d.name)
                    )
                    for (const [name, seg] of segments)
                        if (running(seg, mc.now)) live.add(name)
                    for (const it of items.values()) {
                        if (!it.el.isConnected) continue
                        if (live.has(it.name))
                            ledger.diagnostic('runtime-disabled', it.name)
                        else ledger.maybeDiagnostic('runtime-disabled', it.name)
                    }
                    for (const d of drives.values()) {
                        if (d.expect === 'held') d.expect = 'invalidated'
                    }
                    segments.clear()
                    checks.length = 0
                    // the switch restores every node in this task (§7.2): that
                    // is what the next paint shows
                    for (const it of items.values())
                        if (it.el.isConnected)
                            lastPainted.set(it.name, it.layout)
                }
                return
            }
            case 'reduced':
                disturb()
                mc.setReducedMotion(world.reduced)
                segments.clear()
                checks.length = 0
                // it ends a landing, and turned back does not start it again
                for (const d of drives.values()) d.releasedMoving = false
                return
            case 'hidden':
                disturb()
                mc.setHidden(world.hidden)
                // the clock is suspended by a page that hides while it runs
                if (world.hidden && mc.pending > 0) resumed = true
                // and a landing loses the time of the frame after it
                for (const d of drives.values()) d.deadline += FRAME_MS.jank
                segments.clear()
                checks.length = 0
                return
            case 'scale':
                disturb()
                scaled = world.scaled
                root.style.scale = scaled ? '0.8' : ''
                // the held read's support check fails under the unowned map (§5.10)
                for (const d of drives.values())
                    if (d.expect === 'held') d.expect = 'terminal'
                segments.clear()
                checks.length = 0
                return
            case 'f60':
            case 'f120':
            case 'jank': {
                const before = platform.dev ? snapshotStyles() : null
                const evaluations = platform.dev?.evaluations ?? 0
                // the clock's ordinary frame: the latest gap of at most 50 ms
                // of a frame it ran (an idle clock runs none; the first frame
                // after the page hides is a suspension, not a gap; those that
                // still come in a hidden page are frames). The gap
                // from an idle clock's start is a part of one: it only raises it
                const ran = mc.pending > 0
                const ticks = ran && !resumed
                late = ran && resumed
                resumed = false
                mc.frame(FRAME_MS[name])
                if (ticks && FRAME_MS[name] <= ORDINARY_LIMIT_MS) {
                    latestMs = FRAME_MS[name]
                    if (whole || latestMs > ordinaryMs) ordinaryMs = latestMs
                }
                frameMs = late ? Math.min(latestMs, ordinaryMs) : ordinaryMs
                whole = ran
                await platform.settle()
                if (platform.dev && before) {
                    const measured = platform.dev.evaluations - evaluations
                    if (
                        measured > 0 &&
                        !nonPaintChanged(before, snapshotStyles())
                    )
                        fail(
                            'I7b',
                            '-',
                            `${measured} dev measurement(s) for an Ani paint-only frame`
                        )
                }
                observeFrame()
                lastFrame = mc.now
                return
            }
            default:
                return
        }
    }

    let handoffFrom: {
        name: string
        released: Drive | null
        segments: Map<string, Segment>
        busy: Map<string, number>
        velocity: Map<string, Box | null>
        /** The frame count at the handoff (a frame since makes its velocity stale). */
        frames: number
    } | null = null

    /** After a flush: the oracle segments of the participants it re-planned (I2). */
    function planAfterFlush(
        before: Map<string, Box> | null,
        paintedNow: Map<string, Box>
    ): void {
        const animate =
            world.mode === 'animate' && !world.reduced && !world.hidden
        const from = handoffFrom
        handoffFrom = null
        const rekeyed = new Set(keyed)
        keyed.clear()
        if (!animate || scaled) {
            segments.clear()
            // a new identity snaps (§4.7), in a hidden page too
            for (const name of rekeyed)
                if (world.ps.get(name)?.hold !== 'held')
                    lastPainted.set(name, item(name).layout)
            return
        }
        const busy =
            // and what a first frame may come late by, as it counts as one
            (motion.type === 'spring' ? 1.5 : motion.duration) * 1000 +
            FRAME_MS.jank
        const prevBusy = new Map(busyUntil)
        for (const it of items.values()) {
            const o = before?.get(it.name)
            if (!o || diff(o, it.layout) > 1e-9) {
                busyUntil.set(it.name, mc.now + busy)
                // a re-plan replaces the node's segment: its old checks end
                for (let i = checks.length - 1; i >= 0; i--)
                    if (checks[i]!.name === it.name) checks.splice(i, 1)
            }
        }
        for (const it of items.values()) {
            const p = world.ps.get(it.name)!
            if (!p.connected || p.departing) continue
            const old = before?.get(it.name)
            const B = paintedNow.get(it.name)
            // a handoff's new lead (and its nested shared rider)
            if (from && it.spec.layoutId && !old) {
                const departing = [...items.values()].find(
                    (d) =>
                        d.spec.layoutId === it.spec.layoutId &&
                        world.ps.get(d.name)!.departing &&
                        d.el.isConnected
                )
                if (!departing) continue
                // (one that a flush moved with its pointer leaves from there,
                // though no frame has drawn it)
                const dB = (
                    flushedAt.get(departing.name) === frames
                        ? paintedNow
                        : lastPainted
                ).get(departing.name)
                if (!dB) continue
                const root2 = departing.spec.parent ?? departing.name
                const rel =
                    from.released && from.released.name === root2
                        ? from.released
                        : null
                // a hold that caught a running size track keeps it through
                // the landing (§5.10): the size rate is not the oracle's to know
                if (rel && mc.now <= (from.busy.get(root2) ?? 0)) continue
                if (!rel && world.ps.get(root2)!.hold === 'invalidated')
                    continue
                // the departing node's drawn velocity at the handoff (§4.5):
                // its verified segment's, a rider's residual plus ḣ (§5.10),
                // or at rest; unknown when the oracle did not plan its track
                // or a frame has drawn since the handoff
                if (from.frames !== frames) continue
                const dv = from.velocity.get(departing.name)
                if (!dv) continue
                const v: Box | null = speed(dv) > STILL ? dv : null
                const moving = v !== null
                const seg = segment(
                    motion,
                    dB,
                    it.layout,
                    v,
                    moving ? lastFrame : mc.now,
                    !moving
                )
                segments.set(it.name, seg)
                checks.push({
                    name: it.name,
                    seg,
                    from: mc.now,
                    frames: 0,
                    label: `handoff ${departing.name}→${it.name} v=(${(v?.x ?? 0).toFixed(0)},${(v?.y ?? 0).toFixed(0)})`,
                })
                continue
            }
            if (!old || !B) continue
            // a held node keeps its held point; the hold takes the new layout
            if (p.hold === 'held') {
                flushedAt.set(it.name, frames)
                // and draws it there in its new size, before any frame
                const laidOut = heldResized.get(it.name)
                const shown = lastPainted.get(it.name)
                if (laidOut && shown) {
                    const o = centre(shown)
                    const w = (it.layout.w * shown.w) / laidOut.w
                    const h = (it.layout.h * shown.h) / laidOut.h
                    lastPainted.set(it.name, {
                        x: o.x - w / 2,
                        y: o.y - h / 2,
                        w,
                        h,
                    })
                    heldResized.delete(it.name)
                }
                continue
            }
            // §5.10: a flush while the parent is held or landing re-plans a
            // rider's residual from its measured (B − h(t_k), v − ḣ(t_k)),
            // kept or retargeted by §5.7 on the residual: a running residual
            // whose own A is unchanged is kept; any other is planned
            // (planResidual decides rest)
            const parentItem = it.spec.parent ? items.get(it.spec.parent) : null
            const pq = parentItem ? world.ps.get(parentItem.name) : undefined
            const riding =
                pq !== undefined &&
                (pq.hold === 'held' ||
                    (pq.hold === 'landing' && landingLive(pq.spec.name)))
            // a landing that has ended leaves ordinary nested participants
            if (!riding) riders.delete(it.name)
            if (parentItem && riding) {
                // not only one whose A moved: a held parent's own commit or
                // size channel moves h under a rider at rest (5.A ruling R3)
                const prior = riders.get(it.name)?.seg
                const residualRuns =
                    prior != null &&
                    (!prior.started || running(prior, lastFrame))
                const keeps = residualRuns && diff(old, it.layout) <= 1e-9
                if (!keeps && !rekeyed.has(it.name)) {
                    const pB =
                        paintedNow.get(parentItem.name) ??
                        lastPainted.get(parentItem.name)
                    if (pB) planResidual(it, parentItem, B, pB, 'flush')
                }
                continue
            }
            if (heldAncestor(world, p)) continue
            // a flush writes a landing's first pose, also one no frame has
            // drawn: it is presented at the origin it starts from, no more at
            // the CSS box of a resize its release adopted (§5.10; R10)
            const adopted = adoptedShown.get(it.name)
            if (adopted?.frames === frames && p.hold === 'landing') {
                const { w, h } = lastPainted.get(it.name) ?? it.layout
                lastPainted.set(it.name, {
                    x: adopted.origin.x - w / 2,
                    y: adopted.origin.y - h / 2,
                    w,
                    h,
                })
            }
            adoptedShown.delete(it.name)
            // a running node whose A did not move keeps its own view-space
            // track, also under a re-planned parent (H18-B; 5.A R9 re-ruled);
            // one with a new identity (§4.7) is presented at its A from here,
            // unless a hold taken since already lands it
            if (diff(old, it.layout) < 1e-9) {
                if (rekeyed.has(it.name)) {
                    if (p.hold !== 'landing')
                        lastPainted.set(it.name, it.layout)
                    continue
                }
                // its parent's new identity drew it elsewhere until this flush
                if (parentItem && rekeyed.has(parentItem.name))
                    lastPainted.set(it.name, platform.painted(it.el, root))
                const kept = segments.get(it.name)
                if (!kept) {
                    // at rest and not where it is at rest (a style of its own
                    // was lost): the flush brings it home
                    if (
                        p.hold !== 'landing' &&
                        mc.now > (prevBusy.get(it.name) ?? 0) &&
                        diff(B, it.layout) >= THRESHOLD
                    ) {
                        const seg = segment(
                            motion,
                            B,
                            it.layout,
                            null,
                            mc.now,
                            true
                        )
                        segments.set(it.name, seg)
                        checks.push({
                            name: it.name,
                            seg,
                            from: mc.now,
                            frames: 0,
                            label: `re-plan ${it.name} (moved by itself)`,
                        })
                        busyUntil.set(it.name, mc.now + busy)
                    }
                    continue
                }
                const was = parentItem && before?.get(parentItem.name)
                if (
                    was &&
                    p.hold !== 'landing' &&
                    kept.started &&
                    running(kept, lastFrame) &&
                    (Math.abs(was.x - parentItem.layout.x) >= 0.01 ||
                        Math.abs(was.y - parentItem.layout.y) >= 0.01)
                ) {
                    const v = drawnVelocity(it.name)
                    if (v && speed(v) > STILL) {
                        // its velocity from here is that of either
                        segments.delete(it.name)
                        busyUntil.set(it.name, mc.now + busy)
                        for (let i = checks.length - 1; i >= 0; i--)
                            if (checks[i]!.name === it.name) checks.splice(i, 1)
                        checks.push({
                            name: it.name,
                            seg: kept,
                            or: segment(
                                motion,
                                lastPainted.get(it.name) ?? B,
                                it.layout,
                                v,
                                lastFrame,
                                false
                            ),
                            from: mc.now,
                            frames: 0,
                            label: `kept or planned again ${it.name}`,
                        })
                    }
                }
                continue
            }
            // (one a hold taken since already lands is not new: it goes on)
            if (
                rekeyed.has(it.name) &&
                !(p.hold === 'landing' && landingLive(it.name))
            ) {
                // a new identity snaps (§4.7)
                forget(it.name)
                // a snap is presented at the flush, though no frame has drawn since
                lastPainted.set(it.name, it.layout)
                continue
            }
            if (p.hold === 'landing' && landingLive(it.name)) {
                if (
                    Math.abs(old.w - it.layout.w) > 1e-9 ||
                    Math.abs(old.h - it.layout.h) > 1e-9
                )
                    sizing.set(it.name, mc.now + busy)
                // the landing is an origin track: it is kept (§5.7) while the
                // origin of its target is unchanged; a size-only change
                // retargets the size channels, which keep their own track
                const was = centre(old)
                const now = centre(it.layout)
                if (
                    Math.max(Math.abs(was.x - now.x), Math.abs(was.y - now.y)) <
                    LANDING_ORIGIN_TOL
                )
                    continue
                // §5.10 'interrupted': a later flush retargeted the landing; it
                // keeps its time origin and re-plans from the presented box
                // with its drawn (painted-frame) velocity. The landing is an
                // origin track: the size channels keep their own (release)
                const seg0 = segments.get(it.name)
                if (seg0 && !seg0.started) {
                    // no frame has drawn the landing: it keeps its B, its
                    // velocity and its origin (§4.5, two flushes in one frame)
                    const L = it.layout
                    const b0 = seg0.spec.before
                    const o0 = centre(b0)
                    const seg = segment(
                        motion,
                        {
                            x: o0.x - L.w / 2,
                            y: o0.y - L.h / 2,
                            w: L.w,
                            h: L.h,
                        },
                        L,
                        seg0.spec.velocity,
                        seg0.t0,
                        seg0.cap
                    )
                    segments.set(it.name, seg)
                    checks.push({
                        name: it.name,
                        seg,
                        from: mc.now,
                        frames: 0,
                        label: `landing retarget ${it.name} (unpainted)`,
                        originOnly: true,
                    })
                    continue
                }
                const ov = drawnOriginVelocity(it.name)
                if (!ov) {
                    // a landing the oracle lost track of: no prediction
                    forget(it.name)
                    continue
                }
                const moving = Math.max(Math.abs(ov.x), Math.abs(ov.y)) > STILL
                // an origin track: the box at A's size about the presented origin
                const o = centre(lastPainted.get(it.name) ?? B)
                const L = it.layout
                const seg = segment(
                    motion,
                    { x: o.x - L.w / 2, y: o.y - L.h / 2, w: L.w, h: L.h },
                    L,
                    moving ? { x: ov.x, y: ov.y, w: 0, h: 0 } : null,
                    moving ? lastFrame : mc.now,
                    !moving
                )
                segments.set(it.name, seg)
                checks.push({
                    name: it.name,
                    seg,
                    from: mc.now,
                    frames: 0,
                    label: `landing retarget ${it.name}`,
                    originOnly: true,
                })
                continue
            }
            // what moves it from here is no landing
            const over = drives.get(it.name)
            if (p.hold === 'landing' && over) over.landed = true
            const seg0 = segments.get(it.name)
            let seg: Segment
            let or: Segment | undefined
            if (seg0 && !seg0.started) {
                // two flushes in one frame: no frame has drawn the track, so
                // the re-plan keeps its start, its velocity and its origin (§4.5)
                seg = segment(
                    motion,
                    seg0.spec.before,
                    it.layout,
                    seg0.spec.velocity,
                    seg0.t0,
                    seg0.cap
                )
            } else {
                // a running track re-plans from the last painted frame's state
                // with its drawn velocity and continues its time; a node at
                // rest starts at the flush (§4.5). A track the oracle did not
                // plan (a retained handoff, a contract miss) is known by its
                // painted frames
                // a track the oracle did not plan (a retained handoff, a
                // contract miss, a policy re-plan) may still run: no prediction
                if (!seg0 && mc.now <= (prevBusy.get(it.name) ?? 0)) continue
                // so may the size channels of what a landing brought home
                if (mc.now <= (sizing.get(it.name) ?? 0)) {
                    segments.delete(it.name)
                    continue
                }
                const planned = (v: Box | null) => {
                    const moving = v !== null && speed(v) > STILL
                    return segment(
                        motion,
                        moving ? (lastPainted.get(it.name) ?? B) : B,
                        it.layout,
                        moving ? v : null,
                        moving ? lastFrame : mc.now,
                        !moving
                    )
                }
                const runs = seg0 !== undefined && running(seg0, lastFrame)
                seg = planned(runs ? drawnVelocity(it.name) : null)
                // drawn to the bit where it ends, it may run or be over
                if (seg0 && running(seg0, lastFrame - 1e-6) !== runs)
                    or = planned(velocityAt(seg0, lastFrame - 0.2))
                else if (seg0 && running(seg0, lastFrame + 1e-6) !== runs)
                    or = planned(null)
            }
            segments.set(it.name, seg)
            checks.push({
                name: it.name,
                seg,
                or,
                from: mc.now,
                frames: 0,
                label: `re-plan ${it.name}`,
            })
        }
    }

    // ── run ──────────────────────────────────────────────────────────────
    try {
        mount(world.ps.size ? [...world.ps.values()].map((p) => p.spec) : [])
        group.capture()
        relayout()
        void group.flush()
        await platform.settle()
        drainEvents('scaffold')
        for (let i = 0; i < ops.length && !stop; i++) {
            at = i
            const op = ops[i]!
            const isFrame = FRAME_OPS.has(op[0])
            // (§5.10 R10: a resize in a hold is adopted in place; §4.7; snap)
            if (SNAPS.has(op[0]) || (!captured && MOVES_BOX.has(op[0])))
                sizeSnaps = true
            if (op[0] === 'capture') captured = true
            if (op[0] === 'flush') captured = false
            try {
                await exec(op)
            } catch (error) {
                fail(
                    'I7',
                    op[1] ?? '-',
                    `op ${JSON.stringify(op)} threw: ${String(error).slice(0, 160)}`
                )
                break
            }
            await platform.settle()
            drainEvents(`op ${i} ${JSON.stringify(op)}`)
            // an idle clock watches no page
            if (mc.pending === 0) resumed = false
        }
        // settle: run to idle (removing exited presences in a commit)
        at = ops.length
        if (world.capture) await exec(['flush'])
        const limit = options.settleFrames ?? 240
        // a live hold at the end of a sequence is the author's: end it
        for (const d of drives.values())
            if (d.expect === 'held' && d.handle.state === 'held') {
                d.handle.cancel()
                d.expect = 'terminal'
                d.deadline = landingDeadline(d.name, { x: 0, y: 0 })
                forget(d.name)
            }
        for (let k = 0; k < limit && !stop; k++) {
            const exiting = [...items.values()].some(
                (it) =>
                    it.presence &&
                    world.ps.get(it.name)!.departing &&
                    it.el.isConnected
            )
            if (
                exiting &&
                [...items.values()].some((it) => it.exited && it.el.isConnected)
            ) {
                await exec(['capture'])
                await exec(['flush'])
            }
            const busy =
                group.stats.tracks > 0 ||
                group.stats.holds > 0 ||
                [...items.values()].some(
                    (it) =>
                        it.presence &&
                        world.ps.get(it.name)!.departing &&
                        it.el.isConnected
                )
            if (!busy) break
            await exec(['f60'])
            await platform.settle()
            drainEvents('settle')
        }
        // I6 at idle
        if (!stop) {
            for (const d of drives.values())
                if (
                    d.handle.state === 'held' &&
                    world.ps.get(d.name)!.hold === 'held'
                ) {
                    // a live hold at the end of a sequence is the author's: release it
                    d.handle.cancel()
                    d.expect = 'terminal'
                    d.deadline = landingDeadline(d.name, { x: 0, y: 0 })
                }
            for (let k = 0; k < limit && group.stats.holds > 0; k++) {
                mc.frame(FRAME_MS.f60)
                await platform.settle()
            }
            if (group.stats.holds !== 0)
                fail('I6', '-', `${group.stats.holds} hold(s) left at idle`)
            for (const d of drives.values())
                if (d.handle.state === 'held')
                    fail('I6', d.name, 'handle held at idle')
            drainEvents('idle')
        }
        // I5 at idle (only nodes at rest: no track and no hold)
        if (!stop && group.stats.tracks === 0) {
            for (const it of items.values()) {
                if (!it.el.isConnected || world.ps.get(it.name)!.departing)
                    continue
                if (authoredText(it.el) !== authoredText(it.shadow))
                    fail(
                        'I5',
                        it.name,
                        `idle style "${it.el.style.cssText}" ≠ authored "${it.shadow.style.cssText}"`
                    )
            }
        }
        // dispose, then I5 again (styles and inert restore)
        const connected = [...items.values()].filter((it) => it.el.isConnected)
        group.dispose()
        for (const it of items.values()) it.presence?.dispose()
        await platform.settle()
        drainEvents('dispose')
        if (!stop)
            for (const it of connected) {
                if (world.ps.get(it.name)!.departing) continue
                if (authoredText(it.el) !== authoredText(it.shadow))
                    fail(
                        'I5',
                        it.name,
                        `disposed style "${it.el.style.cssText}" ≠ authored "${it.shadow.style.cssText}"`
                    )
                if (it.el.hasAttribute('inert'))
                    fail('I5', it.name, 'inert left after dispose')
            }
    } finally {
        try {
            group.dispose()
        } catch {
            // already disposed
        }
        stopDiagnostics()
        layoutRuntime.setMode('animate')
        root.remove()
    }
    return { violations, hash: hash(log.join('\n')), frames }
}
