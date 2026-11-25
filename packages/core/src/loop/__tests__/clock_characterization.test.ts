import { afterEach, describe, expect, it, vi } from 'vitest'
import { ani } from '~/nodes'
import { timing } from '~/timing'
import { RafAniTimeline } from '../../ani/raf/timeline'
import {
    type Animatable,
    type AnimationClockInterface,
    createClock,
    defaultClock,
    resetDefaultClock,
    type VisibilitySource,
} from '../clock'

type FrameCallback = (timestamp: number) => void

class FrameDriver {
    private nextId = 1
    private readonly pending = new Map<number, FrameCallback>()

    public time = 0
    public requests = 0
    public cancels = 0

    public readonly now = (): number => this.time

    public readonly requestFrame = (callback: FrameCallback): number => {
        const id = this.nextId++
        this.requests++
        this.pending.set(id, callback)
        return id
    }

    public readonly cancelFrame = (id: number): void => {
        this.cancels++
        this.pending.delete(id)
    }

    public get pendingCount(): number {
        return this.pending.size
    }

    public advance(ms: number): void {
        this.time += ms
    }

    public frame(ms: number): void {
        this.time += ms
        const entry = this.pending.entries().next().value as
            | [number, FrameCallback]
            | undefined
        if (!entry) throw new Error('no pending frame')
        const [id, callback] = entry
        this.pending.delete(id)
        callback(this.time)
    }
}

class VisibilityProbe {
    public readonly source: VisibilitySource
    public adds = 0
    public removes = 0
    private listener: (() => void) | null = null

    public constructor() {
        this.source = {
            hidden: false,
            addEventListener: (_type, listener) => {
                this.adds++
                this.listener = listener
            },
            removeEventListener: (_type, listener) => {
                this.removes++
                if (this.listener === listener) this.listener = null
            },
        }
    }

    public setHidden(hidden: boolean): void {
        ;(this.source as { hidden: boolean }).hidden = hidden
        this.listener?.()
    }
}

function record(options: Parameters<typeof createClock>[0] = {}): {
    driver: FrameDriver
    clock: ReturnType<typeof createClock>
    dts: number[]
} {
    const driver = new FrameDriver()
    const clock = createClock({
        ...options,
        requestFrame: driver.requestFrame,
        cancelFrame: driver.cancelFrame,
        now: driver.now,
    })
    const dts: number[] = []
    clock.subscribe({ update: (dt) => dts.push(dt) })
    return { driver, clock, dts }
}

class BareClock implements AnimationClockInterface {
    private readonly subscribers = new Set<Animatable>()

    public get size(): number {
        return this.subscribers.size
    }

    public subscribe(animatable: Animatable): void {
        this.subscribers.add(animatable)
    }

    public unsubscribe(animatable: Animatable): void {
        this.subscribers.delete(animatable)
    }

    public tick(dt: number): void {
        const frame = [...this.subscribers]
        for (const subscriber of frame) subscriber.update(dt)
        for (const subscriber of frame) subscriber.commit?.()
    }
}

