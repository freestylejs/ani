import type {
    LayoutContextValue,
    LayoutScope,
    PresenceContextValue,
} from '@freestylejs/ani-binding'
import { type Accessor, createContext, isDisposed, type Owner } from 'solid-js'

/** What the groups around a component say, which may change. */
export const LayoutContext =
    /*@__PURE__*/ createContext<Accessor<LayoutContextValue> | null>(null)

const GROUPS = /*@__PURE__*/ new WeakMap<LayoutScope, Owner>()

/** `owner` is the outermost group's, which has `scope`. */
export const ownScope = (scope: LayoutScope, owner: Owner | null): void => {
    if (owner !== null) GROUPS.set(scope, owner)
}

/** Whether the whole group of `scope` goes: no element is left to move. */
export function ends(scope: LayoutScope | null | undefined): boolean {
    const owner = scope ? GROUPS.get(scope) : undefined
    return owner !== undefined && isDisposed(owner)
}

/** What `AnimatePresence` says of the child a component is in, which changes. */
export const PresenceContext =
    /*@__PURE__*/ createContext<Accessor<PresenceContextValue> | null>(null)
