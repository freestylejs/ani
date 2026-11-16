/**
 * The Photos viewer's gestures as one controller: a Pan and a Pinch
 * (simultaneous) and a double tap feed it, and it drives the zoom
 * ({@link PhotoZoom}) or the dismiss drag ({@link DismissDrag}).
 *
 * - **Mode**, fixed at the gesture's first `began`: a one-finger Pan on an
 *   unzoomed photo dismisses it (and a pinch joining it scales the dismissing
 *   photo, as on iOS); anything else zooms: a Pinch, a Pan of two fingers
 *   (both can begin in one event), or any drag of a zoomed photo.
 * - **One source at a time.** While a Pinch is live its focal moves the
 *   photo and the Pan's increments are not applied; each recognizer keeps its
 *   own last translation, so the result does not depend on the order of their
 *   callbacks within one event, and a finger lift hands the grip back with no
 *   jump.
 * - **Release.** Zoom momentum is the two `ScrollModel`s stepped from the ani
 *   clock and written with `jump` (nothing is scheduled at rest); a scale out
 *   of range, or reduced motion, springs the follower. A finger landing stops
 *   both at the pose drawn.
 */
import type { Animatable, Clock } from '@freestylejs/ani-core'
import type { GestureEvent, PinchEvent, Point } from '@freestylejs/ani-gesture'
import { type DismissBox, DismissDrag, type DismissFrame } from './dismiss'
import { IDENTITY, PhotoZoom, type ZoomGeometry, type ZoomPose } from './zoom'

/** The bitmap's zoom as core follower values (`translateX translateY scale`, origin top left). */
export type ZoomValues = {
    translateX: number
    translateY: number
    scale: number
}

/** What the controller needs of the zoom's core follower. */
export interface ZoomWriter {
    readonly value: Readonly<ZoomValues>
    readonly target: Readonly<ZoomValues>
    jump(value: Partial<ZoomValues>): void
    set(target: Partial<ZoomValues>): Promise<unknown>
}

/** The photo held for a dismiss drag (the layout drive's handle in the bed). */
export interface DismissHold {
    place(frame: DismissFrame): void
    /**
     * The end of the hold: dismissed or returned with the lift's velocity, or
     * abandoned by a press that never dragged it.
     */
    end(outcome: 'dismiss' | 'return' | 'abandon', velocity: Point): void
}

export interface ViewerSurface {
    /** The photo's box and the stage (client px): one layout read per press. */
    measure(): { readonly box: DismissBox; readonly stage: DismissBox }
    /** Holds the unzoomed photo for a dismiss drag; `null` when refused. */
    hold(): DismissHold | null
    readonly zoom: ZoomWriter
    /** Whether the photo is drawn zoomed (its box stops clipping it). */
    zoomed(on: boolean): void
    /** The frame source of the momentum, and the reduced-motion preference. */
    readonly clock: Pick<Clock, 'subscribe' | 'unsubscribe' | 'reducedMotion'>
}

type Mode = 'idle' | 'pressed' | 'zoom' | 'dismiss'

const NO_VELOCITY: Point = Object.freeze({ x: 0, y: 0 })
const EMPTY: ZoomGeometry = {
    left: 0,
    top: 0,
    width: 1,
    height: 1,
    viewWidth: 1,
    viewHeight: 1,
}

export function zoomValues(pose: ZoomPose): ZoomValues {
    return { translateX: pose.x, translateY: pose.y, scale: pose.scale }
}

function poseOf(values: Readonly<ZoomValues>): ZoomPose {
    return { scale: values.scale, x: values.translateX, y: values.translateY }
}

export class ViewerGesture {
    private readonly zoom = new PhotoZoom(EMPTY)
    private mode: Mode = 'idle'
    private box: DismissBox = EMPTY
    private stageHeight = 1
    private hold: DismissHold | null = null
    private drag: DismissDrag | null = null
    private panLive = false
    private pinchLive = false
    /** The Pan's translation at its last event, applied or not. */
    private panLast: Point = NO_VELOCITY
    /** Milliseconds of momentum stepped since the release. */
    private elapsed = 0
    private running = false
    private moving = false

