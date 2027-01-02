// ani as an animation engine outside the DOM: clocks that run where the
// page's frames are not (a timer, frames the application gives), one draw a
// frame (`onFrame`), reads that make no object (`get`, `readInto`, `layout`),
// and the pure numbers of a way of moving (`at`, `velocityAt`, `endsAt`).
import { resolve } from 'node:path'
import vm from 'node:vm'
import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as core from '../..'
import { ani, createClock } from '../..'
import { extractDocsFences } from '../../__tests__/docs/extractor'
import { code, is, near } from './kit'

afterEach(() => {
    vi.useRealTimers()
    delete (globalThis as { importScripts?: unknown }).importScripts
})

const line = (duration: number) => ani.curve({ duration, ease: 'linear' })

describe("frames: 'manual'", () => {
    it('takes a long gap as it is: an export at 1 frame a second', () => {
        const clock = createClock({ frames: 'manual' })
        const v = ani.value({ x: 0 }, { clock })
        v.to({ x: 100 }, line(2))
        const seen: number[] = []
        for (let i = 0; i <= 3; i++) {
            clock.frame(i * 1000)
            seen.push(v.value.x)
        }
        is(seen, [0, 50, 100, 100])
        expect(clock.now()).toBe(3000)
    })

    it('counts from 0, so one first frame jumps exactly (a parallel export)', () => {
        const clock = createClock({ frames: 'manual' })
        const a = ani.value({ x: 0 }, { clock })
        a.to({ x: 100 }, line(4))
        clock.frame(2000)
        expect(a.value.x).toBe(50)
        // a live loop shortens a first frame far from 0, as any long gap
        const live = createClock({ frames: 'manual', lagThreshold: 0.5 })
        const b = ani.value({ x: 0 }, { clock: live })
        b.to({ x: 100 }, line(1))
        live.frame(123_456)
        expect(b.value.x).toBeLessThan(2)
        live.frame(123_956)
        expect(b.value.x).toBeGreaterThan(50)
    })

    it('never goes back in time', () => {
        const clock = createClock({ frames: 'manual' })
        const v = ani.value({ x: 0 }, { clock })
        v.to({ x: 100 }, line(1))
        clock.frame(0)
        clock.frame(500)
        clock.frame(250)
        clock.frame(500)
        expect(v.value.x).toBe(50)
    })

    it('says whether it ran anything, and runs nothing inside its own frame', () => {
        const clock = createClock({ frames: 'manual' })
        expect(clock.frame(0)).toBe(false)
        const v = ani.value({ x: 0 }, { clock })
        let inner: boolean | null = null
        v.onUpdate(() => {
            if (clock.inFrame) inner ??= clock.frame(10)
        })
        v.to({ x: 1 }, line(0.1))
        expect(clock.frame(16)).toBe(true)
        expect(inner).toBe(false)
        clock.frame(1000)
        expect(v.status).toBe('IDLE')
        expect(clock.frame(1016)).toBe(false)
    })

    it('needs no visibility, and still shortens gaps when told to', () => {
        const clock = createClock({ frames: 'manual', lagThreshold: 0.5 })
        const v = ani.value({ x: 0 }, { clock })
        v.to({ x: 100 }, line(2))
        clock.frame(0)
        clock.frame(1000)
        // one ordinary frame in place of the second
        expect(v.value.x).toBeLessThan(5)
    })

    it('is refused where it does not fit', () => {
        code(
            () => createClock({ frames: 'manual', requestFrame: () => 1 }),
            'ANI_INVALID_OPTIONS'
        )
        code(
            () => createClock({ frames: 'other' as 'auto' }),
            'ANI_INVALID_OPTIONS'
        )
        code(
            () => createClock({ frames: 'timer', fps: 0 }),
            'ANI_INVALID_OPTIONS'
        )
        const clock = createClock({ frames: 'manual' })
        code(() => clock.frame(Number.NaN), 'ANI_INVALID_OPTIONS')
        const other = createClock({ requestFrame: () => 1 }) as unknown as {
            frame(t: number): boolean
        }
        code(() => other.frame(0), 'ANI_INVALID_OPTIONS')
    })
})

