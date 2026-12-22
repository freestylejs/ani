import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { follow } from '~/ani/raf/follow'
import { isAniError } from '~/error'
import { physics } from '~/physics'
import { waapiFollow } from '../follow'
import { MAX_HORIZON } from '../sampler'
import { SAMPLE_RATE } from '../sampling'
import { eased, fakeElement, flush, WaapiFake } from './waapi_fake'

const SPRING = { duration: 0.5, bounce: 0 }
/** The system preference `defaultClock` reads (cached by the clock on first read). */
const systemQuery = { matches: false }
const translate = (x: number) => `translateX(${x}px)`
const xOf = (transform: unknown) =>
    Number(/translateX\((.*)px\)/.exec(String(transform))![1])

/** The closed form of a key launched from `from` (value, velocity) toward `to` (C-3.2). */
function oracle(
    from: number,
    velocity: number,
    to: number,
    spring = SPRING
): { x(t: number): number; v(t: number): number } {
    const s = physics.spring(spring)
    return {
        x: (t) => to + s.at(t, from - to, velocity),
        v: (t) => s.velocity(t, from - to, velocity),
    }
}

function expectAniError(
    fn: () => unknown,
    type: ErrorConstructor,
    code: string
) {
    let caught: unknown
    try {
        fn()
    } catch (error) {
        caught = error
    }
    expect(caught).toBeInstanceOf(type)
    expect(isAniError(caught) && caught.code).toBe(code)
}

