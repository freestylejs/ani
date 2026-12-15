// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, effectScope, h, nextTick } from 'vue'
import { WaapiFake } from '../../../../core/src/ani/waapi/__tests__/waapi_fake'
import { useWaapiFollow } from '../../index'

describe('vue useWaapiFollow', () => {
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

    it('binds, releases to one element animation and disposes with the component', async () => {
        let result!: ReturnType<typeof useWaapiFollow<{ translateX: number }>>
        const container = document.createElement('div')
        document.body.appendChild(container)
        const app = createApp(
            defineComponent({
                setup() {
                    result = useWaapiFollow({ translateX: 5 })
                    return () =>
                        h('div', { ref: result.ref, style: result.style.value })
                },
            })
        )
        app.mount(container)
        const el = container.firstElementChild as HTMLElement
        expect(el.style.transform).toBe('translateX(5px)')
        result.follower.jump({ translateX: 10 })
        expect(el.style.transform).toBe('translateX(10px)')
        const run = result.follower.set({ translateX: 300 })
        expect(fake.elements()).toHaveLength(1)
        expect(fake.elements()[0]!.effect.target).toBe(el)
        fake.frame()
        fake.resolvePending()
        fake.advance(50)
        app.unmount()
        await nextTick()
        expect(await run).toBe('disposed')
        expect(result.follower.disposed).toBe(true)
        expect(fake.live()).toHaveLength(0)
    })

    it("passes retarget: 'compose' through to the follower", async () => {
        let result!: ReturnType<typeof useWaapiFollow<{ translateX: number }>>
        const container = document.createElement('div')
        document.body.appendChild(container)
        const app = createApp(
            defineComponent({
                setup() {
                    result = useWaapiFollow(
                        { translateX: 0 },
                        { retarget: 'compose' }
                    )
                    return () =>
                        h('div', { ref: result.ref, style: result.style.value })
                },
            })
        )
        app.mount(container)
        const el = container.firstElementChild as HTMLElement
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
        app.unmount()
        await nextTick()
        expect(await back).toBe('disposed')
        expect(fake.live()).toHaveLength(0)
    })

    it('keeps the resolver through initial style, a late ref, repeated refs and ref replacement', async () => {
        const scope = effectScope()
        const result = scope.run(() =>
            useWaapiFollow(
                { x: 5 },
                {
                    resolver: {
                        x: (v) => ({
                            key: 'transform',
                            value: `translateX(${2 * v}px)`,
                        }),
                    },
                }
            )
        )!
        const a = document.createElement('div')
        const b = document.createElement('div')
        try {
            expect(result.style.value).toEqual({
                transform: 'translateX(10px)',
            })
            expect(fake.animations).toHaveLength(0)
            expect(fake.pendingFrames).toBe(0)
            result.follower.jump({ x: 20 })
            result.ref(a)
            result.ref(a)
            expect(a.style.transform).toBe('translateX(40px)')
            const run = result.follower.set({ x: 100 })
            expect(fake.elements()).toHaveLength(1)
            expect(fake.elements()[0]!.keyframes.at(-1)!.transform).toBe(
                'translateX(200px)'
            )
            fake.frame()
            fake.resolvePending()
            fake.advance(50)
            const old = fake.elements()[0]!
            const value = result.follower.value.x
            result.ref(b)
            expect(old.playState).toBe('idle')
            expect(a.style.transform).toBe(`translateX(${2 * value}px)`)
            expect(b.style.transform).toBe(a.style.transform)
            expect(fake.elements()).toHaveLength(1)
            expect(fake.elements()[0]!.effect.target).toBe(b)
            result.ref(null)
            expect(fake.elements()).toHaveLength(0)
            expect(fake.clocks()).toHaveLength(1)
            scope.stop()
            expect(await run).toBe('disposed')
            expect(fake.live()).toHaveLength(0)
        } finally {
            scope.stop()
        }
    })
})
