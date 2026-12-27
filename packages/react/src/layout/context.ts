import type {
    LayoutContextValue,
    PresenceContextValue,
} from '@freestylejs/ani-binding'
import { createContext } from 'react'

export const LayoutContext = createContext<LayoutContextValue | null>(null)

export const PresenceContext = createContext<PresenceContextValue | null>(null)
