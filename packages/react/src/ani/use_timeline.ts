import type { DependencyList } from 'react'
import { useOwned } from './owned'

/**
 * Owns a committed inert object (a timeline, group or follower). Only a
 * committed dependency change replaces it; abandoned renders cannot reset it.
 * Disposes the committed instance on a dependency change (synchronously) and
 * on unmount (one microtask later). StrictMode's synchronous effect replay keeps
 * the same instance; a hide that outlasts a microtask disposes it and the
 * reveal re-creates it (see `owned.ts`).
 *
 * @param factory - Pure, discard-safe constructor. React may discard a render
 * candidate without disposal. Do not start playback or acquire external
 * resources here; activate the object in a ref callback, effect or event.
 * @param deps - Dependencies that replace the object when they change.
 */
export function useTimeline<T extends { dispose(): void }>(
    factory: () => T,
    deps: DependencyList = []
): T {
    return useOwned(factory, deps).value
}