    constructor(private readonly surface: ViewerSurface) {}

    /** The Pan's press: motion stops where it is drawn, and the press is measured. */
    press(): void {
        this.halt()
        this.measure()
        this.zoom.jump(poseOf(this.surface.zoom.value))
        this.mode = 'pressed'
        this.panLive = false
        this.pinchLive = false
        this.drag = null
        this.hold = this.zoom.zoomed ? null : this.surface.hold()
    }

    panBegin(event: GestureEvent): void {
        this.panLive = true
        this.panLast = event.translation
        if (this.mode === 'idle') {
            // a finger left after a pinch that already ended starts a pan
            this.halt()
            this.zoom.jump(poseOf(this.surface.zoom.value))
            this.mode = 'zoom'
        }
        if (this.mode === 'pressed') {
            if (this.hold && event.pointers === 1) {
                this.mode = 'dismiss'
                this.drag = new DismissDrag(
                    this.box,
                    event.press,
                    this.stageHeight
                )
                this.hold.place(this.drag.frame)
            } else {
                // two fingers at fit zoom, whichever recognizer began first
                this.hold?.end('abandon', NO_VELOCITY)
                this.hold = null
                this.mode = 'zoom'
            }
        }
        if (this.mode === 'zoom' && !this.pinchLive) this.zoom.panStart()
    }

    panChange(event: GestureEvent): void {
        const dx = event.translation.x - this.panLast.x
        const dy = event.translation.y - this.panLast.y
        this.panLast = event.translation
        if (this.pinchLive) return
        if (this.mode === 'zoom') {
            this.zoom.panBy(dx, dy)
            this.write()
        } else if (this.mode === 'dismiss' && this.drag) {
            this.drag.panBy(dx, dy)
            this.hold?.place(this.drag.frame)
        }
    }

    panEnd(event: GestureEvent): void {
        this.panLive = false
        if (!this.pinchLive) this.finish(event.velocity, false)
    }

    /** The Pan was cancelled (`'browser'`, `'blur'`...): what it held returns, still. */
    panCancel(): void {
        this.panLive = false
        if (!this.pinchLive) this.finish(NO_VELOCITY, true)
    }

    /** The Pan failed: a press that never dragged leaves the photo as it was. */
    panFail(): void {
        this.panLive = false
        if (this.pinchLive || this.mode !== 'pressed') return
        this.hold?.end('abandon', NO_VELOCITY)
        this.hold = null
        this.mode = 'idle'
    }

    pinchBegin(event: PinchEvent): void {
        this.pinchLive = true
        if (this.mode === 'pressed' || this.mode === 'idle') {
            this.hold?.end('abandon', NO_VELOCITY)
            this.hold = null
            this.mode = 'zoom'
        }
        if (this.mode === 'zoom') this.zoom.pinchStart(this.local(event.focal))
        else this.drag?.pinchStart(event.focal)
    }

    pinchChange(event: PinchEvent): void {
        const factor = event.scale / event.startScale
        if (this.mode === 'zoom') {
            this.zoom.pinchTo(this.local(event.focal), factor)
            this.write()
        } else if (this.mode === 'dismiss' && this.drag) {
            this.drag.pinchTo(event.focal, factor)
            this.hold?.place(this.drag.frame)
        }
    }

    pinchEnd(event: PinchEvent): void {
        this.pinchEnded(event.velocity, false)
    }

    pinchCancel(): void {
        this.pinchEnded(NO_VELOCITY, true)
    }

    /** A double tap at `point` (client px): zoomed returns to fit, else zooms toward it. */
    doubleTap(point: Point): void {
        this.halt()
        this.measure()
        this.zoom.jump(poseOf(this.surface.zoom.value))
        this.spring(this.zoom.toggle(this.local(point)))
    }

