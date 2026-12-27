/**
 * follow's commands (ARCHITECTURE C-6.2, C-4.6): a `set` validates and
 * changes the target at once; the next update launches what the frame's
 * commands changed, from the state at the follower's time, so the commands of
 * one frame make one launch. A key whose target did not change and that no
 * command gave a velocity keeps its leg.
 */
import { describe, expect, it, vi } from 'vitest'
import type { RunResult } from '~/ani/core'
import { channel } from '~/engine/channel'
import { isAniError } from '~/error'
import { physics } from '~/physics'
import { createManualClock } from '~/testing'
import { follow } from '../follow'

const TOLERANCE = { position: 1e-3, speed: 1e-3 }

/** An application's own spring whose settle queries are counted: one per launched key (C-4.1). */
function countedSpring(bounce = 0.2) {
    const inner = physics.spring({ duration: 0.5, bounce })
    const settle = vi.fn(inner.settleTime.bind(inner))
    const { duration, omega, zeta } = inner
    return {
        spring: {
            duration,
            bounce,
            omega,
            zeta,
            at: inner.at.bind(inner),
            velocity: inner.velocity.bind(inner),
            settleTime: settle,
        },
        launches: () => settle.mock.calls.length,
        reset: () => settle.mockClear(),
    }
}

function trace(
    f: { value: Record<string, number> },
    m: { frame(ms?: number): void },
    frames: number
) {
    const out: Record<string, number>[] = []
    for (let i = 0; i < frames; i++) {
        m.frame(8)
        out.push({ ...f.value })
    }
    return out
}

