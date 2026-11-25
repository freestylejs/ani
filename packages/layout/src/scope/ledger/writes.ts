import { OWNED_PRIORITY, type Saved, type SavedInert } from '../../dom'
import type { AttributeWrite, Drive, Participant, Write } from '../model'

interface DomWrites {
    put(
        element: HTMLElement,
        property: string,
        value: string,
        priority: string
    ): void
    putAttribute(element: Element, name: string, value: string | null): void
    adoptAuthored(
        element: HTMLElement,
        saved: Saved,
        written: Map<string, string>
    ): boolean
    saveInert(element: Element): SavedInert
}

interface FaultPoint {
    at(point: 'write'): void
}

export class OwnedWrites {
    readonly #dom: DomWrites
    readonly #fault: FaultPoint
    #pending: Write[] = []
    /** Applied write records, reused so a commit does not allocate 2M of them. */
    readonly #writePool: Write[] = []
    #pendingAttributes: AttributeWrite[] = []
    /** Saved declarations of drives settled inside an uncommitted transaction. */
    readonly #resting = new Map<HTMLElement, Saved>()
    /** Authored `inert` records of followers released in an uncommitted transaction. */
    readonly #restingInert = new Map<HTMLElement, SavedInert>()
    /** Elements whose flat-tree focus containment is true for this flush. */
    #focusAverted: ReadonlySet<Element> | null = null

    constructor(dom: DomWrites, fault: FaultPoint) {
        this.#dom = dom
        this.#fault = fault
    }

    writeValue(
        element: HTMLElement,
        d: Drive,
        property: string,
        value: string
    ): void {
        if (d.written.get(property) === value) return
        d.written.set(property, value)
        this.#queueWrite(element, property, value, OWNED_PRIORITY)
    }

