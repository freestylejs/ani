import {
    type DependencyList,
    useEffect,
    useInsertionEffect,
    useLayoutEffect,
    useState,
} from 'react'

// `useLayoutEffect` warns during SSR (React 18); effects never run there anyway.
export const useIsoLayoutEffect =
    typeof window === 'undefined' ? useEffect : useLayoutEffect

/** Runs before the refs of the commit are given. */
export const useIsoInsertionEffect =
    typeof window === 'undefined' ? useEffect : useInsertionEffect

/**
 * One render's object. A ref callback created in this render tests `disposed`
 * for its own object: on a reveal React attaches refs before this hook's
 * layout effect publishes `owner.current`, so the committed slot can still be
 * the disposed one.
 */
export interface OwnedSlot<T> {
    readonly value: T
    readonly deps: DependencyList
    readonly owner: Owner<T>
    disposed: boolean
}

/** What every slot of one hook shares: one state in place of a ref each, which a render pays for. */
interface Owner<T> {
    /** The committed slot, for event handlers that must reach the live object. */
    current: OwnedSlot<T>
    /** A disposal that the next effect setup of the same hook may still cancel. */
    pending: { readonly slot: OwnedSlot<T> } | undefined
}

function sameDeps(a: DependencyList, b: DependencyList): boolean {
    if (a === b) return true
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
        if (!Object.is(a[i], b[i])) return false
    }
    return true
}

function disposeSlot<T extends { dispose(): void }>(slot: OwnedSlot<T>): void {
    if (slot.disposed) return
    slot.disposed = true
    slot.value.dispose()
}

const NO_DEPS: DependencyList = []

const slotOf = <T>(
    factory: () => T,
    deps: DependencyList,
    owner: Owner<T>
): OwnedSlot<T> => ({ value: factory(), deps, owner, disposed: false })

/**
 * Owns one disposable object per committed dependency list.
 *
 * Lifecycle (the commit decides, never a render):
 * - Render candidates belong to React state, not to a ref shared with the
 *   committed fiber, so a suspended or abandoned render cannot replace or
 *   dispose the live owner. Factories must be pure, discard-safe
 *   constructors: acquire external resources or start execution only in
 *   effects, ref callbacks or events.
 * - An effect cleanup does not dispose: it schedules the disposal for one
 *   microtask. A synchronous reconnect of the same slot (StrictMode's effect
 *   replay) cancels it, so the instance, its state and its identity survive.
 * - A dependency change disposes the previous committed object synchronously,
 *   in the new slot's effect setup.
 * - An unmount, or a hide (Suspense, `<Activity>`) that outlasts the
 *   microtask, disposes the object. A reveal then re-creates it from the
 *   factory (correct, not identity-preserving).
 */
export function useOwned<T extends { dispose(): void }>(
    factory: () => T,
    deps: DependencyList = NO_DEPS
): OwnedSlot<T> {
    let [slot, setSlot] = useState(() => {
        const owner = {} as Owner<T>
        return (owner.current = slotOf(factory, deps, owner))
    })
    const { owner } = slot

    if (slot.disposed || !sameDeps(slot.deps, deps)) {
        slot = slotOf(factory, deps, owner)
        // Conditional render-state adjustment is local to this work-in-progress
        // render. React retries before committing children; it rolls this state
        // back if the render is abandoned. No committed resource is disposed here.
        setSlot(slot)
    }

    useIsoLayoutEffect(() => {
        const previous = owner.pending
        owner.pending = undefined
        // the same slot reconnects (replay): keep it; another one replaced it
        if (previous !== undefined && previous.slot !== slot)
            disposeSlot(previous.slot)
        if (slot.disposed) {
            // Revealed after a hide that outlasted the microtask: re-create,
            // then rebind through the following render.
            setSlot((owner.current = slotOf(factory, deps, owner)))
            return undefined
        }
        owner.current = slot
        return () => {
            const disposal = { slot }
            owner.pending = disposal
            queueMicrotask(() => {
                if (owner.pending !== disposal) return
                owner.pending = undefined
                disposeSlot(slot)
            })
        }
    }, [slot])

    return slot
}
