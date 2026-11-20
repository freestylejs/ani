import { describe, expect, it } from 'vitest'
import { HudMeter, type MeterHost, toTraceHud } from '../lab_instruments/meter'
import {
    bucketOf,
    FRAME_BUCKET_LABELS,
    FrameStats,
    LatencyStats,
    median,
    percentile,
} from '../lab_instruments/stats'

describe('median and percentile', () => {
    it('are null for an empty list and exact for odd and even lengths', () => {
        expect(median([])).toBeNull()
        expect(median([3, 1, 2])).toBe(2)
        expect(median([4, 1, 3, 2])).toBe(2.5)
    })
    it('interpolates between ranks and does not mutate', () => {
        const values = [10, 0, 20, 30, 40]
        expect(percentile(values, 0)).toBe(0)
        expect(percentile(values, 1)).toBe(40)
        expect(percentile(values, 0.95)).toBeCloseTo(38, 10)
        expect(percentile([0, 100], 0.25)).toBe(25)
        expect(values).toEqual([10, 0, 20, 30, 40])
    })
    it('rejects a quantile outside 0..1', () => {
        expect(() => percentile([1], 1.5)).toThrow(RangeError)
        expect(() => percentile([1], Number.NaN)).toThrow(RangeError)
    })
})

describe('frame buckets', () => {
    it('put 8.4, 16.8, 25 and 33.4 ms in the lower bucket and anything above in the next', () => {
        expect(bucketOf(4)).toBe(0)
        expect(bucketOf(8.4)).toBe(0)
        expect(bucketOf(8.41)).toBe(1)
        expect(bucketOf(16.8)).toBe(1)
        expect(bucketOf(16.81)).toBe(2)
        expect(bucketOf(25)).toBe(2)
        expect(bucketOf(33.4)).toBe(3)
        expect(bucketOf(33.41)).toBe(4)
        expect(bucketOf(500)).toBe(4)
        expect(FRAME_BUCKET_LABELS).toHaveLength(5)
    })
})

function feed(stats: FrameStats, start: number, deltas: readonly number[]) {
    let time = start
    stats.push(time)
    for (const delta of deltas) {
        time += delta
        stats.push(time)
    }
    return time
}

describe('FrameStats', () => {
    it('reads 120 Hz from an 8.333 ms cadence and fills the first bucket', () => {
        const stats = new FrameStats()
        feed(stats, 1000, Array(60).fill(1000 / 120))
        const snapshot = stats.snapshot()
        expect(snapshot.hz).toBeCloseTo(120, 6)
        expect(snapshot.histogram).toEqual([60, 0, 0, 0, 0])
        expect(snapshot.longFrames).toBe(0)
        expect(snapshot.frames).toBe(60)
    })
    it('reads 60 Hz and the median ignores one hitch', () => {
        const stats = new FrameStats()
        feed(stats, 0, [
            ...Array(30).fill(1000 / 60),
            50,
            ...Array(30).fill(1000 / 60),
        ])
        expect(stats.snapshot().hz).toBeCloseTo(60, 6)
    })
    it('counts a frame longer than twice the median delta, and only that', () => {
        const stats = new FrameStats()
        // 20 steady frames at 16 ms, then 34 ms (> 2 x 16) and 32 ms (not)
        feed(stats, 0, [...Array(20).fill(16), 34, 16, 32])
        const snapshot = stats.snapshot()
        expect(snapshot.longFrames).toBe(1)
        expect(snapshot.histogram).toEqual([0, 20 + 1, 0, 1, 1])
    })
    it('keeps only the last 2 s for the rate, but accumulates the histogram', () => {
        const stats = new FrameStats()
        // 3 s at 30 Hz (33.3 ms), then 1 s at 120 Hz
        const end = feed(stats, 0, Array(90).fill(1000 / 30))
        feed(stats, end + 1000 / 120, Array(120).fill(1000 / 120))
        const snapshot = stats.snapshot()
        expect(snapshot.hz).toBeCloseTo(120, 3) // the 2 s window is mostly 120 Hz
        expect(snapshot.histogram[3]).toBeGreaterThan(80) // the 30 Hz frames remain counted
    })
    it('ignores a time that does not advance and a non-finite time', () => {
        const stats = new FrameStats()
        stats.push(10)
        stats.push(10)
        stats.push(5)
        stats.push(Number.NaN)
        expect(stats.snapshot().frames).toBe(0)
        expect(stats.snapshot().hz).toBeNull()
    })
    it('reset clears everything', () => {
        const stats = new FrameStats()
        feed(stats, 0, [16, 16, 100])
        stats.reset()
        expect(stats.snapshot()).toEqual({
            hz: null,
            histogram: [0, 0, 0, 0, 0],
            longFrames: 0,
            frames: 0,
        })
    })
})

