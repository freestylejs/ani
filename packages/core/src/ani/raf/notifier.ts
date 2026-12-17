// Ordered RAF listener notification shared by timeline/group; depends only on raf/shared.
import { MAX_REENTRY, reportAsync } from './shared'

type Listener<P> = (payload: P) => void
// Slots: listeners, per-listener re-entry depth, invalidation epoch. The Set
// is created by the first `addNotifier` and the Map by the first emit, so an
// owner nobody listens to holds neither (an emit needs a listener).
export type Notifier<P> = [
    listeners: Set<Listener<P>> | null,
    running: Map<Listener<P>, number> | null,
    epoch: number,
]

export function createNotifier<P>(): Notifier<P> {
    return [null, null, 0]
}

export function notifierSize<P>(notifier: Notifier<P>): number {
    const listeners = notifier[0]
    return listeners === null ? 0 : listeners.size
}

export function addNotifier<P>(
    notifier: Notifier<P>,
    listener: Listener<P>
): () => void {
    // created once and never replaced: `clearNotifier` empties it, so an
    // unsubscribe from before a clear still deletes from the one Set
    const listeners = (notifier[0] ??= new Set())
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

export function clearNotifier<P>(notifier: Notifier<P>): void {
    notifier[0]?.clear()
}

export function invalidateNotifier<P>(notifier: Notifier<P>): void {
    notifier[2]++
}

export function emitNotifier<P>(notifier: Notifier<P>, payload: P): void {
    const listeners = notifier[0]
    if (listeners === null) return
    const running = (notifier[1] ??= new Map())
    const epoch = notifier[2]
    for (const listener of listeners) {
        if (epoch !== notifier[2]) return
        const depth = running.get(listener) ?? 0
        if (depth >= MAX_REENTRY) continue
        running.set(listener, depth + 1)
        try {
            listener(payload)
        } catch (error) {
            reportAsync(error)
        } finally {
            if (depth === 0) running.delete(listener)
            else running.set(listener, depth)
        }
    }
}
