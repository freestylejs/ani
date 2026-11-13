import { describe, expect, it } from 'vitest'
import { DriveOutcome } from '../drive_outcome'

describe('DriveOutcome (§5.10 "Completion")', () => {
    it('resolves once with the first settle; the promise is one object', async () => {
        const outcome = new DriveOutcome()
        const promise = outcome.completion()
        expect(outcome.completion()).toBe(promise)
        expect(outcome.settled).toBe(false)
        outcome.settle('interrupted')
        outcome.settle('ended')
        expect(outcome.settled).toBe(true)
        await expect(promise).resolves.toBe('interrupted')
        expect(outcome.completion()).toBe(promise)
    })

    it('a completion asked for after the end resolves with the recorded result', async () => {
        const outcome = new DriveOutcome()
        outcome.settle('disposed')
        outcome.settle('invalidated')
        await expect(outcome.completion()).resolves.toBe('disposed')
    })

    it('ended() is an outcome that is already over', async () => {
        const outcome = DriveOutcome.ended('invalidated')
        expect(outcome.settled).toBe(true)
        await expect(outcome.completion()).resolves.toBe('invalidated')
    })
})
