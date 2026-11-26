// @vitest-environment jsdom

import type { ActionReturn } from 'svelte/action'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WaapiFake } from '../../../../core/src/ani/waapi/__tests__/waapi_fake'
import { useWaapiFollow } from '../../index'

const scope = vi.hoisted(() => ({ destroyers: [] as Array<() => void> }))

vi.mock('svelte', async (importOriginal) => ({
    ...(await importOriginal<typeof import('svelte')>()),
    onDestroy: (callback: () => void) => {
        scope.destroyers.push(callback)
    },
}))

describe('svelte useWaapiFollow', () => {
    let fake: WaapiFake

    beforeEach(() => {
        scope.destroyers.length = 0
        fake = new WaapiFake()
        fake.install()
    })

    afterEach(() => {
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
        scope.destroyers.length = 0
        document.body.innerHTML = ''
    })

    it('binds, releases to one element animation and disposes with the component', async () => {
        const el = document.createElement('div')
        const { action, style, follower } = useWaapiFollow({ translateX: 5 })
        const binding = action(el) as ActionReturn
        expect(style).toBe('transform: translateX(5px)')
        expect(el.style.transform).toBe('translateX(5px)')
        follower.jump({ translateX: 10 })
        expect(el.style.transform).toBe('translateX(10px)')
        const run = follower.set({ translateX: 300 })
        expect(fake.elements()).toHaveLength(1)
        expect(fake.elements()[0]!.effect.target).toBe(el)
        fake.frame()
        fake.resolvePending()
        fake.advance(50)
        binding.destroy?.()
        expect(fake.elements()).toHaveLength(0)
        expect(fake.clocks()).toHaveLength(1)
        for (const destroy of scope.destroyers.splice(0)) destroy()
        expect(await run).toBe('disposed')
        expect(follower.disposed).toBe(true)
        expect(fake.live()).toHaveLength(0)
    })

    it('uses the resolver for initial style, action writes, and action reattachment in flight', async () => {
        const a = document.createElement('div')
        const b = document.createElement('div')
        const { action, style, follower } = useWaapiFollow(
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
        expect(style).toBe('transform: translateX(10px)')
        expect(fake.animations).toHaveLength(0)
        expect(fake.pendingFrames).toBe(0)
        follower.jump({ x: 20 })
        const first = action(a) as ActionReturn
        expect(a.style.transform).toBe('translateX(40px)')
        const run = follower.set({ x: 100 })
        const old = fake.elements()[0]!
        expect(old.keyframes.at(-1)!.transform).toBe('translateX(200px)')
        fake.frame()
        fake.resolvePending()
        fake.advance(50)
        const value = follower.value.x
        first.destroy?.()
        expect(old.playState).toBe('idle')
        expect(a.style.transform).toBe(`translateX(${2 * value}px)`)
        expect(fake.elements()).toHaveLength(0)
        expect(fake.clocks()).toHaveLength(1)
        const second = action(b) as ActionReturn
        expect(b.style.transform).toBe(a.style.transform)
        expect(fake.elements()).toHaveLength(1)
        expect(fake.elements()[0]!.effect.target).toBe(b)
        for (const destroy of scope.destroyers.splice(0)) destroy()
        second.destroy?.()
        expect(await run).toBe('disposed')
        expect(fake.live()).toHaveLength(0)
    })
})
