/** The links as a binding sees them: nothing of the engine is part of what this package promises. */
import { type ComponentLink, Link as LinkOfValue } from './link'
import { ListLink as LinkOfList } from './link_list'
import * as watch from './link_watch'
import type { Style } from './look'

type Linking = new (
    value: unknown,
    said: object,
    /** The application may change what it said in place: a proxy that is watched. */
    live?: boolean
) => ComponentLink

/** What a component says of a value. */
export const Link: Linking = LinkOfValue
/** What a component says of a list. */
export const ListLink: Linking = LinkOfList

/** The style an element has now. */
export const styleNow: (
    link: ComponentLink,
    index?: number,
    name?: string
) => Style = watch.styleNow as never

/** Counts how often what the functions of a component read has changed what they draw. */
export const watchLooks: (
    link: ComponentLink,
    asks: () => void
) => () => number = watch.watchLooks as never
