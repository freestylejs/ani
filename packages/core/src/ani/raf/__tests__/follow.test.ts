import { describe, expect, it } from 'vitest'
import { createManualClock } from '../../../testing'
import { follow } from '../follow'

describe('follow()', () => {
    it('rejects an initial value that is not a record of finite numbers', () => {
        const { clock } = createManualClock()
        expect(() =>
            follow(null as unknown as { y: number }, { clock })
        ).toThrow(TypeError)
        expect(() =>
            follow([1] as unknown as { y: number }, { clock })
        ).toThrow(TypeError)
        expect(() => follow({ y: Number.NaN }, { clock })).toThrow(RangeError)
        expect(() => follow({ y: '1' as never }, { clock })).toThrow(TypeError)
        expect(clock.size).toBe(0)
    })

    describe('time origin of a set() from idle (D9)', () => {
        type Step = { readonly y: number; readonly v: number }
        const KICK = { velocity: { y: 800 } } as const

        /**
         * Reference trajectory: the set() and the arming of an idle clock
         * coincide, so the run's first update advances exactly `first` ms,
         * then `rest` ms per frame.
         */
        function reference(
            first: number,
            frames: number,
            velocity: number,
            rest = 16
        ): Step[] {
            const ref = createManualClock()
            const r = follow({ y: 0 }, { clock: ref.clock })
            r.jump({ y: 10 })
            void r.set({ y: 100 }, { velocity: { y: velocity } })
            const steps: Step[] = []
            ref.frame(first)
            steps.push({ y: r.value.y, v: r.velocity.y })
            for (let i = 1; i < frames; i++) {
                ref.frame(rest)
                steps.push({ y: r.value.y, v: r.velocity.y })
            }
            return steps
        }

        /** A manual clock already running 16 ms frames (a keep-alive subscriber). */
        function running() {
            const m = createManualClock()
            m.clock.subscribe({
                update() {
                    // keeps the loop running across the set()
                },
            })
            m.frames(3, 16)
            return m
        }

        function trace(
            m: ReturnType<typeof createManualClock>,
            f: { value: { y: number }; velocity: { y: number } },
            frames: number
        ): Step[] {
            const steps: Step[] = [{ y: f.value.y, v: f.velocity.y }]
            for (let i = 1; i < frames; i++) {
                m.frame(16)
                steps.push({ y: f.value.y, v: f.velocity.y })
            }
            return steps
        }

        it('frame-aligned release: input before the frame advances one step, not 0', () => {
            const m = running()
            const f = follow({ y: 0 }, { clock: m.clock })
            // frame k: the move is dispatched before the frame's callbacks
            m.advance(16)
            f.jump({ y: 10 })
            m.frame(0)
            // frame k + 1: the release is dispatched before its callbacks
            m.advance(16)
            void f.set({ y: 100 }, KICK)
            m.frame(0)
            expect(trace(m, f, 12)).toEqual(reference(16, 12, 800))
        })

        it('mid-interval release continues from the jump, not from the set() instant', () => {
            const m = running()
            const f = follow({ y: 0 }, { clock: m.clock })
            m.advance(16)
            f.jump({ y: 10 })
            m.frame(0)
            m.advance(7)
            void f.set({ y: 100 }, KICK)
            m.advance(9)
            m.frame(0)
            expect(trace(m, f, 12)).toEqual(reference(16, 12, 800))
        })

        it('a value put in the same interval starts at its jump instant', () => {
            const m = running()
            const f = follow({ y: 0 }, { clock: m.clock })
            m.advance(3)
            f.jump({ y: 10 })
            m.advance(4)
            void f.set({ y: 100 }, KICK)
            m.advance(9)
            m.frame(0)
            expect(trace(m, f, 12)).toEqual(reference(13, 12, 800))
        })

        it('a value at rest for longer than a frame advances one ordinary frame', () => {
            const m = running()
            const f = follow({ y: 0 }, { clock: m.clock })
            f.jump({ y: 10 })
            m.frames(5, 16)
            m.advance(5)
            void f.set({ y: 100 }, KICK)
            m.frame(11)
            expect(trace(m, f, 12)).toEqual(reference(16, 12, 800))
        })

        it('a zero-velocity set() keeps the real-time join at the set() instant', () => {
            const m = running()
            const f = follow({ y: 0 }, { clock: m.clock })
            f.jump({ y: 10 })
            m.frames(2, 16)
            m.advance(5)
            void f.set({ y: 100 })
            m.frame(11)
            expect(trace(m, f, 12)).toEqual(reference(11, 12, 0))
        })

        it('a set() on a running follower keeps its running time', () => {
            const ref = createManualClock()
            const r = follow({ y: 0 }, { clock: ref.clock })
            void r.set({ y: 100 }, KICK)
            ref.frames(3, 16)
            void r.set({ y: 50 })
            const m = createManualClock()
            const f = follow({ y: 0 }, { clock: m.clock })
            void f.set({ y: 100 }, KICK)
            m.frames(3, 16)
            m.advance(7)
            void f.set({ y: 50 })
            m.frame(9)
            ref.frame(16)
            expect(f.value.y).toBe(r.value.y)
            for (let i = 0; i < 10; i++) {
                m.frame(16)
                ref.frame(16)
                expect(f.value.y).toBe(r.value.y)
                expect(f.velocity.y).toBe(r.velocity.y)
            }
        })

        it('a clock without now()/startDelta() keeps its own join', () => {
            const subscribers = new Set<{
                update(dt: number): void
                commit?(): void
            }>()
            const bare = {
                subscribe(animatable: { update(dt: number): void }) {
                    subscribers.add(animatable)
                },
                unsubscribe(animatable: { update(dt: number): void }) {
                    subscribers.delete(animatable)
                },
            }
            const step = (seconds: number) => {
                for (const animatable of [...subscribers]) {
                    animatable.update(seconds)
                    animatable.commit?.()
                }
            }
            const f = follow({ y: 0 }, { clock: bare })
            f.jump({ y: 10 })
            void f.set({ y: 100 }, KICK)
            const steps: Step[] = []
            step(0.01)
            steps.push({ y: f.value.y, v: f.velocity.y })
            for (let i = 1; i < 12; i++) {
                step(0.016)
                steps.push({ y: f.value.y, v: f.velocity.y })
            }
            expect(steps).toEqual(reference(10, 12, 800))
        })
    })

    it('keeps the velocity of a set that no frame has advanced yet', () => {
        const m = createManualClock()
        const f = follow({ y: 0 }, { clock: m.clock })
        void f.set({ y: 100 }, { velocity: { y: 500 } })
        void f.set({ y: 200 })
        expect(f.velocity.y).toBe(500)
    })

    it('overrides only the given keys of the carried velocity', () => {
        const m = createManualClock()
        const f = follow({ x: 0, y: 0 }, { clock: m.clock })
        void f.set({ x: 100, y: 100 })
        m.frames(3, 10)
        const { x } = f.velocity
        void f.set({ x: 200, y: 200 }, { velocity: { y: 0 } })
        expect(f.velocity.x).toBe(x)
        expect(f.velocity.y).toBe(0)
    })

    it('settles a pending set as disposed when disposed before its first frame', async () => {
        const m = createManualClock()
        const f = follow({ y: 0 }, { clock: m.clock })
        const pending = f.set({ y: 10 })
        f.dispose()
        expect(await pending).toBe('disposed')
        expect(f.value).toEqual({ y: 0 })
        expect(m.clock.size).toBe(0)
    })

    it('does not notify listeners for the start of a set', () => {
        const m = createManualClock()
        const f = follow({ y: 0 }, { clock: m.clock })
        const seen: number[] = []
        f.onUpdate((frame) => {
            seen.push(frame.state.y)
        })
        void f.set({ y: 10 })
        expect(seen).toEqual([])
        m.frame()
        expect(seen).toHaveLength(1)
    })

    it('rejects malformed reducedMotion at construction', () => {
        const m = createManualClock()
        expect(() =>
            follow(
                { y: 0 },
                { clock: m.clock, reducedMotion: 'always' as never }
            )
        ).toThrow(TypeError)
        expect(() =>
            follow(
                { y: 0 },
                { clock: m.clock, reducedMotion: { maxDuration: 1 } as never }
            )
        ).toThrow(TypeError)
    })

    it('reaches target on next frame and notifies listeners once under reduced motion', async () => {
        const m = createManualClock({ reducedMotion: true })
        const f = follow({ y: 0 }, { clock: m.clock })
        const seen: { state: { y: number }; status: string }[] = []
        f.onUpdate((frame) => {
            seen.push({ state: { ...frame.state }, status: frame.status })
        })

        const run = f.set({ y: 100 })
        expect(f.status).toBe('PLAYING')
        expect(f.value.y).toBe(0)
        expect(seen).toEqual([])

        m.frame(16)
        expect(await run).toBe('ended')
        expect(f.value.y).toBe(100)
        expect(f.velocity.y).toBe(0)
        expect(f.status).toBe('IDLE')
        expect(seen).toEqual([{ state: { y: 100 }, status: 'IDLE' }])
    })

    it('interrupts a pending jump with a subsequent set', async () => {
        const m = createManualClock({ reducedMotion: true })
        const f = follow({ y: 0 }, { clock: m.clock })
        const first = f.set({ y: 50 })
        const second = f.set({ y: 100 })

        expect(await first).toBe('interrupted')
        m.frame(16)
        expect(await second).toBe('ended')
        expect(f.value.y).toBe(100)
    })

    it('interrupts a pending jump with jump()', async () => {
        const m = createManualClock({ reducedMotion: true })
        const f = follow({ y: 0 }, { clock: m.clock })
        const run = f.set({ y: 50 })
        f.jump({ y: 75 })

        expect(await run).toBe('interrupted')
        expect(f.value.y).toBe(75)
        expect(f.status).toBe('IDLE')
    })

    // API.md follow: "`set(...)` ... The promise resolves `'ended'` ...,
    // `'interrupted'` ... or `'disposed'`"; play()/run promises never reject
    // (API.md `play(config)`). Under reduced motion a set() lands on the next
    // frame, so dispose() can come first.
    it('dispose() before a reduced-motion landing resolves that set() disposed and leaves the clock', async () => {
        const m = createManualClock({ reducedMotion: true })
        const f = follow({ y: 0 }, { clock: m.clock })
        const run = f.set({ y: 100 })
        expect(m.clock.size).toBe(1)

        f.dispose()
        expect(await run).toBe('disposed')
        expect(m.clock.size).toBe(0)
        expect(f.value.y).toBe(0)
        m.frame(16)
        expect(f.value.y).toBe(0)
    })

    // API.md follow: "While the clock reports `reducedMotion` and policy is
    // `'jump'`, each `set()` lands at the target on the next frame with
    // velocity 0 and settles."
    it('a set() after reduced motion turns on mid-motion stops the spring and lands on the next frame', async () => {
        const m = createManualClock()
        const f = follow({ y: 0 }, { clock: m.clock })
        const first = f.set({ y: 100 })
        m.frames(3)
        expect(f.status).toBe('PLAYING')
        const mid = f.value.y
        expect(mid).toBeGreaterThan(0)
        expect(mid).toBeLessThan(100)

        m.setReducedMotion(true)
        const second = f.set({ y: 200 })
        // the running spring no longer moves the value before the landing
        expect(f.value.y).toBe(mid)

        m.frame(16)
        expect(await first).toBe('interrupted')
        expect(await second).toBe('ended')
        expect(f.value.y).toBe(200)
        expect(f.velocity.y).toBe(0)
        expect(f.status).toBe('IDLE')
        expect(m.clock.size).toBe(0)
    })

    // API.md follow: "Keys are fixed by `initial`. ... an unknown key, a
    // non-finite number or a non-record throws `TypeError` synchronously";
    // errors table: `ANI_INVALID_OPTIONS` for wrong factory options.
    it('rejects a __proto__ key in initial with a coded TypeError', () => {
        const { clock } = createManualClock()
        let error: unknown
        try {
            follow(JSON.parse('{"__proto__": 0, "y": 0}'), { clock })
        } catch (caught) {
            error = caught
        }
        expect(error).toBeInstanceOf(TypeError)
        expect((error as { code?: string }).code).toBe('ANI_INVALID_OPTIONS')
        expect(clock.size).toBe(0)
    })
})