describe('the commands of one frame make one launch', () => {
    it('several sets between frames launch once, toward the merged target', () => {
        const counted = countedSpring()
        const m = createManualClock()
        const f = follow(
            { x: 0, y: 0 },
            { clock: m.clock, spring: counted.spring }
        )
        void f.set({ x: 50 })
        m.frames(3, 8)
        counted.reset()
        void f.set({ x: 80 })
        void f.set({ y: 30 })
        void f.set({ x: 120 }, { velocity: { y: 400 } })
        expect(counted.launches()).toBe(0)
        expect(f.target).toEqual({ x: 120, y: 30 })
        m.frame(8)
        // x and y each launched once
        expect(counted.launches()).toBe(2)
    })

    it('the trajectory is that of the last command alone, bit for bit', () => {
        const m = createManualClock()
        const f = follow({ x: 0, y: 0 }, { clock: m.clock })
        const r = createManualClock()
        const reference = follow({ x: 0, y: 0 }, { clock: r.clock })
        for (const g of [f, reference]) void g.set({ x: 100, y: 100 })
        m.frames(5, 8)
        r.frames(5, 8)
        void f.set({ x: -40 })
        void f.set({ y: 10 }, { velocity: { x: 900 } })
        void f.set({ x: 60 })
        // what the three commands add up to, as one command
        void reference.set({ x: 60, y: 10 }, { velocity: { x: 900 } })
        expect(f.velocity).toEqual(reference.velocity)
        expect(trace(f, m, 90)).toEqual(trace(reference, r, 90))
    })

    it('matches the closed form launched at the frame time from the carried state', () => {
        const spring = { duration: 0.4, bounce: 0.3 }
        const m = createManualClock()
        const f = follow({ x: 0 }, { clock: m.clock, spring })
        void f.set({ x: 100 })
        m.frames(6, 8)
        const at = f.value.x
        const velocity = f.velocity.x
        void f.set({ x: 10 })
        void f.set({ x: 20 })
        const s = physics.spring(spring)
        const seen = trace(f, m, 20).map((v) => v.x)
        for (let k = 0; k < seen.length; k++) {
            const t = (k + 1) * 0.008
            expect(seen[k]).toBeCloseTo(20 + s.at(t, at - 20, velocity), 9)
        }
    })

    it('resolves every replaced promise interrupted at once, in order, and the last ended', async () => {
        const m = createManualClock()
        const f = follow({ x: 0 }, { clock: m.clock })
        const order: string[] = []
        const track = (name: string, p: Promise<RunResult>) =>
            p.then((result) => {
                order.push(`${name}:${result}`)
            })
        const done = [
            track('a', f.set({ x: 10 })),
            track('b', f.set({ x: 20 })),
            track('c', f.set({ x: 30 })),
        ]
        await Promise.resolve()
        expect(order).toEqual(['a:interrupted', 'b:interrupted'])
        while (f.status === 'PLAYING') m.frame(8)
        await Promise.all(done)
        expect(order).toEqual(['a:interrupted', 'b:interrupted', 'c:ended'])
    })

    it('notifies once per frame, whatever the number of commands, with the frame state', () => {
        const m = createManualClock()
        const f = follow({ x: 0 }, { clock: m.clock })
        const seen: { x: number; status: string }[] = []
        f.onUpdate((frame) => {
            seen.push({ x: frame.state.x, status: frame.status })
        })
        void f.set({ x: 10 })
        void f.set({ x: 20 })
        void f.set({ x: 30 })
        expect(seen).toEqual([])
        m.frame(8)
        expect(seen).toEqual([{ x: f.value.x, status: 'PLAYING' }])
        void f.set({ x: 40 })
        void f.set({ x: 50 })
        m.frame(8)
        expect(seen).toHaveLength(2)
        expect(seen[1]).toEqual({ x: f.value.x, status: 'PLAYING' })
    })

    it('an invalid command throws at once with its code and drops nothing given before it', () => {
        const m = createManualClock()
        const f = follow({ x: 0, y: 0 }, { clock: m.clock })
        const r = createManualClock()
        const reference = follow({ x: 0, y: 0 }, { clock: r.clock })
        const first = f.set({ x: 100 }, { velocity: { y: 50 } })
        void reference.set({ x: 100 }, { velocity: { y: 50 } })
        const settled: RunResult[] = []
        void first.then((result) => settled.push(result))
        const codeOf = (fn: () => unknown) => {
            try {
                fn()
            } catch (error) {
                return [
                    error instanceof RangeError
                        ? 'RangeError'
                        : (error as Error).name,
                    isAniError(error) && error.code,
                ]
            }
            return null
        }
        expect(codeOf(() => f.set({ x: Number.NaN }))).toEqual([
            'RangeError',
            'ANI_INVALID_CONFIG',
        ])
        expect(codeOf(() => f.set({ z: 1 } as never))).toEqual([
            'TypeError',
            'ANI_INVALID_CONFIG',
        ])
        expect(
            codeOf(() =>
                f.set({ x: 5 }, { velocity: { y: Number.POSITIVE_INFINITY } })
            )
        ).toEqual(['RangeError', 'ANI_INVALID_CONFIG'])
        // the rejected commands changed nothing: not the target, not the
        // pending velocity, not the running promise
        expect(f.target).toEqual({ x: 100, y: 0 })
        expect(f.velocity).toEqual({ x: 0, y: 50 })
        expect(trace(f, m, 40)).toEqual(trace(reference, r, 40))
        expect(settled).toEqual([])
    })

    it('a jump between the commands and the frame drops the commands', () => {
        const counted = countedSpring()
        const m = createManualClock()
        const f = follow({ x: 0 }, { clock: m.clock, spring: counted.spring })
        void f.set({ x: 100 }, { velocity: { x: 300 } })
        f.jump({ x: 7 })
        m.frame(8)
        expect(counted.launches()).toBe(0)
        expect(f.value).toEqual({ x: 7 })
        expect(f.status).toBe('IDLE')
        void f.set({ x: 50 })
        // the dropped velocity does not come back
        expect(f.velocity).toEqual({ x: 0 })
    })

    it('a normal set after a reduced-motion set in the same frame launches toward the newest target', async () => {
        const m = createManualClock()
        const f = follow({ x: 0 }, { clock: m.clock })
        void f.set({ x: 100 })
        m.frames(4, 8)
        const stopped = f.value.x
        m.setReducedMotion(true)
        const reduced = f.set({ x: 300 })
        m.setReducedMotion(false)
        const normal = f.set({ x: 200 })
        expect(await reduced).toBe('interrupted')
        m.frame(8)
        // the reduced set stopped the spring; the newest command moves on from there
        expect(f.value.x).toBeGreaterThan(stopped)
        expect(f.value.x).toBeLessThan(200)
        while (f.status === 'PLAYING') m.frame(8)
        expect(await normal).toBe('ended')
        expect(f.value.x).toBe(200)
    })
})

