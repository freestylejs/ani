import {
    type DependencyList,
    type RefObject,
    useEffect,
    useInsertionEffect,
    useLayoutEffect,
    useRef,
    useState,
} from 'react'

// `useLayoutEffect` warns during SSR (React 18); effects never run there anyway.
export const useIsoLayoutEffect =
    typeof window === 'undefined' ? useEffect : useLayoutEffect

/** Runs before the refs of the commit are given. */
export const useIsoInsertionEffect =
    typeof window === 'undefined' ? useEffect : useInsertionEffect

export interface OwnedSlot<T> {
    readonly value: T
    readonly deps: DependencyList
    disposed: boolean
}

/** A disposal that the next effect setup of the same hook may still cancel. */
interface PendingDisposal<T> {
    readonly slot: OwnedSlot<T>
    cancelled: boolean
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
export interface Owned<T> {
    /** This render's object. */
    readonly value: T
    /**
     * This render's slot. A ref callback created in this render tests
     * `slot.disposed` for its own object: on a reveal React attaches refs
     * before this hook's layout effect publishes `committed`, so the
     * committed slot can still be the disposed one.
     */
    readonly slot: OwnedSlot<T>
    /** The committed slot, for event handlers that must reach the live object. */
    readonly committed: RefObject<OwnedSlot<T>>
}

const NO_DEPS: DependencyList = []

export function useOwned<T extends { dispose(): void }>(
    factory: () => T,
    deps: DependencyList = NO_DEPS
): Owned<T> {
    const create = (): OwnedSlot<T> => ({
        value: factory(),
        deps,
        disposed: false,
    })
    let [slot, setSlot] = useState(create)
    const committed = useRef(slot)
    const pending = useRef<PendingDisposal<T> | null>(null)

    if (slot.disposed || !sameDeps(slot.deps, deps)) {
        slot = create()
        // Conditional render-state adjustment is local to this work-in-progress
        // render. React retries before committing children; it rolls this state
        // back if the render is abandoned. No committed resource is disposed here.
        setSlot(slot)
    }

    useIsoLayoutEffect(() => {
        const previous = pending.current
        pending.current = null
        if (previous !== null) {
            // the same slot reconnects (replay): keep it; another one replaced it
            previous.cancelled = true
            if (previous.slot !== slot) disposeSlot(previous.slot)
        }
        if (slot.disposed) {
            // Revealed after a hide that outlasted the microtask: re-create,
            // then rebind through the following render.
            const replacement = create()
            committed.current = replacement
            setSlot(replacement)
            return undefined
        }
        committed.current = slot
        return () => {
            const disposal: PendingDisposal<T> = { slot, cancelled: false }
            pending.current = disposal
            queueMicrotask(() => {
                if (disposal.cancelled) return
                if (pending.current === disposal) pending.current = null
                disposeSlot(slot)
            })
        }
    }, [slot])

    return { value: slot.value, slot, committed }
}
