import type { PresenceEntry, PresenceKey } from './types'

function sameEntries<T>(
    a: readonly PresenceEntry<T>[],
    b: readonly PresenceEntry<T>[]
): boolean {
    return (
        a.length === b.length &&
        a.every((entry, i) => {
            const other = b[i]!
            return (
                entry.key === other.key &&
                entry.present === other.present &&
                entry.token === other.token &&
                Object.is(entry.item, other.item)
            )
        })
    )
}

/**
 * Pure keyed render-list transform.
 *
 * Present keys follow `next` order. Missing keys become exiting with a new
 * token. A returning key flips `present` back to true on its existing entry.
 * Exiting entries stay after their nearest previous predecessor, preserving
 * list position instead of jumping to the end.
 */
export function reconcilePresence<T>(
    previous: readonly PresenceEntry<T>[],
    next: Iterable<readonly [key: PresenceKey, item: T]>
): readonly PresenceEntry<T>[] {
    const incoming = new Map(next)
    const oldByKey = new Map(previous.map((entry) => [entry.key, entry]))
    const result: PresenceEntry<T>[] = []
    for (const [key, item] of incoming) {
        const token = oldByKey.get(key)?.token ?? 0
        result.push({ key, item, present: true, token })
    }

    previous.forEach((old, at) => {
        if (incoming.has(old.key)) return
        const entry = old.present
            ? { ...old, present: false, token: old.token + 1 }
            : old
        let index = 0
        for (let i = at - 1; i >= 0 && index === 0; i--) {
            const { key } = previous[i]!
            index = result.findIndex((entry) => entry.key === key) + 1
        }
        result.splice(index, 0, entry)
    })

    return sameEntries(result, previous) ? previous : result
}

/**
 * Remove an exiting entry only when both its phase and token still match.
 * A late completion from an earlier exit can never release a re-entered key.
 */
export function settlePresence<T>(
    entries: readonly PresenceEntry<T>[],
    key: PresenceKey,
    token: number
): readonly PresenceEntry<T>[] {
    const index = entries.findIndex((entry) => entry.key === key)
    if (index < 0) return entries
    const entry = entries[index]!
    if (entry.present || entry.token !== token) return entries
    return entries.filter((other) => other !== entry)
}