describe('an unchanged key keeps its leg (C-6.2)', () => {
    it('is not relaunched while other keys are retargeted every frame', () => {
        const counted = countedSpring()
        const m = createManualClock()
        const f = follow(
            { x: 0, y: 0 },
            { clock: m.clock, spring: counted.spring }
        )
        void f.set({ x: 100, y: 100 })
        m.frame(8)
        counted.reset()
        for (let k = 0; k < 30; k++) {
            void f.set({ x: 101 + k })
            m.frame(8)
        }
        // only x launched: once per frame
        expect(counted.launches()).toBe(30)
    })

    it('follows its first launch bit for bit, where relaunching would re-round it', () => {
        const spring = { duration: 0.5, bounce: 0.2 }
        const m = createManualClock()
        const f = follow({ x: 0, y: 0 }, { clock: m.clock, spring })
        void f.set({ x: 100, y: 100 })
        // the relaunch-free reference: y's leg as first launched, on the
        // follower's time (frames of 8 ms from 0)
        const once = channel(0, TOLERANCE)
        once.launch(
            100,
            0,
            { kind: 'spring', spring },
            { value: 0, velocity: 0 }
        )
        // what relaunching the same target every frame gives
        const relaunched = channel(0, TOLERANCE)
        relaunched.launch(
            100,
            0,
            { kind: 'spring', spring },
            { value: 0, velocity: 0 }
        )
        let drift = 0
        let time = 0
        for (let k = 0; k < 150; k++) {
            void f.set({ x: 100 + Math.sin(k) * 50, y: 100 })
            relaunched.launch(
                100,
                time,
                { kind: 'spring', spring },
                {
                    value: relaunched.valueAt(time),
                    velocity: relaunched.velocityAt(time),
                }
            )
            m.frame(8)
            time += 0.008
            expect(f.value.y).toBe(once.valueAt(time))
            if (relaunched.valueAt(time) !== once.valueAt(time)) drift++
        }
        // the trajectory is the same in exact arithmetic; relaunching re-rounds it
        expect(drift).toBeGreaterThan(0)
    })

    it('a velocity given for an unchanged target relaunches that key', () => {
        const counted = countedSpring()
        const m = createManualClock()
        const f = follow(
            { x: 0, y: 0 },
            { clock: m.clock, spring: counted.spring }
        )
        void f.set({ x: 100, y: 100 })
        m.frames(3, 8)
        counted.reset()
        const x = f.value.x
        void f.set({ y: 100 }, { velocity: { y: -250 } })
        expect(f.velocity.y).toBe(-250)
        m.frame(8)
        expect(counted.launches()).toBe(1)
        const s = physics.spring({ duration: 0.5, bounce: 0.2 })
        const once = channel(0, TOLERANCE)
        once.launch(
            100,
            0,
            { kind: 'spring', spring: { duration: 0.5, bounce: 0.2 } },
            { value: 0, velocity: 0 }
        )
        // x kept its leg; y moves from its state with the given velocity
        expect(f.value.x).toBe(once.valueAt(0.032))
        expect(x).toBe(once.valueAt(0.024))
        expect(f.value.y).toBeCloseTo(
            100 + s.at(0.008, once.valueAt(0.024) - 100, -250),
            9
        )
    })

    it('a set from idle to the current target with a zero velocity still ends at once', async () => {
        const m = createManualClock()
        const f = follow({ x: 3 }, { clock: m.clock })
        expect(await f.set({ x: 3 }, { velocity: { x: 0 } })).toBe('ended')
        expect(f.status).toBe('IDLE')
        expect(m.clock.size).toBe(0)
    })
})

describe('records are built on read', () => {
    it('value is one frozen record per frame, target one per command', () => {
        const m = createManualClock()
        const f = follow({ x: 0, y: 1 }, { clock: m.clock })
        expect(f.value).toBe(f.value)
        expect(Object.isFrozen(f.value)).toBe(true)
        void f.set({ x: 10 })
        const target = f.target
        expect(target).toEqual({ x: 10, y: 1 })
        expect(Object.isFrozen(target)).toBe(true)
        expect(f.target).toBe(target)
        m.frame(8)
        const value = f.value
        expect(f.value).toBe(value)
        expect(f.target).toBe(target)
        m.frame(8)
        expect(f.value).not.toBe(value)
        expect(f.value.x).toBeGreaterThan(value.x)
    })

    it('a listener frame carries the value record of that frame', () => {
        const m = createManualClock()
        const f = follow({ x: 0 }, { clock: m.clock })
        const states: unknown[] = []
        f.onUpdate((frame) => states.push(frame.state))
        void f.set({ x: 10 })
        m.frame(8)
        expect(states[0]).toBe(f.value)
        m.frame(8)
        expect(states[1]).toBe(f.value)
        expect(states[0]).not.toBe(states[1])
    })

    it('listeners follow the timelines notifier: live set, bounded re-entry (C-6.4)', () => {
        const m = createManualClock()
        const f = follow({ x: 0 }, { clock: m.clock })
        const calls: string[] = []
        const late = () => calls.push('late')
        let removeB: () => void = () => undefined
        f.onUpdate(() => {
            calls.push('a')
            removeB()
            f.onUpdate(late)
        })
        removeB = f.onUpdate(() => calls.push('b'))
        f.jump({ x: 1 })
        // b was removed before its turn; late, added during it, is called
        expect(calls).toEqual(['a', 'late'])

        // a listener that jumps from its own notification nests at most twice
        const g = follow({ x: 0 }, { clock: m.clock })
        let depth = 0
        g.onUpdate(() => {
            depth += 1
            g.jump({ x: depth })
        })
        g.jump({ x: -1 })
        expect(depth).toBe(2)
    })
})