describe("frames: 'timer'", () => {
    it('ticks at fps, corrected for drift, and lets the process end when idle', async () => {
        vi.useFakeTimers()
        let now = 0
        const clock = createClock({ frames: 'timer', fps: 50, now: () => now })
        const v = ani.value({ x: 0 }, { clock })
        let frames = 0
        clock.onFrame(() => frames++)
        const done = v.to({ x: 100 }, line(1)).finished
        for (let ms = 0; ms < 1100; ms++) {
            now = ms
            vi.advanceTimersByTime(1)
        }
        expect(frames).toBeGreaterThanOrEqual(50)
        expect(frames).toBeLessThanOrEqual(52)
        expect(v.value.x).toBe(100)
        expect(await done).toBe('ended')
        expect(vi.getTimerCount()).toBe(0)
    })

    it("is what 'auto' picks in a worker without requestAnimationFrame", () => {
        vi.useFakeTimers()
        ;(globalThis as { importScripts?: unknown }).importScripts = () =>
            undefined
        let now = 0
        const clock = createClock({ now: () => now })
        const v = ani.value({ x: 0 }, { clock })
        v.to({ x: 10 }, line(0.1))
        for (let ms = 0; ms < 200; ms++) {
            now = ms
            vi.advanceTimersByTime(1)
        }
        expect(v.value.x).toBe(10)
        expect(clock.onDocumentTimeline).toBe(false)
    })
})

describe('onFrame', () => {
    it('runs once a frame, after every value moved', () => {
        const clock = createClock({ frames: 'manual' })
        const a = ani.value({ x: 0 }, { clock })
        const b = ani.value({ x: 0 }, { clock })
        const seen: number[][] = []
        clock.onFrame(() => seen.push([a.get('x'), b.get('x')]))
        a.to({ x: 100 }, line(1))
        b.to({ x: 10 }, line(1))
        clock.frame(0)
        clock.frame(500)
        is(seen, [
            [0, 0],
            [50, 5],
        ])
    })

    it('keeps nothing running, and asks for one frame after a change between frames', () => {
        const clock = createClock({ frames: 'manual' })
        const v = ani.value({ x: 0 }, { clock })
        let draws = 0
        const off = clock.onFrame(() => draws++)
        expect(clock.frame(0)).toBe(false)
        v.set({ x: 5 })
        expect(clock.frame(16)).toBe(true)
        expect(draws).toBe(1)
        expect(clock.frame(32)).toBe(false)
        off()
        v.set({ x: 6 })
        expect(clock.frame(48)).toBe(false)
        expect(draws).toBe(1)
    })

    it('runs no hook removed in this frame, nor any after dispose()', () => {
        const clock = createClock({ frames: 'manual' })
        const v = ani.value({ x: 0 }, { clock })
        v.to({ x: 1 }, line(1))
        const ran: string[] = []
        let offB = (): void => undefined
        clock.onFrame(() => {
            ran.push('A')
            offB()
        })
        offB = clock.onFrame(() => ran.push('B'))
        clock.onFrame(() => {
            ran.push('C')
            clock.dispose()
        })
        clock.onFrame(() => ran.push('D'))
        clock.frame(0)
        is(ran, ['A', 'C'])
    })

    it('asks for one more frame for a change a hook makes', () => {
        const clock = createClock({ frames: 'manual' })
        const v = ani.value({ x: 0 }, { clock })
        const seen: number[] = []
        clock.onFrame(() => {
            seen.push(v.get('x'))
            if (v.get('x') === 1) v.set({ x: 2 })
        })
        v.set({ x: 1 })
        expect(clock.frame(0)).toBe(true)
        expect(clock.frame(16)).toBe(true)
        expect(clock.frame(32)).toBe(false)
        is(seen, [1, 2])
    })

    it('reports what it throws, and draws on', () => {
        const errors: unknown[] = []
        const clock = createClock({
            frames: 'manual',
            onError: (error) => errors.push(error),
        })
        const v = ani.value({ x: 0 }, { clock })
        let draws = 0
        clock.onFrame(() => {
            throw Error('boom')
        })
        clock.onFrame(() => draws++)
        v.to({ x: 1 }, line(0.1))
        clock.frame(0)
        clock.frame(16)
        expect(errors).toHaveLength(2)
        expect(draws).toBe(2)
        // a third frame in a row that throws takes it off, as a subscriber
        v.to({ x: 0 }, line(0.1))
        clock.frame(32)
        expect(errors).toHaveLength(4)
        expect((errors[3] as { code: string }).code).toBe(
            'ANI_SUBSCRIBER_QUARANTINED'
        )
        clock.frame(48)
        expect(errors).toHaveLength(4)
        expect(draws).toBe(4)
        clock.dispose()
        v.set({ x: 0 })
        expect(clock.frame(32)).toBe(false)
    })
})

