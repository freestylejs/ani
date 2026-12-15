/**
 * One frame-clock write path (ARCHITECTURE C-12): `rafTimeline`, `rafGroup`
 * and `follow` write a binding without a resolver through the compiled value
 * plan, each lane rounded to its kind's grid before the same-value compare, so
 * a settling tail stops writing once its rounded value stops changing. A
 * binding with a resolver keeps the exact sheet path.
 */
import { describe, expect, it } from 'vitest'
import { ani } from '~/nodes'
import { createManualClock } from '~/testing'
import { timing } from '~/timing'
import { follow } from '../follow'
import { rafGroup } from '../group'
import { rafTimeline } from '../timeline'

/** A style that records every declaration written to it, in order. */
function recorder() {
    const calls: [string, unknown][] = []
    const style = new Proxy({} as Record<string, unknown>, {
        set(_target, prop, value) {
            calls.push([String(prop), value])
            return true
        },
        get(_target, prop) {
            if (prop === 'setProperty') {
                return (name: string, value: string) => {
                    calls.push([name, value])
                }
            }
            return undefined
        },
    })
    return { target: { style: style as unknown as CSSStyleDeclaration }, calls }
}

const SPRING = timing.spring({ duration: 0.4, bounce: 0 })

describe('rafTimeline.bind writes through the value path (C-12.1)', () => {
    it('writes each kind on its grid, transform parts in key order', () => {
        const m = createManualClock()
        const line = rafTimeline(
            ani({
                to: { translateX: 100, scale: 2, opacity: 1 },
                duration: 3,
                timing: timing.linear(),
            }),
            { clock: m.clock }
        )
        const { target, calls } = recorder()
        line.bind(target)
        line.play({ from: { translateX: 0, scale: 1, opacity: 0 } })
        calls.length = 0
        m.frame(1000 / 7)
        const t = 1 / 7 / 3
        expect(calls).toEqual([
            ['opacity', Math.round(t * 1e4) / 1e4],
            [
                'transform',
                `translateX(${Math.round(t * 100 * 1e3) / 1e3}px) scale(${Math.round((1 + t) * 1e6) / 1e6})`,
            ],
        ])
    })

    it('writes the current value at once on bind, through the same path', () => {
        const m = createManualClock()
        const line = rafTimeline(ani({ to: { width: 10 }, duration: 1 }), {
            clock: m.clock,
        })
        line.play({ from: { width: 1.23456789 } })
        const { target, calls } = recorder()
        line.bind(target)
        expect(calls).toEqual([['width', '1.235px']])
    })

    it('a settling spring tail stops writing while the timeline still runs', () => {
        const m = createManualClock()
        const line = rafTimeline(
            ani({ to: { translateX: 300 }, duration: 10, timing: SPRING }),
            { clock: m.clock, reducedMotion: 'ignore' }
        )
        const { target, calls } = recorder()
        line.bind(target)
        void line.play({ from: { translateX: 0 } })
        let frames = 0
        let quietFrames = 0
        let lastWrite = ''
        while (line.status === 'PLAYING' && frames < 2000) {
            const before = calls.length
            m.frame(1000 / 120)
            frames++
            if (calls.length === before) quietFrames++
            else lastWrite = String(calls.at(-1)![1])
        }
        expect(line.status).toBe('ENDED')
        expect(lastWrite).toBe('translateX(300px)')
        // the spring runs to its exact settle time (tolerance 1e-3), but the
        // last frames move the value less than 1/1000 px: they write nothing
        expect(quietFrames).toBeGreaterThan(5)
        expect(calls.length).toBe(frames - quietFrames + 1)
    })

    it('a binding with a resolver keeps the exact sheet path', () => {
        const m = createManualClock()
        const line = rafTimeline(
            ani({ to: { x: 1 }, duration: 1, timing: timing.linear() }),
            {
                clock: m.clock,
            }
        )
        const { target, calls } = recorder()
        line.bind(target, {
            resolver: { x: (x) => ({ key: '--x', value: x }) },
        })
        line.play({ from: { x: 0 } })
        calls.length = 0
        m.frame(1000 / 3)
        expect(calls).toHaveLength(1)
        expect(calls[0]![0]).toBe('--x')
        // unrounded: far more digits than any grid keeps
        expect(Math.abs(Number(calls[0]![1]) - 1 / 3)).toBeLessThan(1e-12)
        expect(String(calls[0]![1]).length).toBeGreaterThan(15)
    })

    it('a run with another key layout writes every declaration of its first frame', () => {
        const m = createManualClock()
        const line = rafTimeline(ani({ to: { opacity: 1 }, duration: 1 }), {
            clock: m.clock,
        })
        const { target, calls } = recorder()
        line.bind(target)
        line.play({ from: { opacity: 0.5 } })
        line.play({ from: { opacity: 0.5 } })
        // same layout: the written opacity is still on the element
        expect(calls).toEqual([['opacity', 0.5]])
    })
})

describe('rafGroup writes on the same grid (C-12.1)', () => {
    it('shared transforms and per-target writes are rounded alike', () => {
        const m = createManualClock()
        const group = rafGroup(
            ani({
                to: { translateX: 100, rotate: 90 },
                duration: 3,
                timing: timing.linear(),
            }),
            { clock: m.clock }
        )
        const a = recorder()
        const b = recorder()
        group.bind([a.target, b.target])
        group.play({ from: { translateX: 0, rotate: 0 } })
        a.calls.length = 0
        b.calls.length = 0
        m.frame(1000 / 7)
        const t = 1 / 7 / 3
        const text = `translateX(${Math.round(t * 100 * 1e3) / 1e3}px) rotate(${Math.round(t * 90 * 1e5) / 1e5}deg)`
        expect(a.calls).toEqual([['transform', text]])
        expect(b.calls).toEqual([['transform', text]])
    })
})

describe('follow writes through the value path (C-12.1)', () => {
    it('a settling tail stops writing before the follower settles', () => {
        const m = createManualClock()
        const f = follow({ translateX: 0, opacity: 0 }, { clock: m.clock })
        const { target, calls } = recorder()
        f.bind(target)
        expect(calls).toEqual([
            ['opacity', 0],
            ['transform', 'translateX(0px)'],
        ])
        void f.set({ translateX: 300, opacity: 1 })
        let frames = 0
        let quiet = 0
        while (f.status === 'PLAYING' && frames < 2000) {
            const before = calls.length
            m.frame(1000 / 120)
            frames++
            if (calls.length === before) quiet++
        }
        expect(f.status).toBe('IDLE')
        expect(calls.filter(([key]) => key === 'transform').at(-1)).toEqual([
            'transform',
            'translateX(300px)',
        ])
        expect(calls.filter(([key]) => key === 'opacity').at(-1)).toEqual([
            'opacity',
            1,
        ])
        // the follower runs to its tolerance (1e-3); the last frames move
        // both values less than their grid step and write nothing
        expect(quiet).toBeGreaterThan(5)
    })

    it('a binding with a resolver keeps the exact sheet path', () => {
        const m = createManualClock()
        const f = follow({ x: 0 }, { clock: m.clock })
        const { target, calls } = recorder()
        f.bind(target, { resolver: { x: (x) => ({ key: '--x', value: x }) } })
        void f.set({ x: 1 })
        m.frame(8)
        expect(calls.at(-1)![1]).toBe(String(f.value.x))
        expect(String(f.value.x).length).toBeGreaterThan(10)
    })
})
