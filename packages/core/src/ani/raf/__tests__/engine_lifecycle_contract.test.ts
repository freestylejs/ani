import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RunResult } from '~/ani/core'
import type { Animatable, AnimationClockInterface } from '~/loop'
import { ani } from '~/nodes'
import { timing } from '~/timing'
import { rafGroup } from '../group'
import { rafTimeline } from '../timeline'

type EngineKind = 'timeline' | 'group'
type Frame = {
    status: 'IDLE' | 'PLAYING' | 'PAUSED' | 'ENDED'
    value: Readonly<{ x: number }> | null
}

class ContractClock implements AnimationClockInterface {
    private readonly subscribers = new Set<Animatable>()
    private phase: Animatable[] = []

    public reduced = false
    public reducedReads = 0

    public get size(): number {
        return this.subscribers.size
    }

    public get reducedMotion(): boolean {
        this.reducedReads++
        return this.reduced
    }

    public subscribe(animatable: Animatable): void {
        this.subscribers.add(animatable)
    }

    public unsubscribe(animatable: Animatable): void {
        this.subscribers.delete(animatable)
    }

    public updateOnly(dt: number): void {
        this.phase = [...this.subscribers]
        for (const subscriber of this.phase) subscriber.update(dt)
    }

    public commitOnly(): void {
        for (const subscriber of this.phase) subscriber.commit?.()
        this.phase = []
    }

    public tick(dt: number): void {
        this.updateOnly(dt)
        this.commitOnly()
    }
}

interface Harness {
    readonly kind: EngineKind
    readonly clock: ContractClock
    play(overrides?: Record<string, unknown>): Promise<RunResult>
    onUpdate(listener: (frame: Frame) => void): () => void
    seek(time: number): void
    reset(): void
    dispose(): void
    pause(): void
    resume(): void
    bind(): () => void
    bindAt?(): () => void
    drive?(): () => void
    value(): Readonly<{ x: number }> | null
    status(): Frame['status']
}

const linear = timing.linear()
const simpleNode = (duration = 1) =>
    ani({ to: { x: 100 }, duration, timing: linear })
const seededSpring = () =>
    ani({
        to: { x: 100 },
        duration: 2,
        timing: timing.spring({ duration: 198.692, bounce: 0.984189 }),
    })

function makeHarness(
    kind: EngineKind,
    options: {
        duration?: number
        reduced?: boolean
        reducedMotion?: 'jump' | 'ignore' | { maxDuration: number }
        spring?: boolean
    } = {}
): Harness {
    const clock = new ContractClock()
    clock.reduced = options.reduced ?? false
    const node = options.spring
        ? seededSpring()
        : simpleNode(options.duration ?? 1)
    const engineOptions =
        options.reducedMotion === undefined
            ? { clock }
            : { clock, reducedMotion: options.reducedMotion }

    if (kind === 'timeline') {
        const subject = rafTimeline(node, engineOptions)
        return {
            kind,
            clock,
            play(overrides = {}) {
                return subject.play({
                    from: { x: 0 },
                    ...overrides,
                } as never)
            },
            onUpdate(listener) {
                return subject.onUpdate(({ state, status }) =>
                    listener({
                        status,
                        value: state as Readonly<{ x: number }>,
                    })
                )
            },
            seek: subject.seek,
            reset: subject.reset,
            dispose: subject.dispose,
            pause: subject.pause,
            resume: subject.resume,
            bind() {
                return subject.bind({
                    style: {},
                } as unknown as HTMLElement)
            },
            drive() {
                return subject.drive(() => 0.5, {
                    from: { x: 0 },
                })
            },
            value() {
                return subject.value as Readonly<{ x: number }> | null
            },
            status() {
                return subject.status
            },
        }
    }

    const subject = rafGroup(node, engineOptions)
    return {
        kind,
        clock,
        play(overrides = {}) {
            return subject.play({
                from: { x: 0 },
                count: 1,
                ...overrides,
            } as never)
        },
        onUpdate(listener) {
            return subject.onUpdate(({ states, status }) =>
                listener({
                    status,
                    value:
                        (states[0] as Readonly<{ x: number }> | undefined) ??
                        null,
                })
            )
        },
        seek: subject.seek,
        reset: subject.reset,
        dispose: subject.dispose,
        pause: subject.pause,
        resume: subject.resume,
        bind() {
            return subject.bind([{ style: {} as CSSStyleDeclaration }])
        },
        bindAt() {
            return subject.bindAt(0, { style: {} } as unknown as HTMLElement)
        },
        value() {
            return subject.valueAt(0) as Readonly<{ x: number }> | null
        },
        status() {
            return subject.status
        },
    }
}