    /** The keyboard: zoom in or out by `factor` about the centre, from where the zoom is heading. */
    zoomBy(factor: number): void {
        this.measure()
        this.spring(this.zoom.zoomBy(poseOf(this.surface.zoom.target), factor))
    }

    /** Back to fit, animated (the keyboard's `0`). */
    fit(): void {
        this.spring(IDENTITY)
    }

    /** Back to fit at once: the viewer closes, and its photo flies home unzoomed. */
    reset(): void {
        this.halt()
        this.zoom.jump(IDENTITY)
        this.surface.zoom.jump(zoomValues(IDENTITY))
        this.surface.zoomed(false)
    }

    /** Stops the momentum (unmount). */
    dispose(): void {
        this.halt()
    }

    private pinchEnded(velocity: Point, cancelled: boolean): void {
        this.pinchLive = false
        if (this.mode === 'dismiss') this.drag?.pinchEnd()
        if (this.panLive) {
            if (this.mode === 'zoom') this.zoom.panStart()
            return
        }
        this.finish(velocity, cancelled)
    }

    private finish(velocity: Point, cancelled: boolean): void {
        if (this.mode === 'zoom') {
            const lift = cancelled ? NO_VELOCITY : velocity
            const release = this.zoom.release(
                lift,
                this.surface.clock.reducedMotion
            )
            if (release.kind === 'momentum') this.run()
            else if (release.kind === 'spring') this.spring(release.target)
        } else if (this.mode === 'dismiss' && this.drag && this.hold) {
            const dismissed = !cancelled && this.drag.dismisses(velocity)
            this.hold.end(
                dismissed ? 'dismiss' : 'return',
                cancelled ? NO_VELOCITY : velocity
            )
        } else this.hold?.end('abandon', NO_VELOCITY)
        this.mode = 'idle'
        this.hold = null
        this.drag = null
    }

    private measure(): void {
        const { box, stage } = this.surface.measure()
        this.box = box
        this.stageHeight = stage.height
        this.zoom.measure({
            left: box.left - stage.left,
            top: box.top - stage.top,
            width: box.width,
            height: box.height,
            viewWidth: stage.width,
            viewHeight: stage.height,
        })
    }

    /** A client point in the photo's box at scale 1. */
    private local(point: Point): Point {
        return { x: point.x - this.box.left, y: point.y - this.box.top }
    }

    private write(): void {
        const pose = this.zoom.pose
        this.surface.zoom.jump(zoomValues(pose))
        this.surface.zoomed(pose.scale > 1)
    }

    private spring(target: ZoomPose): void {
        this.surface.zoomed(
            target.scale > 1 || this.surface.zoom.value.scale > 1
        )
        void this.surface.zoom.set(zoomValues(target)).then((result) => {
            if (result === 'ended' && target.scale <= 1)
                this.surface.zoomed(false)
        })
    }

    /** Stops the momentum and any spring at the pose drawn now. */
    private halt(): void {
        if (this.running) {
            this.running = false
            this.surface.clock.unsubscribe(this.frame)
            this.zoom.stop()
        }
        const { value, target } = this.surface.zoom
        if (
            value.scale !== target.scale ||
            value.translateX !== target.translateX ||
            value.translateY !== target.translateY
        )
            this.surface.zoom.jump(value)
    }

    private run(): void {
        this.elapsed = 0
        this.moving = true
        if (this.running) return
        this.running = true
        this.surface.clock.subscribe(this.frame)
    }

    private readonly frame: Animatable = {
        update: (dt) => {
            this.elapsed += dt * 1000
            this.moving = this.zoom.step(this.elapsed)
        },
        commit: () => {
            this.write()
            if (this.moving || !this.running) return
            this.running = false
            this.surface.clock.unsubscribe(this.frame)
        },
    }
}
