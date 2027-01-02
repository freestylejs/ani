/**
 * The one-shot click canceller after a drag (G-5.6), UIKit's
 * `cancelsTouchesInView` for the web.
 */
import { PLATFORM_TIMERS } from '../timers'

/** How long an armed canceller waits for the click (ms). */
export const CLICK_CANCEL_MS = 300

export class ClickCanceller {
    private elements: readonly Element[] | null = null
    private timer: unknown = null
    private readonly onClick = (event: MouseEvent): void => {
        const elements = this.elements
        if (!elements || event.detail <= 0) return
        const path = event.composedPath()
        const at = path[0] as Node
        // a press that leaves the element clicks, in WebKit, what holds both
        // it and where it ends
        if (
            !elements.some((one) => path.includes(one) || at.contains(one))
        )
            return
        event.preventDefault()
        event.stopImmediatePropagation()
        this.disarm()
    }

    constructor(private readonly document: Document) {}

    /** Arms for the participant elements of a recognizer that dragged. */
    arm(elements: readonly Element[]): void {
        this.disarm()
        this.elements = elements
        this.document.addEventListener('click', this.onClick, true)
        this.timer = PLATFORM_TIMERS.setTimeout(
            () => this.disarm(),
            CLICK_CANCEL_MS
        )
    }

    disarm(): void {
        if (!this.elements) return
        this.elements = null
        this.document.removeEventListener('click', this.onClick, true)
        PLATFORM_TIMERS.clearTimeout(this.timer)
        this.timer = null
    }
}
