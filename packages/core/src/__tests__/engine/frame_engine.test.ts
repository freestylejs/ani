import { afterEach, describe, expect, it, vi } from 'vitest'
import { type ChannelMotion, channel, FrameEngine } from '~/engine'
import { JUMP } from '~/engine/channel'
import { createManualClock } from '~/testing'

/**
 * FrameEngine (ARCHITECTURE §5): subscribes only while something moves or a
 * callback is pending (C-5.1), keeps its own time (C-5.2), schedules on it
 * (C-5.3), resolves reduced motion (C-5.5) and stops for good (C-5.6).
 */

const SNAP: ChannelMotion = {
    kind: 'spring',
    spring: { duration: 0.4, bounce: 0 },
    reduced: { kind: 'tween', duration: 0.2 },
}

class Box extends FrameEngine {
    readonly x = channel(0)
    readonly drawn: number[] = []
    readonly steps: number[] = []
    moveTo(to: number) {
        this.x.retarget(to, this.now, this.motion(SNAP))
        this.wake()
    }
    release(to: number, velocity: number) {
        this.x.launch(to, this.now, this.motion(SNAP), {
            value: this.x.valueAt(this.now),
            velocity,
        })
        this.wake()
    }
    at(at: number, run: (at: number) => void) {
        return this.schedule(at, run)
    }
    drop(id: number) {
        this.cancel(id)
    }
    get time() {
        return this.now
    }
    resolve(m: ChannelMotion) {
        return this.motion(m)
    }
    protected step(time: number) {
        this.steps.push(time)
    }
    protected moving(time: number) {
        return !this.x.settledAt(time)
    }
    protected draw(time: number) {
        this.drawn.push(this.x.valueAt(time))
    }
}

afterEach(() => vi.restoreAllMocks())

describe('subscribes only while something moves (C-5.1)', () => {
    it('an idle engine is not a subscriber; a motion subscribes it until settled', () => {
        const m = createManualClock()
        const box = new Box(m.clock)
        expect(m.clock.size).toBe(0)
        box.moveTo(100)
        expect(m.clock.size).toBe(1)
        m.frames(120)
        expect(box.x.valueAt(box.time)).toBe(100)
        expect(m.clock.size).toBe(0)
        const frames = box.steps.length
        m.frames(10)
        expect(box.steps.length).toBe(frames)
    })

    it('step runs in update and draw in commit, once per frame, with the same time', () => {
        const m = createManualClock()
        const box = new Box(m.clock)
        box.moveTo(10)
        m.frame()
        m.frame()
        expect(box.steps).toHaveLength(2)
        expect(box.drawn).toHaveLength(2)
        expect(box.drawn[1]).toBe(box.x.valueAt(box.steps[1]!))
    })
})

describe('a clock that lets go of it (C-2.2)', () => {
    it('a command after clock.dispose() draws again', () => {
        const m = createManualClock()
        const box = new Box(m.clock)
        box.moveTo(100)
        m.frames(3)
        m.clock.dispose()
        expect(m.clock.size).toBe(0)
        box.moveTo(50)
        m.frames(120)
        expect(box.drawn.at(-1)).toBe(50)
        expect(m.clock.size).toBe(0)
    })

    it('so does one after three frames that threw', () => {
        const onError = vi.fn()
        const m = createManualClock({ onError })
        const box = new Box(m.clock)
        const drawn = vi.spyOn(box.drawn, 'push').mockImplementation(() => {
            throw new Error('broken')
        })
        box.moveTo(100)
        m.frames(5)
        expect(onError).toHaveBeenCalledTimes(4)
        expect(m.clock.size).toBe(0)
        drawn.mockRestore()
        box.moveTo(50)
        m.frames(120)
        expect(box.drawn.at(-1)).toBe(50)
    })
})

describe('the engine keeps its own time (C-5.2)', () => {
    it('asleep, time stands still; the first frame after the wake advances by the time since the wake', () => {
        const m = createManualClock()
        const box = new Box(m.clock)
        m.advance(5000)
        expect(box.time).toBe(0)
        box.moveTo(50)
        m.frame(16)
        expect(box.steps[0]).toBeCloseTo(0.016, 12)
    })

    it('awake between frames, now is the last frame plus the time since it', () => {
        const m = createManualClock()
        const box = new Box(m.clock)
        box.moveTo(50)
        m.frame(16)
        const last = box.steps[0]!
        m.advance(5)
        expect(box.time).toBeCloseTo(last + 0.005, 12)
    })

    it('a release between frames starts at the last frame plus the time since it, and the next frame continues from there', () => {
        const m = createManualClock()
        const box = new Box(m.clock)
        box.moveTo(50)
        m.frame(16)
        m.advance(6)
        box.release(0, 600)
        const start = box.time
        expect(start).toBeCloseTo(box.steps[0]! + 0.006, 12)
        expect(box.x.velocityAt(start)).toBeCloseTo(600, 9)
        m.frame(10)
        expect(box.steps[1]).toBeCloseTo(box.steps[0]! + 0.016, 12)
    })
})

