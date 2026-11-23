import { describe, expect, it } from 'vitest'

import { RunTracker } from '../run'

describe('run tracker', () => {
    it('begins one promise and settles it exactly once', async () => {
        const tracker = new RunTracker()
        const run = tracker.begin()

        tracker.settle('ended')
        tracker.settle('reset')

        await expect(run).resolves.toBe('ended')
    })

    it('settle is a no-op when no run is active', () => {
        const tracker = new RunTracker()

        expect(() => tracker.settle('reset')).not.toThrow()
    })

    it('bumps and exposes the run id', () => {
        const tracker = new RunTracker()

        expect(tracker.id).toBe(0)
        tracker.bump()
        tracker.bump()

        expect(tracker.id).toBe(2)
    })

    it('takes a pending update once when its run id is still current', () => {
        const tracker = new RunTracker()

        tracker.markPending()

        expect(tracker.takePending()).toBe(true)
        expect(tracker.takePending()).toBe(false)
    })

    it('drops a pending update after a run-id bump and clears it', () => {
        const tracker = new RunTracker()

        tracker.markPending()
        tracker.bump()

        expect(tracker.takePending()).toBe(false)
        expect(tracker.takePending()).toBe(false)
    })

    it('clearPending drops a current pending update without changing the id', () => {
        const tracker = new RunTracker()
        tracker.bump()
        tracker.markPending()

        tracker.clearPending()

        expect(tracker.id).toBe(1)
        expect(tracker.takePending()).toBe(false)
    })
})
