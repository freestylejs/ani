import type { Timers } from '../engine/timers'
import { createAniError } from '../error'
import {
    type Clock,
    createClock,
    resetDefaultClock,
    type VisibilitySource,
} from '../loop/clock'
import { quantize, stepsOf } from '../style/keys'
import { reachOf, within } from '../style/reach'

declare const __ANI_DEV__: boolean

export interface ManualClockOptions {
    /** Forwarded to `createClock`. */
    lagThreshold?: number
    /** Forwarded to `createClock`. */
    maxDeltaTime?: number
    /** Forwarded to `createClock`. */
    timeScale?: number
    /** Receives errors thrown by subscribers. */
    onError?: (error: unknown) => void
    /**
     * The manual clock injects its own visibility source (see `setHidden`).
     * `false` disables visibility handling.
     * @default true
     */
    visibility?: boolean
    /**
     * Initial reduced-motion preference (see `setReducedMotion`).
     * @default false
     */
    reducedMotion?: boolean
}

/**
 * A real clock fed by a hand-cranked frame and time source.
 */
export interface ManualClock {
    /** A real clock from `createClock`, the same code path as production. */
    readonly clock: Clock
    /** Current time in ms, starts at 1000. */
    readonly now: number
    /** Queued frame requests (0 or 1 for a healthy clock). */
    readonly pending: number
    /** Advances time by `ms` (default 16) and runs one frame. */
    frame(ms?: number): void
    /** Runs `count` frames of `ms` (default 16) each. */
    frames(count: number, ms?: number): void
    /** Moves time forward without delivering a frame. */
    advance(ms: number): void
    /** Loses the pending frame request, as a browser may. */
    drop(): void
    /** Flips the injected visibility source and fires `visibilitychange`. */
    setHidden(hidden: boolean): void
    /** Flips the injected reduced-motion preference (`clock.reducedMotion`). */
    setReducedMotion(on: boolean): void
    /**
     * Timers on the manual time (C-2.5): when `frame` or `advance` moves time,
     * every timer due at or before the new time fires, in (due, insertion)
     * order, before the frame's read phase. Hand them to a recognizer
     * (`timers`) to drive its decisions with the frames.
     */
    readonly timers: Timers
    /** Timers scheduled and not yet fired or cleared. */
    readonly pendingTimers: number
}

/**
 * Creates a clock you drive by hand: deterministic time and timers.
 */
export function createManualClock(
    options: ManualClockOptions = {}
): ManualClock {
    let nextId = 1
    let time = 1000
    const queue = new Map<number, (timestamp: number) => void>()

    const listeners = new Set<() => void>()
    let hidden = false
    const source: VisibilitySource = {
        get hidden() {
            return hidden
        },
        addEventListener: (_type, listener) => {
            listeners.add(listener)
        },
        removeEventListener: (_type, listener) => {
            listeners.delete(listener)
        },
    }
    const visibility = options.visibility ?? true

    const preference = { matches: options.reducedMotion ?? false }

    // timers on the manual time, sorted by (due, insertion)
    let nextTimer = 1
    const timerQueue: { id: number; due: number; run: () => void }[] = []
    const fireDue = () => {
        while (timerQueue.length > 0 && timerQueue[0]!.due <= time) {
            timerQueue.shift()!.run()
        }
    }
    const timers: Timers = {
        now: () => time,
        setTimeout(callback, ms) {
            const id = nextTimer++
            const due = time + (Number.isFinite(ms) && ms > 0 ? ms : 0)
            let i = timerQueue.length
            while (i > 0 && timerQueue[i - 1]!.due > due) i--
            timerQueue.splice(i, 0, { id, due, run: callback })
            return id
        },
        clearTimeout(handle) {
            const i = timerQueue.findIndex((timer) => timer.id === handle)
            if (i >= 0) timerQueue.splice(i, 1)
        },
    }

    const clock = createClock({
        reducedMotion: preference,
        lagThreshold: options.lagThreshold,
        maxDeltaTime: options.maxDeltaTime,
        timeScale: options.timeScale,
        onError: options.onError,
        visibility: visibility ? source : false,
        requestFrame: (callback) => {
            const id = nextId++
            queue.set(id, callback)
            return id
        },
        cancelFrame: (id) => {
            queue.delete(id)
        },
        now: () => time,
    })

    const manual: ManualClock = {
        clock,
        get now() {
            return time
        },
        get pending() {
            return queue.size
        },
        timers,
        get pendingTimers() {
            return timerQueue.length
        },
        frame(ms = 16) {
            time += ms
            fireDue()
            const callbacks = [...queue.values()]
            queue.clear()
            for (const callback of callbacks) callback(time)
        },
        frames(count, ms = 16) {
            for (let i = 0; i < count; i++) manual.frame(ms)
        },
        advance(ms) {
            time += ms
            fireDue()
        },
        drop() {
            queue.clear()
        },
        setHidden(value) {
            if (!visibility) {
                throw createAniError(
                    TypeError,
                    'ANI_INVALID_OPTIONS',
                    __ANI_DEV__
                        ? '[createManualClock] setHidden is unavailable: visibility is disabled (visibility: false).'
                        : ''
                )
            }
            hidden = value
            for (const listener of [...listeners]) listener()
        },
        setReducedMotion(on) {
            preference.matches = on
        },
    }
    return manual
}

/**
 * The number the frame clock writes to the style key `key` for `value`: the
 * value rounded to that key's grid (ARCHITECTURE C-7.1), and no less or more
 * than CSS takes (C-6.5: a width goes to 0, an opacity from 0 to 1). Use it to assert a
 * rendered style against a value read from the engine, which stays exact.
 */
export function frameWritten(key: string, value: number): number {
    return within(reachOf(key), quantize(value, stepsOf(key)))
}

export { resetDefaultClock }