describe('LatencyStats', () => {
    it('reports median and p95 of the values, and nothing for none', () => {
        const stats = new LatencyStats()
        expect(stats.snapshot()).toEqual({ count: 0, median: null, p95: null })
        for (let i = 1; i <= 100; i += 1) stats.add(i)
        const snapshot = stats.snapshot()
        expect(snapshot.count).toBe(100)
        expect(snapshot.median).toBe(50.5)
        expect(snapshot.p95).toBeCloseTo(95.05, 10)
    })
    it('keeps a bounded ring and ignores non-finite values', () => {
        const stats = new LatencyStats(3)
        for (const value of [1, 2, 3, 4, 5]) stats.add(value)
        stats.add(Number.POSITIVE_INFINITY)
        expect(stats.snapshot()).toMatchObject({ count: 3, median: 4 })
    })
})

/** A scripted page: frames are fired by hand, listeners are counted. */
function fakeHost() {
    let frame: ((time: number) => void) | null = null
    let handle = 0
    const listeners = new Map<string, (event: Event) => void>()
    const host: MeterHost & {
        fire(time: number): void
        move(timeStamp: number, target?: EventTarget | null): void
        calls: { request: number; cancel: number; add: number; remove: number }
    } = {
        calls: { request: 0, cancel: 0, add: 0, remove: 0 },
        requestFrame(callback) {
            host.calls.request += 1
            frame = callback
            return ++handle
        },
        cancelFrame() {
            host.calls.cancel += 1
            frame = null
        },
        target: {
            addEventListener(
                type: string,
                listener: EventListenerOrEventListenerObject
            ) {
                host.calls.add += 1
                listeners.set(type, listener as (event: Event) => void)
            },
            removeEventListener(type: string) {
                host.calls.remove += 1
                listeners.delete(type)
            },
        },
        ignore: (target) => (target as { hud?: boolean } | null)?.hud === true,
        fire(time) {
            const callback = frame
            frame = null
            callback?.(time)
        },
        move(timeStamp, target = null) {
            listeners.get('pointermove')?.({
                timeStamp,
                target,
            } as unknown as Event)
        },
    }
    return host
}

describe('HudMeter', () => {
    it('does nothing before start and after stop (zero cost when off)', () => {
        const host = fakeHost()
        const meter = new HudMeter(host)
        expect(host.calls).toEqual({ request: 0, cancel: 0, add: 0, remove: 0 })
        meter.start()
        meter.start()
        expect(host.calls).toMatchObject({ request: 1, add: 1 })
        meter.stop()
        meter.stop()
        expect(host.calls).toMatchObject({ cancel: 1, remove: 1 })
        host.fire(16) // a stale callback after stop schedules nothing
        expect(host.calls.request).toBe(1)
    })
    it('measures each pointermove against the next frame time, same clock', () => {
        const host = fakeHost()
        const meter = new HudMeter(host)
        meter.start()
        host.fire(1000)
        host.move(1002) // frame at 1008.3: 6.3 ms
        host.move(1004) // 4.3 ms
        host.fire(1008.3)
        host.move(1010) // next frame 1016.6: 6.6 ms
        host.fire(1016.6)
        const { latency, frame } = meter.snapshot()
        expect(latency.count).toBe(3)
        expect(latency.median).toBeCloseTo(6.3, 6)
        expect(latency.p95).toBeCloseTo(6.57, 2)
        expect(frame.frames).toBe(2)
    })
    it('ignores moves from the HUD and supports frame subscribers', () => {
        const host = fakeHost()
        const meter = new HudMeter(host)
        const seen: number[] = []
        const off = meter.subscribeFrames((time) => seen.push(time))
        meter.start()
        host.fire(1)
        host.move(2, { hud: true } as unknown as EventTarget)
        host.fire(3)
        off()
        host.fire(4)
        expect(seen).toEqual([1, 3])
        expect(meter.snapshot().latency.count).toBe(0)
    })
    it('reset clears the accumulated readings; toTraceHud maps them', () => {
        const host = fakeHost()
        const meter = new HudMeter(host)
        meter.start()
        host.fire(0)
        host.move(1)
        host.fire(16)
        host.fire(32)
        expect(toTraceHud(meter.snapshot())).toMatchObject({
            hz: 62.5,
            latency: { count: 1 },
        })
        meter.reset()
        expect(meter.snapshot().latency.count).toBe(0)
        expect(meter.snapshot().frame.frames).toBe(0)
    })
})
