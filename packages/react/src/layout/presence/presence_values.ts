import type {
    PresenceContextValue,
    PresenceList,
} from '@freestylejs/ani-binding'
import type { PresenceEntry, PresenceKey } from '@freestylejs/ani-layout'
import type { ReactNode } from 'react'

/**
 * The one store of the `PresenceContext` value of each child of an
 * `AnimatePresence`. A value is kept per key while everything it carries
 * holds, so a render that changes nothing for a child hands it the same
 * value: React then re-renders no consumer of that child, and a memoized
 * child is skipped. A value is rebuilt when its entry's token or presence, or
 * `willEnter`, `popLayout` or `custom` changes; its callbacks read the key
 * and token it was built with, so a kept value acts on the same exit.
 *
 * A render takes the values of the children it renders; at the next `begin`
 * the values it did not take are dropped, so the store holds the rendered
 * children only. The two maps are swapped, never reallocated. A value is
 * reused only while it equals the one a render would build, so a render that
 * React throws away can cost a rebuilt value, never a wrong one.
 */
export class PresenceValues {
    readonly #list: Pick<PresenceList<ReactNode>, 'contextOf'>
    #taken = new Map<PresenceKey, PresenceContextValue>()
    #kept = new Map<PresenceKey, PresenceContextValue>()

    constructor(list: Pick<PresenceList<ReactNode>, 'contextOf'>) {
        this.#list = list
    }

    /** Starts a render: the values the previous render took can be taken again. */
    begin(): void {
        const kept = this.#taken
        this.#taken = this.#kept
        this.#taken.clear()
        this.#kept = kept
    }

    /** The context value of `entry` in this render. */
    take(
        entry: PresenceEntry<ReactNode>,
        willEnter: boolean,
        popLayout: boolean,
        custom: unknown
    ): PresenceContextValue {
        const kept = this.#kept.get(entry.key)
        const value =
            kept !== undefined &&
            kept.token === entry.token &&
            kept.present === entry.present &&
            kept.willEnter === willEnter &&
            kept.popLayout === popLayout &&
            Object.is(kept.custom, custom)
                ? kept
                : this.#list.contextOf(entry, willEnter, popLayout, custom)
        this.#taken.set(entry.key, value)
        return value
    }
}
