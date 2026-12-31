import {
    type Animatable,
    type AnimationClockInterface,
    type Clock,
    defaultClock,
} from '@freestylejs/ani-core'
import { describe, expect, it } from 'vitest'
import { PresencePhaseClock, presenceClock } from '../phase_clock'

interface FakeClock {
    readonly clock: Clock
    readonly subscribed: Animatable[]
    readonly unsubscribed: Animatable[]
    nowCalls: number
    startDeltaCalls: number[]
}

function fakeClock(options?: {
    now?: number
    startDelta?: number
    reducedMotion?: boolean
}): FakeClock {
    const subscribed: Animatable[] = []
    const unsubscribed: Animatable[] = []
    const state = {
        nowCalls: 0,
        startDeltaCalls: [] as number[],
    }
    const clock: Clock = {
        size: 0,
        reducedMotion: options?.reducedMotion ?? false,
        inFrame: false,
        timeScale: 1,
        paused: false,
        onDocumentTimeline: false,
        subscribe: (animatable) => subscribed.push(animatable),
        unsubscribe: (animatable) => unsubscribed.push(animatable),
        read: () => undefined,
        now: () => {
            state.nowCalls += 1
            return options?.now ?? 0
        },
        startDelta: (origin) => {
            state.startDeltaCalls.push(origin)
            return options?.startDelta ?? 0
        },
        configure: () => undefined,
        onFrame: () => () => undefined,
        pause: () => undefined,
        resume: () => undefined,
        dispose: () => undefined,
    }
    return {
        clock,
        subscribed,
        unsubscribed,
        get nowCalls() {
            return state.nowCalls
        },
        set nowCalls(value) {
            state.nowCalls = value
        },
        get startDeltaCalls() {
            return state.startDeltaCalls
        },
        set startDeltaCalls(value) {
            state.startDeltaCalls = value
        },
    }
}

const animatable = (): Animatable => ({
    update: () => undefined,
})

const interfaceClock = (): AnimationClockInterface => ({
    subscribe: () => undefined,
    unsubscribe: () => undefined,
})

describe('PresencePhaseClock', () => {
    it('takes what is subscribed along to the next clock', () => {
        const a = fakeClock()
        const b = fakeClock()
        const first = animatable()
        const second = animatable()
        const phase = new PresencePhaseClock(a.clock)

        phase.subscribe(first)
        phase.current = a.clock
        phase.current = b.clock
        phase.subscribe(second)
        phase.unsubscribe(first)
        phase.unsubscribe(first)

        expect(a.subscribed).toEqual([first])
        expect(a.unsubscribed).toEqual([first])
        expect(b.subscribed).toEqual([first, second])
        expect(b.unsubscribed).toEqual([first])
    })

    it('ignores an unknown unsubscribe without touching the current clock', () => {
        const a = fakeClock()
        const b = fakeClock()
        const unknown = animatable()
        const phase = new PresencePhaseClock(a.clock)
        phase.current = b.clock

        phase.unsubscribe(unknown)

        expect(a.unsubscribed).toEqual([])
        expect(b.unsubscribed).toEqual([])
        expect(phase.current).toBe(b.clock)
    })

    it('delegates reducedMotion, now, and startDelta to the current clock', () => {
        const a = fakeClock({
            now: 12,
            startDelta: 0.25,
            reducedMotion: false,
        })
        const b = fakeClock({
            now: 34,
            startDelta: 0.5,
            reducedMotion: true,
        })
        const phase = new PresencePhaseClock(a.clock)

        expect(phase.reducedMotion).toBe(false)
        expect(phase.now()).toBe(12)
        expect(phase.startDelta(3)).toBe(0.25)
        phase.current = b.clock
        expect(phase.reducedMotion).toBe(true)
        expect(phase.now()).toBe(34)
        expect(phase.startDelta(7)).toBe(0.5)

        expect(a.nowCalls).toBe(1)
        expect(a.startDeltaCalls).toEqual([3])
        expect(b.nowCalls).toBe(1)
        expect(b.startDeltaCalls).toEqual([7])
    })
})

describe('presenceClock', () => {
    const explicitA = interfaceClock()
    const explicitB = interfaceClock()
    const groupA = interfaceClock()
    const groupB = interfaceClock()

    it.each([
        ['explicit A over group A', explicitA, groupA, explicitA],
        ['explicit A over group B', explicitA, groupB, explicitA],
        ['explicit A without group', explicitA, undefined, explicitA],
        ['explicit B over group A', explicitB, groupA, explicitB],
        ['group A without explicit', undefined, groupA, groupA],
        ['group B without explicit', undefined, groupB, groupB],
        ['default without either', undefined, undefined, defaultClock],
    ] as const)('%s', (_name, explicit, group, expected) => {
        expect(presenceClock(explicit, group)).toBe(expected)
    })
})
