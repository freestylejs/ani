// @vitest-environment jsdom
/**
 * The hot path (G-11.2), its Tier-0 allocation check: a live press's
 * `pointermove` allocates nothing of its own (no sample array, history copy,
 * iterator or closure), only the handler's event with its Point values, and
 * that allocation is the same after 1, 100 and 10,000 events of history.
 * Reads and writes are counted in `read_counts.test.ts`.
 *
 * Method. The real tracker's `pointermove` listener (taken from its
 * registration on the document) is called with reused event objects whose
 * coalesced arrays are built beforehand (the browser's array, which the
 * contract exempts), so a window holds only the package (and a no-op
 * handler). Allocation is the young generation's used-size delta over a
 * window started right after a forced full collection: young allocation is a
 * bump pointer, so with no collection inside the window the delta is the
 * bytes allocated. An empty window's fixed cost is subtracted, and a `gc`
 * performance observer proves no collection ran inside a window. The code is
 * warmed first, and the three history lengths are measured in interleaved
 * rounds (fresh presses each), the least per length kept, so every length
 * sees the same optimizing-compiler states. No time is measured.
 */

import { PerformanceObserver, performance } from 'node:perf_hooks'
import { getHeapSpaceStatistics } from 'node:v8'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { Pan, Pinch } from '../index'
import { gc } from './gc'
import { Finger, installDomCleanup, mount, use } from './harness'
import { stubPointerCapture } from './pointer'

stubPointerCapture()
installDomCleanup()

/** Events per window: far below the young generation, so none collects. */
const WINDOW = 400
const ROUNDS = 4
const WARM_EVENTS = 20_000
const HISTORIES = [1, 100, 10_000] as const
const STEP_MS = 8

interface FakeCoalesced {
    readonly pointerId: number
    clientX: number
    clientY: number
    timeStamp: number
}

/** A reused `pointermove`: integer fields, so updating it allocates nothing. */
interface FakeMove extends FakeCoalesced {
    readonly buttons: number
    readonly coalesced: readonly FakeCoalesced[]
    getCoalescedEvents(): readonly FakeCoalesced[]
}

function fakeMove(pointerId: number, coalesced: number): FakeMove {
    const samples: FakeCoalesced[] = []
    for (let i = 0; i < coalesced; i++)
        samples.push({ pointerId, clientX: 0, clientY: 0, timeStamp: 0 })
    return {
        pointerId,
        clientX: 0,
        clientY: 0,
        timeStamp: 0,
        buttons: 1,
        coalesced: samples,
        getCoalescedEvents() {
            return this.coalesced
        },
    }
}

type MoveListener = (event: FakeMove) => void
let moveListener: MoveListener | null = null

/**
 * The tracker's `pointermove` listener, captured when `attach` makes the
 * tracker listen (the first recognizer of the document), kept after.
 */
function capture(attach: () => void): MoveListener {
    const spy = vi.spyOn(document, 'addEventListener')
    attach()
    const call = spy.mock.calls.find(([type]) => type === 'pointermove')
    spy.mockRestore()
    if (call) moveListener = call[1] as unknown as MoveListener
    if (!moveListener)
        throw new Error('the tracker registered no pointermove listener')
    return moveListener
}

interface Press {
    /** One `pointermove`. */
    step(): void
    /** Lifts every pointer and detaches. */
    lift(): void
    /** The recognizer's state. */
    state(): string
    /** `onChange` calls so far (0 without a handler). */
    changes(): number
}

/** A one-pointer Pan press; each move carries two coalesced samples. */
function panPress(handler: boolean): Press {
    const el = mount()
    let changes = 0
    const pan = use(
        new Pan(handler ? { onChange: () => void (changes += 1) } : {})
    )
    const listener = capture(() => pan.attach(el))
    const finger = new Finger('touch', 1)
    finger.down(el, 0, 0, 0)
    const move = fakeMove(1, 2)
    let t = 0
    let x = 0
    return {
        step() {
            for (let i = 0; i < move.coalesced.length; i++) {
                const c = move.coalesced[i]!
                t += 1
                x += 1
                c.clientX = x
                c.clientY = x
                c.timeStamp = t
            }
            t += STEP_MS
            x += 3
            move.clientX = x
            move.clientY = x
            move.timeStamp = t
            listener(move)
        },
        lift() {
            finger.up(el, x, x, t + 1)
            pan.attach(null)
        },
        state: () => pan.state,
        changes: () => changes,
    }
}

