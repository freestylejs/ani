/** What only a framework needs that watches what a function reads, or writes a style again with every change. */
import { type Asked, type Link, lookOf, type Said } from './link'
import type { ListLink, SaidOfList } from './link_list'
import type { Drawing } from './look'
import { same } from './node'
import { draw, type View, viewsOf } from './views'

/** The style an element has now. */
export function styleNow(link: Link, index = 0, name?: string): Drawing {
    const { core } = link
    core.sync()
    const item = core.items[index]
    return item === undefined
        ? link.style(index, name)
        : lookOf(item, link.face(name).drawer, index)
}

/** Where the items go by what the component is about to say, for whoever watches what that reads. */
export function askItems(link: ListLink, said: SaidOfList): Asked {
    const { count } = link
    link.count = said.count
    try {
        return link.ask(said.to)
    } finally {
        link.count = count
    }
}

/** Whether elements of a list came or went since it was asked where its items go. */
export const behind = (link: ListLink): boolean =>
    link.counts !== link.asked.count

/**
 * Watches what the functions read that draw a value. `changed()` reads it, and
 * counts how often it has changed what they draw: ask again whenever that may
 * be, or `asks` says that the items are, or go, somewhere else, and draw them
 * anew when it counts one more. `said` is what the component is about to say.
 */
export function watchLooks(
    link: Link,
    asks: () => void
): (said?: Said) => number {
    const { core } = link
    let views: readonly View[] = []
    let looks: readonly unknown[] = []
    let changes = 0
    let asking = false
    core.heard = () => {
        // one that moves what it draws is no reason to ask it again
        if (!asking && !core.disposed) asks()
    }
    return (next) => {
        const said = next ?? link.said
        // items the component is about to let go are not drawn
        const { count = Infinity } = (next ?? {}) as { readonly count?: number }
        const length = Math.min(core.items.length, count)
        asking = true
        if (
            views.every(({ index }) => index < length) &&
            !same(draw(said, views, same), looks)
        )
            changes++
        views = viewsOf(core, length)
        looks = draw(said, views, same)
        asking = false
        return changes
    }
}
