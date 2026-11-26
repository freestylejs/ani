// @vitest-environment jsdom

import { StrictMode, useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    flush,
    WaapiFake,
} from '../../../core/src/ani/waapi/__tests__/waapi_fake'
import { useWaapiFollow } from '../ani'
import { act, mount } from './helpers'

// core ARCHITECTURE §11 through the hook: the follower is created inertly in
// render, bound in the ref callback and disposed on unmount (C-11.14, C-11.11)
describe('useWaapiFollow', () => {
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

    it('binds the element, releases it to one native animation, and unmount disposes', async () => {
        let follower!: ReturnType<
            typeof useWaapiFollow<{ translateX: number }>
        >['follower']
        function C() {
            const handle = useWaapiFollow(
                { translateX: 5 },
                { spring: { duration: 0.4, bounce: 0 } }
            )
            follower = handle.follower
            return <div ref={handle.ref} style={handle.style} />
        }
        const view = await mount(<C />)
        const el = view.container.firstElementChild as HTMLElement
        expect(el.style.transform).toBe('translateX(5px)')
        let result!: Promise<unknown>
        await act(async () => {
            result = follower.set({ translateX: 300 })
        })
        expect(fake.elements()).toHaveLength(1)
        expect(fake.elements()[0]!.effect.target).toBe(el)
        fake.frame()
        fake.resolvePending()
        fake.advance(50)
        await view.unmount()
        await flush()
        expect(await result).toBe('disposed')
        expect(follower.disposed).toBe(true)
        expect(fake.live()).toHaveLength(0)
    })

    it('StrictMode: one live follower, one binding, no ANI_DEV_DISPOSED_USE', async () => {
        const warn = vi
            .spyOn(console, 'warn')
            .mockImplementation(() => undefined)
        const seen = new Set<object>()
        function C() {
            const { ref, style, follower } = useWaapiFollow({ opacity: 0 })
            seen.add(follower)
            // Both StrictMode render candidates must be inert, even if
            // React 18 discards one without ever running its cleanup.
            expect(fake.animations).toHaveLength(0)
            expect(fake.pendingFrames).toBe(0)
            useEffect(() => {
                void follower.set({ opacity: 1 })
            }, [follower])
            return <div ref={ref} style={style} />
        }
        const view = await mount(
            <StrictMode>
                <C />
            </StrictMode>
        )
        // the replayed effect ran set() twice on the same follower: the second
        // run replaced the first, so exactly one element animation is live
        expect(fake.elements()).toHaveLength(1)
        // React 18 may keep a discarded render candidate undisposed (useOwned's
        // contract): inert construction means it bound and animated nothing
        const el = view.container.firstElementChild
        for (const animation of fake.animations) {
            if (animation.effect.target !== null)
                expect(animation.effect.target).toBe(el)
        }
        const idle = [...seen].filter(
            (f) => (f as { status: string }).status === 'IDLE'
        )
        expect(idle).toHaveLength(seen.size - 1)
        expect(
            warn.mock.calls.filter((c) =>
                String(c[0]).includes('ANI_DEV_DISPOSED_USE')
            )
        ).toEqual([])
        await view.unmount()
        await flush()
        expect(fake.live()).toHaveLength(0)
    })

    it('a resolver outside { transform, opacity } throws at bind (C-11.3)', async () => {
        const errors: unknown[] = []
        const onError = (event: ErrorEvent) => {
            errors.push(event.error)
            event.preventDefault()
        }
        window.addEventListener('error', onError)
        vi.spyOn(console, 'error').mockImplementation(() => undefined)
        function C() {
            const { ref, style } = useWaapiFollow(
                { w: 1 },
                { resolver: { w: (v) => ({ key: 'width', value: `${v}px` }) } }
            )
            return <div ref={ref} style={style} />
        }
        await mount(<C />).catch((error: unknown) => errors.push(error))
        window.removeEventListener('error', onError)
        expect(
            errors.some(
                (e) =>
                    (e as { code?: string } | null)?.code ===
                    'ANI_INVALID_OPTIONS'
            )
        ).toBe(true)
    })
})
