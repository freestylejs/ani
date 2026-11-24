import { describe, expect, it, vi } from 'vitest'
import type { VisibilitySource } from '../types'
import { VisibilityWatch } from '../visibility_watch'

function createProbe() {
    const listeners = new Set<() => void>()
    const source = {
        hidden: false,
        addEventListener: vi.fn(
            (_: 'visibilitychange', listener: () => void) => {
                listeners.add(listener)
            }
        ),
        removeEventListener: vi.fn(
            (_: 'visibilitychange', listener: () => void) => {
                listeners.delete(listener)
            }
        ),
    }
    return {
        source,
        fire(hidden: boolean): void {
            source.hidden = hidden
            for (const listener of listeners) listener()
        },
    }
}

describe('VisibilityWatch', () => {
    it('adds and removes once per armed period with the same listener across periods', () => {
        const { source } = createProbe()
        const report = vi.fn()
        const watch = new VisibilityWatch(source, report)

        expect(source.addEventListener).not.toHaveBeenCalled()
        watch.attach()
        watch.attach()
        expect(source.addEventListener).toHaveBeenCalledTimes(1)
        const listener = source.addEventListener.mock.calls[0]![1]
        expect(source.addEventListener).toHaveBeenCalledWith(
            'visibilitychange',
            listener
        )

        watch.detach()
        watch.detach()
        expect(source.removeEventListener).toHaveBeenCalledTimes(1)
        expect(source.removeEventListener).toHaveBeenCalledWith(
            'visibilitychange',
            listener
        )

        watch.attach()
        watch.detach()
        expect(source.addEventListener.mock.calls).toEqual([
            ['visibilitychange', listener],
            ['visibilitychange', listener],
        ])
        expect(source.removeEventListener.mock.calls).toEqual([
            ['visibilitychange', listener],
            ['visibilitychange', listener],
        ])
        expect(report).not.toHaveBeenCalled()
    })

    it('reads hidden at event time and keeps suspension sticky until taken', () => {
        const { source, fire } = createProbe()
        const watch = new VisibilityWatch(source, vi.fn())
        watch.attach()
        expect(watch.takeSuspended()).toBe(false)
        fire(false)
        expect(watch.takeSuspended()).toBe(false)

        fire(true)
        fire(false)
        expect(watch.takeSuspended()).toBe(true)
        expect(watch.takeSuspended()).toBe(false)
        fire(true)
        expect(watch.takeSuspended()).toBe(true)
    })

    it('does not suspend merely because the source is hidden at attachment', () => {
        const { source, fire } = createProbe()
        source.hidden = true
        const watch = new VisibilityWatch(source, vi.fn())
        watch.attach()
        expect(watch.takeSuspended()).toBe(false)
        fire(false)
        expect(watch.takeSuspended()).toBe(false)
    })

    it('clears suspension on detach even if already unattached', () => {
        const { source, fire } = createProbe()
        const watch = new VisibilityWatch(source, vi.fn())
        watch.attach()
        fire(true)
        watch.detach()
        expect(watch.takeSuspended()).toBe(false)

        // The base retains the source while removing its listener. A hidden
        // event during remove sets the flag after detach's initial clear.
        source.removeEventListener.mockImplementationOnce((_, listener) => {
            source.hidden = true
            listener()
        })
        watch.attach()
        watch.detach()
        expect(watch.takeSuspended()).toBe(true)
        watch.attach()
        source.removeEventListener.mockImplementationOnce((_, listener) => {
            source.hidden = true
            listener()
        })
        watch.detach()
        watch.detach()
        expect(watch.takeSuspended()).toBe(false)
    })

    it('never resolves or attaches a source for option false', () => {
        const { source } = createProbe()
        const resolve = vi.fn(() => source)
        const report = vi.fn()
        const watch = new VisibilityWatch(false, report, resolve)
        watch.attach()
        watch.detach()
        expect(watch.takeSuspended()).toBe(false)
        expect(resolve).not.toHaveBeenCalled()
        expect(source.addEventListener).not.toHaveBeenCalled()
        expect(source.removeEventListener).not.toHaveBeenCalled()
        expect(report).not.toHaveBeenCalled()
    })

    it('resolves the default lazily on each new armed period, retrying a missing source', () => {
        const first = createProbe()
        const second = createProbe()
        const resolve = vi
            .fn<() => VisibilitySource | null>()
            .mockReturnValueOnce(null)
            .mockReturnValueOnce(first.source)
            .mockReturnValueOnce(second.source)
        const report = vi.fn()
        const watch = new VisibilityWatch(true, report, resolve)

        expect(resolve).not.toHaveBeenCalled()
        watch.attach()
        expect(resolve).toHaveBeenCalledTimes(1)
        watch.attach()
        watch.attach()
        expect(resolve).toHaveBeenCalledTimes(2)
        first.fire(true)
        expect(watch.takeSuspended()).toBe(true)
        watch.detach()
        watch.attach()
        expect(resolve).toHaveBeenCalledTimes(3)
        expect(first.source.removeEventListener).toHaveBeenCalledTimes(1)
        expect(second.source.addEventListener).toHaveBeenCalledWith(
            'visibilitychange',
            first.source.addEventListener.mock.calls[0]![1]
        )
        // The old source is still hidden; only the newly attached source
        // may decide whether an event suspends this period.
        second.fire(false)
        expect(watch.takeSuspended()).toBe(false)
        second.fire(true)
        expect(watch.takeSuspended()).toBe(true)
        watch.detach()
        expect(report).not.toHaveBeenCalled()
    })

    it('silently skips a missing or broken default source through the injected resolver', () => {
        const report = vi.fn()
        const { source } = createProbe()
        const brokenDocuments = [
            undefined,
            { hidden: true },
            { hidden: true, addEventListener: source.addEventListener },
            { hidden: true, removeEventListener: source.removeEventListener },
        ]

        for (const brokenDocument of brokenDocuments) {
            const resolve = vi.fn(() => {
                const candidate = brokenDocument as
                    | Partial<VisibilitySource>
                    | undefined
                const usable =
                    candidate !== undefined &&
                    typeof candidate.addEventListener === 'function' &&
                    typeof candidate.removeEventListener === 'function'
                expect(usable).toBe(false)
                return null
            })
            const watch = new VisibilityWatch(true, report, resolve)
            watch.attach()
            watch.detach()
            expect(watch.takeSuspended()).toBe(false)
            expect(resolve).toHaveBeenCalledTimes(1)
        }

        expect(source.addEventListener).not.toHaveBeenCalled()
        expect(source.removeEventListener).not.toHaveBeenCalled()
        expect(report).not.toHaveBeenCalled()
    })

    it('reports add and remove failures without throwing or retrying in the same period', () => {
        const { source } = createProbe()
        const addError = new Error('add')
        const removeError = new Error('remove')
        source.addEventListener.mockImplementationOnce(() => {
            throw addError
        })
        source.removeEventListener.mockImplementationOnce(() => {
            throw removeError
        })
        const report = vi.fn()
        const watch = new VisibilityWatch(source, report)
        expect(() => watch.attach()).not.toThrow()
        watch.attach()
        expect(source.addEventListener).toHaveBeenCalledTimes(1)
        expect(() => watch.detach()).not.toThrow()
        watch.detach()
        expect(source.removeEventListener).toHaveBeenCalledTimes(1)
        expect(report.mock.calls).toEqual([[addError], [removeError]])

        watch.attach()
        watch.detach()
        expect(source.addEventListener).toHaveBeenCalledTimes(2)
        expect(source.removeEventListener).toHaveBeenCalledTimes(2)
    })
})
