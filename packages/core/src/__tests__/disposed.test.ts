import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTimelineController } from '~/adapter'
import {
    ani,
    createStates,
    follow,
    rafGroup,
    rafTimeline,
    timing,
    waapiTimeline,
} from '~/index'
import { createManualClock } from '~/testing'

/**
 * Every disposable reports `disposed`: `false` until `dispose()` runs, `true`
 * after it, and calling `dispose()` again changes nothing.
 */

const node = ani({ to: { x: 1 }, duration: 1, timing: timing.linear() })

interface Disposable {
    readonly disposed: boolean
    dispose(): void
}

function expectDisposedLifecycle(make: () => Disposable): void {
    const subject = make()
    expect(subject.disposed).toBe(false)
    subject.dispose()
    expect(subject.disposed).toBe(true)
    subject.dispose()
    expect(subject.disposed).toBe(true)
}

describe('disposed', () => {
    it('rafTimeline', () => {
        expectDisposedLifecycle(() =>
            rafTimeline(node, { clock: createManualClock().clock })
        )
    })

    it('rafGroup', () => {
        expectDisposedLifecycle(() =>
            rafGroup(node, { clock: createManualClock().clock })
        )
    })

    it('createStates', () => {
        expectDisposedLifecycle(() =>
            createStates({
                initial: 'a',
                states: { a: node, b: node },
                initialValue: { x: 0 },
                clock: createManualClock().clock,
            })
        )
    })

    it('follow', () => {
        expectDisposedLifecycle(() =>
            follow({ x: 0 }, { clock: createManualClock().clock })
        )
    })

    it('waapiTimeline', () => {
        expectDisposedLifecycle(() =>
            waapiTimeline(node, { clock: createManualClock().clock })
        )
    })

    it('the timeline controller forwards the live timeline', () => {
        const timeline = rafTimeline(node, { clock: createManualClock().clock })
        const controller = createTimelineController(() => timeline)
        expect(controller.disposed).toBe(false)
        controller.dispose()
        expect(controller.disposed).toBe(true)
        expect(timeline.disposed).toBe(true)
    })
})

/**
 * errors.mdx `ANI_DEV_DISPOSED_USE`: "A method was called on an object after
 * `dispose()` ... The call is still exactly the no-op it was before ...; the
 * warning is emitted once per object and method." Each case calls the method
 * twice and checks one warning naming the method and no effect.
 */
describe('use after dispose (errors.mdx ANI_DEV_DISPOSED_USE)', () => {
    afterEach(() => {
        vi.restoreAllMocks()
    })

    function disposedUse(method: string, call: () => unknown): unknown[] {
        const spy = vi
            .spyOn(console, 'warn')
            .mockImplementation(() => undefined)
        const results = [call(), call()]
        const warnings = spy.mock.calls
            .map((args) => String(args[0]))
            .filter((text) => text.includes('ANI_DEV_DISPOSED_USE'))
        expect(warnings).toHaveLength(1)
        expect(warnings[0]).toContain(`\`${method}()\``)
        spy.mockRestore()
        return results
    }

    const style = () => ({ style: {} as CSSStyleDeclaration })

    it('rafGroup: seek and onUpdate', () => {
        const manual = createManualClock()
        const group = rafGroup(node, { clock: manual.clock })
        void group.play({ from: { x: 0 }, count: 1 })
        manual.frame(500)
        group.dispose()
        const status = group.status
        const listener = vi.fn()

        const before = group.valueAt(0)
        disposedUse('seek', () => group.seek(0.25))
        expect(group.valueAt(0)).toEqual(before)
        expect(group.status).toBe(status)
        const offs = disposedUse('onUpdate', () => group.onUpdate(listener))
        for (const off of offs)
            expect(() => (off as () => void)()).not.toThrow()
        manual.frames(3)
        expect(listener).not.toHaveBeenCalled()
        expect(manual.clock.size).toBe(0)
    })

    it('rafTimeline: drive and onUpdate', () => {
        const manual = createManualClock()
        const timeline = rafTimeline(node, { clock: manual.clock })
        timeline.dispose()
        const progress = vi.fn(() => 0.5)
        const listener = vi.fn()

        const stops = disposedUse('drive', () =>
            timeline.drive(progress, { from: { x: 0 } })
        )
        for (const stop of stops)
            expect(() => (stop as () => void)()).not.toThrow()
        expect(progress).not.toHaveBeenCalled()
        expect(timeline.status).toBe('IDLE')
        const offs = disposedUse('onUpdate', () => timeline.onUpdate(listener))
        for (const off of offs)
            expect(() => (off as () => void)()).not.toThrow()
        manual.frames(3)
        expect(listener).not.toHaveBeenCalled()
        expect(manual.clock.size).toBe(0)
    })

    it('follow: bind and onUpdate', () => {
        const manual = createManualClock()
        const follower = follow({ x: 0 }, { clock: manual.clock })
        follower.dispose()
        const target = style()
        const listener = vi.fn()

        const unbinds = disposedUse('bind', () => follower.bind(target))
        for (const off of unbinds)
            expect(() => (off as () => void)()).not.toThrow()
        expect(target.style).toEqual({})
        const offs = disposedUse('onUpdate', () => follower.onUpdate(listener))
        for (const off of offs)
            expect(() => (off as () => void)()).not.toThrow()
        follower.jump({ x: 1 })
        expect(listener).not.toHaveBeenCalled()
        expect(manual.clock.size).toBe(0)
    })

    it('createStates: bind and onUpdate', () => {
        const manual = createManualClock()
        const states = createStates({
            initial: 'a',
            states: { a: node, b: node },
            initialValue: { x: 0 },
            clock: manual.clock,
        })
        states.dispose()
        const target = style()
        const listener = vi.fn()

        const unbinds = disposedUse('bind', () => states.bind(target))
        for (const off of unbinds)
            expect(() => (off as () => void)()).not.toThrow()
        expect(target.style).toEqual({})
        const offs = disposedUse('onUpdate', () => states.onUpdate(listener))
        for (const off of offs)
            expect(() => (off as () => void)()).not.toThrow()
        manual.frames(3)
        expect(listener).not.toHaveBeenCalled()
        expect(manual.clock.size).toBe(0)
    })

    describe('waapiTimeline', () => {
        it('pause, resume and seek; onStatus is a silent no-op (not in the warned list)', () => {
            const timeline = waapiTimeline(node)
            timeline.dispose()

            disposedUse('pause', () => timeline.pause())
            disposedUse('resume', () => timeline.resume())
            disposedUse('seek', () => timeline.seek(0.5))
            expect(timeline.status).toBe('IDLE')

            const spy = vi
                .spyOn(console, 'warn')
                .mockImplementation(() => undefined)
            const listener = vi.fn()
            const off = timeline.onStatus(listener)
            expect(typeof off).toBe('function')
            off()
            timeline.dispose()
            expect(listener).not.toHaveBeenCalled()
            expect(spy).not.toHaveBeenCalled()
        })
    })
})
