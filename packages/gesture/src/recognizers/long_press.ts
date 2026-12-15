/**
 * LongPress (G-4.3): a hold within an allowable movement, then continuous
 * until lift. It owns the native long-press UI on touch and pen by default
 * (G-5.8).
 */

import { Dispatch } from '../dispatch'
import { assertAtLeast, assertDuration, invalidOptions } from '../errors'
import type { TouchActionNeed } from '../lease/touch_action'
import { PLATFORM_TIMERS } from '../timers'
import type { TrackedPointer } from '../tracker/pointer'
import type { GestureEvent, Timers } from '../types'
import { RecognizerCore } from './core'
import type { LongPressOptions } from './options'
import { Recognizer } from './recognizer'
import { validateCommon, validateTimers } from './validate'

/** LongPress's defaults: UIKit's documented 0.5 s and 10 pt (G-4.3). */
export const LONG_PRESS_DEFAULTS = /*@__PURE__*/ Object.freeze({
    duration: 0.5,
    allowableMovement: 10,
})

interface TimerLease {
    readonly handle: unknown
    readonly source: Timers
}

class LongPressCore extends RecognizerCore<GestureEvent, LongPressOptions> {
    protected readonly continuous = true
    private holdTimer: TimerLease | null = null
    private holdGeneration = 0
    private guarded: Element | null = null

    protected validate(options: LongPressOptions): LongPressOptions {
        validateCommon(options)
        validateTimers(options.timers)
        const duration = options.duration ?? LONG_PRESS_DEFAULTS.duration
        assertDuration(duration, 'duration')
        const allowableMovement =
            options.allowableMovement ?? LONG_PRESS_DEFAULTS.allowableMovement
        assertAtLeast(allowableMovement, 0, 'allowableMovement')
        const track = options.track ?? false
        if (typeof track !== 'boolean')
            throw invalidOptions('track must be a boolean.')
        const native = options.native ?? 'suppress'
        if (native !== 'suppress' && native !== 'keep')
            throw invalidOptions("native must be 'suppress' or 'keep'.")
        return { ...options, duration, allowableMovement, track, native }
    }

    private get timers(): Timers {
        return this.options.timers ?? PLATFORM_TIMERS
    }

    protected accepts(_pointer: TrackedPointer): boolean {
        return this.pointers.size === 0
    }

    protected override joined(pointer: TrackedPointer): void {
        const source = this.timers
        const generation = ++this.holdGeneration
        const handle = source.setTimeout(
            () =>
                Dispatch.run(() => {
                    if (generation !== this.holdGeneration) return
                    this.holdTimer = null
                    if (this.settled || this.state !== 'possible') return
                    this.lastTime = source.now()
                    this.meet()
                }),
            (this.options.duration as number) * 1000
        )
        this.holdTimer = { handle, source }
        const element = this.element
        if (
            element &&
            this.arena &&
            pointer.kind !== 'mouse' &&
            this.options.native === 'suppress'
        ) {
            this.arena.tracker.nativeUi.hold(element)
            this.guarded = element
        }
    }

    protected evaluate(pointer: TrackedPointer): void {
        if (
            this.displacement(pointer) >
            (this.options.allowableMovement as number)
        )
            this.fail('slop')
    }

    protected lifted(_pointer: TrackedPointer): void {
        if (this.isLive()) this.end()
        else this.fail('lifted')
    }

    protected override stopped(): void {
        this.holdGeneration += 1
        const timer = this.holdTimer
        this.holdTimer = null
        timer?.source.clearTimeout(timer.handle)
        if (this.guarded && this.arena)
            this.arena.tracker.nativeUi.release(this.guarded)
        this.guarded = null
    }

    protected event(time: number): GestureEvent {
        return this.baseEvent(time)
    }

    isDragging(): boolean {
        return this.options.track === true
    }

    touchActionNeed(): TouchActionNeed | null {
        if (this.options.touchAction === false) return null
        return this.options.track ? 'none' : 'manipulation'
    }

    override suppressesNativeUi(): boolean {
        return this.options.native === 'suppress'
    }

    slopFor(): null {
        return null
    }
}

/** A hold, then a continuous gesture until lift (G-4.3). */
export class LongPress extends Recognizer<GestureEvent, LongPressOptions> {
    constructor(options: LongPressOptions = {}) {
        super(new LongPressCore(options))
    }
}
