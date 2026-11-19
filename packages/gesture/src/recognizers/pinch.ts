/**
 * Pinch (G-4.4): two pointers whose distance changes. `scale` is the distance
 * over the distance at the second pointer's join; it begins when the distance
 * has changed by `slop` px.
 */
import type { TrackedPointer } from '../tracker/pointer'
import type { PinchEvent } from '../types'
import type { PinchOptions } from './options'
import { Recognizer } from './recognizer'
import { TwoPointerCore } from './two_pointer'

class PinchCore extends TwoPointerCore<PinchEvent, PinchOptions> {
    protected evaluate(_pointer: TrackedPointer): void {
        if (!this.measuring) return
        if (Math.abs(this.distance - this.baseDistance) >= this.slop)
            this.meet()
    }

    protected event(time: number): PinchEvent {
        const base = this.baseEvent(time)
        return Object.freeze({
            ...base,
            scale: this.scale,
            // the ratio to the begin scale; fingers together at begin (scale 0)
            // have no ratio, so zoom = 1 + scale there (G-4.4)
            zoom: this.scaleAtBegin
                ? this.scale / this.scaleAtBegin
                : 1 + this.scale,
            scaleVelocity: this.scaleVelocity(time),
            focal: base.point,
        })
    }
}

/** Two pointers moving apart or together (G-4.4). */
export class Pinch extends Recognizer<PinchEvent, PinchOptions> {
    constructor(options: PinchOptions = {}) {
        super(new PinchCore(options))
    }
}
