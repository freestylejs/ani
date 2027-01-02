// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { flatTree } from '../../dom'
import type {
    EngineState,
    Participant,
    ParticipantTree,
} from '../../scope/model'
import { LeadHistory } from '../../scope/ledger/leads'
import { CaptureController } from '../../scope/read/capture'
import { ReadScratch } from '../../scope/read/scratch'
import { createRectModel } from '../rect_model'

afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
})

function fixture(maxParticipants = 10) {
    const model = createRectModel()
    const list: Participant[] = []
    let sequence = 0
    let last: ParticipantTree | null = null
    const tasks: (() => void)[] = []
    const clockReads: (() => void)[] = []
    const raf = new Map<number, FrameRequestCallback>()
    let request = 0
    const requestFrame = vi.fn((fn: FrameRequestCallback) => {
        raf.set(++request, fn)
        return request
    })
    const cancelFrame = vi.fn((id: number) => {
        raf.delete(id)
    })
    vi.stubGlobal('requestAnimationFrame', requestFrame)
    vi.stubGlobal('cancelAnimationFrame', cancelFrame)
    const scratch = new ReadScratch()
    const nextCapture = vi.spyOn(scratch, 'nextCapture')
    const stats = { captures: 0, rects: 0, offsets: 0, styles: 0 }
    const engine: EngineState = {
        poses: new Map(),
        rates: new Map(),
        poseRates: new Map(),
        moving: new Set(),
    }
    const registry = {
        document,
        closed: false,
        get sequence() {
            return sequence
        },
        connected: () =>
            list.filter((p) => p.element.isConnected && !p.removed),
        get: (el: HTMLElement) =>
            list.find((p) => p.element === el && !p.removed),
    }
    const clock = {
        inFrame: false,
        now: () => 0,
        read: vi.fn((fn: () => void) => clockReads.push(fn)),
    }
    const mark = vi.fn()
    const evict = vi.fn()
    const mismatch = vi.fn()
    const count = vi.fn()
    const captureRead = vi.fn()
    const capture = new CaptureController({
        participants: registry,
        config: { clock, maxParticipants },
        tree: {
            get last() {
                return last
            },
            pass() {
                const connected = registry.connected()
                last = {
                    list: connected,
                    parents: connected.map(() => -1),
                    index: new Map(connected.map((p, i) => [p, i])),
                    flat: connected.map((p) => p.element.parentElement),
                    tree: flatTree(new Map()),
                }
                return last
            },
        },
        roots: {
            sharedCount: 0,
            scrollingAround(_list, _flat, _tree, into) {
                return into ?? new Map()
            },
        },
        history: new LeadHistory(),
        scratch,
        reads: { counts: stats, mark },
        diagnostics: { subject: {}, setParticipants: count },
        dev: { captureRead },
        engine: () => engine,
        evict,
        mismatch,
        microtask: (fn) => tasks.push(fn),
    })
    return {
        capture,
        registry,
        clock,
        model,
        stats,
        scratch,
        nextCapture,
        tasks,
        clockReads,
        raf,
        requestFrame,
        cancelFrame,
        mark,
        evict,
        mismatch,
        count,
        captureRead,
        add(x = 0) {
            const element = document.createElement('div')
            document.body.append(element)
            model.place(element, { x, y: 0, w: 40, h: 20 })
            const p = {
                element,
                order: ++sequence,
                removed: false,
                options: {},
                drive: null,
            } as unknown as Participant
            list.push(p)
            return p
        },
        endTask() {
            for (const fn of tasks.splice(0)) fn()
        },
        clockFrame() {
            for (const fn of clockReads.splice(0)) fn()
        },
        windowFrame() {
            const frames = [...raf.values()]
            raf.clear()
            for (const fn of frames) fn(1)
        },
    }
}

