import type { PresenceEntry, PresenceKey } from '@freestylejs/ani-layout'
import { settlePresence } from '@freestylejs/ani-layout/adapter'

interface ExitBindings<T> {
    entries(): readonly PresenceEntry<T>[]
    commit(next: readonly PresenceEntry<T>[]): void
    forget(key: PresenceKey): void
    onExitComplete(key: PresenceKey): void
}

export class ExitRegistry<T> {
    readonly #bindings: ExitBindings<T>
    readonly #registrants = new Map<PresenceKey, Set<number>>()
    readonly #completed = new Map<
        PresenceKey,
        { token: number; ids: Set<number> }
    >()
    #nextId = 0

    constructor(bindings: ExitBindings<T>) {
        this.#bindings = bindings
    }

    register(key: PresenceKey): number {
        const id = ++this.#nextId
        let ids = this.#registrants.get(key)
        if (!ids) {
            ids = new Set()
            this.#registrants.set(key, ids)
        }
        ids.add(id)
        return id
    }

    unregister(key: PresenceKey, id: number): void {
        const ids = this.#registrants.get(key)
        ids?.delete(id)
        if (ids?.size === 0) this.#registrants.delete(key)
        this.#completed.get(key)?.ids.delete(id)
        this.#maybeSettle(key)
    }

    reportExit(key: PresenceKey, id: number, token: number): void {
        const entries = this.#bindings.entries()
        const entry = entries.find((candidate) => candidate.key === key)
        if (!entry || entry.present || entry.token !== token) return
        let done = this.#completed.get(key)
        if (!done || done.token !== token) {
            done = { token, ids: new Set() }
            this.#completed.set(key, done)
        }
        done.ids.add(id)
        this.#maybeSettle(key)
    }

    settle(key: PresenceKey, token: number): void {
        const entries = this.#bindings.entries()
        const next = settlePresence(entries, key, token)
        if (next === entries) return
        this.#bindings.forget(key)
        this.#completed.delete(key)
        this.#bindings.commit(next)
        this.#bindings.onExitComplete(key)
    }

    reenter(key: PresenceKey): void {
        this.#completed.delete(key)
    }

    registrantCount(key: PresenceKey): number {
        return this.#registrants.get(key)?.size ?? 0
    }

    #maybeSettle(key: PresenceKey): void {
        const entries = this.#bindings.entries()
        const entry = entries.find((candidate) => candidate.key === key)
        if (!entry || entry.present) return
        const ids = this.#registrants.get(key)
        const done = this.#completed.get(key)
        if (!ids || ids.size === 0) {
            this.settle(key, entry.token)
            return
        }
        if (
            done?.token === entry.token &&
            [...ids].every((id) => done.ids.has(id))
        ) {
            this.settle(key, entry.token)
        }
    }
}