describe('scheduling on the engine time (C-5.3)', () => {
    it('runs callbacks at or after their time, in (time, insertion) order, before step', () => {
        const m = createManualClock()
        const box = new Box(m.clock)
        const seen: string[] = []
        // each entry also records how many steps ran before it
        const mark = (name: string) => (at: number) =>
            seen.push(`${name}@${at}#${box.steps.length}`)
        box.at(0.03, mark('b'))
        box.at(0.01, mark('a'))
        box.at(0.03, mark('c'))
        m.frame(16)
        expect(seen).toEqual(['a@0.01#0'])
        expect(box.steps).toHaveLength(1)
        m.frame(16)
        expect(seen).toEqual(['a@0.01#0', 'b@0.03#1', 'c@0.03#1'])
        expect(box.steps).toHaveLength(2)
    })

    it('a callback scheduled by a due callback for a time already reached runs in the same frame', () => {
        const m = createManualClock()
        const box = new Box(m.clock)
        const seen: number[] = []
        box.at(0.01, () => box.at(0.012, (at) => seen.push(at)))
        m.frame(16)
        expect(seen).toEqual([0.012])
    })

    it('a pending callback keeps the engine awake; cancel drops it', () => {
        const m = createManualClock()
        const box = new Box(m.clock)
        const run = vi.fn()
        const id = box.at(1, run)
        expect(m.clock.size).toBe(1)
        box.drop(id)
        m.frames(80)
        expect(run).not.toHaveBeenCalled()
        expect(m.clock.size).toBe(0)
    })

    it('timers are gesture-shaped and fire on the engine frames', () => {
        const m = createManualClock()
        const box = new Box(m.clock)
        const fired = vi.fn()
        expect(box.timers.now()).toBe(m.now)
        box.timers.setTimeout(fired, 40)
        m.frames(2, 16)
        expect(fired).not.toHaveBeenCalled()
        m.frame(16)
        expect(fired).toHaveBeenCalledTimes(1)
        const handle = box.timers.setTimeout(fired, 10)
        box.timers.clearTimeout(handle)
        m.frames(5)
        expect(fired).toHaveBeenCalledTimes(1)
    })
})

describe('reduced motion resolution (C-5.5)', () => {
    it('motion(m) is m normally; reduced, a spring becomes its substitute (JUMP without one) and a tween or a jump is kept', () => {
        const m = createManualClock()
        const box = new Box(m.clock)
        expect(box.resolve(SNAP)).toBe(SNAP)
        m.setReducedMotion(true)
        expect(box.resolve(SNAP)).toEqual({ kind: 'tween', duration: 0.2 })
        expect(box.resolve({ kind: 'spring', spring: { duration: 0.3 } })).toBe(
            JUMP
        )
        const tween: ChannelMotion = { kind: 'tween', duration: 0.5 }
        expect(box.resolve(tween)).toBe(tween)
        expect(box.resolve(JUMP)).toBe(JUMP)
    })

    it('a reduced engine animates by its substitute', () => {
        const m = createManualClock({ reducedMotion: true })
        const box = new Box(m.clock)
        box.moveTo(10)
        m.frames(6, 16)
        expect(box.x.valueAt(box.time)).toBeGreaterThan(0)
        expect(box.x.valueAt(box.time)).toBeLessThan(10)
        m.frames(8, 16)
        expect(box.x.valueAt(box.time)).toBe(10)
        expect(box.x.settlesAt).toBeCloseTo(0.2, 12)
    })
})

describe('dispose stops for good (C-5.6)', () => {
    it('nothing scheduled runs, nothing is drawn, and the engine unsubscribes', () => {
        const m = createManualClock()
        const box = new Box(m.clock)
        const run = vi.fn()
        box.moveTo(100)
        box.at(0.05, run)
        m.frame()
        const drawn = box.drawn.length
        box.dispose()
        expect(box.disposed).toBe(true)
        expect(m.clock.size).toBe(0)
        m.frames(10)
        expect(run).not.toHaveBeenCalled()
        expect(box.drawn.length).toBe(drawn)
    })

    it('a wake after dispose does nothing and warns once, naming useAniEngine (development)', () => {
        const warn = vi
            .spyOn(console, 'warn')
            .mockImplementation(() => undefined)
        const m = createManualClock()
        const box = new Box(m.clock)
        box.dispose()
        box.moveTo(10)
        box.moveTo(20)
        expect(m.clock.size).toBe(0)
        const calls = warn.mock.calls.filter((args) =>
            String(args[0]).includes('ANI_DEV_DISPOSED_USE')
        )
        expect(calls).toHaveLength(1)
        expect(String(calls[0]![0])).toContain('useAniEngine')
    })
})
