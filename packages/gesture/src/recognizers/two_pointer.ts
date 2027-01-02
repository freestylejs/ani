/**
 * The private two-pointer helper behind Pinch (G-4.4) and Rotation (G-4.5).
 * It reads the first two pointers of the press: their distance and their
 * angle, measured from the second pointer's join. The focal point is the
 * core's centroid, re-anchored per G-2.5. Fewer than two pointers before
 * `began` fails with `'pointers'`; after `began`, ends.
 */
import { assertAtLeast } from '../errors'
import { NEXT, SampleRing } from '../kinematics/velocity'
import type { TouchActionNeed } from '../lease/touch_action'
import type { TrackedPointer } from '../tracker/pointer'
import type { GestureEvent } from '../types'
import { RecognizerCore } from './core'
import type { RecognizerOptions } from './options'

/** Wraps the difference of two `atan2` angles into (−π, π]. */
function wrap(angle: number): number {
    if (angle <= -Math.PI) return angle + 2 * Math.PI
    return angle > Math.PI ? angle - 2 * Math.PI : angle
}

export abstract class TwoPointerCore<
    E extends GestureEvent,
    O extends RecognizerOptions<E> & { slop?: number },
> extends RecognizerCore<E, O> {
    protected readonly continuous = true
    /** The pointer distance at the second pointer's join (px); 0 until it is measured. */
    protected baseDistance = 0
    private rawAngle = 0
    /** The current pointer distance (px). */
    protected distance = 0
    protected scale = 1
    protected rotation = 0
    protected scaleAtBegin = 1
    protected rotationAtBegin = 0
    /** Scalar histories (`x` only), fixed storage (G-11.2). */
    protected readonly scales = new SampleRing()
    protected readonly rotations = new SampleRing()

    /** The default slop is provisional (G-4.4): a 4 px relative travel of the fingers. */
    protected validate(options: O): O {
        const { slop = 4 } = options
        assertAtLeast(slop, 0, 'slop')
        return { ...options, slop }
    }

    /** The relative travel of the fingers that the slop is compared with (px). */
    protected abstract travelled(): number

    protected evaluate(): boolean {
        return (
            this.baseDistance > 0 &&
            this.pointers.length >= 2 &&
            this.travelled() >= (this.options.slop as number)
        )
    }

    protected accepts(): boolean {
        return this.pointers.length < 2
    }

    protected override recorded(): void {
        const a = this.pointers[0]
        const b = this.pointers[1]
        if (!a || !b) return
        const dx = b.x - a.x
        const dy = b.y - a.y
        // not `Math.hypot`: what it returns is boxed, every move (G-11.2)
        const distance = Math.sqrt(dx * dx + dy * dy)
        const angle = Math.atan2(dy, dx)
        if (this.baseDistance === 0) {
            // the second pointer's join: the origin of scale and rotation;
            // coincident fingers have no direction yet, so wait for a distance
            if (distance === 0) return
            this.baseDistance = distance
        } else this.rotation += wrap(angle - this.rawAngle)
        this.rawAngle = angle
        this.distance = distance
        this.scale = distance / this.baseDistance
        // the time is the centroid's, which was recorded just now
        NEXT[0] = this.scale
        NEXT[1] = 0
        this.scales.take()
        NEXT[0] = this.rotation
        this.rotations.take()
    }

    protected override beginning(): void {
        this.scaleAtBegin = this.scale
        this.rotationAtBegin = this.rotation
    }

    protected lifted(pointer: TrackedPointer): void {
        if (this.isLive()) {
            // the terminal repeats the last delivered geometry (G-3.2): end
            // while both pointers still stand, so `point`, `focal` and
            // `translation` are not the lone remaining pointer's
            this.departing = 1
            this.end()
            this.departing = 0
            this.removePointer(pointer)
            return
        }
        this.removePointer(pointer)
        this.fail('pointers')
    }

    protected override cleared(): void {
        this.baseDistance = 0
        this.rawAngle = 0
        this.distance = 0
        this.scale = 1
        this.rotation = 0
        this.scaleAtBegin = 1
        this.rotationAtBegin = 0
        this.scales.clear()
        this.rotations.clear()
    }

    /** A scalar's rate now (per second, G-6.1), 0 once its newest sample is stale. */
    protected rate(history: SampleRing): number {
        return history.isStaleAt(this.lastTime) ? 0 : history.rateX()
    }

    isDragging(): boolean {
        return true
    }

    protected need(): TouchActionNeed {
        return 'none'
    }
}