const ENGINES = ['timeline', 'group'] as const

afterEach(() => {
    vi.restoreAllMocks()
})

describe.each(ENGINES)('%s lifecycle contract', (kind) => {
    it('keeps listener insertion order', () => {
        const h = makeHarness(kind)
        const seen: string[] = []
        h.onUpdate(() => seen.push('a'))
        h.onUpdate(() => seen.push('b'))
        h.onUpdate(() => seen.push('c'))

        void h.play()

        expect(seen).toEqual(['a', 'b', 'c'])
        h.dispose()
    })

    it('uses live Set semantics when a listener removes and adds listeners', () => {
        const h = makeHarness(kind)
        const seen: string[] = []
        let offSecond: () => void = () => undefined
        h.onUpdate(() => {
            seen.push('first')
            offSecond()
            h.onUpdate(() => seen.push('added'))
        })
        offSecond = h.onUpdate(() => seen.push('second'))

        void h.play()

        expect(seen).toEqual(['first', 'added'])
        h.dispose()
    })

    for (const action of ['play', 'seek', 'reset'] as const) {
        it(`bounds ${action} listener re-entry at MAX_REENTRY = 2`, () => {
            const h = makeHarness(kind)
            let calls = 0
            const off = h.onUpdate(() => {
                calls++
                if (action === 'play') void h.play({ from: { x: 10 } })
                else if (action === 'seek') h.seek(0.25)
                else h.reset()
            })

            void h.play()

            expect(calls).toBe(2)
            off()
            h.reset()
        })
    }

    for (const [action, expected] of [
        ['reset', ['first:PLAYING', 'first:IDLE', 'second:IDLE']],
        ['seek', ['first:PLAYING', 'first:PAUSED', 'second:PAUSED']],
        [
            'play',
            kind === 'timeline'
                ? [
                      'first:PLAYING',
                      'first:PLAYING',
                      'second:PLAYING',
                      'second:PLAYING',
                  ]
                : ['first:PLAYING', 'first:PLAYING', 'second:PLAYING'],
        ],
    ] as const) {
        it(`${action} preserves the documented stale-epoch notification rule`, () => {
            const h = makeHarness(kind)
            const seen: string[] = []
            let nested = false
            const offFirst = h.onUpdate((frame) => {
                seen.push(`first:${frame.status}`)
                if (nested || frame.status !== 'PLAYING') return
                nested = true
                if (action === 'reset') h.reset()
                else if (action === 'seek') h.seek(0.25)
                else void h.play({ from: { x: 10 } })
            })
            const offSecond = h.onUpdate((frame) =>
                seen.push(`second:${frame.status}`)
            )

            void h.play()

            expect(seen).toEqual(expected)
            offFirst()
            offSecond()
            h.reset()
        })
    }

    it('reports a throwing listener asynchronously and keeps delivering', () => {
        const h = makeHarness(kind)
        const boom = new Error(`${kind} listener boom`)
        const queued: Array<() => void> = []
        const delivered: string[] = []
        vi.spyOn(globalThis, 'queueMicrotask').mockImplementation((task) => {
            queued.push(task)
        })
        h.onUpdate(() => {
            throw boom
        })
        h.onUpdate(() => delivered.push('second'))

        void h.play()

        expect(delivered).toEqual(['second'])
        expect(queued).toHaveLength(1)
        expect(() => queued[0]!()).toThrow(boom)
        h.dispose()
    })

    it('settles ended once', async () => {
        const h = makeHarness(kind)
        const results: RunResult[] = []
        const run = h.play()
        void run.then((result) => results.push(result))

        h.clock.tick(1)
        await expect(run).resolves.toBe('ended')
        h.reset()
        h.dispose()
        await Promise.resolve()

        expect(results).toEqual(['ended'])
    })

    it('settles interrupted once', async () => {
        const h = makeHarness(kind)
        const results: RunResult[] = []
        const first = h.play()
        void first.then((result) => results.push(result))

        const second = h.play({ from: { x: 10 } })
        await expect(first).resolves.toBe('interrupted')
        h.reset()
        await expect(second).resolves.toBe('reset')
        h.dispose()
        await Promise.resolve()

        expect(results).toEqual(['interrupted'])
    })

    it('settles reset once', async () => {
        const h = makeHarness(kind)
        const results: RunResult[] = []
        const run = h.play()
        void run.then((result) => results.push(result))

        h.reset()
        await expect(run).resolves.toBe('reset')
        h.reset()
        h.dispose()
        await Promise.resolve()

        expect(results).toEqual(['reset'])
    })

    it('settles disposed once', async () => {
        const h = makeHarness(kind)
        const results: RunResult[] = []
        const run = h.play()
        void run.then((result) => results.push(result))

        h.dispose()
        await expect(run).resolves.toBe('disposed')
        h.reset()
        h.dispose()
        await Promise.resolve()

        expect(results).toEqual(['disposed'])
    })

    it('settles ended before the ENDED listener can replay', async () => {
        const h = makeHarness(kind)
        let replay: Promise<RunResult> | null = null
        h.onUpdate((frame) => {
            if (frame.status === 'ENDED' && replay === null)
                replay = h.play({ from: { x: 10 } })
        })

        const first = h.play()
        h.clock.tick(1)

        await expect(first).resolves.toBe('ended')
        expect(replay).not.toBeNull()
        h.reset()
        await expect(replay!).resolves.toBe('reset')
    })

    it('settles a reduced-motion jump before its single ENDED listener can replay', async () => {
        const h = makeHarness(kind, {
            reduced: true,
            reducedMotion: 'jump',
        })
        let replay: Promise<RunResult> | null = null
        let replayed = false
        h.onUpdate((frame) => {
            if (frame.status !== 'ENDED' || replayed) return
            replayed = true
            replay = h.play({ from: { x: 10 } })
        })

        const first = h.play()

        await expect(first).resolves.toBe('ended')
        expect(replay).not.toBeNull()
        await expect(replay!).resolves.toBe('ended')
        expect(h.clock.size).toBe(0)
        h.dispose()
    })

    it('drops an update-to-commit hand-over after play() starts a new run', () => {
        const h = makeHarness(kind)
        const seen: Frame[] = []
        h.onUpdate((frame) => seen.push(frame))
        void h.play()
        seen.length = 0

        h.clock.updateOnly(0.5)
        void h.play({ from: { x: 1000 } })
        const afterPlay = [...seen]
        h.clock.commitOnly()

        expect(afterPlay).toEqual([{ status: 'PLAYING', value: { x: 1000 } }])
        expect(seen).toEqual(afterPlay)
        h.reset()
    })

    it('carries a 2.5 second overshoot across several repeats in one frame', () => {
        const h = makeHarness(kind)
        void h.play({ repeat: 3 })

        h.clock.tick(2.5)

        expect(h.status()).toBe('PLAYING')
        expect(h.value()).toEqual({ x: 50 })
        h.reset()
    })

    it('keeps repeat Infinity running while preserving overshoot carry', () => {
        const h = makeHarness(kind)
        void h.play({ repeat: Infinity })

        h.clock.tick(2.5)

        expect(h.status()).toBe('PLAYING')
        expect(h.value()).toEqual({ x: 50 })
        h.reset()
    })

    it('advances zero-duration repeats one repeat per frame', async () => {
        const h = makeHarness(kind, { duration: 0 })
        const run = h.play({ repeat: 2 })

        h.clock.tick(0.01)
        expect(h.status()).toBe('PLAYING')
        expect(h.value()).toEqual({ x: 0 })

        h.clock.tick(0.01)
        expect(h.status()).toBe('PLAYING')
        expect(h.value()).toEqual({ x: 0 })

        h.clock.tick(0.01)
        expect(h.status()).toBe('ENDED')
        expect(h.value()).toEqual({ x: 100 })
        await expect(run).resolves.toBe('ended')
    })

    it('keeps maxDuration velocity seeding in clock-time units', () => {
        const h = makeHarness(kind, {
            reduced: true,
            reducedMotion: { maxDuration: 0.5 },
            spring: true,
        })

        void h.play({ velocity: { x: 100 } })
        h.clock.tick(0.016)

        expect(h.value()!.x).toBe(1.6001525052585492)
        h.reset()
    })

    it('reports the exact velocity validation code and development text', () => {
        const h = makeHarness(kind)
        let error: unknown
        try {
            void h.play({ velocity: 'bad' })
        } catch (caught) {
            error = caught
        }

        expect(error).toBeInstanceOf(TypeError)
        expect((error as { code?: string }).code).toBe('ANI_INVALID_CONFIG')
        expect((error as Error).message).toBe(
            `[ANI_INVALID_CONFIG] [${kind === 'timeline' ? 'Timeline' : 'Group'}] \`velocity\` must be an array or record shaped like \`from\`.`
        )
    })

    it('keeps velocity: null as the documented engine asymmetry', () => {
        const h = makeHarness(kind)
        if (kind === 'timeline') {
            const run = h.play({ velocity: null })
            expect(h.status()).toBe('PLAYING')
            h.reset()
            return expect(run).resolves.toBe('reset')
        }

        let error: unknown
        try {
            void h.play({ velocity: null })
        } catch (caught) {
            error = caught
        }
        expect(error).toBeInstanceOf(TypeError)
        expect((error as { code?: string }).code).toBe('ANI_INVALID_CONFIG')
        expect((error as Error).message).toBe(
            '[ANI_INVALID_CONFIG] [Group] `velocity` must be an array or record shaped like `from`.'
        )
    })

    it('pins reducedMotion getter order and multi-fault validation precedence', () => {
        const h = makeHarness(kind)
        let error: unknown
        try {
            if (kind === 'timeline') {
                void h.play({
                    delay: -1,
                    durations: [-1],
                    velocity: 'bad',
                })
            } else {
                void h.play({
                    count: 0,
                    delay: -1,
                    durations: [-1],
                    velocity: 'bad',
                })
            }
        } catch (caught) {
            error = caught
        }

        expect(error).toBeInstanceOf(RangeError)
        expect((error as { code?: string }).code).toBe('ANI_INVALID_CONFIG')
        if (kind === 'timeline') {
            expect((error as Error).message).toBe(
                '[ANI_INVALID_CONFIG] [Timeline] `delay` must be a finite number >= 0 (seconds), received -1.'
            )
            expect(h.clock.reducedReads).toBe(0)
        } else {
            expect((error as Error).message).toBe(
                '[ANI_INVALID_CONFIG] [Group] `count` must be a positive integer, received 0.'
            )
            expect(h.clock.reducedReads).toBe(1)
        }
    })
})

