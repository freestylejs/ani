// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick } from 'vue'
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
})
