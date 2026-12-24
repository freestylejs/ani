import type { DependencyList } from 'react'
import { useOwned } from '../ani/owned'

/**
 * Owns a frame engine of your own, or anything else with a `dispose()`: made
 * once, and again when `deps` change; disposed with the component.
 *
 * `create` may run in a render React throws away: it makes the engine, and
 * starts nothing.
 */
export function useAniEngine<T extends { dispose(): void }>(
    create: () => T,
    deps: DependencyList = []
): T {
    return useOwned(create, deps).value
}
