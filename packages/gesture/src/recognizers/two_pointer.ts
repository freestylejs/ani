/**
 * The private two-pointer helper behind Pinch (G-4.4) and Rotation (G-4.5).
 * It reads the first two pointers of the press: their distance and their
 * angle, measured from the second pointer's join. The focal point is the
 * core's centroid, re-anchored per G-2.5. Fewer than two pointers before
 * `began` fails with `'pointers'`; after `began`, ends.
 */
import { assertAtLeast } from '../errors'
import { SampleRing } from '../kinematics/velocity'
import type { TouchActionNeed } from '../lease/touch_action'
import type { TrackedPointer } from '../tracker/pointer'
import type { GestureEvent } from '../types'
import { RecognizerCore } from './core'
import type { RecognizerOptions } from './options'
import { validateCommon } from './validate'

/** The provisional two-pointer slop (G-4.4): a 4 px relative travel of the fingers. */
export const TWO_POINTER_SLOP = 4

interface Position {
    readonly x: number
    readonly y: number
}

/** Wraps an angle difference into (−π, π]. */
function wrap(angle: number): number {
    let a = angle % (2 * Math.PI)
    if (a <= -Math.PI) a += 2 * Math.PI
    else if (a > Math.PI) a -= 2 * Math.PI
    return a
}

/** A scalar's rate (per second) under the §6.1 rules, 0 once its newest sample is stale. */
function rate(history: SampleRing, now: number): number {
    return history.isStaleAt(now) ? 0 : history.rateX()
}

export abstract class TwoPointerCore<
    E extends GestureEvent,
    O extends RecognizerOptions<E> & { slop?: number },
> extends RecognizerCore<E, O> {
    protected readonly continuous = true
    /** Distance and raw angle at the second pointer's join; `null` until then. */
    private base: { readonly distance: number } | null = null
    private rawAngle = 0
    /** The current pointer distance (px). */
    protected distance = 0
    protected scale = 1
    protected rotation = 0
    protected scaleAtBegin = 1
    protected rotationAtBegin = 0
    /** Scalar histories (`x` only), fixed storage (G-11.2). */
    private readonly scales = new SampleRing()
    private readonly rotations = new SampleRing()
    /**
     * The first two pointers, picked with `forEach` and a callback made once,
     * not an iterator: a per-sample read allocates nothing (G-11.2).
     */
    private first: Position | null = null
    private second: Position | null = null
    private readonly pick = (state: Position): void => {
        if (this.first === null) this.first = state
        else if (this.second === null) this.second = state
    }

    protected validate(options: O): O {
        validateCommon(options)
        const slop = options.slop ?? TWO_POINTER_SLOP
        assertAtLeast(slop, 0, 'slop')
        return { ...options, slop }
    }

    protected get slop(): number {
        return this.options.slop as number
    }

    /** The pointer distance at the second pointer's join (px). */
    protected get baseDistance(): number {
        return this.base?.distance ?? 0
    }

    /** Whether the second pointer has joined (the values are measured). */
    protected get measuring(): boolean {
        return this.base !== null && this.pointers.size >= 2
    }

    protected accepts(_pointer: TrackedPointer): boolean {
        return this.pointers.size < 2
    }

    protected override recorded(time: number): void {
        if (this.pointers.size < 2) return
        this.pointers.forEach(this.pick)
        const { first: a, second: b } = this
        // not kept past the sample (G-2.7)
        this.first = null
        this.second = null
        if (!a || !b) return
        const distance = Math.hypot(b.x - a.x, b.y - a.y)
        const angle = Math.atan2(b.y - a.y, b.x - a.x)
        if (this.base === null) {
            // the second pointer's join: the origin of scale and rotation;
            // coincident fingers have no direction yet, so wait for a distance
            if (distance === 0) return
            this.base = { distance }
            this.rawAngle = angle
        } else {
            this.rotation += wrap(angle - this.rawAngle)
            this.rawAngle = angle
        }
        this.distance = distance
        this.scale = distance / this.base.distance
        this.scales.record(this.scale, 0, time)
        this.rotations.record(this.rotation, 0, time)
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
        this.base = null
        this.rawAngle = 0
        this.distance = 0
        this.scale = 1
        this.rotation = 0
        this.scaleAtBegin = 1
        this.rotationAtBegin = 0
        this.scales.clear()
        this.rotations.clear()
    }

    protected scaleVelocity(time: number): number {
        return rate(this.scales, time)
    }

    protected rotationVelocity(time: number): number {
        return rate(this.rotations, time)
    }

    isDragging(): boolean {
        return true
    }

    touchActionNeed(): TouchActionNeed | null {
        return this.options.touchAction === false ? null : 'none'
    }

    slopFor(): null {
        return null
    }
}
