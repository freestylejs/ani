import { afterEach, describe, expect, it, vi } from 'vitest'

import {
    cancelFrame,
    type FrameCancel,
    type FrameRequest,
    frameNow,
    isFrameStale,
    requestFrame,
    resolveFrameSource,
    sourceOf,
} from '../frame_source'

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('frame source', () => {
    it('reuses the armed source only when owner, request and cancel match', () => {
        const request: FrameRequest = () => 1
        const cancel: FrameCancel = () => undefined
        const owner = {}
        const armed = sourceOf(null, owner, request, cancel)

        expect(sourceOf(armed, owner, request, cancel)).toBe(armed)
        expect(sourceOf(armed, owner, request, undefined)).not.toBe(armed)
        expect(sourceOf(armed, {}, request, cancel)).not.toBe(armed)
    })

    it('prefers an injected request source and preserves its reuse identity', () => {
        const request: FrameRequest = () => 7
        const cancel: FrameCancel = () => undefined
        const first = resolveFrameSource(request, cancel, null)!
        const second = resolveFrameSource(request, cancel, first)

        expect(first.owner).toBeNull()
        expect(first.request).toBe(request)
        expect(first.cancel).toBe(cancel)
        expect(second).toBe(first)
    })

    it('prefers window over the global source and binds request/cancel to the owner', () => {
        const calls: unknown[] = []
        const owner = {
            requestAnimationFrame(this: unknown) {
                calls.push(this)
                return 11
            },
            cancelAnimationFrame(this: unknown, id: number) {
                calls.push([this, id])
            },
        }
        vi.stubGlobal('window', owner)
        vi.stubGlobal('requestAnimationFrame', () => 22)

        const source = resolveFrameSource(undefined, undefined, null)!
        expect(requestFrame(source, () => undefined)).toBe(11)
        cancelFrame(source, 11)

        expect(source.owner).toBe(owner)
        expect(calls).toEqual([owner, [owner, 11]])
    })

    it('returns null without any frame source', () => {
        vi.stubGlobal('window', undefined)
        vi.stubGlobal('requestAnimationFrame', undefined)
        expect(resolveFrameSource(undefined, undefined, null)).toBeNull()
    })

    it('checks source identity before reading now and uses a strict stale threshold', () => {
        const request: FrameRequest = () => 1
        const armed = sourceOf(null, null, request, undefined)
        const mismatch = sourceOf(null, {}, request, undefined)
        let current = 2000
        const now = vi.fn(() => current)

        expect(isFrameStale(armed, mismatch, 1000, now)).toBe(true)
        expect(now).not.toHaveBeenCalled()

        expect(isFrameStale(armed, armed, 1000, now)).toBe(false)
        current = 2001
        expect(isFrameStale(armed, armed, 1000, now)).toBe(true)
    })

    it('uses the injected time source and propagates cancel errors to the caller', () => {
        const now = vi.fn(() => 42)
        expect(frameNow(now)).toBe(42)
        expect(now).toHaveBeenCalledTimes(1)

        const error = new Error('cancel')
        const source = sourceOf(
            null,
            null,
            () => 1,
            () => {
                throw error
            }
        )
        expect(() => cancelFrame(source, 1)).toThrow(error)
    })
})
