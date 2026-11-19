/**
 * Timers in one structural shape across Ani (ARCHITECTURE C-2.4): identical to
 * `@freestylejs/ani-gesture`'s `Timers`, so either package accepts the other's
 * supplier with no import. `now()` and `ms` are milliseconds (the platform's
 * timestamp domain).
 */
export interface Timers {
    now(): number
    setTimeout(callback: () => void, ms: number): unknown
    clearTimeout(handle: unknown): void
}
