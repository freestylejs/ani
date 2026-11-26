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
})
