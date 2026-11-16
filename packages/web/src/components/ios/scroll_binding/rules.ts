/**
 * The native scroller binding's pure rules (ARCHITECTURE.md G-7.5): what a
 * `scroll` event means, which keys scroll natively, and how a model offset
 * becomes a `scrollTop` plus an overscroll. No DOM.
 */

/**
 * The largest difference (CSS px) between the `scrollTop` read in a `scroll`
 * event and the last written value that is still the binding's own echo.
 * Engines snap a written `scrollTop` to whole CSS px (rounded in Chromium,
 * truncated in WebKit), so the read-back differs by less than 1 px and strict
 * equality would take the binding's own writes for external scrolls.
 * A constant of the reference binding, not a package export (D-G35).
 */
export const SCROLL_ECHO_PX = 1

/**
 * Whether a `scroll` event's `scrollTop` is an external scroll: more than
 * `echoPx` from the last written value. Always compared against the last
 * write, never an earlier read, so rounding cannot accumulate. With no write
 * yet, any position is external.
 */
export function isExternalScroll(
    read: number,
    lastWrite: number | null,
    echoPx: number = SCROLL_ECHO_PX
): boolean {
    return lastWrite === null || Math.abs(read - lastWrite) > echoPx
}

/** The keys that scroll a focused scroller natively (G-7.5). */
const SCROLL_KEYS: ReadonlySet<string> = new Set([
    'ArrowUp',
    'ArrowDown',
    'ArrowLeft',
    'ArrowRight',
    'PageUp',
    'PageDown',
    'Home',
    'End',
    ' ',
    'Spacebar',
])

/** Whether a `keydown` of `key` on the scroller is a native scroll (it stops momentum at once). */
export function isScrollKey(key: string): boolean {
    return SCROLL_KEYS.has(key)
}

/** A model offset as the DOM shows it. */
export interface ScrollPlacement {
    /** The `scrollTop` to write, within `[0, max]`, so the engine never clamps a write itself. */
    readonly scrollTop: number
    /** The offset past `[0, max]` (negative above the top): a transform, never `scrollTop`. */
    readonly overscroll: number
}

/** Splits `offset` into the clamped `scrollTop` and the overscroll past `[0, max]`. */
export function placeScroll(offset: number, max: number): ScrollPlacement {
    const scrollTop = Math.min(Math.max(offset, 0), Math.max(max, 0))
    return { scrollTop, overscroll: offset - scrollTop }
}