    /** Queues one inline declaration, reusing an applied record when possible. */
    #queueWrite(
        element: HTMLElement,
        property: string,
        value: string,
        priority: string
    ): void {
        const pooled = this.#writePool.pop()
        if (pooled) {
            pooled.element = element
            pooled.property = property
            pooled.value = value
            pooled.priority = priority
            this.#pending.push(pooled)
        } else {
            this.#pending.push({ element, property, value, priority })
        }
    }

    /**
     * Queues the saved declarations of `d` (the author's latest, §6) for the
     * write phase: never between reads, never outside a commit (§4.2, §4.3).
     */
    queueRestore(
        element: HTMLElement,
        d: Drive,
        properties?: readonly string[]
    ): void {
        this.#dom.adoptAuthored(element, d.saved, d.written)
        for (const [property, [value, priority]] of d.saved) {
            if (properties && !properties.includes(property)) continue
            this.#queueWrite(element, property, value, priority)
        }
    }

    /** Queues a settled drive's saved declarations for an exact restore. */
    #queueSaved(element: HTMLElement, saved: Saved): void {
        for (const [property, [value, priority]] of saved) {
            this.#queueWrite(element, property, value, priority)
        }
    }

    /** Queues one attribute write with the commit phase (§9.2). */
    #queueAttribute(
        element: HTMLElement,
        name: string,
        value: string | null
    ): void {
        // the batch has one outcome per attribute: its last write
        this.#pendingAttributes = this.#pendingAttributes.filter(
            (w) => w.element !== element || w.name !== name
        )
        this.#pendingAttributes.push({ element, name, value })
    }

    /** Queues the authored `inert` outcome, whatever the DOM shows now. */
    #queueInertRestore(element: HTMLElement, saved: SavedInert): void {
        this.#queueAttribute(
            element,
            'inert',
            saved.present ? saved.value : null
        )
    }

    /**
     * Takes ownership of the follower's `inert` (§6): the authored attribute
     * (present or absent, and its value) is saved, and the element is made
     * inert without rewriting an authored value.
     */
    ownInert(p: Participant, d: Drive): void {
        if (d.inert !== null || !p.element.isConnected) return
        // C5: a focus-skipped follower is not made inert
        if (this.#focusAverted?.has(p.element)) return
        // a re-own in one transaction keeps the authored record of the first
        // ownership, not the layout write still on the DOM
        const saved =
            this.#restingInert.get(p.element) ?? this.#dom.saveInert(p.element)
        d.inert = saved
        if (!p.element.hasAttribute('inert'))
            this.#queueAttribute(
                p.element,
                'inert',
                saved.present ? (saved.value ?? '') : ''
            )
    }

    /**
     * Gives the authored `inert` back byte-identically (§6, §9.2). The restore
     * is queued **unconditionally**: a pending set from the same batch must be
     * replaced by it, not trusted as already applied (H12-01). The authored
     * record lives on `restingInert` until the commit lands, so an abort can
     * put it back after the drive is gone (H12-02).
     */
    releaseInert(element: HTMLElement, d: Drive): void {
        const saved = d.inert
        if (!saved) return
        d.inert = null
        this.#restingInert.set(element, saved)
        this.#queueInertRestore(element, saved)
    }

    /**
     * The author removed an owned `inert` mid-run and focus is not inside:
     * layout owns it while the follower exits. With focus inside, release
     * instead; re-inerting would take the user's focus (H12-04, C5).
     */
    assertInert(element: HTMLElement, d: Drive): void {
        if (d.inert === null) return
        if (this.#focusAverted?.has(element)) {
            this.releaseInert(element, d)
            return
        }
        if (!element.hasAttribute('inert'))
            this.#queueAttribute(element, 'inert', '')
    }

    avertFocus(set: ReadonlySet<Element> | null): void {
        this.#focusAverted = set
    }

    rememberResting(element: HTMLElement, saved: Saved): void {
        this.#resting.set(element, saved)
    }

    /** Restages both saved restore batches after pending writes were discarded. */
    restageResting(): void {
        // every drive that settled earlier in this transaction
        for (const [element, saved] of this.#resting) {
            try {
                this.#queueSaved(element, saved)
            } catch {
                // a failing element must not hide the others
            }
        }
        // an inert restore queued by a follower settled earlier must land
        // even though its drive is gone (H12-02)
        for (const [element, saved] of this.#restingInert) {
            try {
                this.#queueInertRestore(element, saved)
            } catch {
                // a failing element must not hide the others
            }
        }
    }

    clearResting(): void {
        this.#resting.clear()
        this.#restingInert.clear()
    }

    /** Disposal clears only the saved style declarations. */
    clearRestingStyles(): void {
        this.#resting.clear()
    }

    discardPending(): void {
        this.#pending = []
        this.#pendingAttributes = []
    }

    discardFor(element: HTMLElement): void {
        this.#pending = this.#pending.filter((w) => w.element !== element)
        this.#pendingAttributes = this.#pendingAttributes.filter(
            (w) => w.element !== element
        )
    }

    /** Applies the queued writes; the fault seam's `write` point throws before any. */
    commit(): void {
        this.#fault.at('write')
        this.#drain()
        // the restores of drives settled in this transaction were applied
        this.clearResting()
    }

    #drain(): void {
        const attributes = this.#pendingAttributes
        this.#pendingAttributes = []
        for (const w of attributes) {
            this.#dom.putAttribute(w.element, w.name, w.value)
        }
        const writes = this.#pending
        this.#pending = []
        for (const w of writes) {
            this.#dom.put(w.element, w.property, w.value, w.priority)
            if (this.#writePool.length < 1024) {
                w.element = null!
                this.#writePool.push(w)
            }
        }
    }

    // best effort: one failing put still leaves the rest written and
    // every cleanup step below runs; attributes first, as one batch
    drainBestEffort(): void {
        const attributes = this.#pendingAttributes
        this.#pendingAttributes = []
        for (const w of attributes) {
            try {
                this.#dom.putAttribute(w.element, w.name, w.value)
            } catch {
                // handled as a cleanup failure; the first error is reported
            }
        }
        const writes = this.#pending
        this.#pending = []
        for (const w of writes) {
            try {
                this.#dom.put(w.element, w.property, w.value, w.priority)
            } catch {
                // handled as a cleanup failure; the first error is reported
            }
        }
    }
}
