import {
    createVelocityEstimator,
    type PointerSample,
    type Velocity,
    type VelocityEstimator,
} from './velocity'

/** What a gesture's handlers see at every step. */
export interface GestureFrame {
    /** The element that owns the gesture (and holds its pointer capture). */
    readonly element: HTMLElement
    readonly pointerId: number
    /** The pointer position (client px) of the latest dispatched event. */
    readonly x: number
    readonly y: number
    /** The displacement from the down position (px). */
    readonly dx: number
    readonly dy: number
    /**
     * The largest displacement reached so far (px), so an out-and-back drag
     * cannot read as a tap.
     */
    readonly distance: number
    /** The release-velocity contract's value (px/s), see `velocity.ts`. */
    readonly velocity: Velocity
}

/**
 * Why a gesture ended without `onEnd`:
 * - `'cancel'`: the browser cancelled the pointer, its input became unusable
 *   (non-finite coordinates), a handler threw, or the owner called `cancel()`;
 * - `'lost-capture'`: the element lost its pointer capture;
 * - `'blur'`: the window lost focus or the document was hidden;
 * - `'disabled'`: `disabled` became true;
 * - `'unmount'`: the element left the document, or the gesture was
 *   disconnected;
 * - `'axis'`: a touch moved across the intended axis before along it.
 */
export type GestureCancelReason =
    | 'cancel'
    | 'lost-capture'
    | 'blur'
    | 'disabled'
    | 'unmount'
    | 'axis'

export interface PointerGestureHandlers {
    /** While true, no gesture starts and a live one is cancelled. */
    readonly disabled?: boolean | undefined
    /**
     * Touch intent only: a touch must move this way before the gesture claims
     * it. CSS `touch-action` remains the browser's scroll authority.
     */
    readonly axis?: 'x' | 'y' | undefined
    /** The gesture began; return `false` to decline it. */
    onStart(frame: GestureFrame): void | false
    onMove(frame: GestureFrame): void
    /** The pointer was released; `frame.velocity` includes the up event. */
    onEnd(frame: GestureFrame): void
    onCancel(frame: GestureFrame, reason: GestureCancelReason): void
}

/**
 * Gesture ownership for one element at a time: pointer capture, the pointer
 * id, touch axis intent with its slop, cancel reasons and the release
 * velocity. It moves nothing: animation and geometry stay with the caller.
 *
 * Feed it the element's pointer events (or use `createPointerSession`, which
 * binds them). Every terminal path ends exactly once, before user code runs,
 * so a handler that re-enters (by releasing capture, say) cannot end it twice.
 */
export interface PointerGesture {
    /** Whether a gesture is live. */
    readonly active: boolean
    /** Replaces the handlers (the next event reads the new ones). */
    update(handlers: PointerGestureHandlers): void
    /**
     * A `pointerdown` on `element`. Starts a gesture for a primary button
     * press when none is live and the gesture is enabled; returns whether it
     * started.
     */
    down(event: PointerEvent, element: HTMLElement): boolean
    move(event: PointerEvent): void
    up(event: PointerEvent): void
    /** A `pointercancel`. */
    pointerCancel(event: PointerEvent): void
    /** A `lostpointercapture`. */
    lostCapture(event: PointerEvent): void
    /** Ends a live gesture with `reason` (default `'cancel'`). */
    cancel(reason?: GestureCancelReason): void
    /**
     * Listens to `view`'s `blur` and its document's `visibilitychange`: either
     * cancels a live gesture with `'blur'`. Returns the disconnect.
     */
    connect(view: Window): () => void
}

/** Touch movement (px) below which the axis intent is undecided. */
export const TOUCH_SLOP = 4

interface Live {
    readonly element: HTMLElement
    readonly id: number
    readonly pointerType: string
    /** The down position. */
    readonly x: number
    readonly y: number
    distance: number
    pendingAxis: 'x' | 'y' | null
    readonly history: VelocityEstimator
    /** The latest dispatched position: authoritative even when its timer bucket is old. */
    last: PointerSample
}

function finitePoint(event: PointerEvent): boolean {
    return (
        Number.isFinite(event.clientX) &&
        Number.isFinite(event.clientY) &&
        Number.isFinite(event.timeStamp)
    )
}

class PointerGestureController implements PointerGesture {
    private live: Live | null = null

    constructor(private handlers: PointerGestureHandlers) {}

    get active(): boolean {
        return this.live !== null
    }

    update(handlers: PointerGestureHandlers): void {
        this.handlers = handlers
    }

    cancel(reason: GestureCancelReason = 'cancel'): void {
        const live = this.live
        if (!live) return
        // Cleared before user code or releasePointerCapture, both of which can
        // synchronously re-enter a terminal event.
        this.live = null
        try {
            this.handlers.onCancel(this.frame(live), reason)
        } finally {
            this.release(live)
        }
    }

    connect(view: Window): () => void {
        const blur = (): void => this.cancel('blur')
        const hidden = (): void => {
            if (view.document.hidden) this.cancel('blur')
        }
        view.addEventListener('blur', blur)
        view.document.addEventListener('visibilitychange', hidden)
        return () => {
            view.removeEventListener('blur', blur)
            view.document.removeEventListener('visibilitychange', hidden)
        }
    }

