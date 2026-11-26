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
})
