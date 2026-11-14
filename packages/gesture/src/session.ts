import {
    createPointerGesture,
    type GestureCancelReason,
    type GestureFrame,
    type PointerGesture,
    type PointerGestureHandlers,
} from './gesture'

export interface PointerSessionHandlers extends PointerGestureHandlers {
    /**
     * A `keydown` on the element, with the live gesture's frame (or `null`
     * when none is live): the keyboard path of the same control, so a key can
     * act on, or `cancel()`, a drag in progress.
     */
    onKey?(event: KeyboardEvent, frame: GestureFrame | null): void
}

/** A {@link PointerGesture} bound to one element's native events. */
export interface PointerSession {
    readonly active: boolean
    /** Replaces the handlers. */
    update(handlers: PointerSessionHandlers): void
    /** Ends a live gesture with `reason` (default `'cancel'`). */
    cancel(reason?: GestureCancelReason): void
    /**
     * Removes every listener and cancels a live gesture with `'unmount'`.
     * Idempotent.
     */
    destroy(): void
}

type Listener = (event: Event) => void

class ElementPointerSession implements PointerSession {
    private handlers: PointerSessionHandlers
    /** The live gesture's latest frame, for `onKey`. */
    private frame: GestureFrame | null = null
    private readonly gesture: PointerGesture
    private readonly listeners: readonly (readonly [string, Listener])[]
    private readonly disconnect: () => void
    private destroyed = false

    constructor(
        private readonly element: HTMLElement,
        handlers: PointerSessionHandlers
    ) {
        this.handlers = handlers
        this.gesture = createPointerGesture(this.forwarding())
        const view = element.ownerDocument.defaultView
        // an element of a window-less document binds its own events only
        this.disconnect = view ? this.gesture.connect(view) : () => undefined
        const g = this.gesture
        this.listeners = [
            ['pointerdown', (e) => void g.down(e as PointerEvent, element)],
            ['pointermove', (e) => g.move(e as PointerEvent)],
            ['pointerup', (e) => g.up(e as PointerEvent)],
            ['pointercancel', (e) => g.pointerCancel(e as PointerEvent)],
            ['lostpointercapture', (e) => g.lostCapture(e as PointerEvent)],
            [
                'keydown',
                (e) =>
                    this.handlers.onKey?.(
                        e as KeyboardEvent,
                        g.active ? this.frame : null
                    ),
            ],
        ]
        for (const [type, listener] of this.listeners)
            element.addEventListener(type, listener)
    }

    get active(): boolean {
        return this.gesture.active
    }

    update(handlers: PointerSessionHandlers): void {
        this.handlers = handlers
    }

    cancel(reason?: GestureCancelReason): void {
        this.gesture.cancel(reason)
    }

    destroy(): void {
        if (this.destroyed) return
        this.destroyed = true
        for (const [type, listener] of this.listeners)
            this.element.removeEventListener(type, listener)
        this.disconnect()
        this.gesture.cancel('unmount')
    }

    /** Handlers that read the current ones and track the live frame. */
    private forwarding(): PointerGestureHandlers {
        const session = this
        return {
            get disabled() {
                return session.handlers.disabled
            },
            get axis() {
                return session.handlers.axis
            },
            onStart(frame) {
                session.frame = frame
                return session.handlers.onStart(frame)
            },
            onMove(frame) {
                session.frame = frame
                session.handlers.onMove(frame)
            },
            onEnd(frame) {
                session.frame = null
                session.handlers.onEnd(frame)
            },
            onCancel(frame, reason) {
                session.frame = null
                session.handlers.onCancel(frame, reason)
            },
        }
    }
}

/**
 * Binds a pointer gesture to `element`: its pointer events, `keydown`, and the
 * window's `blur` and the document's `visibilitychange` (both cancel with
 * `'blur'`). Framework-free; the React hook `usePointerDrag` is the same
 * gesture fed by React's events.
 */
export function createPointerSession(
    element: HTMLElement,
    handlers: PointerSessionHandlers
): PointerSession {
    return new ElementPointerSession(element, handlers)
}
