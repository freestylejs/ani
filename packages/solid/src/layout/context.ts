import type {
    LayoutContextValue,
    PresenceContextValue,
} from '@freestylejs/ani-binding'
import { type Accessor, createContext } from 'solid-js'

/** What the groups around a component say, which may change. */
export const LayoutContext =
    /*@__PURE__*/ createContext<Accessor<LayoutContextValue> | null>(null)

/** What `AnimatePresence` says of the child a component is in, which changes. */
export const PresenceContext =
    /*@__PURE__*/ createContext<Accessor<PresenceContextValue> | null>(null)
