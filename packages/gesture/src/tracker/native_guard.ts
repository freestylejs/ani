/**
 * Cancels `contextmenu` and `selectstart` inside an element while a touch or
 * pen LongPress press is live on it (G-5.8). Listening only while needed.
 */
export class NativeUiGuard {
    private readonly counts = new Map<Element, number>()
    private readonly onEvent = (event: Event): void => {
        const path = event.composedPath()
        for (const element of this.counts.keys())
            if (path.includes(element)) {
                event.preventDefault()
                return
            }
    }

    constructor(private readonly document: Document) {}

    hold(element: Element): void {
        const count = this.counts.get(element) ?? 0
        this.counts.set(element, count + 1)
        if (this.counts.size === 1 && count === 0) {
            this.document.addEventListener('contextmenu', this.onEvent, true)
            this.document.addEventListener('selectstart', this.onEvent, true)
        }
    }

    release(element: Element): void {
        const count = this.counts.get(element)
        if (count === undefined) return
        if (count > 1) {
            this.counts.set(element, count - 1)
            return
        }
        this.counts.delete(element)
        if (this.counts.size === 0) {
            this.document.removeEventListener('contextmenu', this.onEvent, true)
            this.document.removeEventListener('selectstart', this.onEvent, true)
        }
    }
}
