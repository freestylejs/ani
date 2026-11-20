import { describe, expect, it } from 'vitest'
import { ManualClock } from '~/ani/core/__tests__/manual_clock'
import { ani, loop } from '~/nodes'
import { timing } from '~/timing'
import { rafGroup } from '../group'

const linear = timing.linear()
const tree = (duration = 1) => ani({ to: { x: 100 }, duration, timing: linear })

function xs(group: ReturnType<typeof rafGroup<{ x: number }>>): number[] {
    const out: number[] = []
    for (let i = 0; i < group.count; i++) out.push(group.valueAt(i)!.x)
    return out
}

describe('rafGroup', () => {
    it('rejects an invalid stagger number when created', () => {
        const clock = new ManualClock()
        expect(() => rafGroup(tree(), { clock, stagger: -1 })).toThrow(
            RangeError
        )
        expect(() => rafGroup(tree(), { clock, stagger: Number.NaN })).toThrow(
            RangeError
        )
    })

    it('throws a TypeError synchronously for an element without a style', () => {
        const clock = new ManualClock()
        const group = rafGroup(tree(), { clock })
        expect(() =>
            group.bind([{} as unknown as { style: CSSStyleDeclaration }])
        ).toThrow(TypeError)
    })

    it('validates velocity and from shapes without touching the group', () => {
        const clock = new ManualClock()
        const group = rafGroup(tree(), { clock })
        expect(() =>
            group.play({ from: { x: 0 }, count: 2, velocity: [1] as never })
        ).toThrow(TypeError)
        expect(() =>
            group.play({
                from: (i) => (i === 0 ? { x: 0 } : { y: 0 }) as never,
                count: 2,
            })
        ).toThrow(TypeError)
        expect(group.status).toBe('IDLE')
        expect(clock.size).toBe(0)
    })

    it('applies the target of a zero-length plan at the first frame', () => {
        const clock = new ManualClock()
        const group = rafGroup(tree(0), { clock })
        const results: string[] = []
        group.play({ from: { x: 0 }, count: 2 }).then((r) => results.push(r))
        clock.tick(0.016)
        expect(xs(group)).toEqual([100, 100])
        expect(group.status).toBe('ENDED')
    })

    it('ends early when every target is a settled spring', () => {
        const clock = new ManualClock()
        const group = rafGroup(
            ani({
                to: { x: 100 },
                duration: 30,
                timing: timing.spring({
                    duration: 0.481898,
                    bounce: 0.00294551,
                }),
            }),
            { clock, stagger: 0.1 }
        )
        group.play({ from: { x: 0 }, count: 3 })
        clock.run(600, 1 / 60)
        expect(group.status).toBe('ENDED')
        expect(xs(group)).toEqual([100, 100, 100])
        expect(clock.size).toBe(0)
    })

    it('applies keyframes overrides to the shared plan', () => {
        const clock = new ManualClock()
        const group = rafGroup(tree(), { clock })
        group.play({ from: { x: 0 }, count: 2, keyframes: [{ x: 50 }] })
        clock.tick(1)
        expect(xs(group)).toEqual([50, 50])
    })

    it('holds the start for delay seconds, then runs', () => {
        const clock = new ManualClock()
        const group = rafGroup(tree(), { clock })
        group.play({ from: { x: 0 }, count: 2, delay: 0.5 })
        clock.tick(0.25)
        expect(xs(group)).toEqual([0, 0])
        clock.tick(0.5)
        expect(xs(group)[0]).toBeCloseTo(25, 9)
    })

    it('does not inherit velocity from targets that already finished', () => {
        const clock = new ManualClock()
        const spring = timing.spring({ duration: 0.628319, bounce: 0.5 })
        const node = ani({ to: { x: 800 }, duration: 2, timing: spring })
        const group = rafGroup(node, { clock, stagger: 0.5 })
        group.play({ from: { x: 0 }, count: 2 })
        clock.run(10, 1 / 60)
        // target 1 has not started: it must start from rest
        group.play({ from: { x: 5 }, count: 2 })
        clock.tick(1 / 60)
        const second = group.valueAt(1)!.x
        const moved = group.valueAt(0)!.x
        expect(moved).toBeGreaterThan(second)
    })

    it('settles every promise once across interrupt, reset and dispose', async () => {
        const clock = new ManualClock()
        const group = rafGroup(tree(), { clock })
        const results: string[] = []
        const track = (p: Promise<string>) => p.then((r) => results.push(r))
        track(group.play({ from: { x: 0 }, count: 1 }))
        track(group.play({ from: { x: 0 }, count: 1 }))
        group.reset()
        track(group.play({ from: { x: 0 }, count: 1 }))
        group.dispose()
        track(group.play({ from: { x: 0 }, count: 1 }))
        await Promise.resolve()
        await Promise.resolve()
        expect(results).toEqual([
            'interrupted',
            'reset',
            'disposed',
            'disposed',
        ])
    })

    it('returns a no-op unbind when bindAt is called on a disposed group', () => {
        const clock = new ManualClock()
        const group = rafGroup(tree(), { clock })
        group.dispose()
        const el = { style: {} as CSSStyleDeclaration }
        const unbind = group.bindAt(0, el)
        expect(typeof unbind).toBe('function')
        expect(() => unbind()).not.toThrow()
    })

    it('supports multiple bindAt targets on the same index', () => {
        const clock = new ManualClock()
        const node = ani({
            to: { translateX: 100 },
            duration: 1,
            timing: linear,
        })
        const group = rafGroup(node, { clock })
        const el1 = { style: {} as Record<string, unknown> }
        const el2 = { style: {} as Record<string, unknown> }
        const unbind1 = group.bindAt(0, el1 as unknown as HTMLElement)
        const unbind2 = group.bindAt(0, el2 as unknown as HTMLElement)
        group.play({ from: { translateX: 0 }, count: 1 })
        clock.tick(0.5)
        expect(el1.style.transform).toBe('translateX(50px)')
        expect(el2.style.transform).toBe('translateX(50px)')
        unbind1()
        clock.tick(0.5)
        expect(el1.style.transform).toBe('translateX(50px)')
        expect(el2.style.transform).toBe('translateX(100px)')
        unbind2()
    })

    it('drops positional array bindings and reports error via microtask in bindAt', () => {
        const clock = new ManualClock()
        const arrayGroup = rafGroup(ani({ to: [100], duration: 1 }), { clock })
        const el = { style: {} as Record<string, unknown> }
        const reported: unknown[] = []
        const originalQueueMicrotask = globalThis.queueMicrotask
        globalThis.queueMicrotask = (task: () => void) => {
            try {
                task()
            } catch (err) {
                reported.push(err)
            }
        }
        try {
            arrayGroup.bindAt(0, el as unknown as HTMLElement)
            arrayGroup.play({ from: [0], count: 1 })
            expect(reported.length).toBeGreaterThan(0)
            expect(reported[0]).toBeInstanceOf(TypeError)
        } finally {
            globalThis.queueMicrotask = originalQueueMicrotask
        }
    })

    it('scales with active work when targets are bound individually with bindAt', () => {
        const clock = new ManualClock()
        const node = ani({
            to: { translateX: 100 },
            duration: 1,
            timing: linear,
        })
        const group = rafGroup(node, { clock, stagger: 1 })
        const writes: number[] = []
        for (let i = 0; i < 50; i++) {
            const index = i
            const el = {
                style: {
                    setProperty() {
                        // no-op
                    },
                    set transform(_val: string) {
                        writes.push(index)
                    },
                } as unknown as CSSStyleDeclaration,
            }
            group.bindAt(i, el)
        }
        group.play({ from: { translateX: 0 }, count: 50 })
        writes.length = 0
        clock.tick(0.5)
        expect(writes).toEqual([0])
    })

    it('throws RangeError naming count and bindAt when count is omitted without array bindings', () => {
        const clock = new ManualClock()
        const group = rafGroup(tree(), { clock })
        const el = { style: {} as CSSStyleDeclaration }
        group.bindAt(0, el)
        let error: unknown
        try {
            group.play({ from: { x: 0 } })
        } catch (e) {
            error = e
        }
        expect(error).toBeInstanceOf(RangeError)
        expect((error as Error).message).toMatch(/count/)
        expect((error as Error).message).toMatch(/bindAt/)
    })

    it('rejects seek(Infinity) on an endless group and allows seek(Infinity) on a finite group', () => {
        const clock = new ManualClock()
        const endless = rafGroup(loop(tree(), Infinity), { clock })
        endless.play({ from: { x: 0 }, count: 2 })
        expect(() => endless.seek(Infinity)).toThrow(RangeError)
        expect(() => endless.seek(10)).not.toThrow()
        expect(endless.status).toBe('PAUSED')

        const finite = rafGroup(tree(2), { clock })
        finite.play({ from: { x: 0 }, count: 2 })
        expect(() => finite.seek(Infinity)).not.toThrow()
        expect(finite.status).toBe('PAUSED')
    })

    it('rejects malformed reducedMotion at construction', () => {
        const clock = new ManualClock()
        for (const bad of [
            'always',
            3,
            null,
            {},
            { maxDuration: '1' },
            { maxDuration: -1 },
        ]) {
            expect(() =>
                rafGroup(tree(), { clock, reducedMotion: bad as never })
            ).toThrow(/reducedMotion/)
        }
    })

    it('jump drops a pending start delay and notifies once with ENDED', async () => {
        const clock = Object.assign(new ManualClock(), { reducedMotion: true })
        const group = rafGroup(tree(), { clock })
        const statuses: string[] = []
        group.onUpdate(({ status }) => {
            statuses.push(status)
        })

        const run = group.play({ from: { x: 0 }, count: 2, delay: 5 })
        expect(await run).toBe('ended')
        expect(group.valueAt(0)?.x).toBe(100)
        expect(group.valueAt(1)?.x).toBe(100)
        expect(group.status).toBe('ENDED')
        expect(statuses).toEqual(['ENDED'])
    })

    // API.md `rafTimeline` config: "`repeat`: ... Use `Infinity` for an endless
    // loop. Frame overshoot carries into the next run (no drift)."; rafGroup:
    // "`repeat` repeats the whole group run".
    it('repeat: Infinity wraps with the overshoot carried and never ends', async () => {
        const clock = new ManualClock()
        const group = rafGroup(tree(), { clock })
        const results: string[] = []
        let notified = 0
        group.onUpdate(() => {
            notified++
        })
        group
            .play({ from: { x: 0 }, count: 1, repeat: Infinity })
            .then((r) => results.push(r))
        notified = 0

        clock.tick(0.5)
        expect(group.valueAt(0)!.x).toBeCloseTo(50, 9)
        clock.tick(0.75)
        expect(group.valueAt(0)!.x).toBeCloseTo(25, 9)
        expect(notified).toBe(2)
        clock.run(100, 0.37)
        expect(group.status).toBe('PLAYING')
        // 0.5 + 0.75 + 100 * 0.37 = 38.25 s: no drift across 38 wraps
        expect(group.valueAt(0)!.x).toBeCloseTo(25, 6)
        await Promise.resolve()
        expect(results).toEqual([])
    })

    // API.md: "a frame that wraps a repeat notifies once with the post-wrap
    // value"; overshoot carries into the next run.
    it('a frame longer than a whole repeat skips that repeat, notifies once, and ends on time', async () => {
        const clock = new ManualClock()
        const group = rafGroup(tree(0.1), { clock })
        const results: string[] = []
        const statuses: string[] = []
        group.onUpdate(({ status }) => {
            statuses.push(status)
        })
        const run = group
            .play({ from: { x: 0 }, count: 1, repeat: 3 })
            .then((r) => results.push(r))
        statuses.length = 0

        // 0.25 s: runs 1 and 2 elapse, run 3 is at 0.05 s
        clock.tick(0.25)
        expect(group.valueAt(0)!.x).toBeCloseTo(50, 6)
        expect(group.status).toBe('PLAYING')
        expect(statuses).toEqual(['PLAYING'])

        // four runs of 0.1 s end at 0.4 s
        clock.tick(0.1)
        expect(group.status).toBe('PLAYING')
        clock.tick(0.06)
        expect(group.status).toBe('ENDED')
        expect(group.valueAt(0)!.x).toBe(100)
        await run
        expect(results).toEqual(['ended'])
        expect(statuses.filter((s) => s === 'ENDED')).toHaveLength(1)
    })

    // API.md rafGroup: "`pause()` / `resume()` | Pause a `PLAYING` group";
    // lifecycle: "`pause()` only acts on `PLAYING`".
    it('pause() acts only on a PLAYING group', () => {
        const clock = new ManualClock()
        const group = rafGroup(tree(), { clock })
        let notified = 0
        group.onUpdate(() => {
            notified++
        })

        group.pause()
        expect(group.status).toBe('IDLE')

        group.play({ from: { x: 0 }, count: 1 })
        clock.tick(0.25)
        group.pause()
        expect(group.status).toBe('PAUSED')
        expect(clock.size).toBe(0)
        const before = notified
        group.pause()
        expect(group.status).toBe('PAUSED')
        expect(notified).toBe(before)

        group.resume()
        clock.tick(1)
        expect(group.status).toBe('ENDED')
        group.pause()
        expect(group.status).toBe('ENDED')
        expect(clock.size).toBe(0)
    })

    // API.md rafGroup: "`bindAt(index, target, [options])` | Binds one element
    // to target `index`. Returns an unbind function."
    it('the unbind returned by bindAt stops the writes, and the index can be bound again', () => {
        const clock = new ManualClock()
        const node = ani({
            to: { translateX: 100 },
            duration: 1,
            timing: linear,
        })
        const group = rafGroup(node, { clock })
        const first = { style: {} as Record<string, unknown> }
        const second = { style: {} as Record<string, unknown> }
        const unbind = group.bindAt(0, first as unknown as HTMLElement)
        group.play({ from: { translateX: 0 }, count: 1 })
        clock.tick(0.25)
        expect(first.style.transform).toBe('translateX(25px)')

        unbind()
        clock.tick(0.25)
        expect(first.style.transform).toBe('translateX(25px)')
        expect(() => unbind()).not.toThrow()

        group.bindAt(0, second as unknown as HTMLElement)
        expect(second.style.transform).toBe('translateX(50px)')
        clock.tick(0.25)
        expect(second.style.transform).toBe('translateX(75px)')
        expect(first.style.transform).toBe('translateX(25px)')
    })

    // API.md "Errors": "Errors stay native: a wrong type is a `TypeError`, a
    // value out of range a `RangeError`. Each carries `code`" and "Invalid
    // input throws synchronously and changes nothing"; table:
    // `ANI_INVALID_CONFIG` is "A wrong ... group `play` config or argument
    // (`from`, shape, non-finite number, ..., `velocity`, seek time)".
    describe('invalid play() and seek() input (ANI_INVALID_CONFIG)', () => {
        const record = () => rafGroup(tree(), { clock: new ManualClock() })
        const array = () =>
            rafGroup(ani({ to: [100], duration: 1, timing: linear }), {
                clock: new ManualClock(),
            })
        const cases: readonly [
            string,
            () => ReturnType<typeof rafGroup<never>>,
            unknown,
            ErrorConstructor,
        ][] = [
            ['a config that is not an object', record, null, TypeError],
            [
                'a from() that returns a non-object for a later target',
                record,
                { from: (i: number) => (i === 0 ? { x: 0 } : 5), count: 2 },
                TypeError,
            ],
            // API.md "Errors": a count that differs is a RangeError, a
            // structure that differs a TypeError
            [
                'a from() whose later array has another length (a count)',
                array,
                { from: (i: number) => (i === 0 ? [0] : [0, 0]), count: 2 },
                RangeError,
            ],
            [
                'a from() that returns a record for an array target (a structure)',
                array,
                { from: (i: number) => (i === 0 ? [0] : { x: 0 }), count: 2 },
                TypeError,
            ],
            [
                'a from() that returns an array for a record target (a structure)',
                record,
                { from: (i: number) => (i === 0 ? { x: 0 } : [0]), count: 2 },
                TypeError,
            ],
            [
                'a from() whose later record has another key set (a structure)',
                record,
                {
                    from: (i: number) => (i === 0 ? { x: 0 } : { x: 0, y: 1 }),
                    count: 2,
                },
                TypeError,
            ],
            [
                'a non-finite from value',
                array,
                { from: [Number.NaN], count: 1 },
                RangeError,
            ],
            [
                'a velocity that is not an array or record',
                record,
                { from: { x: 0 }, count: 1, velocity: 5 },
                TypeError,
            ],
            [
                'a record velocity for an array from',
                array,
                { from: [0], count: 1, velocity: { x: 1 } },
                TypeError,
            ],
            [
                'a non-finite record velocity',
                record,
                { from: { x: 0 }, count: 1, velocity: { x: Number.NaN } },
                RangeError,
            ],
            [
                'a non-finite array velocity',
                array,
                { from: [0], count: 1, velocity: [Number.NaN] },
                RangeError,
            ],
            [
                'a __proto__ property name',
                record,
                { from: JSON.parse('{"__proto__": 0, "x": 0}'), count: 1 },
                TypeError,
            ],
        ]

        it.each(
            cases
        )('rejects %s (a wrong type is a TypeError, a non-finite number a RangeError) and changes nothing', (_, make, config, Kind) => {
            const group = make()
            let error: unknown
            try {
                group.play(config as never)
            } catch (caught) {
                error = caught
            }
            expect(error).toBeInstanceOf(Kind)
            expect((error as { code?: string }).code).toBe('ANI_INVALID_CONFIG')
            expect(group.status).toBe('IDLE')
            expect(group.valueAt(0)).toBeNull()
        })

        it('rejects a NaN seek time with a RangeError and keeps the time', () => {
            const clock = new ManualClock()
            const group = rafGroup(tree(), { clock })
            group.play({ from: { x: 0 }, count: 1 })
            clock.tick(0.25)
            let error: unknown
            try {
                group.seek(Number.NaN)
            } catch (caught) {
                error = caught
            }
            expect(error).toBeInstanceOf(RangeError)
            expect((error as { code?: string }).code).toBe('ANI_INVALID_CONFIG')
            expect(group.valueAt(0)!.x).toBeCloseTo(25, 9)
            expect(group.status).toBe('PLAYING')
        })
    })
})

