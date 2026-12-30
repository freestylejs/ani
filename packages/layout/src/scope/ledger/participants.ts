import { DEV } from '../../env'
import { invalidOptions, type LayoutOptions } from '../../motion'
import type { Participant } from '../model'

/** The live scope that owns each registered element (§5.10 concurrency). */
const elementScopes = new WeakMap<Element, object>()

/** Owns the registry, document binding, registration sequence, closed flag and this scope's element claims. */
export class Participants {
    readonly #registry = new Map<HTMLElement, Participant>()
    /** This scope's identity in `elementScopes`, so a second live scope refuses it. */
    readonly #scopeToken = {}
    #scopeDocument: Document | null = null
    #sequence = 0
    #closed = false

    get document(): Document | null {
        return this.#scopeDocument
    }

    get sequence(): number {
        return this.#sequence
    }

    get closed(): boolean {
        return this.#closed
    }

    get size(): number {
        return this.#registry.size
    }

    get(element: HTMLElement): Participant | undefined {
        return this.#registry.get(element)
    }

    has(element: HTMLElement): boolean {
        return this.#registry.has(element)
    }

    values(): IterableIterator<Participant> {
        return this.#registry.values()
    }

    keys(): IterableIterator<HTMLElement> {
        return this.#registry.keys()
    }

    connected(): Participant[] {
        return [...this.#registry.values()].filter((p) => p.element.isConnected)
    }

    assertDocument(element: HTMLElement): void {
        if (
            this.#scopeDocument &&
            element.ownerDocument !== this.#scopeDocument
        ) {
            const targetUrl = element.ownerDocument.URL || 'about:blank'
            const boundUrl = this.#scopeDocument.URL || 'about:blank'
            throw invalidOptions(
                'type',
                DEV
                    ? `element belongs to another document (${targetUrl}); this layout group is bound to ${boundUrl}.`
                    : ''
            )
        }
    }

    claim(element: HTMLElement): void {
        const owner = elementScopes.get(element)
        if (owner !== undefined && owner !== this.#scopeToken) {
            throw invalidOptions(
                'type',
                DEV
                    ? 'the element is already registered in another layout group; one element belongs to one live group at a time.'
                    : ''
            )
        }
        this.#scopeDocument ??= element.ownerDocument
    }

    register(element: HTMLElement, options: LayoutOptions): Participant {
        const p: Participant = {
            element,
            options,
            order: ++this.#sequence,
            changed: false,
            keyChanged: false,
            dependency: null,
            lastBox: null,
            drive: null,
            hold: null,
            ride: null,
            geometry: null,
            parent: null,
            removed: false,
            motion: null,
            roots: [],
            treePass: 0,
            treeDepth: 0,
            treeParent: null,
            treeFlat: null,
            frameIndex: -1,
            frameNode: null,
            planNode: null,
        }
        this.#registry.set(element, p)
        elementScopes.set(element, this.#scopeToken)
        return p
    }

    remove(p: Participant): void {
        p.removed = true
        this.#registry.delete(p.element)
    }

    releaseClaim(element: HTMLElement): void {
        if (elementScopes.get(element) === this.#scopeToken) {
            elementScopes.delete(element)
        }
    }

    close(): void {
        this.#closed = true
    }

    releaseAll(dropRoot: (p: Participant) => void): void {
        for (const p of this.#registry.values()) {
            p.removed = true
            this.releaseClaim(p.element)
            dropRoot(p)
        }
        this.#registry.clear()
    }
}