describe('reads that make no object', () => {
    it('writes numbers, colors in sRGB and lengths, as layout says', () => {
        const clock = createClock({ frames: 'manual' })
        const v = ani.value(
            {
                x: 3,
                fill: ani.color('#ff0000'),
                width: ani.length('10%'),
                pair: [1, 2],
            },
            { clock }
        )
        is(v.layout, {
            stride: 8,
            keys: [
                { name: 'x', offset: 0, size: 1, kind: 'number' },
                { name: 'fill', offset: 1, size: 4, kind: 'color' },
                {
                    name: 'width',
                    offset: 5,
                    size: 1,
                    kind: 'length',
                    unit: '%',
                },
                { name: 'pair', offset: 6, size: 2, kind: 'numbers' },
            ],
        })
        const out = new Float64Array(12)
        expect(v.readInto(out, 2)).toBe(10)
        const read = Array.from(out.slice(2, 10))
        near(read[0]!, 3)
        near(read[1]!, 1, 1e-9)
        near(read[2]!, 0, 1e-9)
        near(read[3]!, 0, 1e-9)
        expect(read.slice(4)).toEqual([1, 10, 1, 2])
        expect(v.get('x')).toBe(3)
    })

    it('reads what the value reads, and its speeds', () => {
        const clock = createClock({ frames: 'manual' })
        const v = ani.value({ x: 0, y: 0 }, { clock })
        v.to({ x: 100, y: -50 }, ani.spring({ duration: 0.5, bounce: 0.2 }))
        clock.frame(0)
        clock.frame(120)
        const out = [0, 0]
        v.readInto(out)
        expect(out).toEqual([v.value.x, v.value.y])
        v.readInto(out, 0, 'velocity')
        expect(out).toEqual([v.velocity.x, v.velocity.y])
        expect(v.get('y')).toBe(v.value.y)
    })

    it('writes a list item after item', () => {
        const clock = createClock({ frames: 'manual' })
        const list = ani.list({ x: 0, y: 0 }, { count: 3, clock })
        list.to((i) => ({ x: i * 10, y: -i }), line(0.2))
        clock.frame(0)
        clock.frame(300)
        const out = new Float32Array(list.count * list.layout.stride)
        expect(list.readInto(out)).toBe(6)
        expect(Array.from(out)).toEqual([0, -0, 10, -1, 20, -2])
        expect(list.at(2).get('x')).toBe(20)
    })

    it('is refused where it cannot write', () => {
        const v = ani.value({ x: 0, pair: [1, 2] })
        code(() => v.readInto(new Float32Array(2)), 'ANI_INVALID_OPTIONS')
        code(() => v.readInto([0, 0, 0], -1), 'ANI_INVALID_OPTIONS')
        code(
            () => v.readInto([0, 0, 0], 0, 'speed' as 'value'),
            'ANI_INVALID_OPTIONS'
        )
        code(() => v.get('pair' as 'x'), 'ANI_INVALID_OPTIONS')
        code(() => v.get('nothing' as 'x'), 'ANI_INVALID_OPTIONS')
        const list = ani.list((i) => (i === 0 ? { x: 0 } : { y: 0 }), {
            count: 2,
        })
        code(() => list.readInto([0, 0]), 'ANI_INVALID_OPTIONS')
        code(() => list.at(5).get('x' as never), 'ANI_INVALID_OPTIONS')
    })

    it('gives a plain copy of a frame to JSON', () => {
        const clock = createClock({ frames: 'manual' })
        const v = ani.value({ x: 0 }, { clock })
        let json = ''
        v.onUpdate((frame) => {
            json = JSON.stringify(frame)
        })
        v.set({ x: 3 })
        expect(json).toBe('{"value":{"x":3},"status":"IDLE"}')
    })

    it('tells onUpdate the value of its frame, made only when it is read', () => {
        const clock = createClock({ frames: 'manual' })
        const v = ani.value({ x: 0 }, { clock })
        const seen: number[] = []
        let frames = 0
        v.onUpdate((frame) => {
            frames++
            if (frames % 2 === 0) seen.push((frame.value as { x: number }).x)
            expect(frame.status).toBe('PLAYING')
        })
        v.to({ x: 100 }, line(1))
        clock.frame(0)
        for (let f = 1; f <= 4; f++) clock.frame(f * 100)
        // told at the start too: frames 2 and 4 are at 0 and 200 ms
        is(seen, [0, 20, 40])
        // read in its call, it stays the value of its frame
        let kept: { readonly value: unknown } | null = null
        v.onUpdate((frame) => {
            void frame.value
            kept ??= frame
        })
        clock.frame(500)
        clock.frame(600)
        is(kept!.value, { x: 50 })
    })
})

