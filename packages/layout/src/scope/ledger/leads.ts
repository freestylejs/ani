import type { Participant, Retained } from '../model'

/** Owns the live lead and retained sample maps for each layoutId. */
export class LeadHistory {
    /** Previous lead per `layoutId`. */
    readonly #leads = new Map<string, Participant>()
    /** Drawn boxes and velocities of leads removed within `retain` seconds. */
    readonly #retained = new Map<string, Retained>()

    lead(id: string): Participant | undefined {
        return this.#leads.get(id)
    }

    setLead(id: string, p: Participant): void {
        this.#leads.set(id, p)
    }

    dropLead(id: string): void {
        this.#leads.delete(id)
    }

    retained(id: string): Retained | undefined {
        return this.#retained.get(id)
    }

    retain(id: string, entry: Retained): void {
        this.#retained.set(id, entry)
    }

    forget(id: string): void {
        this.#leads.delete(id)
        this.#retained.delete(id)
    }

    expire(at: number): void {
        for (const [id, entry] of this.#retained) {
            if (entry.until < at) this.#retained.delete(id)
        }
    }

    get hasRetained(): boolean {
        return this.#retained.size !== 0
    }

    retainedValues(): IterableIterator<Retained> {
        return this.#retained.values()
    }

    clear(): void {
        this.#leads.clear()
        this.#retained.clear()
    }
}