describe('scope/read/capture', () => {
    it('reads once per task, counts exactly, then consumes before disarming', () => {
        const f = fixture()
        const p = f.add()
        f.capture.take()
        const first = f.capture.current!
        expect(first.live).toBe(true)
        expect(first.aged).toBe(false)
        expect(first.rects.get(p)).toEqual({ x: 0, y: 0, w: 40, h: 20 })
        expect(f.stats).toEqual({
            captures: 1,
            rects: 1,
            offsets: 1,
            styles: 0,
        })
        expect(f.model.log).toEqual(['rect', 'offset'])
        expect(f.captureRead).toHaveBeenCalledExactlyOnceWith([p])
        expect(f.count).toHaveBeenCalledExactlyOnceWith(1)
        f.capture.take()
        expect(f.capture.current).toBe(first)
        expect(f.mark).toHaveBeenCalledTimes(2)
        expect(f.evict).toHaveBeenCalledTimes(2)
        expect(f.nextCapture).toHaveBeenCalledTimes(1)
        f.cancelFrame.mockImplementationOnce(() => {
            expect(f.capture.current).toBeNull()
        })
        expect(f.capture.consume()).toBe(first)
        expect(f.capture.current).toBeNull()
        f.endTask()
        expect(first.live).toBe(false)
    })

    it('consumes and abandons open captures with exactly one disarm each', () => {
        const f = fixture()
        f.add()
        f.capture.take()
        const first = f.capture.current!
        const firstDisarm = vi.spyOn(first, 'disarm')
        expect(f.capture.consume()).toBe(first)
        expect(f.capture.current).toBeNull()
        expect(firstDisarm).toHaveBeenCalledTimes(1)
        expect(f.capture.consume()).toBeNull()
        expect(firstDisarm).toHaveBeenCalledTimes(1)

        f.endTask()
        f.capture.take()
        const second = f.capture.current!
        const secondDisarm = vi.spyOn(second, 'disarm')
        f.capture.abandon()
        expect(f.capture.current).toBeNull()
        expect(secondDisarm).toHaveBeenCalledTimes(1)
        f.capture.abandon()
        expect(secondDisarm).toHaveBeenCalledTimes(1)
    })

    it('ages by the clock read and cancels the competing window marker', () => {
        const f = fixture()
        f.add()
        f.capture.take()
        const first = f.capture.current!
        expect(f.clockReads).toHaveLength(1)
        expect(f.raf.size).toBe(1)
        f.clockFrame()
        expect(first.aged).toBe(true)
        expect(f.cancelFrame).toHaveBeenCalledExactlyOnceWith(1)
        expect(f.raf.size).toBe(0)
        f.endTask()
        f.capture.take()
        expect(f.clockReads).toHaveLength(1)
        expect(f.capture.current?.aged).toBe(false)
    })

    it('ages by the window marker and keeps one pending clock read across replacement', () => {
        const f = fixture()
        f.add()
        f.capture.take()
        const first = f.capture.current!
        f.windowFrame()
        expect(first.aged).toBe(true)
        expect(f.cancelFrame).not.toHaveBeenCalled()
        f.endTask()
        f.capture.take()
        const second = f.capture.current!
        expect(second).not.toBe(first)
        expect(second.aged).toBe(false)
        expect(f.clock.read).toHaveBeenCalledTimes(1)
        expect(f.clockReads).toHaveLength(1)
        f.clockFrame()
        expect(second.aged).toBe(true)
        expect(f.cancelFrame).toHaveBeenCalledExactlyOnceWith(2)
    })

    it('takes no scratch or DOM reads over the cap, does not advance the slot, and respects closed scope', () => {
        const f = fixture(1)
        const first = f.add()
        const second = f.add(80)
        f.capture.take()
        expect(f.capture.current).toMatchObject({ capped: true, aged: false })
        expect(f.capture.current?.rects.size).toBe(0)
        expect(f.stats).toEqual({
            captures: 1,
            rects: 0,
            offsets: 0,
            styles: 0,
        })
        expect(f.nextCapture).not.toHaveBeenCalled()
        expect(f.model.log).toEqual([])
        expect(f.clockReads).toEqual([])
        expect(f.raf.size).toBe(0)
        second.element.remove()
        f.endTask()
        f.capture.take()
        expect(f.capture.current?.capped).toBe(false)
        expect(f.capture.current?.rects.has(first)).toBe(true)
        expect(f.nextCapture).toHaveBeenCalledTimes(1)
        expect(f.nextCapture.mock.results[0]!.value.slot).toBe(0)
        f.capture.discard()
        f.registry.closed = true
        f.capture.take()
        expect(f.capture.current).toBeNull()
        expect(f.stats.captures).toBe(2)
        expect(f.mark).toHaveBeenCalledTimes(2)
        expect(f.evict).toHaveBeenCalledTimes(2)
    })

    it('takes unarmed for update and ages immediately when begun in a frame', () => {
        const f = fixture()
        f.add()
        f.capture.take(false)
        expect(f.capture.current?.aged).toBe(false)
        expect(f.clockReads).toEqual([])
        expect(f.raf.size).toBe(0)
        f.endTask()
        f.clock.inFrame = true
        vi.spyOn(console, 'warn').mockImplementation(() => undefined)
        f.capture.take()
        expect(f.capture.current?.aged).toBe(true)
        expect(f.clockReads).toEqual([])
        expect(f.raf.size).toBe(0)
    })

    it('adopts a late connected mount once during the live fresh task and forgets its captured identity', () => {
        const f = fixture()
        const first = f.add()
        f.capture.take(false)
        const cap = f.capture.current!
        const second = f.add(80)
        f.capture.added(first.element)
        f.capture.added(second.element)
        f.capture.added(second.element)
        expect(cap.rects.get(second)).toEqual({ x: 80, y: 0, w: 40, h: 20 })
        expect([...cap.added]).toEqual([second])
        expect(cap.support).toBeNull()
        expect(f.stats).toEqual({
            captures: 1,
            rects: 2,
            offsets: 1,
            styles: 0,
        })
        cap.radius.set(second, [1, 2])
        cap.unsupported.set(second, 'unsupported')
        f.capture.forgetCaptured(second)
        expect(cap.rects.has(second)).toBe(false)
        expect(cap.radius.has(second)).toBe(false)
        expect(cap.unsupported.has(second)).toBe(false)
        f.endTask()
        const third = f.add(120)
        f.capture.added(third.element)
        expect(cap.rects.has(third)).toBe(false)
        expect(f.stats.rects).toBe(2)
    })

    it('preserves the strict update catch and best-effort abort/dispose semantics on marker failure', () => {
        const f = fixture()
        f.add()
        f.capture.take()
        const cap = f.capture.current!
        f.cancelFrame.mockImplementationOnce(() => {
            throw new Error('cancel')
        })
        expect(() => f.capture.abandon()).toThrow('cancel')
        expect(f.capture.current).toBe(cap)
        f.capture.discard()
        expect(f.capture.current).toBeNull()
        f.clockFrame()
        expect(cap.aged).toBe(false)

        f.endTask()
        f.capture.take()
        const next = f.capture.current!
        f.cancelFrame.mockImplementationOnce(() => {
            throw new Error('cancel again')
        })
        expect(() => f.capture.discard()).not.toThrow()
        expect(f.capture.current).toBeNull()
        f.clockFrame()
        expect(next.aged).toBe(false)
    })
})