afterEach(() => {
    resetDefaultClock()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

describe('clock characterization', () => {
    it('uses real time at the lag threshold and the ordinary frame just above it', () => {
        const { driver, dts } = record({
            lagThreshold: 0.5,
            maxDeltaTime: Infinity,
        })

        driver.frame(16)
        driver.frame(500)
        driver.frame(500.001)

        expect(dts).toEqual([0.016, 0.5, 0.016])
    })

    it('tracks ordinary frames only through the 1/20 second boundary', () => {
        const { driver, clock, dts } = record({
            lagThreshold: Infinity,
            maxDeltaTime: Infinity,
        })

        driver.frame(16)
        driver.frame(40)
        driver.frame(50)
        driver.frame(51)

        expect(dts).toEqual([0.016, 0.04, 0.05, 0.051])
        expect(clock.startDelta(driver.now() - 1000)).toBe(0.05)
    })

    it('caps before scaling and snapshots timeScale before the read phase', () => {
        const { driver, clock, dts } = record({
            lagThreshold: Infinity,
            maxDeltaTime: 0.03,
        })

        clock.timeScale = 0
        clock.read(() => {
            clock.timeScale = 2
        })
        driver.frame(100)
        driver.frame(100)

        expect(dts).toEqual([0, 0.06])
    })

    it('keeps suspension sticky for one frame, consumes it, and clears it on detach', () => {
        const visibility = new VisibilityProbe()
        const driver = new FrameDriver()
        const clock = createClock({
            requestFrame: driver.requestFrame,
            cancelFrame: driver.cancelFrame,
            now: driver.now,
            visibility: visibility.source,
            lagThreshold: Infinity,
        })
        const dts: number[] = []
        clock.subscribe({ update: (dt) => dts.push(dt) })

        driver.frame(20)
        visibility.setHidden(true)
        visibility.setHidden(false)
        driver.frame(100)
        driver.frame(100)

        visibility.setHidden(true)
        clock.pause()
        visibility.setHidden(false)
        driver.advance(1000)
        clock.resume()
        driver.frame(40)

        expect(dts).toEqual([0.02, 0.02, 0.1, 0.04])
    })

    it('caps a suspended join delta at the ordinary frame and its own elapsed time', () => {
        const visibility = new VisibilityProbe()
        const { driver, clock, dts } = record({
            visibility: visibility.source,
            lagThreshold: Infinity,
        })
        const joined: number[] = []
        const lateJoined: number[] = []

        driver.frame(20)
        driver.advance(100)
        clock.subscribe({ update: (dt) => joined.push(dt) })
        driver.advance(90)
        clock.subscribe({ update: (dt) => lateJoined.push(dt) })
        visibility.setHidden(true)
        driver.frame(10)

        expect(dts).toEqual([0.02, 0.02])
        expect(joined).toEqual([0.02])
        expect(lateJoined).toEqual([0.01])
        clock.dispose()
    })

    it('restart after pause excludes the paused gap', () => {
        const { driver, clock, dts } = record({ lagThreshold: Infinity })

        driver.frame(20)
        clock.pause()
        driver.advance(1000)
        clock.resume()
        driver.frame(30)

        expect(dts).toEqual([0.02, 0.03])
    })

    it('startDelta measures outside and inside a frame against the correct timestamp', () => {
        const driver = new FrameDriver()
        driver.advance(1000)
        const clock = createClock({
            requestFrame: driver.requestFrame,
            cancelFrame: driver.cancelFrame,
            now: driver.now,
            lagThreshold: Infinity,
        })

        expect(clock.startDelta(990)).toBe(0.01)
        expect(clock.startDelta(1010)).toBe(0)

        const seen: Array<[number, number, number]> = []
        clock.subscribe({
            update: (dt) => {
                seen.push([dt, clock.startDelta(1000), clock.startDelta(1030)])
            },
        })
        driver.frame(20)

        expect(seen).toEqual([[0.02, 0.02, 0]])
        expect(clock.startDelta(1000)).toBe(0.02)
        expect(clock.startDelta(1030)).toBe(0)
    })

    it('startDelta outside a frame uses an own now method on the clock instance', () => {
        const driver = new FrameDriver()
        driver.advance(1000)
        const clock = createClock({
            requestFrame: driver.requestFrame,
            cancelFrame: driver.cancelFrame,
            now: driver.now,
        })
        clock.now = () => 1010

        expect(clock.startDelta(1000)).toBe(0.01)
    })

    it('startDelta inside a frame uses that frame scale when timeScale changes mid-frame', () => {
        const driver = new FrameDriver()
        driver.advance(1000)
        const clock = createClock({
            requestFrame: driver.requestFrame,
            cancelFrame: driver.cancelFrame,
            now: driver.now,
            lagThreshold: Infinity,
        })
        clock.timeScale = 2
        const seen: Array<[number, number]> = []
        clock.subscribe({
            update: (dt) => {
                clock.timeScale = 4
                seen.push([dt, clock.startDelta(1000)])
            },
        })

        driver.frame(20)

        expect(seen).toEqual([[0.04, 0.04]])
        expect(clock.startDelta(1000)).toBe(0.08)
    })

    it('uses the captured frame scale for a subscriber that joined the armed loop', () => {
        const driver = new FrameDriver()
        const clock = createClock({
            requestFrame: driver.requestFrame,
            cancelFrame: driver.cancelFrame,
            now: driver.now,
            lagThreshold: Infinity,
        })
        const joined: number[] = []
        clock.timeScale = 2
        clock.subscribe({
            update: () => {
                clock.timeScale = 4
            },
        })

        driver.advance(50)
        clock.subscribe({ update: (dt) => joined.push(dt) })
        driver.frame(50)

        expect(joined).toEqual([0.1])
    })

    it('uses the updated ordinary frame for a join delta after the frame dt used the old one', () => {
        const driver = new FrameDriver()
        const clock = createClock({
            requestFrame: driver.requestFrame,
            cancelFrame: driver.cancelFrame,
            now: driver.now,
            lagThreshold: 0.03,
            maxDeltaTime: Infinity,
        })
        const first: number[] = []
        const joined: number[] = []
        clock.subscribe({ update: (dt) => first.push(dt) })
        clock.subscribe({ update: (dt) => joined.push(dt) })

        driver.frame(40)

        expect(first).toEqual([0.016666666666666666])
        expect(joined).toEqual([0.04])
    })

    it('restoreDefaults leaves the active frame timestamp/scale and last timestamp intact', () => {
        const driver = new FrameDriver()
        const clock = createClock({
            requestFrame: driver.requestFrame,
            cancelFrame: driver.cancelFrame,
            now: driver.now,
            lagThreshold: Infinity,
        })
        const internal = clock as ReturnType<typeof createClock> & {
            restoreDefaults(): void
            dispose(): void
        }
        internal.dispose = () => undefined
        clock.timeScale = 2

        const seen: Array<[number, number]> = []
        let first = true
        clock.subscribe({
            update: (dt) => {
                if (first) {
                    first = false
                    internal.restoreDefaults()
                }
                seen.push([dt, clock.startDelta(0)])
            },
        })

        driver.frame(20)
        driver.frame(40)

        expect(seen).toEqual([
            [0.04, 0.03333333333333333],
            [0.04, 0.04],
        ])
    })

    it('gives a subscriber joining an armed loop only its own elapsed time', () => {
        const driver = new FrameDriver()
        const clock = createClock({
            requestFrame: driver.requestFrame,
            cancelFrame: driver.cancelFrame,
            now: driver.now,
            lagThreshold: Infinity,
        })
        const first: number[] = []
        const joined: number[] = []
        clock.subscribe({ update: (dt) => first.push(dt) })

        driver.advance(50)
        clock.subscribe({ update: (dt) => joined.push(dt) })
        driver.frame(50)

        expect(first).toEqual([0.1])
        expect(joined).toEqual([0.05])
    })

    it('quarantines on exactly three consecutive failures and a clean tick resets strikes', () => {
        const driver = new FrameDriver()
        const errors: unknown[] = []
        const clock = createClock({
            requestFrame: driver.requestFrame,
            cancelFrame: driver.cancelFrame,
            now: driver.now,
            onError: (error) => errors.push(error),
        })
        const boom = new Error('subscriber boom')
        let failing = true
        clock.subscribe({
            update: () => {
                if (failing) throw boom
            },
        })

        driver.frame(16)
        driver.frame(16)
        expect(clock.size).toBe(1)

        failing = false
        driver.frame(16)

        failing = true
        driver.frame(16)
        driver.frame(16)
        expect(clock.size).toBe(1)
        driver.frame(16)

        expect(clock.size).toBe(0)
        expect(errors.slice(0, 5)).toEqual([boom, boom, boom, boom, boom])
        const quarantine = errors[5] as Error & {
            code?: string
            cause?: unknown
        }
        expect(quarantine.code).toBe('ANI_SUBSCRIBER_QUARANTINED')
        expect(quarantine.cause).toBe(boom)
    })

    it('creates the system reduced-motion query once across dispose and restoreDefaults', () => {
        const matchMedia = vi.fn(() => ({ matches: true }))
        vi.stubGlobal('matchMedia', matchMedia)

        expect(defaultClock.reducedMotion).toBe(true)
        defaultClock.dispose()
        expect(defaultClock.reducedMotion).toBe(true)
        resetDefaultClock()
        expect(defaultClock.reducedMotion).toBe(true)

        expect(matchMedia).toHaveBeenCalledTimes(1)
        expect(matchMedia).toHaveBeenCalledWith(
            '(prefers-reduced-motion: reduce)'
        )
    })

    it('resetDefaultClock restores fresh timing after a changed ordinary frame and suspension', () => {
        const driver = new FrameDriver()
        const visibility = new VisibilityProbe()
        vi.stubGlobal('window', {
            requestAnimationFrame: driver.requestFrame,
            cancelAnimationFrame: driver.cancelFrame,
        })
        vi.stubGlobal('performance', { now: driver.now })
        vi.stubGlobal('document', visibility.source)

        defaultClock.timeScale = 3
        defaultClock.configure({ lagThreshold: 0.1, maxDeltaTime: 0.01 })
        const previous: number[] = []
        defaultClock.subscribe({ update: (dt) => previous.push(dt) })
        driver.frame(40)
        visibility.setHidden(true)
        driver.frame(300)
        expect(previous).toEqual([0.03, 0.03])
        visibility.setHidden(true)
        resetDefaultClock()

        const reset: number[] = []
        defaultClock.subscribe({ update: (dt) => reset.push(dt) })
        driver.frame(200)
        driver.frame(600)
        defaultClock.dispose()

        const fresh = createClock()
        const initial: number[] = []
        fresh.subscribe({ update: (dt) => initial.push(dt) })
        driver.frame(200)
        driver.frame(600)
        fresh.dispose()

        expect(reset).toEqual([0.2, 0.016666666666666666])
        expect(reset).toEqual(initial)
    })

    it('clears a suspension when detach runs with no visibility source attached', () => {
        const driver = new FrameDriver()
        let listener: (() => void) | null = null
        const visibility: VisibilitySource = {
            hidden: true,
            addEventListener: (_type, next) => {
                listener = next
            },
            removeEventListener: (_type, removed) => {
                if (listener === removed) removed()
                listener = null
            },
        }
        const clock = createClock({
            requestFrame: driver.requestFrame,
            cancelFrame: driver.cancelFrame,
            now: driver.now,
            visibility,
            lagThreshold: Infinity,
        })
        const dts: number[] = []
        const subscriber: Animatable = { update: (dt) => dts.push(dt) }

        clock.subscribe(subscriber)
        clock.unsubscribe(subscriber)
        clock.dispose()

        clock.subscribe(subscriber)
        driver.frame(100)

        expect(dts).toEqual([0.1])
    })

    it('attaches visibility once per armed period and detaches on idle, pause and dispose', () => {
        const visibility = new VisibilityProbe()
        const driver = new FrameDriver()
        const clock = createClock({
            requestFrame: driver.requestFrame,
            cancelFrame: driver.cancelFrame,
            now: driver.now,
            visibility: visibility.source,
        })
        const subscriber: Animatable = { update: () => undefined }

        clock.subscribe(subscriber)
        expect([visibility.adds, visibility.removes]).toEqual([1, 0])

        clock.unsubscribe(subscriber)
        expect([visibility.adds, visibility.removes]).toEqual([1, 1])

        clock.subscribe(subscriber)
        clock.pause()
        expect([visibility.adds, visibility.removes]).toEqual([2, 2])

        clock.resume()
        expect([visibility.adds, visibility.removes]).toEqual([3, 2])

        clock.dispose()
        expect([visibility.adds, visibility.removes]).toEqual([3, 3])
    })

    it('detaches visibility when a frame request throws and attaches again on retry', () => {
        const visibility = new VisibilityProbe()
        const add = vi.spyOn(visibility.source, 'addEventListener')
        const remove = vi.spyOn(visibility.source, 'removeEventListener')
        const driver = new FrameDriver()
        const boom = new Error('frame request failed')
        const requestFrame = vi
            .fn(driver.requestFrame)
            .mockImplementationOnce(() => {
                throw boom
            })
        const errors: unknown[] = []
        const clock = createClock({
            requestFrame,
            cancelFrame: driver.cancelFrame,
            now: driver.now,
            visibility: visibility.source,
            onError: (error) => errors.push(error),
        })
        const subscriber: Animatable = { update: () => undefined }

        clock.subscribe(subscriber)
        expect(errors).toEqual([boom])
        expect([
            visibility.adds,
            visibility.removes,
            driver.pendingCount,
        ]).toEqual([1, 1, 0])
        expect(remove).toHaveBeenCalledWith(
            'visibilitychange',
            add.mock.calls[0]![1]
        )

        clock.subscribe(subscriber)
        expect([
            visibility.adds,
            visibility.removes,
            driver.pendingCount,
        ]).toEqual([2, 1, 1])
        expect(add).toHaveBeenLastCalledWith(
            'visibilitychange',
            add.mock.calls[0]![1]
        )
        expect(errors).toEqual([boom])
        clock.dispose()
    })

    it('re-arms a pending request only after the stale-frame threshold', () => {
        const driver = new FrameDriver()
        const clock = createClock({
            requestFrame: driver.requestFrame,
            cancelFrame: driver.cancelFrame,
            now: driver.now,
        })

        clock.subscribe({ update: () => undefined })
        expect([driver.requests, driver.cancels, driver.pendingCount]).toEqual([
            1, 0, 1,
        ])

        driver.advance(1000)
        clock.subscribe({ update: () => undefined })
        expect([driver.requests, driver.cancels, driver.pendingCount]).toEqual([
            1, 0, 1,
        ])

        driver.advance(0.001)
        clock.subscribe({ update: () => undefined })
        expect([driver.requests, driver.cancels, driver.pendingCount]).toEqual([
            2, 1, 1,
        ])
    })

    it('rethrows a failure from onError asynchronously and keeps the loop alive', () => {
        const queued: Array<() => void> = []
        vi.spyOn(globalThis, 'queueMicrotask').mockImplementation((task) => {
            queued.push(task)
        })
        const driver = new FrameDriver()
        const reportBoom = new Error('report boom')
        const clock = createClock({
            requestFrame: driver.requestFrame,
            cancelFrame: driver.cancelFrame,
            now: driver.now,
            onError: () => {
                throw reportBoom
            },
        })
        clock.subscribe({
            update: () => {
                throw new Error('subscriber boom')
            },
        })

        driver.frame(16)

        expect(queued).toHaveLength(1)
        expect(() => queued[0]!()).toThrow(reportBoom)
        expect(driver.pendingCount).toBe(1)
        expect(clock.size).toBe(1)
    })

    it('read is a silent no-op when no frame source exists', () => {
        vi.stubGlobal('window', undefined)
        vi.stubGlobal('requestAnimationFrame', undefined)
        const clock = createClock()
        const read = vi.fn()

        clock.read(read)

        expect(read).not.toHaveBeenCalled()
        expect(clock.inFrame).toBe(false)
        expect(clock.size).toBe(0)
    })

    it('playFrom interrupt false does not apply its origin to the active run', async () => {
        const driver = new FrameDriver()
        const clock = createClock({
            requestFrame: driver.requestFrame,
            cancelFrame: driver.cancelFrame,
            now: driver.now,
        })
        const timeline = new RafAniTimeline(
            ani({ to: { x: 100 }, duration: 1, timing: timing.linear() }),
            { clock }
        )
        const active = timeline.play({ from: { x: 0 } })

        driver.frame(100)
        expect(timeline.value).toEqual({ x: 10 })

        const skipped = timeline.playFrom(
            { from: { x: 50 }, interrupt: false },
            driver.now() + 1000
        )
        await expect(skipped).resolves.toBe('skipped')

        driver.frame(100)
        expect(timeline.value).toEqual({ x: 20 })

        timeline.reset()
        await expect(active).resolves.toBe('reset')
    })

    it('a bare AnimationClockInterface keeps its supplied first delta', () => {
        const clock = new BareClock()
        const timeline = new RafAniTimeline(
            ani({ to: { x: 100 }, duration: 1, timing: timing.linear() }),
            { clock }
        )

        void timeline.playFrom({ from: { x: 0 } }, 10_000)
        clock.tick(0.25)

        expect(timeline.value).toEqual({ x: 25 })
    })
})
