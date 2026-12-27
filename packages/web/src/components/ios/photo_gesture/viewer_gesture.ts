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
 * - **Release** comes at the end of the touch, which the Pan owns from the
 *   press to its terminal (a pinch's first lift leaves a finger down). Zoom
 *   momentum is the two `ScrollModel`s stepped from the ani clock and
 *   written with `jump` (nothing is scheduled at rest); a scale out of range,
 *   or reduced motion, springs the follower. A press that never drags settles
 *   what it caught at rest. A finger landing, or a keyboard command, takes
 *   the motion over where it is drawn.
 * - **A command supersedes the touch.** A keyboard zoom, a double tap or the
 *   viewer's reset during a live touch ends that touch's hold on the photo
 *   (a dismissing photo returns, still): its later samples and its terminal
 *   move nothing, so no pose the command replaced is written back. The next
 *   press grips the photo where it is drawn.
 * - **Lifetime.** `dispose` is terminal: nothing moves or writes after it.
 */
import type { Animatable, Clock } from '@freestylejs/ani-core'
import type { GestureEvent, PinchEvent, Point } from '@freestylejs/ani-gesture'
import { type DismissBox, DismissDrag, type DismissFrame } from './dismiss'
import { IDENTITY, PhotoZoom, type ZoomGeometry, type ZoomPose } from './zoom'

/** The bitmap's zoom as styles (`translateX translateY scale`, origin top left). */
export type ZoomValues = {
    translateX: number
    translateY: number
    scale: number
}

/** What the controller needs of the zoom's `ani.value`. */
export interface ZoomWriter {
    readonly value: Readonly<ZoomValues>
    readonly target: Readonly<ZoomValues>
    set(value: ZoomValues): void
    to(target: ZoomValues): { readonly finished: Promise<unknown> }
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

/**
 * `superseded`: a command took the photo from a touch that is still down;
 * the touch is inert until its terminal.
 */
type Mode = 'idle' | 'pressed' | 'zoom' | 'dismiss' | 'superseded'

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
    /**
     * The Pan still owns the touch: from the press until its terminal. It
     * outlives a Pinch, so a pinch's first lift never releases a photo that
     * a remaining finger still holds, even before the Pan has begun.
     */
    private panTracking = false
    /** The Pan's translation at its last event, applied or not. */
    private panLast: Point = NO_VELOCITY
    /** Milliseconds of momentum stepped since the release. */
    private elapsed = 0
    private running = false
    private moving = false
    /** Torn down: every later call, including a deferred recognizer terminal, is ignored. */
    private disposed = false

    constructor(private readonly surface: ViewerSurface) {}

    /**
     * The Pan's press: motion stops where it is drawn, and the press is
     * measured. Returns `false` when the unzoomed photo cannot be held: the
     * caller then declines the Pan (`pan.cancel()`, D-G42), before it
     * recognizes, captures or arms the click canceller.
     */
    press(): boolean {
        if (this.disposed) return false
        this.halt()
        this.measure()
        this.zoom.jump(poseOf(this.surface.zoom.value))
        this.mode = 'pressed'
        this.panLive = false
        this.pinchLive = false
        this.panTracking = true
        this.drag = null
        this.hold = null
        if (this.zoom.zoomed) return true
        this.hold = this.surface.hold()
        return this.hold !== null
    }

    panBegin(event: GestureEvent): void {
        if (this.disposed) return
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
        if (this.disposed) return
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

    /** The Pan ended: the touch is over unless a Pinch still runs. */
    panEnd(event: GestureEvent): void {
        this.panTerminal(event.velocity, false)
    }

    /** The Pan was cancelled (`'browser'`, `'blur'`...): what it held returns, still. */
    panCancel(): void {
        this.panTerminal(NO_VELOCITY, true)
    }

    /**
     * The Pan failed: the touch ended without a drag of its own (a tap, a
     * refusal, or a pinch the Pan never joined). What it caught settles at
     * rest: a pose left out of range returns, an in-range one stays.
     */
    panFail(): void {
        this.panTerminal(NO_VELOCITY, true)
    }

    pinchBegin(event: PinchEvent): void {
        if (this.disposed) return
        this.pinchLive = true
        if (this.mode === 'pressed' || this.mode === 'idle') {
            this.hold?.end('abandon', NO_VELOCITY)
            this.hold = null
            this.mode = 'zoom'
        }
        if (this.mode === 'zoom') this.zoom.pinchStart(this.local(event.focal))
        else if (this.mode === 'dismiss') this.drag?.pinchStart(event.focal)
    }

    pinchChange(event: PinchEvent): void {
        if (this.disposed) return
        const factor = event.zoom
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
        if (this.disposed) return
        this.supersede()
        this.halt()
        this.measure()
        this.zoom.jump(poseOf(this.surface.zoom.value))
        this.spring(this.zoom.toggle(this.local(point)))
    }

    /**
     * The keyboard: zoom in or out by `factor` about the centre, from where
     * the zoom is heading. A command takes the motion over: momentum stops
     * at the pose drawn, and a landing spring is retargeted, so repeated
     * commands compose. A live touch is superseded: it writes nothing more.
     */
    zoomBy(factor: number): void {
        if (this.disposed) return
        this.supersede()
        this.stopMomentum()
        this.measure()
        this.spring(this.zoom.zoomBy(poseOf(this.surface.zoom.target), factor))
    }

    /** Back to fit, animated (the keyboard's `0`); it takes the motion over as `zoomBy` does. */
    fit(): void {
        if (this.disposed) return
        this.supersede()
        this.stopMomentum()
        this.spring(IDENTITY)
    }

    /** Back to fit at once: the viewer closes, and its photo flies home unzoomed. */
    reset(): void {
        if (this.disposed) return
        this.supersede()
        this.halt()
        this.zoom.jump(IDENTITY)
        this.surface.zoom.set(zoomValues(IDENTITY))
        this.surface.zoomed(false)
    }

    /**
     * Teardown (unmount): motion stops, a held photo is let go, and the
     * controller ignores every later call, such as the terminal a deferred
     * recognizer detach delivers after it.
     */
    dispose(): void {
        if (this.disposed) return
        this.halt()
        this.hold?.end('abandon', NO_VELOCITY)
        this.hold = null
        this.drag = null
        this.mode = 'idle'
        this.disposed = true
    }

    private panTerminal(velocity: Point, cancelled: boolean): void {
        if (this.disposed) return
        this.panLive = false
        this.panTracking = false
        if (!this.pinchLive) this.finish(velocity, cancelled)
    }

    private pinchEnded(velocity: Point, cancelled: boolean): void {
        if (this.disposed) return
        this.pinchLive = false
        if (this.mode === 'dismiss') this.drag?.pinchEnd()
        // a finger is still down: the photo stays held, and the Pan
        // releases it at its own terminal
        if (this.panTracking) {
            if (this.mode === 'zoom' && this.panLive) this.zoom.panStart()
            return
        }
        this.finish(velocity, cancelled)
    }

    private finish(velocity: Point, cancelled: boolean): void {
        const { mode, hold, drag } = this
        // cleared first: a dismiss closes the viewer, whose reset re-enters
        this.mode = 'idle'
        this.hold = null
        this.drag = null
        // a superseded touch ends inert: the command owns the photo
        if (mode === 'idle' || mode === 'superseded') return
        if (mode === 'dismiss' && drag && hold) {
            const dismissed = !cancelled && drag.dismisses(velocity)
            hold.end(
                dismissed ? 'dismiss' : 'return',
                cancelled ? NO_VELOCITY : velocity
            )
        } else {
            hold?.end('abandon', NO_VELOCITY)
            // the zoom settles: with the lift's velocity after a zoom
            // gesture, at rest after a press that never dragged
            this.settle(mode === 'zoom' && !cancelled ? velocity : NO_VELOCITY)
        }
    }

    /**
     * A command takes the photo from a live touch: what the touch held is let
     * go (a dismissing photo returns, still) and the touch turns inert until
     * its terminal, so its retained pose is never written back.
     */
    private supersede(): void {
        const { mode, hold, drag } = this
        if (mode === 'idle' || mode === 'superseded') return
        this.hold = null
        this.drag = null
        this.mode = this.panTracking || this.pinchLive ? 'superseded' : 'idle'
        if (mode === 'dismiss' && drag) hold?.end('return', NO_VELOCITY)
        else hold?.end('abandon', NO_VELOCITY)
    }

    /** The release of the zoom: momentum, a spring, or nothing to do. */
    private settle(velocity: Point): void {
        const release = this.zoom.release(
            velocity,
            this.surface.clock.reducedMotion
        )
        if (release.kind === 'momentum') this.run()
        else if (release.kind === 'spring') this.spring(release.target)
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
        this.surface.zoom.set(zoomValues(pose))
        this.surface.zoomed(pose.scale > 1)
    }

    private spring(target: ZoomPose): void {
        this.surface.zoomed(
            target.scale > 1 || this.surface.zoom.value.scale > 1
        )
        void this.surface.zoom
            .to(zoomValues(target))
            .finished.then((result) => {
                if (!this.disposed && result === 'ended' && target.scale <= 1)
                    this.surface.zoomed(false)
            })
    }

    /** Stops the momentum where it is drawn: the models freeze, the frame writer leaves the clock. */
    private stopMomentum(): void {
        if (!this.running) return
        this.running = false
        this.surface.clock.unsubscribe(this.frame)
        this.zoom.stop()
    }

    /** Stops the momentum and any spring at the pose drawn now. */
    private halt(): void {
        this.stopMomentum()
        const { value, target } = this.surface.zoom
        if (
            value.scale !== target.scale ||
            value.translateX !== target.translateX ||
            value.translateY !== target.translateY
        )
            this.surface.zoom.set(value)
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
