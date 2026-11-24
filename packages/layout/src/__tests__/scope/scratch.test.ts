import { describe, expect, it } from 'vitest'
import type { Box } from '../../geometry'
import type { Capture, Participant } from '../../scope/model'
import {
    fillOffsets,
    ReadScratch,
    resetNulls,
    resetWanted,
} from '../../scope/read/scratch'

const box = { x: 1, y: 2, w: 3, h: 4 }
const pose = { tx: 0, ty: 0, sx: 1, sy: 1 }

function participant(removed = false): Participant {
    return { removed, element: {} as HTMLElement } as Participant
}

type Slot = ReturnType<ReadScratch['nextCapture']>

function supportOf(
    p: Participant,
    scratch: Slot
): NonNullable<Capture['support']> {
    return {
        list: [p],
        index: new Map([[p, 0]]),
        parents: [-1],
        rects: scratch.rects,
        offsets: scratch.offsets,
        poses: scratch.poses,
        readFree: true,
    }
}

function put(scratch: Slot, p: Participant): void {
    scratch.rectsMap.set(p, box)
    scratch.unsupportedMap.set(p, 'unsupported')
    scratch.radiusMap.set(p, [1, 2])
    scratch.added.add(p)
    scratch.scrolling.set(p, [])
    scratch.flat.set(p, null)
}

function keys(scratch: Slot) {
    return [
        scratch.rectsMap,
        scratch.unsupportedMap,
        scratch.radiusMap,
        scratch.added,
        scratch.scrolling,
        scratch.flat,
    ].map((keyed) => [...keyed.keys()])
}

describe('scope/read/scratch', () => {
    it('alternates capture slots, reuses their arrays and clears only the base reset fields', () => {
        const scratch = new ReadScratch()
        const first = scratch.nextCapture()
        expect(first.slot).toBe(0)
        first.rects.push(box)
        first.poses.push(pose)
        first.offsets.push([3, 4])
        first.wanted.push(true)
        first.unsupported.push('unsupported')
        first.unpresented.push(true)
        put(first, participant())
        const second = scratch.nextCapture()
        expect(second.slot).toBe(1)
        expect(second).not.toBe(first)
        expect(first.rects).toEqual([box])
        const again = scratch.nextCapture()
        expect(again).toBe(first)
        expect(again.rects).toEqual([])
        expect(again.poses).toEqual([])
        expect(again.offsets).toEqual([[3, 4]])
        expect(again.wanted).toEqual([true])
        expect(again.unsupported).toEqual(['unsupported'])
        expect(again.unpresented).toEqual([true])
        expect(keys(again)).toEqual([[], [], [], [], [], []])
    })

    it('never writes a retained support slot until the support is dropped', () => {
        const scratch = new ReadScratch()
        const first = scratch.nextCapture()
        const p = participant()
        first.rects.push(box)
        first.offsets.push([3, 4])
        first.poses.push(pose)
        const support = supportOf(p, first)
        scratch.retainSupport(support, first.slot)
        const second = scratch.nextCapture()
        expect(second.slot).toBe(1)
        expect(scratch.nextCapture()).toBe(second)
        expect(scratch.support).toBe(support)
        expect(support.rects).toEqual([box])
        expect(support.poses).toEqual([pose])
        scratch.noteDeparted(participant(true))
        expect(scratch.support).toBe(support)
        scratch.noteDeparted(p)
        expect(scratch.support).toBeNull()
        expect(scratch.holdsDeparted).toBe(true)
        expect(scratch.nextCapture()).toBe(first)
    })

    it('forgets departed keys in both slots without discarding live ones', () => {
        const scratch = new ReadScratch()
        const p = participant()
        const q = participant()
        const first = scratch.nextCapture()
        const second = scratch.nextCapture()
        for (const slot of [first, second]) {
            put(slot, p)
            put(slot, q)
        }
        p.removed = true
        scratch.noteDeparted(p)
        scratch.forgetDeparted()
        expect(scratch.holdsDeparted).toBe(false)
        for (const slot of [first, second]) {
            expect(keys(slot)).toEqual([[q], [q], [q], [q], [q], [q]])
        }
    })

    it('releases both capture slots and support, clears flush parents, and keeps the live flush buffer', () => {
        const scratch = new ReadScratch()
        const p = participant()
        const first = scratch.nextCapture()
        put(first, p)
        const second = scratch.nextCapture()
        put(second, p)
        scratch.retainSupport(supportOf(p, first), first.slot)
        scratch.noteDeparted(participant(true))
        const flush = scratch.flush
        flush.rects.push(box)
        flush.lastParent.push(p)
        scratch.release()

        expect(scratch.support).toBeNull()
        expect(scratch.holdsDeparted).toBe(false)
        expect(scratch.flush).toBe(flush)
        expect(flush.lastParent).toEqual([])
        expect(flush.rects).toEqual([box])
        const next = scratch.nextCapture()
        const after = scratch.nextCapture()
        expect(next.slot).toBe(0)
        expect(after.slot).toBe(1)
        expect(next).not.toBe(first)
        expect(after).not.toBe(second)
        expect(keys(next)).toEqual([[], [], [], [], [], []])
        expect(keys(after)).toEqual([[], [], [], [], [], []])
    })

    it('resets requested ranges and reuses the original offset tuples in read order', () => {
        const wanted = [true, true, true]
        expect(resetWanted(wanted, 2)).toBe(wanted)
        expect(wanted).toEqual([false, false, true])
        expect(resetWanted(wanted, 4)).toEqual([false, false, false, false])
        const values: (Box | null)[] = [box, box]
        expect(resetNulls<Box>(values, 1)).toBe(values)
        expect(values).toEqual([null])
        const reads: string[] = []
        const p = {
            element: {
                get offsetWidth() {
                    reads.push('width')
                    return 20
                },
                get offsetHeight() {
                    reads.push('height')
                    return 10
                },
            },
        } as unknown as Participant
        const tuple: [number, number] = [1, 2]
        const offsets: [number, number][] = [tuple, [5, 6]]
        fillOffsets([p], offsets)
        expect(offsets).toEqual([[20, 10]])
        expect(offsets[0]).toBe(tuple)
        expect(reads).toEqual(['width', 'height'])
    })
})
