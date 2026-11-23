// Ordered RAF listener notification shared by timeline/group; depends only on raf/shared.
import { MAX_REENTRY, reportAsync } from './shared'

type Listener<P> = (payload: P) => void
// Slots: listeners, per-listener re-entry depth, invalidation epoch.
type Notifier<P> = [
    listeners: Set<Listener<P>>,
    running: Map<Listener<P>, number>,
    epoch: number,
]

export function createNotifier<P>(): Notifier<P> {
    return [new Set(), new Map(), 0]
}

export function notifierSize<P>(notifier: Notifier<P>): number {
    return notifier[0].size
}

export function addNotifier<P>(
    notifier: Notifier<P>,
    listener: Listener<P>
): () => void {
    const listeners = notifier[0]
    listeners.add(listener)
    return () => {
        listeners.delete(listener)
    }
}

export function clearNotifier<P>(notifier: Notifier<P>): void {
    notifier[0].clear()
}

export function invalidateNotifier<P>(notifier: Notifier<P>): void {
    notifier[2]++
}

export function emitNotifier<P>(notifier: Notifier<P>, payload: P): void {
    const listeners = notifier[0]
    const running = notifier[1]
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
