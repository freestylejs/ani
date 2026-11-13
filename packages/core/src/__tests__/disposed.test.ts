import { describe, expect, it } from 'vitest'
import {
    ani,
    createStates,
    createTimelineController,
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
