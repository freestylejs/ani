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

/**
 * The position samples of a `pointermove`: its coalesced events (when the
 * browser provides them), then the dispatched event itself, which is the
 * pointer's position (G-2.4). Coalesced samples later than the dispatched
 * event are dropped. `null` means unusable input (a non-finite value).
 */
export function movesOf(event: PointerEvent): PointerSample[] | null {
    const dispatched = sampleOf(event)
    if (!dispatched) return null
    const samples: PointerSample[] = []
    let coalesced: readonly PointerEvent[] = []
    try {
        coalesced = event.getCoalescedEvents?.() ?? []
    } catch {
        coalesced = []
    }
    for (const c of coalesced) {
        if (c.pointerId !== event.pointerId) continue
        const sample = sampleOf(c)
        if (!sample) return null
        if (sample.time > dispatched.time) continue
        samples.push(sample)
    }
    samples.push(dispatched)
    return samples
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
