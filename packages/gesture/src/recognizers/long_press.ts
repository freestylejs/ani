/**
 * LongPress (G-4.3): a hold within an allowable movement, then continuous
 * until lift. It owns the native long-press UI on touch and pen by default
 * (G-5.8).
 */

import { assertAtLeast, assertDuration } from '../errors'
import type { TouchActionNeed } from '../lease/touch_action'
import { PLATFORM_TIMERS, Timeout } from '../timers'
import type { TrackedPointer } from '../tracker/pointer'
import type { GestureEvent } from '../types'
import { type PointerState, RecognizerCore } from './core'
import type { LongPressOptions } from './options'
import { Recognizer } from './recognizer'

class LongPressCore extends RecognizerCore<GestureEvent, LongPressOptions> {
    protected readonly continuous = true
    private readonly hold = new Timeout()
    private guarded: Element | null = null

    /** The defaults are UIKit's documented 0.5 s and 10 pt. */
    protected validate(options: LongPressOptions): LongPressOptions {
        const {
            duration = 0.5,
            allowableMovement = 10,
            native = 'suppress',
        } = options
        assertDuration(duration, 'duration')
        assertAtLeast(allowableMovement, 0, 'allowableMovement')
        return { ...options, duration, allowableMovement, native }
    }

    protected accepts(): boolean {
        return this.pointers.length === 0
    }

    protected override joined(pointer: TrackedPointer): void {
        const timers = this.options.timers ?? PLATFORM_TIMERS
        this.hold.start(timers, this.options.duration as number, () => {
            this.lastTime = timers.now()
            this.meet()
        })
        if (pointer.kind !== 'mouse' && this.suppressesNativeUi()) {
            this.guarded = this.element
            if (this.guarded) this.arena?.tracker.nativeUi.hold(this.guarded)
        }
    }

    protected evaluate(state: PointerState): boolean {
        if (
            this.displacement(state) >
            (this.options.allowableMovement as number)
        )
            this.fail('slop')
        return false
    }

    protected lifted(): void {
        if (this.isLive()) this.end()
        else this.fail('lifted')
    }

    protected override stopped(): void {
        this.hold.clear()
        if (this.guarded) this.arena?.tracker.nativeUi.release(this.guarded)
        this.guarded = null
    }

    isDragging(): boolean {
        return this.options.track === true
    }

    protected need(): TouchActionNeed {
        return this.options.track ? 'none' : 'manipulation'
    }

    override suppressesNativeUi(): boolean {
        const { enabled, native } = this.options
        return enabled !== false && native === 'suppress'
    }
}

/** A hold, then a continuous gesture until lift (G-4.3). */
export class LongPress extends Recognizer<GestureEvent, LongPressOptions> {
    constructor(options: LongPressOptions = {}) {
        super(new LongPressCore(options))
    }
}
