import { type Clock, defaultClock } from '@freestylejs/ani-core'
import { describe, expect, it } from 'vitest'
import type { LayoutOptions } from '../../motion'
import { ScopeConfig } from '../../scope/ledger/config'
import type { Participant } from '../../scope/model'

function participant(options: LayoutOptions): Participant {
    return { options, motion: null } as Participant
}

describe('scope/config', () => {
    it('resolves the base defaults and default motion', () => {
        const config = new ScopeConfig({})
        expect(config.clock).toBe(defaultClock)
        expect(config.threshold).toBe(1)
        expect(config.maxNodes).toBe(300)
        expect(config.maxParticipants).toBe(2000)
        expect(config.retain).toBe(1)
        expect(config.groupMotion).toBeUndefined()
        expect(config.waapi).toBe(false)
        expect(
            config.motionOf(participant({ layout: true }), 'none')
        ).toMatchObject({
            kind: 'timing',
            duration: 0.35,
            delay: 0,
        })
    })

    it('resolves supplied values once, including zero and a copied policy', () => {
        const clock = { reducedMotion: true } as Clock
        const motion = { duration: 0.6, delay: 0.2 }
        const policy = { maxDuration: 0.25 }
        const options = {
            clock,
            threshold: 0,
            maxNodes: 7,
            maxParticipants: 8,
            retain: 0,
            reducedMotion: policy,
            motion,
            engine: 'waapi' as const,
        }
        const config = new ScopeConfig(options)
        options.threshold = 4
        options.maxNodes = 1
        options.retain = 9
        policy.maxDuration = 0.5
        expect(config.clock).toBe(clock)
        expect(config.threshold).toBe(0)
        expect(config.maxNodes).toBe(7)
        expect(config.maxParticipants).toBe(8)
        expect(config.retain).toBe(0)
        expect(config.groupMotion).toBe(motion)
        expect(config.waapi).toBe(true)
        expect(config.reducedMode).toBe('clamp')
        const resolved = config.motionOf(
            participant({ layout: true, motion: { duration: 0.3 } }),
            config.reducedMode
        )
        expect(resolved.duration).toBeCloseTo(0.15, 15)
        expect(resolved.delay).toBeCloseTo(0.1, 15)
    })

    it('reads the current preference rather than caching it at construction', () => {
        const preference = { reducedMotion: false }
        const clock = preference as Clock
        const jump = new ScopeConfig({ clock })
        const ignore = new ScopeConfig({ clock, reducedMotion: 'ignore' })
        const clamp = new ScopeConfig({
            clock,
            reducedMotion: { maxDuration: 0.1 },
        })
        expect([
            jump.reducedMode,
            ignore.reducedMode,
            clamp.reducedMode,
        ]).toEqual(['none', 'none', 'none'])
        preference.reducedMotion = true
        expect([
            jump.reducedMode,
            ignore.reducedMode,
            clamp.reducedMode,
        ]).toEqual(['jump', 'none', 'clamp'])
        preference.reducedMotion = false
        expect(jump.reducedMode).toBe('none')
    })

    it('caches per participant and reduced mode until set clears the cache', () => {
        const config = new ScopeConfig({
            motion: { type: 'spring', duration: 0.6 },
            reducedMotion: { maxDuration: 0.2 },
        })
        const p = participant({ layout: true })
        const normal = config.motionOf(p, 'none')
        expect(normal).toMatchObject({
            kind: 'spring',
            duration: 0.6,
            maxDuration: null,
        })
        expect(config.motionOf(p, 'none')).toBe(normal)
        const clamped = config.motionOf(p, 'clamp')
        expect(clamped).not.toBe(normal)
        expect(clamped).toMatchObject({
            kind: 'spring',
            duration: 0.6,
            maxDuration: 0.2,
        })
        expect(config.motionOf(p, 'clamp')).toBe(clamped)
        // The add/set branches replace options and clear p.motion in the base.
        p.options = { layout: true, motion: { type: 'spring', duration: 0.4 } }
        p.motion = null
        expect(config.motionOf(p, 'clamp')).toMatchObject({
            kind: 'spring',
            duration: 0.4,
            maxDuration: 0.2,
        })
    })
})
