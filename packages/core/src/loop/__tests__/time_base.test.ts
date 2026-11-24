import { describe, expect, it, vi } from 'vitest'
import { TimeBase } from '../time_base'

describe('TimeBase', () => {
    // A 20 ms ordinary frame, 100 ms lag threshold, and a gap on either
    // side of (or exactly at) that threshold. Each row pins uncapped and
    // capped seconds, then exercises the same cases at three scales.
    it.each([
        { suspended: false, gap: 60, uncapped: 0.06, capped: 0.03 },
        { suspended: false, gap: 100, uncapped: 0.1, capped: 0.03 },
        { suspended: false, gap: 101, uncapped: 0.02, capped: 0.02 },
        { suspended: true, gap: 60, uncapped: 0.02, capped: 0.02 },
        { suspended: true, gap: 100, uncapped: 0.02, capped: 0.02 },
        { suspended: true, gap: 101, uncapped: 0.02, capped: 0.02 },
    ])('computes gap $gap ms with suspended=$suspended, cap before scale', ({
        suspended,
        gap,
        uncapped,
        capped,
    }) => {
        for (const [maxDeltaTime, expected] of [
            [Infinity, uncapped],
            [0.03, capped],
            [0.01, 0.01],
        ] as const) {
            for (const scale of [0, 1, 2]) {
                const time = new TimeBase(() => 0)
                time.restart(0)
                time.beginFrame(20, false)
                time.configure({ lagThreshold: 0.1, maxDeltaTime })
                time.scale = scale
                expect(time.beginFrame(20 + gap, suspended)).toBe(
                    expected * scale
                )
            }
        }
    })

    it('updates ordinary frame only for a positive unsuspended gap up to and including 1/20', () => {
        const time = new TimeBase(() => 0)
        time.configure({ lagThreshold: Infinity })
        time.restart(1000)

        expect(time.beginFrame(1020, false)).toBe(0.02)
        expect(time.joinDelta(1020, 0, true)).toBe(0.02)
        expect(time.beginFrame(1070, false)).toBe(0.05)
        expect(time.joinDelta(1070, 0, true)).toBe(0.05)
        expect(time.beginFrame(1121, false)).toBe(0.051)
        expect(time.joinDelta(1121, 0, true)).toBe(0.05)
        expect(time.beginFrame(1121, false)).toBe(0)
        expect(time.joinDelta(1121, 0, true)).toBe(0.05)
        expect(time.beginFrame(1151, true)).toBe(0.03)
        expect(time.joinDelta(1151, 0, true)).toBe(0.05)
        expect(time.beginFrame(1141, false)).toBe(0)
        expect(time.joinDelta(1141, 0, true)).toBe(0.05)
        expect(time.beginFrame(Number.NaN, false)).toBe(0)
        expect(time.joinDelta(1141, 0, true)).toBe(0.05)
    })

    it('uses the previous ordinary frame for dt and the updated one for a join delta', () => {
        const time = new TimeBase(() => 0)
        time.configure({ lagThreshold: 0.03 })
        time.restart(0)
        expect(time.beginFrame(40, false)).toBe(0.016666666666666666)
        expect(time.joinDelta(40, 0, false)).toBe(0.04)
    })

    it('limits a suspended join to its own elapsed time even below the ordinary frame', () => {
        const time = new TimeBase(() => 0)
        time.restart(0)
        time.beginFrame(20, false)
        expect(time.beginFrame(320, true)).toBe(0.02)
        expect(time.joinDelta(320, 315, true)).toBe(0.005)
        expect(time.joinDelta(320, 320, true)).toBe(0)
        expect(time.joinDelta(320, 321, true)).toBe(0)
    })

    it('captures frame time and scale, reading now only for startDelta outside a frame', () => {
        const now = vi.fn(() => 1000)
        const time = new TimeBase(now)
        time.configure({ lagThreshold: Infinity })
        time.scale = 2
        time.restart(1000)
        expect(now).not.toHaveBeenCalled()
        expect(time.startDelta(990, false)).toBe(0.02)
        expect(time.startDelta(1000, false)).toBe(0)
        expect(time.startDelta(1010, false)).toBe(0)
        expect(now).toHaveBeenCalledTimes(3)

        expect(time.beginFrame(1020, false)).toBe(0.04)
        time.scale = 4
        now.mockReturnValue(1020)
        expect(time.startDelta(1000, true)).toBe(0.04)
        expect(time.startDelta(1020, true)).toBe(0)
        expect(time.startDelta(1030, true)).toBe(0)
        expect(time.joinDelta(1020, 1010, false)).toBe(0.02)
        expect(now).toHaveBeenCalledTimes(3)

        expect(time.startDelta(1000, false)).toBe(0.08)
        expect(now).toHaveBeenCalledTimes(4)
        time.configure({ maxDeltaTime: 0.01 })
        expect(time.startDelta(1000, true)).toBe(0.02)
        expect(time.startDelta(1000, false)).toBe(0.04)
        expect(now).toHaveBeenCalledTimes(5)
    })

    it('restarts elapsed time without resetting the ordinary frame or captured frame', () => {
        const now = vi.fn(() => 5000)
        const time = new TimeBase(now)
        time.restart(1000)
        expect(time.beginFrame(1040, false)).toBe(0.04)
        time.restart(2000)
        expect(time.startDelta(1000, true)).toBe(0.04)
        expect(time.beginFrame(2100, false)).toBe(0.1)
        expect(time.beginFrame(3100, false)).toBe(0.04)
        expect(now).not.toHaveBeenCalled()
    })

    it('validates configure in shape/key/lag/max order and leaves timing unchanged on error', () => {
        const time = new TimeBase(() => 0)
        time.configure({ lagThreshold: 0.1, maxDeltaTime: 0.03 })
        time.scale = 2
        time.beginFrame(20, false)
        expect(() => time.configure(0.2 as never)).toThrowError(
            '[ANI_INVALID_OPTIONS] [Clock] configure() takes { lagThreshold, maxDeltaTime }. Did you mean { maxDeltaTime: 0.2 }?'
        )
        expect(() =>
            time.configure({ unknown: true, lagThreshold: -1 } as never)
        ).toThrowError(
            '[ANI_INVALID_OPTIONS] [Clock] configure() received unknown option "unknown". configure takes { lagThreshold, maxDeltaTime }.'
        )
        expect(() =>
            time.configure({ lagThreshold: Number.NaN, maxDeltaTime: -1 })
        ).toThrowError(
            '[ANI_INVALID_OPTIONS] [Clock] lagThreshold must be a positive number (Infinity allowed), received NaN.'
        )
        expect(() =>
            time.configure({ lagThreshold: 0.2, maxDeltaTime: 0 })
        ).toThrowError(
            '[ANI_INVALID_OPTIONS] [Clock] maxDeltaTime must be a positive number (Infinity allowed), received 0.'
        )
        expect(time.beginFrame(170, false)).toBe(0.04)
        expect(time.beginFrame(250, false)).toBe(0.06)
        // Omitted fields retain their values.
        time.configure({ lagThreshold: Infinity })
        expect(time.beginFrame(350, false)).toBe(0.06)
        time.configure({ maxDeltaTime: Infinity })
        expect(time.beginFrame(450, false)).toBe(0.2)
    })

    it('rejects invalid scale without changing the live or captured scale', () => {
        const time = new TimeBase(() => 0)
        time.scale = 2
        expect(time.beginFrame(20, false)).toBe(0.04)
        for (const value of [Infinity, -1, Number.NaN]) {
            expect(() => {
                time.scale = value
            }).toThrowError(
                `[ANI_INVALID_OPTIONS] [Clock] timeScale must be a finite number >= 0, received ${String(value)}.`
            )
            expect(time.scale).toBe(2)
        }
        expect(time.joinDelta(20, 10, false)).toBe(0.02)
        expect(time.beginFrame(40, false)).toBe(0.04)
    })

    it('restores four defaults but leaves lastTimestamp, frameTimestamp and frameScale intact', () => {
        const time = new TimeBase(() => 1360)
        time.configure({ lagThreshold: 0.1, maxDeltaTime: 0.02 })
        time.scale = 3
        time.restart(1000)
        expect(time.beginFrame(1040, false)).toBe(0.06)
        expect(time.beginFrame(1340, true)).toBe(0.06)

        time.restoreDefaults()

        expect(time.scale).toBe(1)
        expect(time.startDelta(1330, true)).toBe(0.03)
        expect(time.startDelta(1320, true)).toBe(0.05)
        expect(time.startDelta(1300, false)).toBe(0.016666666666666666)
        expect(time.joinDelta(1340, 1330, false)).toBe(0.03)
        expect(time.beginFrame(1370, false)).toBe(0.03)
        expect(time.beginFrame(1570, false)).toBe(0.2)
    })
})
