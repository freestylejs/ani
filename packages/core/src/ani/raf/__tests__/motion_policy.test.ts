import { describe, expect, it } from 'vitest'

import { motionSpeed, scaleVelocitySeed, shouldJump } from '../motion_policy'

describe('motion policy', () => {
    it('jumps only for a reduced jump policy', () => {
        expect(shouldJump('jump', true)).toBe(true)
        expect(shouldJump('jump', false)).toBe(false)
        expect(shouldJump('ignore', true)).toBe(false)
    })

    it('shortens a finite reduced run to maxDuration and leaves endless runs unchanged', () => {
        const policy = { maxDuration: 0.5 } as const

        expect(motionSpeed(policy, true, 2)).toBe(4)
        expect(motionSpeed(policy, false, 2)).toBe(1)
        expect(motionSpeed(policy, true, Infinity)).toBe(1)
    })

    it('scales a seed in place for timeline semantics', () => {
        const seed = [4, -2]

        const scaled = scaleVelocitySeed(seed, 2, false)

        expect(scaled).toBe(seed)
        expect(seed).toEqual([2, -1])
    })

    it('copies before scaling for group semantics', () => {
        const seed = [4, -2]

        const scaled = scaleVelocitySeed(seed, 2, true)

        expect(scaled).not.toBe(seed)
        expect(scaled).toEqual([2, -1])
        expect(seed).toEqual([4, -2])
    })
})
