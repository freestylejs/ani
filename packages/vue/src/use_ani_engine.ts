import { onDispose } from './element'

/**
 * Owns a frame engine of your own, or anything else with a `dispose()`: made
 * once, disposed with the scope of the component. Outside of a scope the
 * caller disposes it.
 */
export function useAniEngine<T extends { dispose(): void }>(
    create: () => T
): T {
    const owned = create()
    onDispose(() => owned.dispose())
    return owned
}