describe("a way's own numbers", () => {
    const ways = [
        ani.spring({ duration: 0.5, bounce: 0 }),
        ani.spring({ duration: 0.4, bounce: 0.3 }),
        ani.spring({ duration: 0.8, bounce: -0.4 }),
        ani.curve({ duration: 0.6, ease: 'inOut' }),
    ]

    it('are the numbers a value shows, to the bit', () => {
        for (const way of ways) {
            const clock = createClock({ frames: 'manual' })
            const v = ani.value({ x: 0 }, { clock })
            const timeline = v.timeline({ x: 100 }, way)
            for (let f = 1; f <= 30; f++) {
                const t = f / 30
                timeline.seek(t)
                if (way.type === 'spring' && t >= timeline.duration) continue
                expect(way.at(t, 0, 100)).toBe(v.value.x)
            }
        }
    })

    it('know their speed and their end as a value does', () => {
        for (const way of ways) {
            const clock = createClock({ frames: 'manual' })
            const v = ani.value({ x: 0 }, { clock })
            const timeline = v.to({ x: 100 }, way)
            expect(way.endsAt(0, 100)).toBe(timeline.duration)
            clock.frame(0)
            clock.frame(250)
            near(way.velocityAt(0.25, 0, 100), v.velocity.x, 1e-6)
        }
        const curve = ani.curve({ duration: 1, ease: 'linear' })
        expect(curve.at(0.25, 0, 8)).toBe(2)
        expect(curve.at(2, 0, 8)).toBe(8)
        expect(curve.velocityAt(2, 0, 8)).toBe(0)
        const soft = ani.spring({ duration: 0.4 })
        expect(soft.at(0, 3, 9, 5)).toBe(3)
        expect(soft.velocityAt(0, 3, 9, 5)).toBe(5)
        expect(soft.endsAt(0, 100, 0, { position: 1, speed: 1 })).toBeLessThan(
            soft.endsAt(0, 100)
        )
        expect(ani.instant.at(0, 0, 4)).toBe(4)
    })
})

