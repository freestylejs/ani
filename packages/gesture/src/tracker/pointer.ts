/**
 * One live pointer as the tracker records it (G-2.1, G-2.4).
 */
import type { PointerSample } from '../kinematics/velocity'
import type { PointerKind } from '../types'

/** How a pointer ended (G-2.1). */
export type PointerEnd =
    | 'up'
    | 'browser'
    | 'lost-capture'
    | 'blur'
    | 'unmount'
    | 'input'

/** What the arena and the recognizers may read of a pointer. */
export interface TrackedPointer {
    readonly id: number
    readonly kind: PointerKind
    /** The pressed element: the `pointerdown`'s innermost element. */
    readonly target: Element
    /** The `pointerdown`'s composed path, elements only, innermost first. */
    readonly path: readonly Element[]
    /** The `pointerdown` sample. */
    readonly down: PointerSample
    /** The latest dispatched position and time. */
    readonly x: number
    readonly y: number
    readonly time: number
    /** Whether the pointer has ended (it ends exactly once). */
    readonly ended: boolean
}

export class PointerRecord implements TrackedPointer {
    x: number
    y: number
    time: number
    ended = false
    /** The element the tracker holds an explicit capture on, if any. */
    captureElement: Element | null = null

    constructor(
        readonly id: number,
        readonly kind: PointerKind,
        readonly target: Element,
        readonly path: readonly Element[],
        readonly down: PointerSample
    ) {
        this.x = down.x
        this.y = down.y
        this.time = down.time
    }
}

/** The pointer type of an event; an unknown type reads as `'mouse'`. */
export function kindOf(pointerType: string): PointerKind {
    return pointerType === 'touch' || pointerType === 'pen'
        ? pointerType
        : 'mouse'
}

function finite(x: number, y: number, time: number): boolean {
    return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(time)
}

/** The position sample of a `pointerdown` or `pointerup`, or `null` when unusable. */
export function sampleOf(event: PointerEvent): PointerSample | null {
    const { clientX: x, clientY: y, timeStamp: time } = event
    return finite(x, y, time) ? { x, y, time } : null
}

/** A position sample the move buffers rewrite in place. */
interface SampleSlot {
    x: number
    y: number
    time: number
}

const NO_COALESCED: readonly PointerEvent[] = /*@__PURE__*/ Object.freeze([])

/** The coalesced events of `event`, feature-detected; a throwing capability reads as none. */
function coalescedOf(event: PointerEvent): readonly PointerEvent[] {
    try {
        return event.getCoalescedEvents?.() ?? NO_COALESCED
    } catch {
        return NO_COALESCED
    }
}

/**
 * The position samples of `pointermove`s (G-2.4): an event's coalesced events
 * of the same pointer (when the browser provides them), then the dispatched
 * event itself, which is the pointer's position. Coalesced samples later than
 * the dispatched event are dropped; a non-finite value makes the whole event
 * unusable.
 *
 * The samples are written in place into arrays allocated once per sample
 * count and delivery depth, so a move allocates nothing but the browser's
 * coalesced array (G-11.2, "Hot path"). An array returned by {@link take} is
 * valid until the matching {@link release}: a recognizer reads it during the
 * delivery and never keeps it. A move delivered from inside another move's
 * handlers gets buffers of its own depth.
 */
export class MoveSampler {
    /** `buffers[depth][count]`: an array of exactly `count` slots. */
    private readonly buffers: SampleSlot[][][] = []
    private depth = 0

    /**
     * The samples of `event`, oldest first, or `null` when it is unusable (a
     * non-finite value). A non-null result is paired with {@link release}.
     */
    take(event: PointerEvent): readonly PointerSample[] | null {
        const { clientX: x, clientY: y, timeStamp: time, pointerId } = event
        if (!finite(x, y, time)) return null
        const coalesced = coalescedOf(event)
        let count = 1
        for (let i = 0; i < coalesced.length; i++) {
            const c = coalesced[i]!
            if (c.pointerId !== pointerId) continue
            if (!finite(c.clientX, c.clientY, c.timeStamp)) return null
            if (c.timeStamp <= time) count += 1
        }
        const samples = this.buffer(count)
        let n = 0
        for (let i = 0; i < coalesced.length; i++) {
            const c = coalesced[i]!
            if (c.pointerId !== pointerId || c.timeStamp > time) continue
            const slot = samples[n++]!
            slot.x = c.clientX
            slot.y = c.clientY
            slot.time = c.timeStamp
        }
        const last = samples[n]!
        last.x = x
        last.y = y
        last.time = time
        this.depth += 1
        return samples
    }

    /** Ends the delivery of the samples the last {@link take} returned. */
    release(): void {
        this.depth -= 1
    }

    private buffer(count: number): SampleSlot[] {
        let byCount = this.buffers[this.depth]
        if (!byCount) {
            byCount = []
            this.buffers[this.depth] = byCount
        }
        let samples = byCount[count]
        if (!samples) {
            samples = []
            for (let i = 0; i < count; i++)
                samples.push({ x: 0, y: 0, time: 0 })
            byCount[count] = samples
        }
        return samples
    }
}

/** The elements of an event's composed path, innermost first. */
export function elementPath(event: Event): Element[] {
    const path: Element[] = []
    for (const node of event.composedPath())
        if ((node as Node).nodeType === 1) path.push(node as Element)
    if (path.length > 0) return path
    let node = event.target as Node | null
    while (node && node.nodeType !== 1) node = node.parentNode
    for (
        let element = node as Element | null;
        element;
        element = element.parentElement
    )
        path.push(element)
    return path
}