/** A two-pointer Pinch press (centroid and scalar histories), moved in turn. */
function pinchPress(handler: boolean): Press {
    const el = mount()
    let changes = 0
    const pinch = use(
        new Pinch(handler ? { onChange: () => void (changes += 1) } : {})
    )
    const listener = capture(() => pinch.attach(el))
    const fingers = [new Finger('touch', 1), new Finger('touch', 2, false)]
    fingers[0]!.down(el, 0, 0, 0)
    fingers[1]!.down(el, 100, 0, 1)
    const moves = [fakeMove(1, 0), fakeMove(2, 0)]
    let t = 1
    let n = 0
    return {
        step() {
            n += 1
            t += STEP_MS
            const move = moves[n % 2]!
            // 5 px apart per move: past the 4 px slop from the first move
            move.clientX = move.pointerId === 1 ? -5 * n : 100 + 5 * n
            move.timeStamp = t
            listener(move)
        },
        lift() {
            for (const finger of fingers) finger.up(el, 0, 0, t + 1)
            pinch.attach(null)
        },
        state: () => pinch.state,
        changes: () => changes,
    }
}

/** The young generation's used bytes. */
function young(): number {
    let bytes = 0
    for (const space of getHeapSpaceStatistics())
        if (
            space.space_name === 'new_space' ||
            space.space_name === 'new_large_object_space'
        )
            bytes += space.space_used_size
    return bytes
}

const collections: number[] = []
const spans: [number, number][] = []
const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) collections.push(entry.startTime)
})
beforeAll(() => observer.observe({ entryTypes: ['gc'] }))
afterAll(() => observer.disconnect())

/** The young bytes `events` moves of `press` allocate, in one window. */
function allocated(press: Press, events: number): number {
    gc()
    const start = performance.now()
    const before = young()
    for (let i = 0; i < events; i++) press.step()
    const after = young()
    spans.push([start, performance.now()])
    return after - before
}

/** Bytes per event of one window after `history` events of a fresh live press. */
function perEvent(open: () => Press, history: number): number {
    const press = open()
    for (let i = 0; i < history; i++) press.step()
    const empty = allocated(press, 0)
    const before = press.changes()
    const full = allocated(press, WINDOW)
    // live from the first move on: every move is a change
    expect(press.state()).toBe('changed')
    if (before > 0) expect(press.changes() - before).toBe(WINDOW)
    press.lift()
    return (full - empty) / WINDOW
}

/** Bytes per event at each history length (see the module comment). */
async function measure(open: () => Press): Promise<number[]> {
    for (let round = 0; round < 2; round++) {
        const warm = open()
        for (let i = 0; i < WARM_EVENTS; i++) warm.step()
        warm.lift()
    }
    const bytes = HISTORIES.map(() => Number.POSITIVE_INFINITY)
    for (let round = 0; round < ROUNDS; round++)
        HISTORIES.forEach((history, i) => {
            bytes[i] = Math.min(bytes[i]!, perEvent(open, history))
        })
    // the observer reports after the current task
    await new Promise((resolve) => setTimeout(resolve, 0))
    for (const at of collections)
        for (const [start, end] of spans)
            expect(at < start || at > end, 'a collection in a window').toBe(
                true
            )
    return bytes
}

/**
 * No object per move. What remains is V8 boxing a fractional number passed to
 * a call it did not inline (16 bytes each): the Pinch's scale and half-pixel
 * centroid, up to two boxes. Anything the package itself allocated per move (a
 * sample, an array, an iterator result, a closure) is at least 40 bytes on
 * top, and a history-bound cost grows with the 32 kept samples.
 */
const NO_OBJECT = 36
/** The same at every history length: within one 16-byte box. */
const SAME = 16

function sameAtEveryLength([one, hundred, tenThousand]: number[]): void {
    expect(Math.abs(hundred! - one!)).toBeLessThanOrEqual(SAME)
    expect(Math.abs(tenThousand! - one!)).toBeLessThanOrEqual(SAME)
}

describe('a pointermove allocates nothing of its own, whatever the history (G-11.2)', () => {
    it('Pan with coalesced samples, no handler: no allocation after 1, 100 and 10,000 events', async () => {
        const bytes = await measure(() => panPress(false))
        for (const perMove of bytes) expect(perMove).toBeLessThan(NO_OBJECT)
        sameAtEveryLength(bytes)
    })

    it('Pinch (two pointers, scalar histories), no handler: no allocation after 1, 100 and 10,000 events', async () => {
        const bytes = await measure(() => pinchPress(false))
        for (const perMove of bytes) expect(perMove).toBeLessThan(NO_OBJECT)
        sameAtEveryLength(bytes)
    })

    it('Pan with an onChange: its event only, the same bytes after 1, 100 and 10,000 events', async () => {
        const bytes = await measure(() => panPress(true))
        // the event with its point, translation and velocity: 313 bytes on
        // Node 24 (the array histories with per-move sample arrays: 1,854)
        for (const perMove of bytes) expect(perMove).toBeLessThanOrEqual(400)
        sameAtEveryLength(bytes)
    })

    it('Pinch with an onChange: its event built once, the same bytes after 1, 100 and 10,000 events', async () => {
        const bytes = await measure(() => pinchPress(true))
        // one frozen event with its point, translation, travel and velocity:
        // 476 bytes on Node 24. Built from a copied base event, it was 644
        for (const perMove of bytes) expect(perMove).toBeLessThanOrEqual(540)
        sameAtEveryLength(bytes)
    })
})