describe('retargeting one item of a long list', () => {
    it('costs the same however long the list is', () => {
        const time = (count: number) => {
            const clock = createClock({ frames: 'manual' })
            const list = ani.list({ x: 0 }, { count, clock })
            list.to((i) => ({ x: i }), ani.spring({ duration: 0.5 }))
            clock.frame(0)
            const start = performance.now()
            for (let i = 0; i < 200; i++) list.at(i).to({ x: -i })
            return performance.now() - start
        }
        time(1000)
        const small = Math.min(time(1000), time(1000))
        const large = Math.min(time(32_000), time(32_000))
        expect(large).toBeLessThan(small * 8 + 5)
    })

    it('stays O(1) once an item followed, and a trail starts in O(N)', () => {
        const time = (count: number) => {
            const clock = createClock({ frames: 'manual' })
            const list = ani.list({ x: 0 }, { count, clock })
            list.at(0).follow({ x: 5 })
            for (let f = 0; f < 120; f++) clock.frame(f * 16)
            const start = performance.now()
            for (let i = 0; i < 200; i++) list.at(i + 1).to({ x: -i })
            return performance.now() - start
        }
        time(1000)
        const small = Math.min(time(1000), time(1000))
        const large = Math.min(time(32_000), time(32_000))
        expect(large).toBeLessThan(small * 8 + 5)
        const trail = (count: number) => {
            const clock = createClock({ frames: 'manual' })
            const list = ani.list({ x: 0 }, { count, clock })
            const start = performance.now()
            for (let i = 0; i < count; i++) list.at(i).follow({ x: i })
            return (performance.now() - start) / count
        }
        trail(1000)
        expect(trail(8000)).toBeLessThan(
            Math.min(trail(1000), trail(1000)) * 4 + 0.01
        )
    })

    it('still knows which items follow', () => {
        const clock = createClock({ frames: 'manual' })
        const list = ani.list({ x: 0 }, { count: 3, clock })
        list.at(1).follow({ x: 10 })
        clock.frame(0)
        clock.frame(16)
        expect(list.status).toBe('PLAYING')
        list.stop()
        expect(list.status).toBe('IDLE')
        list.at(2).follow({ x: 5 })
        list.resize(2)
        list.at(0).to({ x: 1 }, line(0.1))
        clock.frame(32)
        clock.frame(500)
        expect(list.status).toBe('IDLE')
    })
})

describe('the onUpdate frame as data', () => {
    it('is no plain object: JSON works, a copy takes frame.value', () => {
        const clock = createClock({ frames: 'manual' })
        const v = ani.value({ x: 0 }, { clock })
        let frame: { readonly value: unknown; readonly status: string } | null =
            null
        v.onUpdate((f) => {
            frame ??= f
        })
        v.set({ x: 3 })
        expect(JSON.parse(JSON.stringify(frame))).toEqual({
            value: { x: 3 },
            status: 'IDLE',
        })
        expect(structuredClone(frame)).toEqual({})
        expect(structuredClone(frame!.value)).toEqual({ x: 3 })
    })
})

describe('the page "Outside the page" as published', () => {
    it('runs its Node example on a real timer to the end', async () => {
        const root = resolve(__dirname, '../../../../..')
        const fence = extractDocsFences(root).find(
            (f) =>
                f.filePath ===
                    'packages/web/content/docs/core-api/engine.mdx' &&
                f.rawCode.includes('frames: "timer"')
        )
        expect(fence, 'the page still has its Node example').toBeDefined()
        const code = ts.transpileModule(fence!.rawCode, {
            compilerOptions: {
                module: ts.ModuleKind.CommonJS,
                target: ts.ScriptTarget.ES2021,
            },
        }).outputText
        const written: number[] = []
        const errors: unknown[] = []
        const run = vm.runInThisContext(
            `(async function (exports, require, device, log) {\n${code}\nreturn clock\n})`
        ) as (
            exports: object,
            require: (spec: string) => unknown,
            device: { write(level: number): void },
            log: { error(error: unknown): void }
        ) => Promise<core.Clock>
        const clock = await run(
            {},
            (spec) => {
                if (spec === '@freestylejs/ani-core') return core
                throw Error(`unexpected import ${spec}`)
            },
            { write: (level) => written.push(level) },
            { error: (error) => errors.push(error) }
        )
        clock.dispose()
        expect(errors).toEqual([])
        expect(written.length).toBeGreaterThan(5)
        expect(written.at(-1)).toBe(1)
        for (let i = 1; i < written.length; i++)
            expect(written[i]!).toBeGreaterThanOrEqual(written[i - 1]!)
    }, 10_000)
})
