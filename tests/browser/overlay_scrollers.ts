import type { BrowserContext } from 'playwright'

/**
 * Keeps a page alive until the overlay scrollbar a real wheel showed has
 * hidden again, in Playwright's WebKit on macOS.
 *
 * A real wheel (`page.mouse.wheel`) scrolls an overflow area through the UI
 * process's scrolling tree, which shows the native overlay scrollbar and arms
 * AppKit's hide timer (`-[NSScrollerImpPair _beginHideOverlayScrollers]`).
 * If the page is closed before that timer fires, the timer calls
 * `ScrollerMac::visibilityChanged` →
 * `ScrollingTreeScrollingNode::scrollbarVisibilityDidChange` on the destroyed
 * scrolling node: a null dereference that kills the whole browser process
 * (SIGSEGV, exit 139), so every later case fails with "browser has been
 * closed". This is a WebKit engine defect (Playwright 1.55, webkit-2203).
 *
 * Measured with `.trace/ani-native-execution/webkit_crash/repro.mjs`: closing
 * 200 or 400 ms after a real wheel crashed in the archived sweep, while 0 ms
 * and 600 ms or later did not; the boundary is timing-dependent, not fixed. The
 * stack shows a null dereference after teardown; the exact lifetime defect
 * inside WebKit is a diagnosis, not traced. Programmatic
 * scroll, keyboard scroll, hovering the scrollbar and touch taps never arm the
 * timer. Real wheels enter the suite only through the runner's `aniWheel`
 * binding, so that binding reports them here and the runner waits out the
 * window before it closes the context. Cases without a wheel close at once.
 */
export class OverlayScrollerTeardown {
    /** Over three times the longest delay that crashed, and as long as the longest delay tried. */
    static readonly HIDE_WINDOW_MS = 1500

    readonly #applies: boolean
    #lastWheel = Number.NEGATIVE_INFINITY

    constructor(context: BrowserContext) {
        this.#applies =
            context.browser()?.browserType().name() === 'webkit' &&
            process.platform === 'darwin'
    }

    /** A real wheel was dispatched to the page (after it was delivered). */
    wheeled(): void {
        this.#lastWheel = performance.now()
    }

    /** Resolves once closing the page can no longer race the hide timer. */
    async beforeClose(): Promise<void> {
        if (!this.#applies) return
        const left =
            this.#lastWheel +
            OverlayScrollerTeardown.HIDE_WINDOW_MS -
            performance.now()
        if (left > 0) await new Promise((resolve) => setTimeout(resolve, left))
    }
}
