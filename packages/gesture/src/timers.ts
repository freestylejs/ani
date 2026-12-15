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
