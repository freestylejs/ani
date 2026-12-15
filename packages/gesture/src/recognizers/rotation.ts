/**
 * Rotation (G-4.5): two pointers turning about each other. `rotation` is in
 * radians, unwrapped across ±π, from the second pointer's join; it begins when
 * the fingers have travelled `slop` px relative to each other across their
 * line (`distance · |rotation|`), the tangential twin of Pinch's radial slop.
 */
import type { TrackedPointer } from '../tracker/pointer'
import type { RotationEvent } from '../types'
import type { RotationOptions } from './options'
import { Recognizer } from './recognizer'
import { TwoPointerCore } from './two_pointer'

class RotationCore extends TwoPointerCore<RotationEvent, RotationOptions> {
    protected evaluate(_pointer: TrackedPointer): void {
        if (!this.measuring) return
        if (this.distance * Math.abs(this.rotation) >= this.slop) this.meet()
    }

    protected event(time: number): RotationEvent {
        const point = this.point()
        const translation = this.translationOf(point)
        return Object.freeze({
            point,
            press: this.press,
            translation,
            travel: this.travelOf(translation),
            velocity: this.velocityAt(time),
            pointerType: this.kind,
            pointers: this.pointerCount(),
            target: this.pressTarget(),
            time,
            rotation: this.rotation,
            turn: this.rotation - this.rotationAtBegin,
            rotationVelocity: this.rotationVelocity(time),
            focal: point,
        })
    }
}

/** Two pointers turning about each other (G-4.5). */
export class Rotation extends Recognizer<RotationEvent, RotationOptions> {
    constructor(options: RotationOptions = {}) {
        super(new RotationCore(options))
    }
}
