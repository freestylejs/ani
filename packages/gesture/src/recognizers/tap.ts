/**
 * Tap (G-4.2): a discrete recognizer of one or more quick presses that stay
 * within a slop. It never captures and never touches the native `click`.
 */

import { Dispatch } from '../dispatch'
import { assertAtLeast, assertDuration, invalidOptions } from '../errors'
import type { TouchActionNeed } from '../lease/touch_action'
import { PLATFORM_TIMERS } from '../timers'
import type { TrackedPointer } from '../tracker/pointer'
import type { GestureEvent, Timers } from '../types'
import { RecognizerCore } from './core'
import type { TapOptions } from './options'
import { Recognizer } from './recognizer'
import { validateCommon, validateTimers } from './validate'

/** Tap's defaults (G-4.2). */
export const TAP_DEFAULTS = Object.freeze({
    taps: 1,
    slop: 10,
    maxDuration: 0.5,
    interval: 0.3,
})

class TapCore extends RecognizerCore<GestureEvent, TapOptions> {
    protected readonly continuous = false
    private count = 0
    private durationTimer: unknown = null
    private intervalTimer: unknown = null

    protected validate(options: TapOptions): TapOptions {
        validateCommon(options)
        validateTimers(options.timers)
        const taps = options.taps ?? TAP_DEFAULTS.taps
        assertAtLeast(taps, 1, 'taps')
        if (!Number.isInteger(taps))
            throw invalidOptions('taps must be an integer.')
        const slop = options.slop ?? TAP_DEFAULTS.slop
        assertAtLeast(slop, 0, 'slop')
        // `Infinity` disables the duration limit (a press highlight that lasts until lift).
        const maxDuration = options.maxDuration ?? TAP_DEFAULTS.maxDuration
        if (maxDuration !== Number.POSITIVE_INFINITY)
            assertDuration(maxDuration, 'maxDuration')
        const interval = options.interval ?? TAP_DEFAULTS.interval
        assertDuration(interval, 'interval')
        if (
            options.onRecognize !== undefined &&
            typeof options.onRecognize !== 'function'
        )
            throw invalidOptions('onRecognize must be a function.')
        return { ...options, taps, slop, maxDuration, interval }
    }

    private get timers(): Timers {
        return this.options.timers ?? PLATFORM_TIMERS
    }

    protected accepts(_pointer: TrackedPointer): boolean {
        return this.pointers.size === 0
    }

    protected override joined(_pointer: TrackedPointer): void {
        this.clearTimer('interval')
        if (this.options.maxDuration === Number.POSITIVE_INFINITY) return
        this.durationTimer = this.timers.setTimeout(
            () =>
                Dispatch.run(() => {
                    this.durationTimer = null
                    this.fail('timeout')
                    this.clearIfDone()
                }),
            (this.options.maxDuration as number) * 1000
        )
    }

    protected evaluate(pointer: TrackedPointer): void {
        if (this.displacement(pointer) > (this.options.slop as number))
            this.fail('slop')
    }

    protected lifted(pointer: TrackedPointer): void {
        this.clearTimer('duration')
        this.removePointer(pointer)
        this.count += 1
        if (this.count >= (this.options.taps as number)) {
            this.meet()
            return
        }
        this.intervalTimer = this.timers.setTimeout(
            () =>
                Dispatch.run(() => {
                    this.intervalTimer = null
                    this.fail('timeout')
                    this.clearIfDone()
                }),
            (this.options.interval as number) * 1000
        )
    }

    protected override seriesOpen(): boolean {
        return this.count > 0
    }

    protected override stopped(): void {
        this.clearTimer('duration')
        this.clearTimer('interval')
    }

    protected override cleared(): void {
        this.count = 0
    }

    protected override emitRecognize(event: GestureEvent): void {
        this.options.onRecognize?.(event)
    }

    protected event(time: number): GestureEvent {
        return this.baseEvent(time)
    }

    private clearTimer(which: 'duration' | 'interval'): void {
        const key = which === 'duration' ? 'durationTimer' : 'intervalTimer'
        if (this[key] === null) return
        this.timers.clearTimeout(this[key])
        this[key] = null
    }

    isDragging(): boolean {
        return false
    }

    touchActionNeed(): TouchActionNeed | null {
        return this.options.touchAction === false ? null : 'manipulation'
    }

    slopFor(): { role: 'tap'; slop: number } {
        return { role: 'tap', slop: this.options.slop as number }
    }
}

/** One or more quick presses within a slop (G-4.2). */
export class Tap extends Recognizer<GestureEvent, TapOptions> {
    constructor(options: TapOptions = {}) {
        super(new TapCore(options))
    }
}
