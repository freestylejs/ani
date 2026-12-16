// @vitest-environment jsdom

import { createRoot } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WaapiFake } from '../../../../core/src/ani/waapi/__tests__/waapi_fake'
import { createWaapiFollow } from '../../index'

describe('solid createWaapiFollow', () => {
    let fake: WaapiFake

    beforeEach(() => {
        fake = new WaapiFake()
        fake.install()
    })

    afterEach(() => {
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
        document.body.innerHTML = ''
    })

    it('binds, releases to one element animation and disposes with the owner', async () => {
        const el = document.createElement('div')
        const { result, dispose } = createRoot((dispose) => {
            const result = createWaapiFollow({ translateX: 5 })
            result.ref(el)
            return { result, dispose }
        })
        expect(result.style()).toEqual({ transform: 'translateX(5px)' })
        expect(el.style.transform).toBe('translateX(5px)')
        result.follower.jump({ translateX: 10 })
        expect(el.style.transform).toBe('translateX(10px)')
        const run = result.follower.set({ translateX: 300 })
        expect(fake.elements()).toHaveLength(1)
        expect(fake.elements()[0]!.effect.target).toBe(el)
        fake.frame()
        fake.resolvePending()
        fake.advance(50)
        dispose()
        expect(await run).toBe('disposed')
        expect(result.follower.disposed).toBe(true)
        expect(fake.live()).toHaveLength(0)
    })

    it("passes retarget: 'compose' through to the follower", async () => {
        const el = document.createElement('div')
        const { result, dispose } = createRoot((dispose) => {
            const result = createWaapiFollow(
                { translateX: 0 },
                { retarget: 'compose' }
            )
            result.ref(el)
            return { result, dispose }
        })
        // retarget: 'compose' reaches the core follower (core C-11.16): a
        // reversal keeps the flying transform leg and adds a translate step
        const run = result.follower.set({ translateX: 300 })
        fake.frame()
        fake.resolvePending()
        fake.advance(50)
        const [launch] = fake.elements()
        const back = result.follower.set({ translateX: 0 })
        expect(launch!.playState).toBe('running')
        const step = fake
            .elements()
            .filter((a) => 'translate' in (a.keyframes.at(-1) ?? {}))
        expect(step).toHaveLength(1)
        expect(step[0]!.effect.target).toBe(el)
        expect(await run).toBe('interrupted')
        dispose()
        expect(await back).toBe('disposed')
        expect(fake.live()).toHaveLength(0)
    })

    it('uses the resolver for style and late bindings, with cleanup owned by each attaching root', async () => {
        const a = document.createElement('div')
        const b = document.createElement('div')
        const { result, dispose } = createRoot((dispose) => ({
            result: createWaapiFollow(
                { x: 5 },
                {
                    resolver: {
                        x: (v) => ({
                            key: 'transform',
                            value: `translateX(${2 * v}px)`,
                        }),
                    },
                }
            ),
            dispose,
        }))
        try {
            expect(result.style()).toEqual({ transform: 'translateX(10px)' })
            expect(fake.animations).toHaveLength(0)
            expect(fake.pendingFrames).toBe(0)
            result.follower.jump({ x: 20 })
            const removeA = createRoot((cleanup) => {
                result.ref(a)
                return cleanup
            })
            expect(a.style.transform).toBe('translateX(40px)')
            const run = result.follower.set({ x: 100 })
            const old = fake.elements()[0]!
            expect(old.keyframes.at(-1)!.transform).toBe('translateX(200px)')
            fake.frame()
            fake.resolvePending()
            fake.advance(50)
            const value = result.follower.value.x
            const removeB = createRoot((cleanup) => {
                result.ref(b)
                return cleanup
            })
            expect(b.style.transform).toBe(`translateX(${2 * value}px)`)
            expect(fake.elements()).toHaveLength(2)
            removeA()
            expect(old.playState).toBe('idle')
            expect(a.style.transform).toBe(b.style.transform)
            expect(fake.elements()).toHaveLength(1)
            expect(fake.elements()[0]!.effect.target).toBe(b)
            removeB()
            expect(fake.elements()).toHaveLength(0)
            expect(fake.clocks()).toHaveLength(1)
            dispose()
            expect(await run).toBe('disposed')
            expect(fake.live()).toHaveLength(0)
        } finally {
            dispose()
        }
    })
})
