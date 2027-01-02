import { describe, expect, it, vi } from 'vitest'
import { NativeAnimations } from '../../scope/execution/native_animations'
import type { Drive, Participant } from '../../scope/model'
import type { Track } from '../../solve'

function participant(): Participant {
    return { drive: { elapsed: -1 } as Drive } as Participant
}

function animation(currentTime: number | null, cancel = vi.fn()): Animation {
    return { currentTime, cancel } as unknown as Animation
}

describe('scope/native_animations', () => {
    it('adopts one animation per participant and replaces its track without cancelling', () => {
        const native = new NativeAnimations()
        const p = participant()
        const q = participant()
        const first = animation(0)
        const second = animation(0)
        const oldTrack = {} as Track
        const newTrack = {} as Track
        native.adopt(p, first, oldTrack)
        native.adopt(q, second, oldTrack)
        native.adopt(p, first, newTrack)
        expect(native.count).toBe(2)
        expect(native.get(p)).toEqual({ animation: first, track: newTrack })
        expect(native.get(p)?.track).toBe(newTrack)
        expect(native.get(q)).toEqual({ animation: second, track: oldTrack })
        expect(first.cancel).not.toHaveBeenCalled()
    })

    it('forgets before cancelling and propagates a throwing cancel', () => {
        const native = new NativeAnimations()
        const p = participant()
        const error = new Error('cancel')
        const cancel = vi.fn(() => {
            expect(native.get(p)).toBeUndefined()
            expect(native.count).toBe(0)
            throw error
        })
        native.adopt(p, animation(0, cancel), {} as Track)
        expect(() => native.stop(p)).toThrow(error)
        native.stop(p)
        expect(cancel).toHaveBeenCalledTimes(1)
    })

    it('synchronizes elapsed seconds from live animations only for current drives', () => {
        const native = new NativeAnimations()
        const p = participant()
        const q = participant()
        const r = participant()
        const a = animation(1250)
        const oldDrive = r.drive!
        native.adopt(p, a, {} as Track)
        native.adopt(q, animation(null), {} as Track)
        native.adopt(r, animation(3000), {} as Track)
        r.drive = null
        native.syncElapsed()
        expect(p.drive!.elapsed).toBe(1.25)
        expect(q.drive!.elapsed).toBe(0)
        expect(oldDrive.elapsed).toBe(-1)
        a.currentTime = 2500
        p.drive = { elapsed: -1 } as Drive
        native.syncElapsed()
        expect(p.drive.elapsed).toBe(2.5)
    })

    it('sets a running animation to the time it has, and no other', () => {
        const native = new NativeAnimations()
        const set: [string, number][] = []
        for (const playState of ['running', 'paused', 'finished']) {
            native.adopt(
                participant(),
                {
                    playState,
                    get currentTime() {
                        return 700
                    },
                    set currentTime(time: number) {
                        set.push([playState, time])
                    },
                } as unknown as Animation,
                {} as Track
            )
        }
        native.syncElapsed()
        expect(set).toEqual([['running', 700]])
    })
})
