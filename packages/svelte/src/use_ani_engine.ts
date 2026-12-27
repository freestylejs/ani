import { onDestroy } from 'svelte'

/**
 * Owns a frame engine of your own, or anything else with a `dispose()`: made
 * once, disposed when the component is destroyed.
 */
export function useAniEngine<T extends { dispose(): void }>(
    create: () => T
): T {
    const owned = create()
    onDestroy(() => owned.dispose())
    return owned
}
