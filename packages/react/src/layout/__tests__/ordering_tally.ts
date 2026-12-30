// Test-only instrumentation of the adapter ordering matrix (P2 2.B): a
// recording wrapper around the real layout group. It imports no adapter module,
// so `vi.mock` can build it while the adapter loads.

import type { LayoutDriveHandle, LayoutReport } from '@freestylejs/ani-layout'
import type {
    EngineGroup,
    EngineGroupOptions,
    EngineOptions,
} from '@freestylejs/ani-layout/adapter'

/* ───────────────────────── instrumentation ───────────────────────── */

/** What one core group saw, counted at the adapter's calls to its public API. */
export interface Tally {
    /** `capture()` calls that opened a capture (a repeat in the open capture reuses it). */
    captures: number
    /** `flush()` calls (an `update()` counts once). */
    flushes: number
    /** Flushes that ran with no open capture: the engine's capture-less flush. */
    captureLess: number
    /** A capture is open now (taken and not yet flushed). */
    open: boolean
    adds: number
    disposed: boolean
    /** Captures, flushes and adds made after `dispose()`: a call into a dead scope. */
    afterDispose: number
    /** Every call, in order, for failure messages. */
    readonly calls: string[]
}

export const tallies: Tally[] = []

/**
 * `createEngineGroup` of the real engine, wrapped so each group counts its
 * captures and flushes. The wrapper delegates every call: behaviour is the
 * engine's, only observed.
 */
export function wrapLayout<T extends { createEngineGroup: unknown }>(
    actual: T
): T {
    const create = actual.createEngineGroup as (
        options?: EngineGroupOptions
    ) => EngineGroup
    return {
        ...actual,
        createEngineGroup(options?: EngineGroupOptions): EngineGroup {
            const real = create(options)
            const tally: Tally = {
                captures: 0,
                flushes: 0,
                captureLess: 0,
                open: false,
                adds: 0,
                disposed: false,
                afterDispose: 0,
                calls: [],
            }
            tallies.push(tally)
            const live = (call: string): void => {
                tally.calls.push(call)
                if (tally.disposed) tally.afterDispose++
            }
            const capture = (): void => {
                live('capture')
                if (!tally.open) tally.captures++
                tally.open = true
            }
            const flushed = (): void => {
                tally.flushes++
                if (!tally.open) tally.captureLess++
                tally.open = false
            }
            return {
                add(element: HTMLElement, layoutOptions?: EngineOptions) {
                    tally.adds++
                    live('add')
                    return real.add(element, layoutOptions)
                },
                set(element: HTMLElement, layoutOptions: EngineOptions) {
                    real.set(element, layoutOptions)
                },
                capture() {
                    capture()
                    real.capture()
                },
                captureAdded(element: HTMLElement) {
                    tally.calls.push('captureAdded')
                    real.captureAdded(element)
                },
                flush(): Promise<LayoutReport> {
                    live('flush')
                    flushed()
                    return real.flush()
                },
                update(mutate: () => void): Promise<LayoutReport> {
                    capture()
                    live('update')
                    const report = real.update(mutate)
                    flushed()
                    return report
                },
                take(element: HTMLElement): LayoutDriveHandle {
                    return real.take(element)
                },
                finish() {
                    real.finish()
                },
                dispose() {
                    tally.calls.push('dispose')
                    tally.disposed = true
                    real.dispose()
                },
                get disposed() {
                    return real.disposed
                },
                get stats() {
                    return real.stats
                },
            }
        },
    }
}