describe('group-only lifecycle contract', () => {
    it('reads reducedMotion exactly once for a valid play', async () => {
        const h = makeHarness('group')

        const run = h.play()

        expect(h.clock.reducedReads).toBe(1)
        h.reset()
        await expect(run).resolves.toBe('reset')
    })

    it('validates the execution plan before velocity after group preparation', () => {
        const h = makeHarness('group')
        let error: unknown
        try {
            void h.play({ durations: [-1], velocity: 'bad' })
        } catch (caught) {
            error = caught
        }

        expect(error).toBeInstanceOf(RangeError)
        expect((error as { code?: string }).code).toBe('ANI_INVALID_CONFIG')
        expect((error as Error).message).toContain('durations[0]')
    })
})

describe('timeline-only lifecycle contract', () => {
    it('returns skipped without disturbing the active run when interrupt is false', async () => {
        const h = makeHarness('timeline')
        const active = h.play()
        const skipped = h.play({ interrupt: false })

        await expect(skipped).resolves.toBe('skipped')
        expect(h.status()).toBe('PLAYING')
        h.reset()
        await expect(active).resolves.toBe('reset')
    })
})

describe('disposed-use warning catalogue', () => {
    const docs = 'https://ani.freestylejs.dev/docs/errors#ani_dev_disposed_use'

    const cases: Array<{
        kind: EngineKind
        method: string
        noun: string
        call: (h: Harness) => unknown
    }> = [
        {
            kind: 'timeline',
            method: 'play',
            noun: 'timeline',
            call: (h) => h.play(),
        },
        {
            kind: 'timeline',
            method: 'drive',
            noun: 'timeline',
            call: (h) => h.drive!(),
        },
        {
            kind: 'timeline',
            method: 'pause',
            noun: 'timeline',
            call: (h) => h.pause(),
        },
        {
            kind: 'timeline',
            method: 'resume',
            noun: 'timeline',
            call: (h) => h.resume(),
        },
        {
            kind: 'timeline',
            method: 'seek',
            noun: 'timeline',
            call: (h) => h.seek(0.25),
        },
        {
            kind: 'timeline',
            method: 'bind',
            noun: 'timeline',
            call: (h) => h.bind(),
        },
        {
            kind: 'timeline',
            method: 'onUpdate',
            noun: 'timeline',
            call: (h) => h.onUpdate(() => undefined),
        },
        { kind: 'group', method: 'play', noun: 'group', call: (h) => h.play() },
        {
            kind: 'group',
            method: 'pause',
            noun: 'group',
            call: (h) => h.pause(),
        },
        {
            kind: 'group',
            method: 'resume',
            noun: 'group',
            call: (h) => h.resume(),
        },
        {
            kind: 'group',
            method: 'seek',
            noun: 'group',
            call: (h) => h.seek(0.25),
        },
        { kind: 'group', method: 'bind', noun: 'group', call: (h) => h.bind() },
        {
            kind: 'group',
            method: 'bindAt',
            noun: 'group',
            call: (h) => h.bindAt!(),
        },
        {
            kind: 'group',
            method: 'onUpdate',
            noun: 'group',
            call: (h) => h.onUpdate(() => undefined),
        },
    ]

    it.each(cases)('$kind $method warns once with exact text', ({
        kind,
        method,
        noun,
        call,
    }) => {
        const h = makeHarness(kind)
        h.dispose()
        const warn = vi
            .spyOn(console, 'warn')
            .mockImplementation(() => undefined)

        void call(h)
        void call(h)

        expect(warn).toHaveBeenCalledTimes(1)
        expect(warn).toHaveBeenCalledWith(
            `[ANI_DEV_DISPOSED_USE] [${kind === 'timeline' ? 'Timeline' : 'Group'}] \`${method}()\` on a disposed ${noun} is a no-op. ${docs}`
        )
    })

    it.each(ENGINES)('%s reset stays silent after dispose', (kind) => {
        const h = makeHarness(kind)
        h.dispose()
        const warn = vi
            .spyOn(console, 'warn')
            .mockImplementation(() => undefined)

        h.reset()
        h.reset()

        expect(warn).not.toHaveBeenCalled()
    })
})
