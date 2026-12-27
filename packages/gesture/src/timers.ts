import { Dispatch } from './dispatch'
import type { Timers } from './types'

/**
 * The platform timers: `performance.now()` (the time base of `timeStamp`) and
 * the global timers, looked up at call time so importing touches no global
 * (G-3.5) and fake timers in tests apply.
 */
export const PLATFORM_TIMERS: Timers = /*@__PURE__*/ Object.freeze({
    now: () => globalThis.performance.now(),
    setTimeout: (callback: () => void, ms: number): unknown =>
        globalThis.setTimeout(callback, ms),
    clearTimeout: (handle: unknown): void =>
        globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
})

/** One wait of a recognizer: its duration option on its `timers`. */
export class Timeout {
    private pending: { readonly source: Timers; handle: unknown } | null = null

    /** Runs `callback` in `seconds`, converted to ms here only (G-1.5). */
    start(source: Timers, seconds: number, callback: () => void): void {
        const pending = { source, handle: undefined as unknown }
        this.pending = pending
        pending.handle = source.setTimeout(() => {
            // it may have been queued already when it was cleared
            if (this.pending !== pending) return
            this.pending = null
            Dispatch.run(callback)
        }, seconds * 1000)
    }

    clear(): void {
        const pending = this.pending
        this.pending = null
        pending?.source.clearTimeout(pending.handle)
    }
}