    down(event: PointerEvent, element: HTMLElement): boolean {
        if (
            this.handlers.disabled ||
            this.live ||
            event.button !== 0 ||
            event.isPrimary === false ||
            !element.isConnected ||
            !finitePoint(event)
        )
            return false
        const at: PointerSample = {
            x: event.clientX,
            y: event.clientY,
            time: event.timeStamp,
        }
        const live: Live = {
            element,
            id: event.pointerId,
            pointerType: event.pointerType,
            x: at.x,
            y: at.y,
            distance: 0,
            pendingAxis:
                event.pointerType === 'touch'
                    ? (this.handlers.axis ?? null)
                    : null,
            history: createVelocityEstimator(),
            last: at,
        }
        this.sample(live, event)
        try {
            element.setPointerCapture(live.id)
        } catch {
            return false
        }
        this.live = live
        try {
            if (this.handlers.onStart(this.frame(live)) === false) {
                this.live = null
                this.release(live)
                return false
            }
            // Touch scrolling is not pre-empted while its direction is undecided.
            if (event.pointerType !== 'touch') event.preventDefault()
            return true
        } catch (error) {
            this.cancelAfterThrow()
            throw error
        }
    }

    move(event: PointerEvent): void {
        const live = this.owned(event)
        if (!live) return
        if (!this.sample(live, event)) {
            this.cancel('cancel')
            return
        }
        if (!this.intent(live, false)) return
        try {
            this.handlers.onMove(this.frame(live))
        } catch (error) {
            this.cancelAfterThrow()
            throw error
        }
    }

    up(event: PointerEvent): void {
        const live = this.owned(event)
        if (!live) return
        // Invalid terminal input cancels rather than committing a stale
        // position; capture still ends exactly once.
        if (!this.sample(live, event)) {
            this.cancel('cancel')
            return
        }
        if (!this.intent(live, true)) return
        this.live = null
        try {
            this.handlers.onEnd(this.frame(live))
        } finally {
            this.release(live)
        }
    }

    pointerCancel(event: PointerEvent): void {
        if (this.live?.id === event.pointerId) this.cancel('cancel')
    }

    lostCapture(event: PointerEvent): void {
        if (this.live?.id === event.pointerId) this.cancel('lost-capture')
    }

    /** The live gesture when `event` belongs to it and it may continue. */
    private owned(event: PointerEvent): Live | null {
        const live = this.live
        if (!live || live.id !== event.pointerId) return null
        if (this.handlers.disabled) {
            this.cancel('disabled')
            return null
        }
        if (!live.element.isConnected) {
            this.cancel('unmount')
            return null
        }
        return live
    }

    /**
     * Records `event` (and its coalesced events) into the live history; false
     * when the dispatched position is unusable.
     */
    private sample(live: Live, event: PointerEvent): boolean {
        if (!finitePoint(event)) return false
        const at: PointerSample = {
            x: event.clientX,
            y: event.clientY,
            time: event.timeStamp,
        }
        // Position and speed have different validity rules: a clock
        // discontinuity resets the speed, never the final position.
        if (at.time < live.last.time) live.history.reset()
        let coalesced: readonly PointerEvent[] = []
        try {
            coalesced = event.getCoalescedEvents?.() ?? []
        } catch {
            // An optional input capability; the dispatched event stays usable.
        }
        for (const e of coalesced) {
            if (
                (e.pointerId !== undefined && e.pointerId !== live.id) ||
                (e.pointerType !== undefined &&
                    e.pointerType !== live.pointerType) ||
                !finitePoint(e) ||
                e.timeStamp > at.time ||
                e.timeStamp < live.last.time
            )
                continue
            live.history.add({ x: e.clientX, y: e.clientY, time: e.timeStamp })
            this.reach(live, e.clientX, e.clientY)
        }
        live.history.add(at)
        live.last = at
        this.reach(live, at.x, at.y)
        return true
    }

    private reach(live: Live, x: number, y: number): void {
        live.distance = Math.max(
            live.distance,
            Math.hypot(x - live.x, y - live.y)
        )
    }

    /**
     * Touch axis intent: undecided below the slop; cancels with `'axis'` when
     * the cross movement wins first. Below the slop an up is a tap (true), a
     * move is still undecided (false).
     */
    private intent(live: Live, ending: boolean): boolean {
        const axis = live.pendingAxis
        if (!axis) return true
        const dx = Math.abs(live.last.x - live.x)
        const dy = Math.abs(live.last.y - live.y)
        const along = axis === 'x' ? dx : dy
        const across = axis === 'x' ? dy : dx
        if (across >= TOUCH_SLOP && across > along) {
            this.cancel('axis')
            return false
        }
        if (along >= TOUCH_SLOP) {
            live.pendingAxis = null
            return true
        }
        return ending
    }

    private frame(live: Live): GestureFrame {
        const last = live.last
        return {
            element: live.element,
            pointerId: live.id,
            x: last.x,
            y: last.y,
            dx: last.x - live.x,
            dy: last.y - live.y,
            distance: live.distance,
            velocity: live.history.velocity(),
        }
    }

    private release(live: Live): void {
        try {
            if (live.element.hasPointerCapture(live.id))
                live.element.releasePointerCapture(live.id)
        } catch {
            // Capture may already have ended when the browser cancels.
        }
    }

    /** Cancels after a handler threw, keeping the handler's error authoritative. */
    private cancelAfterThrow(): void {
        try {
            this.cancel('cancel')
        } catch {
            // Capture is released in cancel's finally; a secondary failure
            // must not replace the original one.
        }
    }
}

/** A new {@link PointerGesture} with `handlers`. */
export function createPointerGesture(
    handlers: PointerGestureHandlers
): PointerGesture {
    return new PointerGestureController(handlers)
}
