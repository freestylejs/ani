import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { channel } from '~/engine/channel'
import { isAniError } from '~/error'
import { waapiFollow } from '../follow'
import { MAX_SLOT_OFFSET } from '../slots'
import { eased, fakeElement, flush, WaapiFake } from './waapi_fake'

/** The research spring: a 0.35 s, bounce 0.3 reversal (core §11.17). */
const SPRING = { duration: 0.35, bounce: 0.3 }
const TOLERANCE = { position: 1e-3, speed: 1e-3 }
const MOTION = { kind: 'spring' as const, spring: SPRING }

const yOfTransform = (transform: unknown) =>
    Number(/translateY\((.*)px\)/.exec(String(transform))![1])
const yOfTranslate = (translate: unknown) =>
    Number(String(translate).split(' ')[1]!.replace('px', ''))

/** A seeded generator (mulberry32), so a failing sequence replays. */
function prng(seed: number): () => number {
    let a = seed >>> 0
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

/**
 * What one animation draws now on one key: its keyframes interpolated at
 * its current time, linearly or along a segment's curve, the end held by its
 * fill (C-11.6).
 */
function drawnBy(
    animation: {
        keyframes: Keyframe[]
        currentTime: number | null
        duration: number
    },
    read: (keyframe: Keyframe) => number
): number {
    const keyframes = animation.keyframes
    const time = animation.currentTime ?? 0
    const progress =
        animation.duration === 0
            ? 1
            : Math.min(1, Math.max(0, time / animation.duration))
    for (let i = 1; i < keyframes.length; i++) {
        const from = keyframes[i - 1]!
        const to = keyframes[i]!
        const o0 = from.offset as number
        const o1 = to.offset as number
        if (progress <= o1) {
            const u = o1 === o0 ? 1 : (progress - o0) / (o1 - o0)
            return read(from) + (read(to) - read(from)) * eased(from.easing, u)
        }
    }
    return read(keyframes.at(-1)!)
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

describe("waapiFollow retarget: 'compose' (ARCHITECTURE C-11.15 to C-11.19)", () => {
    let fake: WaapiFake

    beforeEach(() => {
        fake = new WaapiFake()
        fake.install()
    })

    afterEach(() => {
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })

    /** A compose follower on translateY with one bound element, released toward 600 and running. */
    function flying(start = 0) {
        const f = waapiFollow(
            { translateY: start },
            { spring: SPRING, retarget: 'compose' }
        )
        const el = fakeElement()
        const unbind = f.bind(el.element)
        const first = f.set({ translateY: 600 })
        fake.frame()
        fake.resolvePending()
        fake.advance(150)
        return { f, el, first, unbind }
    }

    /** The live element animations on one slot. */
    const onSlot = (slot: 'transform' | 'translate') =>
        fake
            .elements()
            .filter((a) => slot in (a.keyframes[a.keyframes.length - 1] ?? {}))

    /**
     * A step's first frame (C-11.17): a frame that began after the command
     * plays it at τ = 0, and the browser then resolves its start at `now`.
     */
    function startStep(): void {
        fake.frame(fake.now + 0.001)
        fake.resolvePending()
    }

    describe('C-11.1 / C-11.15: options and eligibility', () => {
        it("rejects a retarget other than 'replace' or 'compose' at construction", () => {
            expectAniError(
                () =>
                    waapiFollow(
                        { translateY: 0 },
                        { retarget: 'add' as unknown as 'compose' }
                    ),
                TypeError,
                'ANI_INVALID_OPTIONS'
            )
        })

        it('rejects keys other than translations at construction', () => {
            expectAniError(
                () =>
                    waapiFollow(
                        { translateY: 0, scale: 1 },
                        { retarget: 'compose' }
                    ),
                TypeError,
                'ANI_INVALID_OPTIONS'
            )
            expectAniError(
                () => waapiFollow({ opacity: 1 }, { retarget: 'compose' }),
                TypeError,
                'ANI_INVALID_OPTIONS'
            )
        })

        it('bind refuses a resolver and an SVG element, writing nothing', () => {
            const f = waapiFollow({ translateY: 0 }, { retarget: 'compose' })
            const el = fakeElement()
            expectAniError(
                () =>
                    f.bind(el.element, {
                        resolver: {
                            translateY: (v) => ({
                                key: 'transform',
                                value: `translateY(${v}px)`,
                            }),
                        },
                    }),
                TypeError,
                'ANI_INVALID_OPTIONS'
            )
            class SVGElementFake {
                readonly style = {}
            }
            vi.stubGlobal('SVGElement', SVGElementFake)
            expectAniError(
                () => f.bind(new SVGElementFake() as unknown as HTMLElement),
                TypeError,
                'ANI_INVALID_OPTIONS'
            )
            // an SVG element of another realm (an iframe) is refused too
            expectAniError(
                () =>
                    f.bind({
                        style: {},
                        namespaceURI: 'http://www.w3.org/2000/svg',
                    } as unknown as HTMLElement),
                TypeError,
                'ANI_INVALID_OPTIONS'
            )
            expect(el.writes).toEqual([])
            // a plain element binds
            f.bind(el.element)
            expect(yOfTransform(el.style.transform)).toBe(0)
        })
    })

    describe("C-11.16: a launch is exactly 'replace''s run", () => {
        /** One release from idle, through its first frame to its landing, as each mode plays it. */
        async function release(
            retarget: 'replace' | 'compose',
            options: { velocity: { translateY: number } } | undefined
        ) {
            const f = waapiFollow(
                { translateY: 0 },
                { spring: SPRING, retarget }
            )
            const el = fakeElement()
            f.bind(el.element)
            const before = fake.animations.length
            const start = fake.now
            const done = f.set({ translateY: 600 }, options)
            fake.now += 5
            fake.frame()
            const made = fake.animations.slice(before).map((a) => ({
                keyframes: a.keyframes,
                duration: a.duration,
                currentTime: a.currentTime,
                pending: a.pending,
            }))
            fake.resolvePending()
            const clock = fake.timer()
            const end = clock!.startTime! + clock!.duration
            fake.advance(end - fake.now)
            await flush()
            const result = await done
            // back to the same wall instant for the other mode
            fake.now = start
            fake.timeline = start
            return {
                made,
                landedAfter: end - start,
                result,
                writes: el.writes,
                value: f.value,
            }
        }

        it('from idle, with and without a velocity: the same keyframes, duration, first-frame hold, landing and writes', async () => {
            for (const options of [
                undefined,
                { velocity: { translateY: 1500 } },
            ]) {
                const replace = await release('replace', options)
                const compose = await release('compose', options)
                expect(compose).toEqual(replace)
                expect(replace.result).toBe('ended')
                expect(fake.live()).toEqual([])
            }
        })
    })

    describe('C-11.15 / C-11.16 / C-11.17: a step', () => {
        it('adds a translate leg from rest at 0 by Δ, played at τ = 0 in the first frame after the command; the flying leg is untouched', async () => {
            const { f, first } = flying()
            const [launch] = fake.elements()
            const startTime = launch!.startTime
            const before = {
                value: f.value.translateY,
                velocity: f.velocity.translateY,
            }
            const frames = fake.pendingFrames
            const second = f.set({ translateY: 0 })
            // one frame requested, nothing held, nothing played yet (C-11.17)
            expect(fake.pendingFrames).toBe(frames + 1)
            expect(launch!.playState).toBe('running')
            expect(launch!.startTime).toBe(startTime)
            const [step] = onSlot('translate')
            expect(step).toBeDefined()
            expect(step!.playState).toBe('paused')
            expect(step!.currentTime).toBe(0)
            // a frame that began before the command (the command ran inside
            // it) does not play the step: it asks for the next one
            fake.frame()
            expect(step!.playState).toBe('paused')
            expect(fake.pendingFrames).toBe(frames + 1)
            fake.frame(fake.now + 16)
            expect(step!.pending).toBe(true)
            expect(step!.currentTime).toBe(0)
            expect(launch!.startTime).toBe(startTime)
            expect(step!.keyframes[0]).toMatchObject({ translate: '0px 0px' })
            expect(yOfTranslate(step!.keyframes.at(-1)!.translate)).toBe(-600)
            expect(step!.effect.options.fill).toBe('forwards')
            // continuous at the command, in position and velocity (C-11.15)
            expect(f.value.translateY).toBeCloseTo(before.value, 9)
            expect(f.velocity.translateY).toBeCloseTo(before.velocity, 9)
            expect(f.target.translateY).toBe(0)
            expect(f.status).toBe('PLAYING')
            expect(
                await Promise.race([first, flush().then(() => 'open')])
            ).toBe('interrupted')
            void second
        })

        it("a main-thread block after the command moves nothing back and is not in the step's τ (C-11.17)", () => {
            const { f } = flying()
            const at = f.value.translateY
            void f.set({ translateY: 0 })
            // the main thread is busy for 120 ms inside the command's frame,
            // whose time is from before the command: the step waits
            fake.stall(120)
            fake.frame(fake.now - 120)
            expect(onSlot('translate')[0]!.playState).toBe('paused')
            const launch = channel(0, TOLERANCE)
            launch.launch(600, 0, MOTION, { value: 0, velocity: 0 })
            // the drawn value is the flying leg's alone, 120 ms further on: never behind
            expect(f.value.translateY).toBeCloseTo(
                launch.valueAt(0.15 + 0.12),
                6
            )
            expect(f.value.translateY).toBeGreaterThan(at)
            // the next frame begins after the block: the step starts there at τ = 0
            fake.frame(fake.now + 1)
            fake.resolvePending(fake.now + 1)
            const [step] = onSlot('translate')
            expect(step!.startTime).toBe(fake.now + 1)
            expect(f.value.translateY).toBeCloseTo(
                launch.valueAt(0.15 + 0.12),
                6
            )
        })

        it('a command between frames followed by a block lets the delayed frame, stamped inside the block, pass once (C-11.17)', () => {
            const { f } = flying()
            void f.set({ translateY: 0 })
            const command = fake.now
            // the main thread is busy for 50 ms in the command's task; the
            // next frame runs after it with the time of a vsync inside it
            fake.stall(50)
            const [step] = onSlot('translate')
            fake.frame(command + 10)
            expect(step!.playState).toBe('paused')
            expect(fake.pendingFrames).toBe(1)
            // the stale frame moved the origin to its callback: a next frame
            // still stamped inside the block (after the command) waits too
            fake.frame(command + 40)
            expect(step!.playState).toBe('paused')
            expect(fake.pendingFrames).toBe(1)
            // the next frame began after the block: the step plays there
            fake.now += 6
            fake.frame(fake.now - 2)
            expect(step!.pending).toBe(true)
            expect(step!.currentTime).toBe(0)
        })

        it('lets only one stale frame pass per step, so an always-late main thread still starts it (C-11.17)', () => {
            const { f } = flying()
            void f.set({ translateY: 0 })
            const [step] = onSlot('translate')
            fake.stall(50)
            fake.frame(fake.now - 40)
            expect(step!.playState).toBe('paused')
            fake.stall(50)
            fake.frame(fake.now - 40)
            expect(step!.pending).toBe(true)
            expect(fake.pendingFrames).toBe(0)
        })

        it('reads the velocity-carrying retarget once the step runs (C-11.15)', () => {
            const { f } = flying()
            const command = fake.now
            void f.set({ translateY: 0 })
            startStep() // the step's first frame, at the command's wall time
            const chain = channel(0, TOLERANCE)
            chain.launch(600, 0, MOTION, { value: 0, velocity: 0 })
            chain.retarget(0, 0.15, MOTION)
            for (const dt of [0, 16, 50, 120, 300]) {
                fake.advance(dt === 0 ? 0 : 1)
                fake.now = command + dt
                fake.timeline = fake.now
                expect(f.value.translateY).toBeCloseTo(
                    chain.valueAt(0.15 + dt / 1000),
                    6
                )
                expect(f.velocity.translateY).toBeCloseTo(
                    chain.velocityAt(0.15 + dt / 1000),
                    4
                )
            }
        })

        it('a set to the target already set keeps the composition (Δ = 0)', async () => {
            const { f, first } = flying()
            const count = fake.animations.length
            const again = f.set({ translateY: 600 })
            expect(fake.animations.length).toBe(count)
            expect(await first).toBe('interrupted')
            fake.advance(5000)
            await flush()
            expect(await again).toBe('ended')
        })

        it('a step whose prepare throws changes nothing (C-11.16)', () => {
            const { f } = flying()
            const live = fake.live().length
            expect(() => f.set({ translateY: Number.NaN })).toThrow()
            expect(fake.live().length).toBe(live)
            expect(f.target.translateY).toBe(600)
        })

        it('an activation fault in a step cancels the step and keeps the flying leg', () => {
            const { f } = flying()
            const [launch] = fake.elements()
            const Original = globalThis.Animation
            let made = 0
            vi.stubGlobal(
                'Animation',
                class extends (Original as unknown as new (
                    ...args: unknown[]
                ) => { failPause: boolean }) {
                    constructor(...args: unknown[]) {
                        super(...args)
                        // the step's element animation: the clock, paused
                        // first, must be rolled back
                        if (++made === 1) this.failPause = true
                    }
                }
            )
            expect(() => f.set({ translateY: 0 })).toThrow('platform fault')
            expect(launch!.playState).toBe('running')
            expect(onSlot('translate')).toEqual([])
            expect(fake.timers()).toHaveLength(1)
            expect(f.status).toBe('PLAYING')
            expect(f.target.translateY).toBe(600)
        })
    })

    describe('C-11.16: slots and folds', () => {
        it('a third set while two legs fly falls back: one launch from the composed state (C-11.19)', async () => {
            const { f } = flying()
            const second = f.set({ translateY: 0 })
            startStep()
            fake.advance(40)
            const old = fake.live()
            const state = {
                value: f.value.translateY,
                velocity: f.velocity.translateY,
            }
            const third = f.set({ translateY: 300 })
            for (const a of old) expect(a.playState).toBe('idle')
            expect(await second).toBe('interrupted')
            expect(onSlot('translate')).toEqual([])
            const [launch] = onSlot('transform')
            expect(yOfTransform(launch!.keyframes[0]!.transform)).toBeCloseTo(
                state.value,
                9
            )
            // a launch keeps C-11.7's first frame: it waits for a rAF
            expect(fake.pendingFrames).toBe(1)
            expect(f.velocity.translateY).toBeCloseTo(state.velocity, 9)
            void third
        })

        it('a step on a settled translate leg replaces only it, from its held target', () => {
            const f = waapiFollow(
                { translateY: 0 },
                { spring: { duration: 2, bounce: 0 }, retarget: 'compose' }
            )
            f.bind(fakeElement().element)
            void f.set({ translateY: 600 })
            fake.frame()
            fake.resolvePending()
            fake.advance(50)
            // a tiny step settles long before the 2 s launch
            void f.set({ translateY: 600.01 })
            startStep()
            const [launch] = onSlot('transform')
            const [settled] = onSlot('translate')
            fake.advance(settled!.duration + 1)
            expect(settled!.duration).toBeLessThan(launch!.duration / 2)
            expect(launch!.playState).toBe('running')
            void f.set({ translateY: 700 })
            expect(settled!.playState).toBe('idle')
            expect(launch!.playState).toBe('running')
            const [step] = onSlot('translate')
            expect(yOfTranslate(step!.keyframes[0]!.translate)).toBeCloseTo(
                0.01,
                9
            )
            expect(yOfTranslate(step!.keyframes.at(-1)!.translate)).toBeCloseTo(
                100,
                9
            )
        })

        it('a step on a settled transform leg while translate flies goes to transform', () => {
            const g = waapiFollow(
                { translateY: 0 },
                { spring: { duration: 0.2, bounce: 0 }, retarget: 'compose' }
            )
            g.bind(fakeElement().element)
            void g.set({ translateY: 100 })
            fake.frame()
            fake.resolvePending()
            fake.advance(20)
            // the step carries a bigger Δ, so it settles later than the launch
            void g.set({ translateY: 100_000 })
            startStep()
            const launchEnd = onSlot('transform')[0]!
            fake.now += launchEnd.duration
            fake.timeline = fake.now
            const translateLeg = onSlot('translate')[0]!
            void g.set({ translateY: 99_000 })
            expect(translateLeg.playState).toBe('running')
            const steps = onSlot('transform')
            expect(steps).toHaveLength(1)
            expect(steps[0]).not.toBe(launchEnd)
            expect(yOfTransform(steps[0]!.keyframes[0]!.transform)).toBeCloseTo(
                100,
                6
            )
            expect(
                yOfTransform(steps[0]!.keyframes.at(-1)!.transform)
            ).toBeCloseTo(-900, 6)
        })

        it('a set with velocity launches, cancelling every leg (C-4.4)', () => {
            const { f } = flying()
            void f.set({ translateY: 0 })
            const old = fake.live()
            void f.set({ translateY: 0 }, { velocity: { translateY: 0 } })
            for (const a of old) expect(a.playState).toBe('idle')
            expect(onSlot('translate')).toEqual([])
        })

        it('alternating retargets that never land keep both slots within MAX_SLOT_OFFSET of the target (C-11.19)', async () => {
            const f = waapiFollow(
                { translateY: 0 },
                { spring: SPRING, retarget: 'compose' }
            )
            const el = fakeElement()
            f.bind(el.element)
            const D = 1000
            void f.set({ translateY: D })
            const settle = onSlot('transform')[0]!.duration
            fake.frame()
            fake.resolvePending()
            await flush()
            let relaunches = 0
            let worst = 0
            for (let k = 1; k < 300; k++) {
                // between half and one settle time: the older leg has
                // settled, the newer flies, so each set folds (C-11.16)
                fake.advance(0.7 * settle)
                fake.frame()
                await flush()
                const prior = fake.live()
                const before = f.value.translateY
                void f.set({ translateY: k % 2 === 0 ? D : 0 })
                // a launch cancels every leg; a step keeps the flying one
                if (prior.every((a) => a.playState === 'idle')) relaunches++
                expect(f.value.translateY).toBeCloseTo(before, 6)
                startStep()
                expect(f.status).toBe('PLAYING')
                for (const a of fake.elements()) {
                    const end = a.keyframes.at(-1)!
                    const slot =
                        end.transform !== undefined
                            ? yOfTransform(end.transform)
                            : yOfTranslate(end.translate)
                    worst = Math.max(
                        worst,
                        Math.abs(slot) - Math.abs(f.target.translateY)
                    )
                }
            }
            // unbounded, a slot would end about 150,000 px past the target here
            expect(worst).toBeLessThanOrEqual(MAX_SLOT_OFFSET + D)
            expect(relaunches).toBeGreaterThanOrEqual(2)
            expect(relaunches).toBeLessThanOrEqual(4)
        })
    })

    describe('C-11.18: state, landing and bindings', () => {
        it('lands when every leg has finished: target inline, no animation left, ended', async () => {
            const { f, el } = flying()
            const second = f.set({ translateY: 0 })
            startStep()
            const [launch] = onSlot('transform')
            const [step] = onSlot('translate')
            // the launch leg finishes first: nothing lands yet
            fake.advance(launch!.startTime! + launch!.duration - fake.now)
            await flush()
            expect(f.status).toBe('PLAYING')
            expect(launch!.playState).toBe('finished')
            fake.advance(step!.startTime! + step!.duration - fake.now)
            await flush()
            expect(await second).toBe('ended')
            expect(f.status).toBe('IDLE')
            expect(fake.live()).toEqual([])
            expect(yOfTransform(el.style.transform)).toBe(0)
            expect(el.style.translate).toBeUndefined()
            expect(f.value.translateY).toBe(0)
        })

        it('a set after a leg ended on the wall clock but before its finished callback folds it', async () => {
            const f = waapiFollow(
                { translateY: 0 },
                { spring: { duration: 1, bounce: 0 }, retarget: 'compose' }
            )
            f.bind(fakeElement().element)
            void f.set({ translateY: 600 })
            fake.frame()
            fake.resolvePending()
            fake.advance(10)
            void f.set({ translateY: 601 })
            startStep()
            const [step] = onSlot('translate')
            // wall time past the step's end; the timeline sample (and its callback) lag
            fake.stall(step!.duration + 5)
            void f.set({ translateY: 650 })
            expect(step!.playState).toBe('idle')
            expect(onSlot('translate')).toHaveLength(1)
            await flush()
            expect(f.status).toBe('PLAYING')
        })

        it('a binding added during a composition joins every leg, a settled one included', () => {
            const f = waapiFollow(
                { translateY: 0 },
                { spring: { duration: 1, bounce: 0 }, retarget: 'compose' }
            )
            f.bind(fakeElement().element)
            void f.set({ translateY: 600 })
            fake.frame()
            fake.resolvePending()
            fake.advance(10)
            void f.set({ translateY: 601 })
            startStep()
            fake.advance(800) // the 1 px step has settled; the launch flies
            const late = fakeElement()
            f.bind(late.element)
            const joined = fake
                .elements()
                .filter((a) => a.effect.target === late.element)
            expect(joined).toHaveLength(2)
            const [clockA, clockB] = fake.timers()
            expect(joined.map((a) => a.startTime).sort()).toEqual(
                [clockA!.startTime, clockB!.startTime].sort()
            )
            // its inline transform is the composed value, covered by its transform animation
            expect(yOfTransform(late.style.transform)).toBeCloseTo(
                f.value.translateY,
                9
            )
        })

        it('unbind writes the composed state inline and stops both slots of that element', () => {
            const { f, el, unbind } = flying()
            const other = fakeElement()
            f.bind(other.element)
            void f.set({ translateY: 0 })
            startStep()
            fake.advance(30)
            const mine = fake
                .elements()
                .filter((a) => a.effect.target === el.element)
            expect(mine).toHaveLength(2)
            const value = f.value.translateY
            unbind()
            for (const a of mine) expect(a.playState).toBe('idle')
            expect(yOfTransform(el.style.transform)).toBeCloseTo(value, 9)
            // the composition continues for the other element on both slots
            expect(
                fake.elements().filter((a) => a.effect.target === other.element)
            ).toHaveLength(2)
            expect(f.status).toBe('PLAYING')
        })

        it('jump ends the composition; dispose writes the composed state and resolves disposed', async () => {
            const { f, el } = flying()
            const second = f.set({ translateY: 0 })
            startStep()
            fake.advance(30)
            f.jump({ translateY: 42 })
            expect(await second).toBe('interrupted')
            expect(fake.live()).toEqual([])
            expect(yOfTransform(el.style.transform)).toBe(42)

            const g = flying(10)
            const third = g.f.set({ translateY: 0 })
            fake.resolvePending()
            fake.advance(30)
            const value = g.f.value.translateY
            g.f.dispose()
            expect(await third).toBe('disposed')
            expect(fake.live()).toEqual([])
            expect(yOfTransform(g.el.style.transform)).toBeCloseTo(value, 9)
        })
    })

    describe('C-11.7 / C-11.8 / C-11.10 / C-11.18: first-frame ends, stale callbacks, rounding and preferences', () => {
        /** A spring whose 1 px launch settles before one 60 Hz frame. */
        const QUICK = {
            spring: { duration: 0.05, bounce: 0 },
            tolerance: { position: 0.5, speed: 100 },
            retarget: 'compose' as const,
        }

        it('a launch that ends in its first frame while a step flies is held at its end; a late binding joins it there; the landing waits for the step (C-11.7, C-11.18)', async () => {
            const f = waapiFollow({ translateY: 0 }, QUICK)
            const el = fakeElement()
            f.bind(el.element)
            const first = f.set({ translateY: 1 })
            // before the launch's first frame: a step on translate
            const second = f.set({ translateY: 501 })
            const [step] = onSlot('translate')
            expect(step!.playState).toBe('paused')
            fake.now += 16
            // one frame for both legs: a 16 ms hold is past the 1 px
            // launch's end; the step plays at τ = 0 (C-11.17)
            fake.frame()
            expect(step!.pending).toBe(true)
            const [launch] = onSlot('transform')
            expect(launch!.playState).toBe('paused')
            expect(launch!.currentTime).toBe(launch!.duration)
            expect(f.status).toBe('PLAYING')
            expect(f.value.translateY).toBe(1)
            expect(await first).toBe('interrupted')

            const late = fakeElement()
            f.bind(late.element)
            const joined = fake
                .elements()
                .filter((a) => a.effect.target === late.element)
            expect(joined).toHaveLength(2)
            const lateLaunch = joined.find(
                (a) => a.keyframes.at(-1)!.transform
            )!
            expect(lateLaunch.playState).toBe('paused')
            expect(lateLaunch.currentTime).toBe(launch!.duration)

            fake.resolvePending()
            await flush()
            const lateStep = joined.find((a) => a.keyframes.at(-1)!.translate)!
            expect(lateStep.startTime).toBe(step!.startTime)
            fake.advance(step!.duration + 1)
            await flush()
            expect(await second).toBe('ended')
            expect(fake.live()).toEqual([])
            expect(yOfTransform(el.style.transform)).toBe(501)
            expect(yOfTransform(late.style.transform)).toBe(501)
            expect(f.value.translateY).toBe(501)
        })

        it('a hidden document starts neither leg; the step that settles first lands nothing (C-11.7, C-11.17, C-11.18)', async () => {
            const f = waapiFollow(
                { translateY: 0 },
                { spring: SPRING, retarget: 'compose' }
            )
            f.bind(fakeElement().element)
            const first = f.set({ translateY: 600 })
            const second = f.set({ translateY: 601 })
            // a hidden document runs no frame: neither leg plays
            fake.advance(5000)
            await flush()
            for (const a of fake.live()) expect(a.playState).toBe('paused')
            expect(f.value.translateY).toBe(0)
            expect(
                await Promise.race([second, flush().then(() => 'open')])
            ).toBe('open')
            // the first visible frame starts both; the 1 px step settles first
            startStep()
            const [step] = onSlot('translate')
            const [launch] = onSlot('transform')
            expect(step!.duration).toBeLessThan(launch!.duration)
            fake.advance(step!.duration + 1)
            await flush()
            expect(step!.playState).toBe('finished')
            expect(f.status).toBe('PLAYING')
            expect(
                await Promise.race([second, flush().then(() => 'open')])
            ).toBe('open')
            fake.advance(launch!.duration + 1)
            await flush()
            expect(await second).toBe('ended')
            expect(await first).toBe('interrupted')
            expect(f.value.translateY).toBe(601)
        })

        it('finished callbacks queued before a jump write nothing over it (C-11.8)', async () => {
            const { f, el } = flying()
            const second = f.set({ translateY: 0 })
            startStep()
            const ends = fake.timers().map((c) => c.startTime! + c.duration)
            // both clocks finish; their callbacks wait for a microtask
            fake.advance(Math.max(...ends) + 1 - fake.now)
            f.jump({ translateY: 42 })
            await flush()
            expect(await second).toBe('interrupted')
            expect(f.status).toBe('IDLE')
            expect(yOfTransform(el.style.transform)).toBe(42)
            expect(f.value.translateY).toBe(42)
        })

        it('a finished callback of a folded leg is dropped; the other leg finishing does not land the new composition (C-11.8, C-11.18)', async () => {
            const { f, el } = flying()
            void f.set({ translateY: 0 })
            startStep()
            const ends = fake.timers().map((c) => c.startTime! + c.duration)
            fake.advance(Math.max(...ends) + 1 - fake.now)
            // both legs ended on the wall clock, callbacks not yet run: a fold
            const third = f.set({ translateY: 100 })
            await flush()
            expect(f.status).toBe('PLAYING')
            const [step] = onSlot('translate')
            expect(yOfTranslate(step!.keyframes[0]!.translate)).toBe(-600)
            expect(yOfTranslate(step!.keyframes.at(-1)!.translate)).toBe(-500)
            startStep()
            fake.advance(step!.duration + 1)
            await flush()
            expect(await third).toBe('ended')
            expect(yOfTransform(el.style.transform)).toBe(100)
            expect(fake.live()).toEqual([])
        })

        it('a binding joined to a step waiting for its first frame that a fallback cancels is never started (C-11.7, C-11.17)', async () => {
            const { f } = flying()
            void f.set({ translateY: 0 }) // the step waits for its first frame
            const late = fakeElement()
            f.bind(late.element)
            const joined = fake
                .elements()
                .filter((a) => a.effect.target === late.element)
            expect(joined).toHaveLength(2)
            void f.set({ translateY: 300 }) // both fly: the fallback
            fake.resolvePending()
            await flush()
            for (const a of joined) {
                expect(a.playState).toBe('idle')
                expect(a.startTime).toBeNull()
            }
            expect(
                fake.elements().filter((a) => a.effect.target === late.element)
            ).toHaveLength(1)
        })

        it('the landing writes the target exactly where the legs sum to it only to rounding (C-11.16)', async () => {
            const f = waapiFollow(
                { translateY: 0 },
                { spring: SPRING, retarget: 'compose' }
            )
            const el = fakeElement()
            f.bind(el.element)
            void f.set({ translateY: 0.7 })
            fake.frame()
            fake.resolvePending()
            fake.advance(1)
            const done = f.set({ translateY: 0.1 }) // Δ = −0.6; 0.7 − 0.6 ≠ 0.1
            startStep()
            const ends = fake.timers().map((c) => c.startTime! + c.duration)
            fake.stall(Math.max(...ends) + 1 - fake.now)
            expect(Math.abs(f.value.translateY - 0.1)).toBeLessThan(1e-12)
            fake.advance(0)
            await flush()
            expect(await done).toBe('ended')
            expect(f.value.translateY).toBe(0.1)
            expect(el.style.transform).toBe('translateY(0.1px)')
        })

        it('reduced motion ends a composition: the target inline, every leg cancelled (C-11.10)', async () => {
            const query = { matches: false }
            vi.stubGlobal('matchMedia', () => query)
            const { f, el } = flying()
            const second = f.set({ translateY: 0 })
            startStep()
            fake.advance(20)
            query.matches = true
            try {
                expect(await f.set({ translateY: 30 })).toBe('ended')
            } finally {
                query.matches = false
            }
            expect(await second).toBe('interrupted')
            expect(fake.live()).toEqual([])
            expect(yOfTransform(el.style.transform)).toBe(30)
            expect(f.status).toBe('IDLE')
        })

        it('a step of several keys sums translate and translateX on x (C-11.16)', () => {
            const f = waapiFollow(
                { translate: 0, translateX: 0, translateY: 0 },
                { spring: SPRING, retarget: 'compose' }
            )
            f.bind(fakeElement().element)
            void f.set({ translate: 100, translateY: 50 })
            fake.frame()
            fake.resolvePending()
            fake.advance(20)
            void f.set({ translate: 130, translateX: 10, translateY: 20 })
            const [step] = onSlot('translate')
            expect(step!.keyframes[0]!.translate).toBe('0px 0px')
            expect(step!.keyframes.at(-1)!.translate).toBe('40px -30px')
        })
    })

    describe('C-11.5 / C-11.15 / C-11.18: random command sequences', () => {
        it('every step is continuous, the drawn sum is the scheduled state, every animation belongs to a bound element and every run lands on its target', async () => {
            const random = prng(0x5eed)
            const seen = {
                step: 0,
                foldTranslate: 0,
                foldTransform: 0,
                drawn: 0,
            }
            let worstDrawn = 0
            for (let run = 0; run < 300; run++) {
                const history: string[] = []
                const f = waapiFollow(
                    { translateY: 0 },
                    {
                        spring: {
                            duration: 0.3 + random() * 0.3,
                            bounce: random() * 0.3,
                        },
                        tolerance:
                            random() < 0.5
                                ? { position: 0.5, speed: 20 }
                                : undefined,
                        retarget: 'compose',
                    }
                )
                const bound: {
                    el: ReturnType<typeof fakeElement>
                    unbind: () => void
                }[] = []
                const bindOne = () => {
                    const el = fakeElement()
                    bound.push({ el, unbind: f.bind(el.element) })
                }
                bindOne()
                for (let k = 0; k < 25; k++) {
                    const roll = random()
                    if (roll < 0.35) {
                        history.push('set')
                        const kind = random()
                        const next =
                            kind < 0.1
                                ? f.target.translateY
                                : kind < 0.55
                                  ? f.target.translateY +
                                    Math.round((random() - 0.5) * 6)
                                  : Math.round((random() - 0.5) * 1000)
                        const before = {
                            value: f.value.translateY,
                            velocity: f.velocity.translateY,
                            live: fake.live().length,
                            elements: fake.elements().length,
                            made: fake.animations.length,
                            prior: fake.live(),
                        }
                        void f.set({ translateY: next })
                        // a new leg made an animation: its clock when
                        // nothing is bound, else its element animations
                        const step = fake.animations.slice(before.made)[0]
                        if (
                            step !== undefined &&
                            before.prior.some((a) => a.playState !== 'idle')
                        ) {
                            // a step: nothing cancelled but a settled leg,
                            // continuous at the command (C-11.15)
                            seen.step++
                            // (a leg that starts unbound has a clock, a
                            // bound one none: count element animations)
                            expect(
                                fake.elements().length
                            ).toBeGreaterThanOrEqual(before.elements)
                            expect(f.value.translateY).toBeCloseTo(
                                before.value,
                                6
                            )
                            expect(f.velocity.translateY).toBeCloseTo(
                                before.velocity,
                                6
                            )
                            const element = fake.animations
                                .slice(before.made)
                                .find((a) => a.effect.target !== null)
                            const first = element?.keyframes[0]
                            if (first?.translate !== undefined)
                                if (yOfTranslate(first.translate) !== 0)
                                    seen.foldTranslate++
                            if (first?.transform !== undefined)
                                seen.foldTransform++
                        }
                    } else if (roll < 0.42) {
                        history.push('jump')
                        f.jump({
                            translateY: Math.round((random() - 0.5) * 100),
                        })
                    } else if (roll < 0.5) {
                        history.push('bind')
                        bindOne()
                    } else if (roll < 0.56 && bound.length > 0) {
                        history.push('unbind')
                        const i = Math.floor(random() * bound.length)
                        bound[i]!.unbind()
                        bound.splice(i, 1)
                    } else if (roll < 0.7) {
                        history.push('frame')
                        fake.now += random() * 20
                        fake.frame()
                    } else if (roll < 0.8) {
                        // the browser commits in a frame: that frame's
                        // callbacks run, then pending starts resolve
                        history.push('commit')
                        fake.frame()
                        fake.resolvePending()
                    } else if (roll < 0.92) {
                        // time passes; a visible document commits on its way
                        if (random() < 0.5) {
                            history.push('commit')
                            fake.frame()
                            fake.resolvePending()
                        }
                        history.push('advance')
                        fake.advance(
                            random() < 0.3
                                ? 200 + random() * 400
                                : random() * 150
                        )
                    } else {
                        history.push('stall')
                        fake.stall(random() * 120)
                    }
                    const flushed = random() < 0.5
                    if (flushed) await flush()
                    const where = history.join(' ')
                    // at most one leg per slot; nothing outlives the composition
                    // (a bound leg has one animation per element, an unbound
                    // one its clock)
                    const legs =
                        bound.length > 0
                            ? fake
                                  .elements()
                                  .filter(
                                      (a) =>
                                          a.effect.target ===
                                          bound[0]!.el.element
                                  ).length
                            : fake.clocks().length
                    expect(legs, where).toBeLessThanOrEqual(2)
                    if (f.status === 'IDLE')
                        expect(fake.live(), where).toEqual([])
                    for (const a of fake.elements())
                        expect(
                            bound.some((b) => b.el.element === a.effect.target),
                            where
                        ).toBe(true)
                    for (const { el } of bound) {
                        const mine = fake
                            .elements()
                            .filter((a) => a.effect.target === el.element)
                        expect(mine.length, where).toBe(legs)
                        const onTransform = mine.find(
                            (a) => a.keyframes.at(-1)!.transform !== undefined
                        )
                        const onTranslate = mine.find(
                            (a) => a.keyframes.at(-1)!.translate !== undefined
                        )
                        if (!flushed || fake.timeline !== fake.now) continue
                        // what the element draws is the scheduled state, to the
                        // chord between keyframes (C-11.5, C-11.6, C-11.18)
                        const drawn =
                            (onTransform === undefined
                                ? yOfTransform(el.style.transform)
                                : drawnBy(onTransform, (k) =>
                                      yOfTransform(k.transform)
                                  )) +
                            (onTranslate === undefined
                                ? 0
                                : drawnBy(onTranslate, (k) =>
                                      yOfTranslate(k.translate)
                                  ))
                        const error = Math.abs(drawn - f.value.translateY)
                        expect(error, where).toBeLessThan(2.5)
                        worstDrawn = Math.max(worstDrawn, error)
                        seen.drawn++
                    }
                }
                for (let i = 0; i < 6; i++) {
                    fake.now += 16
                    fake.frame()
                    fake.resolvePending()
                    await flush()
                    fake.advance(2000)
                    await flush()
                }
                const where = history.join(' ')
                expect(f.status, where).toBe('IDLE')
                expect(fake.live(), where).toEqual([])
                expect(f.value.translateY + 0).toBe(f.target.translateY + 0)
                for (const { el } of bound)
                    expect(yOfTransform(el.style.transform) + 0, where).toBe(
                        f.target.translateY + 0
                    )
                f.dispose()
            }
            expect(seen.step).toBeGreaterThan(600)
            expect(seen.foldTranslate).toBeGreaterThan(0)
            expect(seen.foldTransform).toBeGreaterThan(0)
            expect(seen.drawn).toBeGreaterThan(1500)
            expect(worstDrawn).toBeGreaterThan(0)
        })
    })
})
