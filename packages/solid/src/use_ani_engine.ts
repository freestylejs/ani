import { type Accessor, createMemo, untrack } from 'solid-js'
import { ownAtEnd } from './reading'

const sameDeps = (a: unknown, b: unknown): boolean =>
    Array.isArray(a) && Array.isArray(b)
        ? a.length === b.length && a.every((dep, i) => Object.is(dep, b[i]))
        : Object.is(a, b)

/**
 * Owns a frame engine of your own, or anything else with a `dispose()`: made
 * once, and disposed with the component. With `deps`, it is made again
 * whenever they say something else, and what comes back says the one there is.
 */
export function useAniEngine<T extends { dispose(): void }>(create: () => T): T
export function useAniEngine<T extends { dispose(): void }>(
    create: () => T,
    deps: Accessor<unknown>
): Accessor<T>
export function useAniEngine<T extends { dispose(): void }>(
    create: () => T,
    deps?: Accessor<unknown>
): T | Accessor<T> {
    const make = (): T => {
        const made = untrack(create)
        ownAtEnd(made)
        return made
    }
    if (deps === undefined) return make()
    const said = createMemo(deps, { equals: sameDeps })
    return createMemo(() => {
        said()
        return make()
    })
}
