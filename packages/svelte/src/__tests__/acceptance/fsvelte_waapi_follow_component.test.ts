// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest'
import { WaapiFake } from '../../../../core/src/ani/waapi/__tests__/waapi_fake'
import type { useWaapiFollow } from '../../index'
import { mountSource } from '../docs_harness'

// Same actual client runtime as the existing executable Svelte docs tests.
vi.mock(
    'svelte',
    async () => import('../../../../../node_modules/svelte/src/index-client.js')
)

describe('Svelte native follower component lifecycle', () => {
    it('mounts its action and disposes a flying run on real component unmount', async () => {
        const fake = new WaapiFake()
        fake.install()
        const target = document.createElement('div')
        document.body.append(target)
        let handle!: ReturnType<typeof useWaapiFollow<{ translateY: number }>>
        const mounted = await mountSource(
            `<script>
                import { useWaapiFollow } from '@freestylejs/ani-svelte'
                import { capture } from 'fixture'
                const handle = useWaapiFollow({ translateY: 7 })
                capture(handle)
                const { action, style } = handle
            </script>
            <div use:action {style}></div>`,
            target,
            {
                fixture: {
                    capture: (value: typeof handle) => {
                        handle = value
                    },
                },
            }
        )
        try {
            const el = target.firstElementChild as HTMLElement
            expect(el.style.transform).toBe('translateY(7px)')
            const run = handle.follower.set({ translateY: 100 })
            expect(fake.elements()).toHaveLength(1)
            expect(fake.elements()[0]!.effect.target).toBe(el)
            fake.frame()
            fake.resolvePending()
            await mounted.svelte.unmount(mounted.instance)
            expect(await run).toBe('disposed')
            expect(fake.live()).toHaveLength(0)
            expect(handle.follower.disposed).toBe(true)
        } finally {
            vi.unstubAllGlobals()
            vi.restoreAllMocks()
            target.remove()
        }
    })
    it("passes retarget: 'compose' through to the follower", async () => {
        const fake = new WaapiFake()
        fake.install()
        const target = document.createElement('div')
        document.body.append(target)
        let handle!: ReturnType<typeof useWaapiFollow<{ translateX: number }>>
        const mounted = await mountSource(
            `<script>
                import { useWaapiFollow } from '@freestylejs/ani-svelte'
                import { capture } from 'fixture'
                const handle = useWaapiFollow(
                    { translateX: 0 },
                    { retarget: 'compose' }
                )
                capture(handle)
                const { action, style } = handle
            </script>
            <div use:action {style}></div>`,
            target,
            {
                fixture: {
                    capture: (value: typeof handle) => {
                        handle = value
                    },
                },
            }
        )
        try {
            const el = target.firstElementChild as HTMLElement
            // retarget: 'compose' reaches the core follower (core C-11.16): a
            // reversal keeps the flying transform leg and adds a translate step
            const run = handle.follower.set({ translateX: 300 })
            fake.frame()
            fake.resolvePending()
            fake.advance(50)
            const [launch] = fake.elements()
            const back = handle.follower.set({ translateX: 0 })
            expect(launch!.playState).toBe('running')
            const step = fake
                .elements()
                .filter((a) => 'translate' in (a.keyframes.at(-1) ?? {}))
            expect(step).toHaveLength(1)
            expect(step[0]!.effect.target).toBe(el)
            expect(await run).toBe('interrupted')
            await mounted.svelte.unmount(mounted.instance)
            expect(await back).toBe('disposed')
            expect(fake.live()).toHaveLength(0)
        } finally {
            vi.unstubAllGlobals()
            vi.restoreAllMocks()
            target.remove()
        }
    })
})
