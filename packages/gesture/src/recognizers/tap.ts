/**
 * Tap (G-4.2): a discrete recognizer of one or more quick presses that stay
 * within a slop. It never captures and never touches the native `click`.
 */

import { assertAtLeast, assertCount, assertDuration } from '../errors'
import type { TouchActionNeed } from '../lease/touch_action'
import { PLATFORM_TIMERS, Timeout } from '../timers'
import type { TrackedPointer } from '../tracker/pointer'
import type { GestureEvent } from '../types'
import { type PointerState, RecognizerCore } from './core'
import type { TapOptions } from './options'
import { Recognizer } from './recognizer'

class TapCore extends RecognizerCore<GestureEvent, TapOptions> {
    protected readonly continuous = false
    private count = 0
    /** The press's `maxDuration`. */
    private readonly duration = new Timeout()
    /** The series' `interval`, between two presses. */
    private readonly interval = new Timeout()

    protected validate(options: TapOptions): TapOptions {
        const {
            taps = 1,
            slop = 10,
            maxDuration = 0.5,
            interval = 0.3,
        } = options
        assertCount(taps, 'taps')
        assertAtLeast(slop, 0, 'slop')
        // `Infinity` disables the duration limit (a press highlight that lasts until lift).
        if (maxDuration !== Number.POSITIVE_INFINITY)
            assertDuration(maxDuration, 'maxDuration')
        assertDuration(interval, 'interval')
        return { ...options, taps, slop, maxDuration, interval }
    }

    protected accepts(): boolean {
        return this.pointers.length === 0
    }

    protected override joined(): void {
        this.stopped()
        const maxDuration = this.options.maxDuration as number
        if (maxDuration !== Number.POSITIVE_INFINITY)
            this.wait(this.duration, maxDuration)
    }

    protected evaluate(state: PointerState): boolean {
        if (this.displacement(state) > (this.options.slop as number))
            this.fail('slop')
        return false
    }

    protected lifted(pointer: TrackedPointer): void {
        this.duration.clear()
        this.removePointer(pointer)
        this.count += 1
        if (this.count >= (this.options.taps as number)) this.meet()
        else this.wait(this.interval, this.options.interval as number)
    }

    private wait(timeout: Timeout, seconds: number): void {
        timeout.start(this.options.timers ?? PLATFORM_TIMERS, seconds, () => {
            this.fail('timeout')
            this.clearIfDone()
        })
    }

    protected override seriesOpen(): boolean {
        return this.count > 0
    }

    protected override stopped(): void {
        this.duration.clear()
        this.interval.clear()
    }

    protected override cleared(): void {
        this.count = 0
    }

    protected override emitRecognize(event: GestureEvent): void {
        this.options.onRecognize?.(event)
    }

    isDragging(): boolean {
        return false
    }

    protected need(): TouchActionNeed {
        return 'manipulation'
    }

    override slopFor(): { role: 'tap'; slop: number } {
        return { role: 'tap', slop: this.options.slop as number }
    }
}

/** One or more quick presses within a slop (G-4.2). */
export class Tap extends Recognizer<GestureEvent, TapOptions> {
    constructor(options: TapOptions = {}) {
        super(new TapCore(options))
    }
}
