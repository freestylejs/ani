/** The links as a binding sees them: nothing of the engine is part of what this package promises. */
import type { Core } from './core'
import { type Asked, type ComponentLink, Link as LinkOfValue } from './link'
import { ListLink as LinkOfList } from './link_list'
import * as watch from './link_watch'
import type { Drawing } from './look'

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
) => Drawing = watch.styleNow as never

/** Where the items of a list go by what the component is about to say. */
export const askItems: (link: ComponentLink, said: object) => Asked =
    watch.askItems as never

/** Whether elements of a list came or went since it was asked where its items go. */
export const behind: (link: ComponentLink) => boolean = watch.behind as never

/** Counts how often what the functions of a component read has changed what they draw. */
export const watchLooks: (
    link: ComponentLink,
    asks: () => void
) => (said?: object) => number = watch.watchLooks as never

const STYLE = /*@__PURE__*/ Symbol()
/** One getter for every value: with one each, no two would be alike to the engine that runs them. */
const STYLED = {
    get(this: { [STYLE]: () => unknown }): unknown {
        return this[STYLE]()
    },
}

/** The elements of a value show what it last drew, whatever was written there since. */
export function drawnAgain(value: object): void {
    ;(value as Core).again()
}

/** Gives a value the `style` an element has now, asked for each time it is read. */
export function styled(value: object, style: () => unknown): void {
    ;(value as { [STYLE]: unknown })[STYLE] = style
    Object.defineProperty(value, 'style', STYLED)
}
