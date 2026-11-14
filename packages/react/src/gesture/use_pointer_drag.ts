import {
    createPointerGesture,
    type PointerGesture,
    type PointerGestureHandlers,
} from '@freestylejs/ani-gesture'
import {
    type PointerEvent as ReactPointerEvent,
    useEffect,
    useState,
} from 'react'

/** The props and controls `usePointerDrag` returns; spread the handlers on the element. */
export interface PointerDragBindings {
    /** Whether a drag is live. */
    active(): boolean
    /** Ends a live drag with `'cancel'`. */
    cancel(): void
    onPointerDown(event: ReactPointerEvent<HTMLElement>): void
    onPointerMove(event: ReactPointerEvent<HTMLElement>): void
    onPointerUp(event: ReactPointerEvent<HTMLElement>): void
    onPointerCancel(event: ReactPointerEvent<HTMLElement>): void
    onLostPointerCapture(event: ReactPointerEvent<HTMLElement>): void
}

function bindings(gesture: PointerGesture): PointerDragBindings {
    return {
        active: () => gesture.active,
        cancel: () => gesture.cancel('cancel'),
        onPointerDown(event) {
            gesture.down(event.nativeEvent, event.currentTarget)
        },
        onPointerMove(event) {
            gesture.move(event.nativeEvent)
        },
        onPointerUp(event) {
            gesture.up(event.nativeEvent)
        },
        onPointerCancel(event) {
            gesture.pointerCancel(event.nativeEvent)
        },
        onLostPointerCapture(event) {
            gesture.lostCapture(event.nativeEvent)
        },
    }
}

/**
 * Pointer-gesture ownership for one element (`@freestylejs/ani-gesture`): the
 * handlers always read the latest render's callbacks; the returned bindings
 * are stable. A live drag is cancelled with `'disabled'` when `disabled`
 * becomes true, with `'blur'` when the window blurs or the page is hidden, and
 * with `'unmount'` when the component unmounts. It moves nothing: animation
 * and geometry stay with Ani.
 */
export function usePointerDrag(
    handlers: PointerGestureHandlers
): PointerDragBindings {
    const [gesture] = useState(() => createPointerGesture(handlers))
    const [bound] = useState(() => bindings(gesture))
    gesture.update(handlers)
    useEffect(() => {
        const disconnect = gesture.connect(window)
        return () => {
            disconnect()
            gesture.cancel('unmount')
        }
    }, [gesture])
    useEffect(() => {
        if (handlers.disabled) gesture.cancel('disabled')
    }, [gesture, handlers.disabled])
    return bound
}
