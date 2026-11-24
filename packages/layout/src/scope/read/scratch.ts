import { readOffsetSize } from '../../dom'
import type { Box, Map2, Pose } from '../../geometry'
import type { Capture, Geometry, Participant } from '../model'
import { deleteRemoved } from '../track_math'

/**
 * Capture scratch, double-buffered: `lastSupport` retains the previous
 * pass's rects, offsets and poses, so the next capture must write the
 * other slot. A capped capture uses no scratch and does not advance it.
 */
export interface CaptureScratch {
    slot: number
    rects: Box[]
    offsets: [number, number][]
    poses: Pose[]
    wanted: boolean[]
    unsupported: (string | null)[]
    unpresented: boolean[]
    rectsMap: Map<Participant, Box>
    unsupportedMap: Map<Participant, string>
    radiusMap: Map<Participant, readonly number[]>
    added: Set<Participant>
    scrolling: Map<Participant, readonly EventTarget[]>
    flat: Map<Participant, HTMLElement | null>
}
/**
 * Flush scratch, one slot per scope: `flushBody` is synchronous and none
 * of these arrays outlives it. Kept objects (geometry, lastBox) are
 * individual values, never the arrays.
 */
interface FlushScratch {
    rects: Box[]
    offsets: [number, number][]
    hasChild: boolean[]
    subtreeDriven: boolean[]
    unmeasured: boolean[]
    beforeRects: (Box | null)[]
    geometry: (Geometry | null)[]
    fulls: (Map2 | null)[]
    chained: boolean[]
    why: (string | null)[]
    bounds: (number | undefined)[]
    lateRegisteredNow: boolean[]
    scrollActive: boolean[]
    presented: ({
        css: Box
        origin: readonly [number, number]
    } | null)[]
    wanted: boolean[]
    lastBoxes: (Box | null)[]
    lastGeometry: (Geometry | null)[]
    lastParent: (Participant | null)[]
}

export function resetWanted(wanted: boolean[], length: number): boolean[] {
    if (wanted.length < length) wanted.length = length
    for (let i = 0; i < length; i++) wanted[i] = false
    return wanted
}
export function resetNulls<T>(
    values: (T | null)[],
    length: number
): (T | null)[] {
    values.length = length
    values.fill(null)
    return values
}
export function fillOffsets(
    list: readonly Participant[],
    offsets: [number, number][]
): void {
    for (let i = 0; i < list.length; i++) {
        const element = list[i]!.element
        const pair = offsets[i] ?? (offsets[i] = [0, 0])
        readOffsetSize(element, pair)
    }
    offsets.length = list.length
}

/** Owns the two reusable capture buffers, retained support pass/slot, departure flag and one flush buffer. */
export class ReadScratch {
    /** The last support pass whose inputs were clean, for the next capture. */
    #lastSupport: Capture['support'] = null
    readonly #captureScratch: (CaptureScratch | null)[] = [null, null]
    #captureScratchSlot = 0
    #lastSupportSlot: number | null = null
    /** A participant left since the capture scratch last forgot departures. */
    #scratchHoldsDeparted = false
    readonly #flushScratch: FlushScratch = {
        rects: [],
        offsets: [],
        hasChild: [],
        subtreeDriven: [],
        unmeasured: [],
        beforeRects: [],
        geometry: [],
        fulls: [],
        chained: [],
        why: [],
        bounds: [],
        lateRegisteredNow: [],
        scrollActive: [],
        presented: [],
        wanted: [],
        lastBoxes: [],
        lastGeometry: [],
        lastParent: [],
    }

    get support(): Capture['support'] {
        return this.#lastSupport
    }

    retainSupport(
        support: NonNullable<Capture['support']>,
        slot: number
    ): void {
        this.#lastSupport = support
        this.#lastSupportSlot = slot
    }

    dropSupport(): void {
        this.#lastSupport = null
        this.#lastSupportSlot = null
    }

    get holdsDeparted(): boolean {
        return this.#scratchHoldsDeparted
    }

    get flush(): FlushScratch {
        return this.#flushScratch
    }

    nextCapture(): CaptureScratch {
        let slot = this.#captureScratchSlot
        if (slot === this.#lastSupportSlot) slot ^= 1
        this.#captureScratchSlot = slot ^ 1
        let scratch = this.#captureScratch[slot]
        if (!scratch) {
            scratch = {
                slot,
                rects: [],
                offsets: [],
                poses: [],
                wanted: [],
                unsupported: [],
                unpresented: [],
                rectsMap: new Map(),
                unsupportedMap: new Map(),
                radiusMap: new Map(),
                added: new Set(),
                scrolling: new Map(),
                flat: new Map(),
            }
            this.#captureScratch[slot] = scratch
        }
        scratch.rects.length = 0
        scratch.poses.length = 0
        scratch.rectsMap.clear()
        scratch.unsupportedMap.clear()
        scratch.radiusMap.clear()
        scratch.added.clear()
        scratch.scrolling.clear()
        scratch.flat.clear()
        return scratch
    }

    noteDeparted(p: Participant): void {
        if (this.#lastSupport?.index.has(p)) {
            this.dropSupport()
        }
        this.#scratchHoldsDeparted = true
    }

    /** Deletes departed participants from both capture scratch slots. */
    forgetDeparted(): void {
        this.#scratchHoldsDeparted = false
        for (const scratch of this.#captureScratch) {
            if (!scratch) continue
            deleteRemoved(scratch.rectsMap)
            deleteRemoved(scratch.unsupportedMap)
            deleteRemoved(scratch.radiusMap)
            deleteRemoved(scratch.added)
            deleteRemoved(scratch.scrolling)
            deleteRemoved(scratch.flat)
        }
    }

    /** Drops every scratch reference to participants. */
    release(): void {
        this.#scratchHoldsDeparted = false
        this.#captureScratch[0] = null
        this.#captureScratch[1] = null
        this.dropSupport()
        this.#flushScratch.lastParent.length = 0
    }
}