// API.md "Errors": a wrong type is a `TypeError`; invalid input throws
// synchronously and changes nothing.
describe('rafGroup: a wrong-typed argument is a TypeError', () => {
    const make = () => {
        const group = rafGroup(
            ani({ to: { x: 1 }, duration: 1, timing: timing.linear() }),
            { clock: new ManualClock() }
        )
        group.play({ from: { x: 0 }, count: 1 })
        return group
    }

    it('rejects a string seek time and changes nothing', () => {
        const group = make()
        const before = group.valueAt(0)
        let error: unknown
        try {
            group.seek('1' as never)
        } catch (caught) {
            error = caught
        }
        expect(error).toBeInstanceOf(TypeError)
        expect((error as { code?: string }).code).toBe('ANI_INVALID_CONFIG')
        expect(group.status).toBe('PLAYING')
        expect(group.valueAt(0)).toEqual(before)
    })

    it('routes play() overrides through the same ANI_INVALID_CONFIG check', () => {
        const group = rafGroup(
            ani({ to: { x: 1 }, duration: 1, timing: timing.linear() }),
            { clock: new ManualClock() }
        )
        let error: unknown
        try {
            group.play({ from: { x: 0 }, count: 1, durations: [-1] })
        } catch (caught) {
            error = caught
        }
        expect(error).toBeInstanceOf(RangeError)
        expect((error as { code?: string }).code).toBe('ANI_INVALID_CONFIG')
        expect(group.status).toBe('IDLE')
        expect(group.count).toBe(0)
    })
})
