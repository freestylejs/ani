import { appendOwn } from '~/utils/array'

/**
 * The bindings of one timeline: an insertion-ordered list of entries with
 * the iteration semantics of the `Set` it replaces, without a `Set`'s hash
 * table. Every entry is a fresh object (each `bind()` creates one), so `add`
 * never meets an entry already held, and what `Set.add` would deduplicate
 * never arises.
 *
 * One entry is held directly, more in an array. While a `forEach` runs, a
 * deleted entry leaves a `null` hole (the iteration skips it, as a `Set`
 * iterator skips a deleted entry it has not reached), an added entry is
 * appended (the iteration visits it, as a `Set` iterator does, after a
 * `clear` too), and the holes are compacted once the outermost `forEach`
 * returns. The array is only read below its length, gains entries by
 * definition (`appendOwn`) and is shifted in place, so it reaches nothing
 * user code put on `Array.prototype` (an index, `constructor`), as the
 * `Set` did not.
 *
 * Only for a `#private` field: through a reactive proxy (a Vue
 * `reactive()`) its fields read as wrappers, where a `Set`'s collection
 * handlers keep the raw entries.
 */
export class Bindings<B extends object> {
    list: B | (B | null)[] | null = null
    size = 0
    // `forEach` calls in progress (re-entrant through user code)
    depth = 0

    add(entry: B): void {
        const list = this.list
        if (list === null) this.list = this.depth > 0 ? [entry] : entry
        else if (Array.isArray(list)) appendOwn(list, entry)
        else this.list = [list, entry]
        this.size++
    }

    /** Removes `entry`; whether it was held, as `Set.prototype.delete`. */
    delete(entry: B): boolean {
        const list = this.list
        if (list === null) return false
        if (!Array.isArray(list)) {
            if (list !== entry) return false
            this.list = this.depth > 0 ? [null] : null
            this.size--
            return true
        }
        const at = list.indexOf(entry)
        if (at === -1) return false
        this.size--
        if (this.depth > 0) list[at] = null
        else {
            for (let i = at + 1; i < list.length; i++) list[i - 1] = list[i]!
            list.length--
            this.compact()
        }
        return true
    }

    clear(): void {
        const list = this.list
        this.size = 0
        if (list === null) return
        if (this.depth === 0) this.list = null
        else if (Array.isArray(list)) list.fill(null)
        else this.list = [null]
    }

    /**
     * Calls `fn(owner, entry, arg)` for each entry, in insertion order, with
     * the semantics of a `for...of` over a `Set` (see the class). `fn` must
     * not throw: an exception leaves the iteration, as it would leave the
     * loop, and the holes are still compacted.
     */
    forEach<T, A>(
        fn: (owner: T, entry: B, arg: A) => void,
        owner: T,
        arg: A
    ): void {
        let list = this.list
        if (list === null) return
        this.depth++
        try {
            let start = 0
            if (!Array.isArray(list)) {
                fn(owner, list, arg)
                list = this.list
                // an array now: the entry first, then what was added
                if (!Array.isArray(list)) return
                start = 1
            }
            for (let i = start; i < list.length; i++) {
                const entry = list[i]
                if (entry !== null) fn(owner, entry!, arg)
            }
        } finally {
            if (--this.depth === 0) this.compact()
        }
    }

    /** Drops the holes: one entry is held directly, none as `null`. */
    /** Leaves a pass that called `enter`: compacts once none is in progress. */
    leave(): void {
        if (--this.depth === 0) this.compact()
    }

    private compact(): void {
        const list = this.list
        if (!Array.isArray(list)) return
        let n = 0
        for (let i = 0; i < list.length; i++) {
            const entry = list[i]
            if (entry !== null) list[n++] = entry!
        }
        if (n === 0) this.list = null
        else if (n === 1) this.list = list[0]!
        else list.length = n
    }
}
