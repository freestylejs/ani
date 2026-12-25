import { onDestroy } from 'svelte'

/**
 * Owner primitive: creates the object with `factory` and disposes it when the
 * component is destroyed. Use it for timelines and groups created in the
 * component; objects that were passed in are never disposed by the bindings.
 */
export function useTimeline<T extends { dispose(): void }>(
    factory: () => T
): T {
    const owned = factory()
    onDestroy(() => owned.dispose())
    return owned
}