describe('waapiFollow (ARCHITECTURE §11)', () => {
    let fake: WaapiFake

    beforeEach(() => {
        fake = new WaapiFake()
        fake.install()
    })

    afterEach(() => {
        systemQuery.matches = false
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })

    describe('C-11.14: platform and server rendering', () => {
        it('constructs inertly without the Web Animations API; bind and set throw ANI_INVALID_OPTIONS', () => {
            vi.unstubAllGlobals()
            const keys = [
                'KeyframeEffect',
                'Animation',
                'requestAnimationFrame',
            ]
            const saved = keys.map(
                (k) => (globalThis as Record<string, unknown>)[k]
            )
            for (const k of keys) vi.stubGlobal(k, undefined)
            const f = waapiFollow({ translateX: 3 })
            expect(f.value).toEqual({ translateX: 3 })
            expect(f.status).toBe('IDLE')
            expectAniError(
                () => f.set({ translateX: 10 }),
                TypeError,
                'ANI_INVALID_OPTIONS'
            )
            expectAniError(
                () => f.bind(fakeElement().element),
                TypeError,
                'ANI_INVALID_OPTIONS'
            )
            // jump needs no platform: it only updates the state
            f.jump({ translateX: 4 })
            expect(f.value).toEqual({ translateX: 4 })
            f.dispose()
            expect(saved.length).toBe(3)
        })

        it('validates its input at construction as follow does (C-11.1)', () => {
            expectAniError(
                () => waapiFollow(null as never),
                TypeError,
                'ANI_INVALID_OPTIONS'
            )
            expectAniError(
                () => waapiFollow({ x: Number.NaN }),
                RangeError,
                'ANI_INVALID_OPTIONS'
            )
            expectAniError(
                () =>
                    waapiFollow(
                        { x: 0 },
                        { reducedMotion: { maxDuration: 1 } as never }
                    ),
                TypeError,
                'ANI_INVALID_OPTIONS'
            )
            expectAniError(
                () => waapiFollow({ x: 0 }, { tolerance: { position: 0 } }),
                RangeError,
                'ANI_INVALID_OPTIONS'
            )
        })
    })

    describe('C-11.3 / C-11.12: footprint and ownership', () => {
        it('bind writes the current value at once and fixes the footprint', () => {
            const f = waapiFollow({ translateX: 5, opacity: 0.5 })
            const { element, style } = fakeElement()
            f.bind(element)
            expect(style.transform).toBe(translate(5))
            expect(style.opacity).toBe(0.5)
        })

        it('rejects a footprint outside { transform, opacity }, writing nothing', () => {
            const f = waapiFollow({ width: 5 })
            const { element, writes } = fakeElement()
            expectAniError(
                () => f.bind(element),
                TypeError,
                'ANI_INVALID_OPTIONS'
            )
            expect(writes).toEqual([])
            const g = waapiFollow({ x: 5 })
            expectAniError(
                () =>
                    g.bind(element, {
                        resolver: {
                            x: (v) => ({ key: 'translate', value: `${v}px` }),
                        },
                    }),
                TypeError,
                'ANI_INVALID_OPTIONS'
            )
            expect(writes).toEqual([])
        })

        it('a resolver whose key set changes with the value throws at prepare and changes nothing', async () => {
            const f = waapiFollow({ x: 0 }, { spring: SPRING })
            const { element } = fakeElement()
            f.bind(element, {
                resolver: {
                    x: (v) =>
                        v > 50
                            ? { key: 'opacity', value: 1 }
                            : { key: 'transform', value: translate(v) },
                },
            })
            expectAniError(
                () => f.set({ x: 100 }),
                TypeError,
                'ANI_INVALID_OPTIONS'
            )
            expect(f.status).toBe('IDLE')
            expect(f.target).toEqual({ x: 0 })
            expect(fake.animations).toHaveLength(0)
        })

        it('a second Ani writer of the footprint warns ANI_DEV_CONFLICTING_WRITERS in development', () => {
            const warn = vi
                .spyOn(console, 'warn')
                .mockImplementation(() => undefined)
            const native = waapiFollow({ translateX: 0 })
            const frame = follow({ translateX: 0 })
            const { element } = fakeElement()
            native.bind(element)
            frame.bind(element)
            frame.jump({ translateX: 9 })
            expect(warn.mock.calls.map((c) => String(c[0]))).toEqual(
                expect.arrayContaining([
                    expect.stringContaining('ANI_DEV_CONFLICTING_WRITERS'),
                ])
            )
            native.dispose()
            frame.dispose()
        })
    })

    describe('C-11.2 / C-11.4 / C-11.6: a run', () => {
        it('set prepares one animation per binding, timed on the first with no targetless clock, all paused at 0', () => {
            const f = waapiFollow({ translateX: 0 }, { spring: SPRING })
            const a = fakeElement()
            const b = fakeElement()
            f.bind(a.element)
            f.bind(b.element)
            void f.set({ translateX: 400 })
            expect(fake.elements()).toHaveLength(2)
            // a running targetless animation is not composited (C-11.5)
            expect(fake.clocks()).toHaveLength(0)
            for (const animation of fake.live()) {
                expect(animation.playState).toBe('paused')
                expect(animation.currentTime).toBe(0)
            }
            const [element, other] = fake.elements()
            expect(element!.effect.options.fill).toBe('forwards')
            expect(other!.effect.options.duration).toBe(
                element!.effect.options.duration
            )
            expect(f.status).toBe('PLAYING')
            expect(f.target).toEqual({ translateX: 400 })
        })

        it('keyframeTolerance (0.1 by default) thins the keyframes within the limit and leaves the run unchanged', () => {
            const full = waapiFollow(
                { translateX: 0 },
                { spring: SPRING, keyframeTolerance: 0 }
            )
            full.bind(fakeElement().element)
            void full.set({ translateX: 400 })
            const all = fake.elements()[0]!.keyframes
            full.dispose()
            const thin = waapiFollow({ translateX: 0 }, { spring: SPRING })
            thin.bind(fakeElement().element)
            void thin.set({ translateX: 400 })
            const [animation] = fake.elements()
            const kept = animation!.keyframes
            expect(kept.length).toBeLessThan(all.length / 4)
            for (const [k, f] of [
                [kept[0]!, all[0]!],
                [kept.at(-1)!, all.at(-1)!],
            ] as const) {
                expect(k.transform).toBe(f.transform)
                expect(k.offset).toBe(f.offset)
            }
            // a run from rest is one curve shape: its segments are curved
            expect(kept.some((k) => k.easing !== 'linear')).toBe(true)
            // every kept keyframe is one of the full run's, at its time
            const at = new Map(all.map((k) => [k.offset, k.transform]))
            for (const k of kept) expect(k.transform).toBe(at.get(k.offset))
            // between kept keyframes, the drawn segment (a chord or a curve)
            // stays within 0.1 px of every dropped one
            let j = 0
            for (const k of all) {
                while (j < kept.length - 2 && kept[j + 1]!.offset! <= k.offset!)
                    j++
                const a = kept[j]!,
                    b = kept[j + 1]!
                const u = (k.offset! - a.offset!) / (b.offset! - a.offset!)
                const x =
                    xOf(a.transform) +
                    (xOf(b.transform) - xOf(a.transform)) * eased(a.easing, u)
                expect(Math.abs(x - xOf(k.transform))).toBeLessThanOrEqual(
                    0.1 + 1e-9
                )
            }
            expect(animation!.effect.options.duration).toBe(
                fake.timer().effect.options.duration
            )
            expect(thin.target).toEqual({ translateX: 400 })
        })

        it('keyframeTolerance omitted is 0.1; 0 keeps every 1/120 s keyframe; a bad value throws ANI_INVALID_OPTIONS', () => {
            const a = waapiFollow({ translateX: 0 }, { spring: SPRING })
            a.bind(fakeElement().element)
            void a.set({ translateX: 400 })
            const omitted = fake.elements()[0]!.keyframes
            a.dispose()
            const b = waapiFollow(
                { translateX: 0 },
                { spring: SPRING, keyframeTolerance: 0.1 }
            )
            b.bind(fakeElement().element)
            void b.set({ translateX: 400 })
            expect(fake.elements()[0]!.keyframes).toEqual(omitted)
            b.dispose()
            const c = waapiFollow(
                { translateX: 0 },
                { spring: SPRING, keyframeTolerance: 0 }
            )
            c.bind(fakeElement().element)
            void c.set({ translateX: 400 })
            const every = fake.elements()[0]!.keyframes
            expect(every.length).toBeGreaterThan(omitted.length * 2)
            // 0 keeps the 1/120 s grid: consecutive offsets are evenly spaced but for the last
            const ms = fake.timer().effect.options.duration as number
            for (let i = 1; i < every.length - 1; i++)
                expect(
                    (every[i]!.offset! - every[i - 1]!.offset!) * ms
                ).toBeCloseTo(1000 / 120, 6)
            for (const bad of [
                -1,
                Number.NaN,
                Number.POSITIVE_INFINITY,
                '0.1',
            ]) {
                expectAniError(
                    () =>
                        waapiFollow(
                            { x: 0 },
                            { keyframeTolerance: bad as never }
                        ),
                    TypeError,
                    'ANI_INVALID_OPTIONS'
                )
            }
        })

        it('followers set together with the same run share it and write the keyframes each would write alone', async () => {
            const alone = waapiFollow({ translateX: 0 }, { spring: SPRING })
            alone.bind(fakeElement().element)
            void alone.set(
                { translateX: 400 },
                { velocity: { translateX: 120 } }
            )
            const expected = fake.elements()[0]!.keyframes
            alone.dispose()
            await Promise.resolve()
            const group = [0, 1, 2].map(() => {
                const f = waapiFollow({ translateX: 0 }, { spring: SPRING })
                f.bind(fakeElement().element)
                return f
            })
            const other = waapiFollow({ translateX: 0 }, { spring: SPRING })
            other.bind(fakeElement().element)
            for (const f of group)
                void f.set(
                    { translateX: 400 },
                    { velocity: { translateX: 120 } }
                )
            void other.set(
                { translateX: 300 },
                { velocity: { translateX: 120 } }
            )
            const [a, b, c, d] = fake.elements()
            expect(a!.keyframes).toEqual(expected)
            expect(b!.keyframes).toEqual(expected)
            expect(c!.keyframes).toEqual(expected)
            expect(d!.keyframes).not.toEqual(expected)
            expect(xOf(d!.keyframes.at(-1)!.transform)).toBe(300)
            for (const f of [...group, other]) f.dispose()
        })

        it('C-12.2: keyframes keep the exact value; only the frame-clock writer rounds', () => {
            const f = waapiFollow({ translateX: 0 }, { spring: SPRING })
            f.bind(fakeElement().element)
            void f.set({ translateX: 400 })
            const [animation] = fake.elements()
            const keyframes = animation!.keyframes
            const off = keyframes.filter((k) => {
                const x = xOf(k.transform)
                return Math.round(x * 1e3) / 1e3 !== x
            })
            // the inner keyframes are closed-form readings, not 1/1000 px steps
            expect(off.length).toBeGreaterThan(keyframes.length / 2)
        })

        it('keyframes sit on the 1/120 s grid of τ, each the closed form to 1e-9, the last the target exactly', () => {
            const f = waapiFollow(
                { translateX: 0 },
                { spring: SPRING, keyframeTolerance: 0 }
            )
            f.bind(fakeElement().element)
            void f.set({ translateX: 400 }, { velocity: { translateX: -300 } })
            const [animation] = fake.elements()
            const keyframes = animation!.keyframes
            const horizon = Number(animation!.effect.options.duration) / 1000
            const path = oracle(0, -300, 400)
            expect(keyframes[0]!.offset).toBe(0)
            expect(keyframes.at(-1)!.offset).toBe(1)
            expect(xOf(keyframes.at(-1)!.transform)).toBe(400)
            for (let i = 0; i < keyframes.length - 1; i++) {
                const t = keyframes[i]!.offset! * horizon
                expect(t).toBeCloseTo(i * SAMPLE_RATE, 9)
                expect(xOf(keyframes[i]!.transform)).toBeCloseTo(path.x(t), 9)
            }
            // the horizon is the exact settle time of the launched spring
            expect(horizon).toBeCloseTo(
                physics
                    .spring(SPRING)
                    .settleTime(-400, -300, { position: 1e-3, speed: 1e-3 }),
                9
            )
        })

        it('maps the four phases of the run clock to τ (C-11.5)', async () => {
            const f = waapiFollow({ translateX: 0 }, { spring: SPRING })
            f.bind(fakeElement().element)
            void f.set({ translateX: 400 }, { velocity: { translateX: 1000 } })
            const path = oracle(0, 1000, 400)
            // Prepared: τ = 0, the launch state
            expect(f.value.translateX).toBe(0)
            expect(f.velocity.translateX).toBe(1000)
            // first frame 5 ms after the command: hold h = 5 ms, then play (pending)
            fake.now += 5
            fake.frame(fake.now)
            for (const a of fake.live()) {
                expect(a.pending).toBe(true)
                expect(a.currentTime).toBe(5)
            }
            fake.now += 30 // the browser has not resolved the start yet
            expect(f.value.translateX).toBeCloseTo(path.x(0.005), 9)
            // Running: τ = now − startTime
            fake.resolvePending(fake.now)
            const clock = fake.timer()
            for (const a of fake.live())
                expect(a.startTime).toBe(clock!.startTime)
            fake.now += 100
            expect(f.value.translateX).toBeCloseTo(path.x(0.105), 9)
            expect(f.velocity.translateX).toBeCloseTo(path.v(0.105), 6)
            // Settled: τ ≥ the horizon reads the target exactly, before the landing callback
            fake.now += 60_000
            expect(f.value).toEqual({ translateX: 400 })
            expect(f.velocity).toEqual({ translateX: 0 })
            expect(f.status).toBe('PLAYING')
        })

        it('caps the first frame at one 60 Hz frame and never starts before the command (C-11.7)', () => {
            const f = waapiFollow({ translateX: 0 })
            f.bind(fakeElement().element)
            void f.set({ translateX: 100 })
            fake.now += 200 // a late first frame
            fake.frame(fake.now)
            for (const a of fake.live())
                expect(a.currentTime).toBeCloseTo(1000 / 60, 9)
            void f.set({ translateX: 0 })
            fake.frame(fake.now - 3) // a frame stamped before the command
            for (const a of fake.live()) expect(a.currentTime).toBe(0)
        })

        it('lands: target inline, every animation cancelled, no fill left, ended (C-11.8, C-11.9)', async () => {
            const f = waapiFollow({ translateX: 0 }, { spring: SPRING })
            const { element, style } = fakeElement()
            f.bind(element)
            const result = f.set({ translateX: 400 })
            fake.frame()
            fake.resolvePending()
            const animations = fake.live()
            fake.advance(10_000)
            await flush()
            expect(await result).toBe('ended')
            expect(style.transform).toBe(translate(400))
            for (const a of animations) expect(a.playState).toBe('idle')
            expect(fake.live()).toHaveLength(0)
            expect(f.status).toBe('IDLE')
            expect(f.value).toEqual({ translateX: 400 })
        })

        it('writes no inline style while a run flies (D-7)', () => {
            const f = waapiFollow({ translateX: 0 })
            const { element, writes } = fakeElement()
            f.bind(element)
            const before = writes.length
            void f.set({ translateX: 400 })
            fake.frame()
            fake.resolvePending()
            for (let i = 0; i < 20; i++) {
                fake.advance(16)
                void f.value
            }
            expect(writes.length).toBe(before)
        })

        it('runs on its clock alone with no binding, and a binding can join later', async () => {
            const f = waapiFollow({ translateX: 0 })
            const result = f.set({ translateX: 50 })
            expect(fake.clocks()).toHaveLength(1)
            expect(fake.elements()).toHaveLength(0)
            fake.frame()
            fake.resolvePending()
            fake.advance(10_000)
            await flush()
            expect(await result).toBe('ended')
            expect(f.value).toEqual({ translateX: 50 })
        })

        it('a set to the resting value without velocity resolves ended and starts nothing', async () => {
            const f = waapiFollow({ translateX: 7 })
            f.bind(fakeElement().element)
            expect(await f.set({ translateX: 7 })).toBe('ended')
            expect(fake.animations).toHaveLength(0)
        })

        it('a hidden document runs no frame: the run stays Prepared at its launch state (C-11.7)', () => {
            const f = waapiFollow({ translateX: 10 })
            f.bind(fakeElement().element)
            void f.set({ translateX: 400 })
            fake.now += 5_000
            expect(f.value.translateX).toBe(10)
            for (const a of fake.live()) expect(a.playState).toBe('paused')
        })
    })

    describe('C-11.4: prepare, then commit', () => {
        function flying() {
            const f = waapiFollow({ translateX: 0 }, { spring: SPRING })
            const el = fakeElement()
            let fail = false
            f.bind(el.element, {
                resolver: {
                    translateX: (v) => {
                        if (fail) throw new Error('resolver')
                        return { key: 'transform', value: translate(v) }
                    },
                },
            })
            const first = f.set({ translateX: 400 })
            fake.frame()
            fake.resolvePending()
            fake.advance(100)
            return { f, el, first, fail: () => (fail = true) }
        }

        it('a retarget launches from the scheduled state with its velocity and interrupts the old run', async () => {
            const { f, first } = flying()
            const old = fake.live()
            const at = f.value.translateX
            const v = f.velocity.translateX
            const second = f.set({ translateX: 0 })
            expect(await first).toBe('interrupted')
            for (const a of old) expect(a.playState).toBe('idle')
            const [next] = fake.elements()
            expect(xOf(next!.keyframes[0]!.transform)).toBeCloseTo(at, 9)
            const path = oracle(at, v, 0)
            // every kept keyframe is the new path at its own time
            const seconds = (next!.effect.options.duration as number) / 1000
            for (const k of next!.keyframes.slice(0, -1))
                expect(xOf(k.transform)).toBeCloseTo(
                    path.x((k.offset as number) * seconds),
                    9
                )
            expect(f.velocity.translateX).toBeCloseTo(v, 9)
            void second
        })

        it('a throwing resolver leaves the old run playing and the target unchanged', () => {
            const { f, first, fail } = flying()
            const live = fake.live()
            fail()
            expect(() => f.set({ translateX: 0 })).toThrow('resolver')
            expect(fake.live()).toEqual(live)
            for (const a of live) expect(a.playState).toBe('running')
            expect(f.target).toEqual({ translateX: 400 })
            expect(f.status).toBe('PLAYING')
            void first
        })

        it('a horizon above 10 s throws RangeError ANI_INVALID_CONFIG and never degrades', () => {
            const f = waapiFollow(
                { translateX: 0 },
                { spring: { duration: 3, bounce: 0.6 } }
            )
            f.bind(fakeElement().element)
            expectAniError(
                () => f.set({ translateX: 1000 }),
                RangeError,
                'ANI_INVALID_CONFIG'
            )
            expect(fake.animations).toHaveLength(0)
            expect(f.status).toBe('IDLE')
            expect(MAX_HORIZON).toBe(10)
        })

        it('invalid commands throw and change nothing (C-4.6)', () => {
            const { f } = flying()
            const live = fake.live()
            expectAniError(
                () => f.set({ nope: 1 } as never),
                TypeError,
                'ANI_INVALID_CONFIG'
            )
            expectAniError(
                () => f.set({ translateX: Number.POSITIVE_INFINITY }),
                RangeError,
                'ANI_INVALID_CONFIG'
            )
            expectAniError(
                () =>
                    f.set(
                        { translateX: 1 },
                        { velocity: { translateX: Number.NaN } }
                    ),
                RangeError,
                'ANI_INVALID_CONFIG'
            )
            expect(fake.live()).toEqual(live)
        })

        it('an activation fault cancels the new animations, rethrows and keeps the old run', () => {
            const { f, first } = flying()
            const live = fake.live()
            const count = fake.animations.length
            const Original = FakeAnimationOf(fake)
            let made = 0
            vi.stubGlobal(
                'Animation',
                class extends Original {
                    constructor(effect: never, timeline: never) {
                        super(effect, timeline)
                        // the element fails after the clock was activated
                        if (++made === 1) this.failPause = true
                    }
                }
            )
            expect(() => f.set({ translateX: 0 })).toThrow('platform fault')
            const fresh = fake.animations.slice(count)
            expect(fresh.length).toBeGreaterThan(0)
            for (const a of fresh) expect(a.playState).toBe('idle')
            for (const a of live) expect(a.playState).toBe('running')
            expect(f.status).toBe('PLAYING')
            expect(f.target).toEqual({ translateX: 400 })
            void first
        })

        it('drops the frame and landing callbacks of a replaced run (generation)', async () => {
            const f = waapiFollow({ translateX: 0 })
            const { element, style } = fakeElement()
            f.bind(element)
            const first = f.set({ translateX: 400 })
            const second = f.set({ translateX: 200 })
            expect(fake.pendingFrames).toBe(1)
            fake.frame()
            fake.resolvePending()
            fake.advance(10_000)
            await flush()
            expect(await first).toBe('interrupted')
            expect(await second).toBe('ended')
            expect(style.transform).toBe(translate(200))
        })
    })

    describe('C-11.2: jump', () => {
        it('writes inline in the calling task and ends the run', async () => {
            const f = waapiFollow({ translateX: 0 })
            const { element, style } = fakeElement()
            f.bind(element)
            const run = f.set({ translateX: 400 })
            fake.frame()
            fake.resolvePending()
            fake.advance(50)
            const live = fake.live()
            f.jump({ translateX: 33 })
            expect(style.transform).toBe(translate(33))
            for (const a of live) expect(a.playState).toBe('idle')
            expect(f.status).toBe('IDLE')
            expect(f.value).toEqual({ translateX: 33 })
            expect(f.target).toEqual({ translateX: 33 })
            expect(f.velocity).toEqual({ translateX: 0 })
            expect(await run).toBe('interrupted')
        })

        it('merges into the scheduled state, so a catch keeps the drawn position of other keys', () => {
            const f = waapiFollow({ translateX: 0, opacity: 0 })
            f.bind(fakeElement().element)
            void f.set({ translateX: 400, opacity: 1 })
            fake.frame()
            fake.resolvePending()
            fake.advance(80)
            const opacity = f.value.opacity
            f.jump({ translateX: 10 })
            expect(f.value.opacity).toBeCloseTo(opacity, 12)
        })
    })

    describe('C-11.7: joining a run', () => {
        it('a binding added before the first frame starts with the run', () => {
            const f = waapiFollow({ translateX: 0 })
            f.bind(fakeElement().element)
            void f.set({ translateX: 400 })
            f.bind(fakeElement().element)
            fake.now += 4
            fake.frame()
            fake.resolvePending()
            const clock = fake.timer()
            expect(fake.elements()).toHaveLength(2)
            for (const a of fake.elements())
                expect(a.startTime).toBe(clock!.startTime)
        })

        it('a binding added while running takes the clock start time and the run keyframes', () => {
            const f = waapiFollow({ translateX: 0 })
            const first = fakeElement()
            f.bind(first.element)
            void f.set({ translateX: 400 })
            fake.frame()
            fake.resolvePending()
            fake.advance(120)
            const late = fakeElement()
            f.bind(late.element)
            const clock = fake.timer()
            const [a, b] = fake.elements()
            expect(b!.startTime).toBe(clock!.startTime)
            expect(b!.playState).toBe('running')
            expect(b!.keyframes).toEqual(a!.keyframes)
            // the late element's inline value is the scheduled state, masked by its animation
            expect(xOf(late.style.transform)).toBeCloseTo(f.value.translateX, 9)
        })

        it('a binding added while the clock is pending holds at its time and joins when the clock is ready', async () => {
            const f = waapiFollow({ translateX: 0 })
            f.bind(fakeElement().element)
            void f.set({ translateX: 400 })
            fake.now += 6
            fake.frame()
            f.bind(fakeElement().element)
            const late = fake.elements()[1]!
            expect(late.playState).toBe('paused')
            expect(late.currentTime).toBe(6)
            fake.resolvePending(fake.now + 10)
            await flush()
            const clock = fake.timer()
            expect(late.startTime).toBe(clock!.startTime)
            expect(late.playState).toBe('running')
        })
    })

    describe('C-11.11: unbind and dispose', () => {
        it('unbind writes the scheduled state, stops that animation, releases the writer; the run continues', async () => {
            const f = waapiFollow({ translateX: 0 })
            const a = fakeElement()
            const b = fakeElement()
            const unbindA = f.bind(a.element)
            f.bind(b.element)
            const run = f.set({ translateX: 400 })
            fake.frame()
            fake.resolvePending()
            fake.advance(90)
            const [animA, animB] = fake.elements()
            unbindA()
            unbindA()
            expect(xOf(a.style.transform)).toBeCloseTo(f.value.translateX, 9)
            expect(animA!.playState).toBe('idle')
            expect(animB!.playState).toBe('running')
            fake.advance(10_000)
            await flush()
            expect(await run).toBe('ended')
            expect(b.style.transform).toBe(translate(400))
            // the unbound element is no longer written
            expect(xOf(a.style.transform)).toBeLessThan(400)
        })

        it('unbinding the last element hands the run to a clock at the same start; the run ends on time (C-11.5)', async () => {
            const f = waapiFollow({ translateX: 0 })
            const a = fakeElement()
            const unbind = f.bind(a.element)
            const run = f.set({ translateX: 400 })
            fake.frame()
            fake.resolvePending()
            fake.advance(90)
            const start = fake.elements()[0]!.startTime
            const value = f.value.translateX
            expect(fake.clocks()).toHaveLength(0)
            unbind()
            expect(fake.elements()).toHaveLength(0)
            const [clock] = fake.clocks()
            expect(clock!.startTime).toBe(start)
            expect(f.value.translateX).toBeCloseTo(value, 9)
            fake.advance(10_000)
            await flush()
            expect(await run).toBe('ended')
            expect(f.value).toEqual({ translateX: 400 })
        })

        it('dispose while running ends the run without handing it to a clock (C-11.5)', async () => {
            const f = waapiFollow({ translateX: 0 })
            const a = fakeElement()
            f.bind(a.element)
            const run = f.set({ translateX: 400 })
            fake.frame()
            fake.resolvePending()
            fake.advance(90)
            const value = f.value.translateX
            const made = fake.animations.length
            f.dispose()
            expect(fake.animations).toHaveLength(made)
            expect(fake.live()).toHaveLength(0)
            expect(a.element.style.transform).toBe(`translateX(${value}px)`)
            expect(await run).toBe('disposed')
        })

        it('a foreign cancel of the animation the run times itself on hands it to the next one, else to a clock at the same start; the run still ends (C-11.5)', async () => {
            for (const count of [2, 1]) {
                const f = waapiFollow({ translateX: 0 })
                const els = Array.from({ length: count }, () => fakeElement())
                for (const el of els) f.bind(el.element)
                const run = f.set({ translateX: 400 })
                fake.frame()
                fake.resolvePending()
                fake.advance(60)
                const [timer, other] = fake.elements()
                const start = timer!.startTime
                const value = f.value.translateX
                timer!.cancel()
                await flush()
                expect(f.value.translateX).toBeCloseTo(value, 9)
                if (count === 2) {
                    expect(fake.clocks()).toHaveLength(0)
                    expect(other!.playState).toBe('running')
                } else {
                    const [clock] = fake.clocks()
                    expect(clock!.startTime).toBe(start)
                }
                fake.advance(10_000)
                await flush()
                expect(await run).toBe('ended')
                expect(f.value).toEqual({ translateX: 400 })
                f.dispose()
            }
        })

        it('dispose writes the scheduled state, cancels everything, resolves disposed, and is idempotent', async () => {
            const warn = vi
                .spyOn(console, 'warn')
                .mockImplementation(() => undefined)
            const f = waapiFollow({ translateX: 0 })
            const { element, style } = fakeElement()
            f.bind(element)
            const run = f.set({ translateX: 400 })
            fake.frame()
            fake.resolvePending()
            fake.advance(70)
            const at = f.value.translateX
            f.dispose()
            f.dispose()
            expect(await run).toBe('disposed')
            expect(xOf(style.transform)).toBeCloseTo(at, 9)
            expect(fake.live()).toHaveLength(0)
            expect(f.disposed).toBe(true)
            expect(f.status).toBe('IDLE')
            expect(await f.set({ translateX: 1 })).toBe('disposed')
            f.jump({ translateX: 1 })
            f.bind(fakeElement().element)()
            expect(
                warn.mock.calls.filter((c) =>
                    String(c[0]).includes('ANI_DEV_DISPOSED_USE')
                )
            ).toHaveLength(3)
        })
    })

    describe('C-11.10: reduced motion, read from defaultClock at each set', () => {
        beforeEach(() => {
            vi.stubGlobal('matchMedia', () => systemQuery)
        })

        it("'jump' writes the target inline at once, starts no run and resolves ended", async () => {
            systemQuery.matches = true
            const f = waapiFollow({ translateX: 0 })
            const { element, style } = fakeElement()
            f.bind(element)
            expect(await f.set({ translateX: 90 })).toBe('ended')
            expect(style.transform).toBe(translate(90))
            expect(fake.animations).toHaveLength(0)
            expect(f.status).toBe('IDLE')
            // the preference is read at each set
            systemQuery.matches = false
            void f.set({ translateX: 0 })
            expect(fake.elements()).toHaveLength(1)
        })

        it("'jump' ends a flying run: it resolves interrupted and the target is written at once", async () => {
            const f = waapiFollow({ translateX: 0 })
            const { element, style } = fakeElement()
            f.bind(element)
            const flying = f.set({ translateX: 400 })
            fake.frame()
            fake.resolvePending()
            const live = fake.live()
            systemQuery.matches = true
            fake.advance(20)
            expect(f.status).toBe('PLAYING')
            expect(fake.live()).toEqual(live)
            expect(await f.set({ translateX: 30 })).toBe('ended')
            expect(await flying).toBe('interrupted')
            expect(style.transform).toBe(translate(30))
            expect(fake.live()).toHaveLength(0)
        })

        it("'ignore' plays normally", () => {
            systemQuery.matches = true
            const f = waapiFollow(
                { translateX: 0 },
                { reducedMotion: 'ignore' }
            )
            f.bind(fakeElement().element)
            void f.set({ translateX: 90 })
            expect(fake.elements()).toHaveLength(1)
        })
    })

    describe('review J-02 / J-03 / J-06: short runs, landing over a foreign write, failure paths', () => {
        /** A run that settles in about 13 ms: shorter than the first-frame cap. */
        const quick = () =>
            waapiFollow(
                { translateX: 0 },
                {
                    spring: { duration: 0.05, bounce: 0 },
                    tolerance: { position: 0.5, speed: 100 },
                }
            )

        it('a run shorter than the first-frame advance lands in that frame instead of rewinding (C-11.7)', async () => {
            const f = quick()
            const { element, style } = fakeElement()
            f.bind(element)
            const result = f.set({ translateX: 1 })
            const clock = fake.timer()
            const duration = Number(clock!.effect.options.duration)
            expect(duration).toBeGreaterThan(0)
            expect(duration).toBeLessThan(1000 / 60)
            fake.now += 16
            fake.frame(fake.now)
            expect(await result).toBe('ended')
            expect(style.transform).toBe(translate(1))
            expect(fake.live()).toHaveLength(0)
            expect(f.status).toBe('IDLE')
        })

        it('a first frame exactly at the horizon lands; one below it plays', async () => {
            const f = quick()
            f.bind(fakeElement().element)
            const exact = f.set({ translateX: 1 })
            const duration = Number(fake.timer().effect.options.duration)
            fake.frame(fake.now + duration)
            expect(await exact).toBe('ended')
            const below = f.set({ translateX: 0 })
            const d2 = Number(fake.timer().effect.options.duration)
            fake.frame(fake.now + d2 / 2)
            for (const a of fake.live()) {
                expect(a.pending).toBe(true)
                expect(a.currentTime).toBeCloseTo(d2 / 2, 9)
            }
            void below
        })

        it('landing overwrites a foreign inline write even when the target equals the last written value (C-11.3)', async () => {
            const f = waapiFollow({ translateX: 0 })
            const { element, style } = fakeElement()
            f.bind(element)
            const result = f.set(
                { translateX: 0 },
                { velocity: { translateX: 800 } }
            )
            fake.frame()
            fake.resolvePending()
            ;(element.style as unknown as Record<string, unknown>).transform =
                translate(99)
            fake.advance(10_000)
            await flush()
            expect(await result).toBe('ended')
            expect(style.transform).toBe(translate(0))
        })

        it('a binding added while pending and unbound before the clock is ready is never restarted', async () => {
            const f = waapiFollow({ translateX: 0 })
            f.bind(fakeElement().element)
            void f.set({ translateX: 400 })
            fake.now += 6
            fake.frame()
            const unbind = f.bind(fakeElement().element)
            const late = fake.elements()[1]!
            unbind()
            expect(late.playState).toBe('idle')
            fake.resolvePending(fake.now + 10)
            await flush()
            expect(late.playState).toBe('idle')
            expect(late.startTime).toBeNull()
        })

        it('a resolver that throws in jump changes nothing', () => {
            const f = waapiFollow({ translateX: 0 })
            const { element, style } = fakeElement()
            f.bind(element, {
                resolver: {
                    translateX: (v) => {
                        if (v > 10) throw new Error('resolver')
                        return { key: 'transform', value: translate(v) }
                    },
                },
            })
            expect(() => f.jump({ translateX: 20 })).toThrow('resolver')
            expect(f.value).toEqual({ translateX: 0 })
            expect(style.transform).toBe(translate(0))
        })

        it('unbind and dispose still stop and release when the resolver throws; the error is reported', async () => {
            const reported: unknown[] = []
            const warn = vi
                .spyOn(console, 'warn')
                .mockImplementation(() => undefined)
            vi.stubGlobal('queueMicrotask', (task: () => void) => {
                try {
                    task()
                } catch (error) {
                    reported.push(error)
                }
            })
            const f = waapiFollow({ translateX: 0 })
            let fail = false
            const resolver = {
                translateX: (v: number) => {
                    if (fail) throw new Error('resolver')
                    return { key: 'transform', value: translate(v) }
                },
            }
            const a = fakeElement().element
            const b = fakeElement().element
            const unbind = f.bind(a, { resolver })
            f.bind(b, { resolver })
            const run = f.set({ translateX: 400 })
            fake.frame()
            fake.resolvePending()
            fail = true
            unbind()
            expect(fake.elements()).toHaveLength(1)
            f.dispose()
            expect(fake.live()).toHaveLength(0)
            expect(reported).toHaveLength(2)
            expect(await run).toBe('disposed')
            expect(f.target).toEqual(f.value)
            const other = follow({ translateX: 0 })
            other.bind(a)
            other.bind(b)
            expect(
                warn.mock.calls.filter((c) =>
                    String(c[0]).includes('ANI_DEV_CONFLICTING_WRITERS')
                )
            ).toEqual([])
            other.dispose()
        })
    })
    describe('trial 2: J-11…J-17 and the J-15 failure-path evidence', () => {
        it('J-11: the launch state and the first-frame origin share the command instant, however long prepare takes', () => {
            // every keyframe, so the slow resolver makes prepare take > 10 ms
            const f = waapiFollow({ translateX: 0 }, { keyframeTolerance: 0 })
            let slow = false
            f.bind(fakeElement().element, {
                resolver: {
                    translateX: (v) => {
                        if (slow) fake.now += 0.1 // prepare takes ~17 ms of resolver calls
                        return { key: 'transform', value: translate(v) }
                    },
                },
            })
            void f.set({ translateX: 400 }, { velocity: { translateX: 900 } })
            fake.frame()
            fake.resolvePending()
            fake.advance(100)
            const expected = f.value.translateX
            const command = fake.now
            // every clock read and every resolver call now costs wall time
            fake.readCost = 5
            slow = true
            void f.set({ translateX: 0 })
            slow = false
            fake.readCost = 0
            expect(fake.now - command).toBeGreaterThan(10)
            const [next] = fake.elements()
            // launched from the state at the command instant, not after preparing
            expect(xOf(next!.keyframes[0]!.transform)).toBeCloseTo(expected, 9)
            // the first frame 16 ms after the command holds 16 ms, not 16 − prepare
            fake.frame(command + 16)
            for (const a of fake.live())
                expect(a.currentTime).toBeCloseTo(16, 9)
        })

        it('J-12: dispose leaves an idle follower whose target is its value', async () => {
            const f = waapiFollow({ translateX: 0 })
            f.bind(fakeElement().element)
            const run = f.set({ translateX: 400 })
            fake.frame()
            fake.resolvePending()
            fake.advance(60)
            f.dispose()
            expect(f.target).toEqual(f.value)
            expect(Object.isFrozen(f.target)).toBe(true)
            expect(f.velocity).toEqual({ translateX: 0 })
            expect(f.status).toBe('IDLE')
            expect(await run).toBe('disposed')
            const snapshot = f.value
            f.dispose()
            expect(f.value).toBe(snapshot)
        })

        it('J-13: a resolver that merges declarations into one odd key is rejected in jump and in a set during flight', () => {
            const f = waapiFollow({ a: 0, b: 0 })
            const { element, style } = fakeElement()
            let collide = false
            f.bind(element, {
                resolver: {
                    // colliding, both keys write one odd declaration whose
                    // name is the joined footprint
                    a: (v) =>
                        collide
                            ? { key: 'opacity transform', value: v }
                            : { key: 'opacity', value: v },
                    b: (v) =>
                        collide
                            ? { key: 'opacity transform', value: v }
                            : { key: 'transform', value: translate(v) },
                },
            })
            void f.set({ a: 1, b: 100 })
            fake.frame()
            fake.resolvePending()
            const live = fake.live()
            const before = { ...style }
            collide = true
            expectAniError(
                () => f.jump({ a: 0.5 }),
                TypeError,
                'ANI_INVALID_OPTIONS'
            )
            expectAniError(
                () => f.set({ b: 0 }),
                TypeError,
                'ANI_INVALID_OPTIONS'
            )
            expect(fake.live()).toEqual(live)
            for (const a of live) expect(a.playState).toBe('running')
            expect(style).toEqual(before)
            expect('opacity transform' in style).toBe(false)
        })

        it('J-17: one binding per element; it can be bound again after unbind', () => {
            const f = waapiFollow({ translateX: 0 })
            const { element, writes } = fakeElement()
            const unbind = f.bind(element)
            const count = writes.length
            expectAniError(
                () => f.bind(element),
                TypeError,
                'ANI_INVALID_OPTIONS'
            )
            expect(writes.length).toBe(count)
            unbind()
            f.bind(element)
            void f.set({ translateX: 10 })
            expect(fake.elements()).toHaveLength(1)
        })

        it('J-15: a construction fault on the first or a later binding leaves the old run playing to its end', async () => {
            const f = waapiFollow({ translateX: 0 })
            const a = fakeElement()
            const b = fakeElement()
            f.bind(a.element)
            f.bind(b.element)
            const first = f.set({ translateX: 400 })
            fake.frame()
            fake.resolvePending()
            fake.advance(40)
            const live = fake.live()
            const Effect = (
                globalThis as unknown as {
                    KeyframeEffect: new (...args: never[]) => object
                }
            ).KeyframeEffect
            for (const failAt of [1, 2]) {
                let made = 0
                vi.stubGlobal(
                    'KeyframeEffect',
                    class extends Effect {
                        constructor(...args: never[]) {
                            if (++made === failAt)
                                throw new Error('construction')
                            super(...args)
                        }
                    }
                )
                expect(() => f.set({ translateX: 0 })).toThrow('construction')
                vi.stubGlobal('KeyframeEffect', Effect)
                expect(fake.live()).toEqual(live)
                expect(f.target).toEqual({ translateX: 400 })
            }
            fake.advance(10_000)
            await flush()
            expect(await first).toBe('ended')
            expect(a.style.transform).toBe(translate(400))
            expect(b.style.transform).toBe(translate(400))
        })

        it('J-15: a landing already queued when a set replaces the run is dropped', async () => {
            const f = waapiFollow({ translateX: 0 })
            const { element, style } = fakeElement()
            f.bind(element)
            const first = f.set({ translateX: 400 })
            fake.frame()
            fake.resolvePending()
            fake.advance(10_000) // the old clock's finished is resolved, not yet delivered
            const second = f.set({ translateX: 50 })
            await flush()
            expect(await first).toBe('interrupted')
            expect(f.status).toBe('PLAYING')
            expect(f.target).toEqual({ translateX: 50 })
            expect(style.transform).not.toBe(translate(400))
            void second
        })

        it('J-15: a stale frame callback of a replaced run starts nothing', () => {
            const f = waapiFollow({ translateX: 0 })
            f.bind(fakeElement().element)
            void f.set({ translateX: 400 })
            const old = fake.live()
            const [staleFrame] = fake.requested
            void f.set({ translateX: 100 })
            staleFrame!(fake.now + 5)
            for (const a of old) expect(a.playState).toBe('idle')
            for (const a of fake.live()) expect(a.playState).toBe('paused')
        })

        it('J-15: rejected and already queued ready callbacks cannot restart a replaced run', async () => {
            for (const resolveFirst of [false, true]) {
                const f = waapiFollow({ translateX: 0 })
                f.bind(fakeElement().element)
                const first = f.set({ translateX: 400 })
                fake.frame()
                f.bind(fakeElement().element)
                const old = fake.live()
                const late = fake.elements()[1]!
                if (resolveFirst) fake.resolvePending()
                const second = f.set({ translateX: 50 })
                await flush()
                expect(await first).toBe('interrupted')
                expect(late.startTime).toBeNull()
                for (const a of old) expect(a.playState).toBe('idle')
                expect(f.target).toEqual({ translateX: 50 })
                for (const a of fake.live()) expect(a.playState).toBe('paused')
                f.dispose()
                expect(await second).toBe('disposed')
            }
        })

        it('J-15: state follows wall time while the sampled timeline is stale (a busy main thread)', () => {
            const f = waapiFollow({ translateX: 0 })
            f.bind(fakeElement().element)
            void f.set({ translateX: 400 })
            fake.frame()
            fake.resolvePending()
            fake.advance(50)
            const clock = fake.timer()
            fake.stall(120)
            const path = oracle(0, 0, 400)
            const tau = (fake.now - clock!.startTime!) / 1000
            expect(f.value.translateX).toBeCloseTo(path.x(tau), 9)
            expect(f.velocity.translateX).toBeCloseTo(path.v(tau), 9)
            // the animation's own currentTime is the stale sample, 120 ms behind
            expect(clock!.currentTime).toBeCloseTo(tau * 1000 - 120, 9)
        })

        it('J-15: landing runs no resolver; unbind releases the writer registration', async () => {
            const warn = vi
                .spyOn(console, 'warn')
                .mockImplementation(() => undefined)
            let calls = 0
            const f = waapiFollow({ translateX: 0 })
            const { element } = fakeElement()
            const unbind = f.bind(element, {
                resolver: {
                    translateX: (v) => {
                        calls++
                        return { key: 'transform', value: translate(v) }
                    },
                },
            })
            const run = f.set({ translateX: 400 })
            fake.frame()
            fake.resolvePending()
            const before = calls
            fake.advance(10_000)
            await flush()
            expect(await run).toBe('ended')
            expect(calls).toBe(before)
            unbind()
            // another Ani writer may now own the declaration: no conflict warning
            const other = follow({ translateX: 0 })
            other.bind(element)
            other.jump({ translateX: 3 })
            expect(
                warn.mock.calls.filter((c) =>
                    String(c[0]).includes('ANI_DEV_CONFLICTING_WRITERS')
                )
            ).toEqual([])
            other.dispose()
        })

        it('J-15: partial set and partial velocity on several moving keys', () => {
            const f = waapiFollow({ translateX: 0, opacity: 0 })
            f.bind(fakeElement().element)
            void f.set({ translateX: 400, opacity: 1 })
            fake.frame()
            fake.resolvePending()
            fake.advance(80)
            const state = {
                x: f.value.translateX,
                o: f.value.opacity,
                vo: f.velocity.opacity,
            }
            void f.set({ translateX: 0 }, { velocity: { translateX: 5 } })
            expect(f.target).toEqual({ translateX: 0, opacity: 1 })
            expect(f.velocity.translateX).toBe(5)
            expect(f.velocity.opacity).toBeCloseTo(state.vo, 9)
            const [next] = fake.elements()
            expect(Number(next!.keyframes[0]!.opacity)).toBeCloseTo(state.o, 9)
            expect(xOf(next!.keyframes[0]!.transform)).toBeCloseTo(state.x, 9)
        })

        it('J-15: a set within tolerance of rest has a zero horizon: the target inline at once, no run', async () => {
            const f = waapiFollow({ translateX: 0 })
            const { element, style } = fakeElement()
            f.bind(element)
            expect(await f.set({ translateX: 0.0001 })).toBe('ended')
            expect(style.transform).toBe(translate(0.0001))
            expect(fake.animations).toHaveLength(0)
        })

        it('J-15: invalid input throws under reduced motion too (validation first, C-11.4)', () => {
            vi.stubGlobal('matchMedia', () => systemQuery)
            systemQuery.matches = true
            const f = waapiFollow({ translateX: 0 })
            f.bind(fakeElement().element)
            expectAniError(
                () => f.set({ nope: 1 } as never),
                TypeError,
                'ANI_INVALID_CONFIG'
            )
            expect(f.value).toEqual({ translateX: 0 })
        })
    })
})

function FakeAnimationOf(fake: WaapiFake): new (
    effect: never,
    timeline: never
) => {
    failPause: boolean
} {
    void fake
    return (
        globalThis as unknown as {
            Animation: new (e: never, t: never) => { failPause: boolean }
        }
    ).Animation
}
