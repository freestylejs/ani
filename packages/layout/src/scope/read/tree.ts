import { type FlatTree, flatParent } from '../../dom'
import { MAX_SHADOW_DEPTH } from '../constants'
import type { Participant, ParticipantTree } from '../model'

interface Registry {
    readonly document: Document | null
    readonly size: number
    values(): IterableIterator<Participant>
    get(element: HTMLElement): Participant | undefined
}

interface Roots {
    readonly hasShadowRoots: boolean
    rootOf(host: Element): ShadowRoot | undefined
    trackRoot(p: Participant): void
    tree(passed: Set<ShadowRoot>): FlatTree
    setChain(roots: ReadonlySet<ShadowRoot>): void
    sync(): void
}

interface ObserverSource {
    readonly Observer: typeof MutationObserver | undefined
}

/** Owns the cached tree pass, pass counter, structure observer and dirty flag. */
export class TreeReader {
    /** Child-list/slot changes since the last tree pass; empty means the shape is unchanged. */
    #structureObserver: MutationObserver | null = null
    /** A mutation callback ran since the last tree check (its records are already consumed). */
    #structureDirty = false
    #treePass = 0
    /** The last participant-tree pass: a capture or flush reuses it when its inputs verify. */
    #lastTree: ParticipantTree | null = null
    readonly #registry: Registry
    readonly #roots: Roots
    readonly #observers: ObserverSource

    constructor(registry: Registry, roots: Roots, observers: ObserverSource) {
        this.#registry = registry
        this.#roots = roots
        this.#observers = observers
    }

    get last(): ParticipantTree | null {
        return this.#lastTree
    }

    invalidate(): void {
        this.#lastTree = null
    }

    disconnect(): void {
        try {
            this.#structureObserver?.disconnect()
        } finally {
            this.#structureObserver = null
        }
    }

    /**
     * Whether a shadow root sits on an element's flat-ancestor chain (cache
     * invalidation). Results are memoized per validation pass: 1,000
     * participants walk the same container chains, and each node's answer is
     * independent of which participant reached it. A known shadow host
     * disables reuse for every participant below it.
     */
    #shadowInAncestry(
        first: Node | null,
        tree: FlatTree,
        memo: Map<Node, boolean>
    ): boolean {
        const chain: Node[] = []
        let node = first
        let found = false
        while (node) {
            const known = memo.get(node)
            if (known !== undefined) {
                found = known
                break
            }
            chain.push(node)
            const host = node as Element
            if (
                host.shadowRoot !== null ||
                this.#roots.rootOf(host) !== undefined
            ) {
                found = true
                break
            }
            if (chain.length >= MAX_SHADOW_DEPTH) break
            node = flatParent(node, tree)
        }
        for (const visited of chain) memo.set(visited, found)
        return found
    }

    /**
     * Whether a pass can be reused: the same registry order and connections,
     * no shadow-root membership, every participant's flat parent unchanged,
     * and every distinct flat parent still resolves to the same nearest
     * participant. The check is structural, not a heuristic: a reparented
     * ancestor container changes the nearest participant of the distinct flat
     * parent it contains and invalidates the pass.
     */
    #sameParticipantTree(previous: ParticipantTree): boolean {
        if (this.#roots.hasShadowRoots) return false
        if (this.#registry.size !== previous.list.length) return false
        const shadowMemo = new Map<Node, boolean>()
        let i = 0
        for (const p of this.#registry.values()) {
            if (
                p !== previous.list[i] ||
                !p.element.isConnected ||
                p.roots.length !== 0
            ) {
                return false
            }
            // H17-03: an ancestor that just gained a shadow root can slot this
            // element without a child-list record on the document; the flat
            // parent and the ancestry check both invalidate that cache.
            const first = flatParent(p.element, previous.tree)
            if (
                first !== previous.flat[i] ||
                this.#shadowInAncestry(first, previous.tree, shadowMemo)
            ) {
                return false
            }
            i += 1
        }
        // No observed child-list or slot/name change since the pass: every
        // nearest participant ancestor is unchanged. `style` writes (the
        // engine's own poses, a scene's layout) are not structural.
        if (!this.#structureChanged()) return true
        const above = new Map<Node, Participant | null>()
        const checked = new Set<HTMLElement>()
        for (let k = 0; k < previous.list.length; k++) {
            const p = previous.list[k]!
            const first = flatParent(p.element, previous.tree)
            if (first !== previous.flat[k]) return false
            if (first === null || checked.has(first)) continue
            checked.add(first)
            const parent = this.#nearestParticipant(first, previous.tree, above)
            const expected =
                previous.parents[k]! >= 0
                    ? previous.list[previous.parents[k]!]!
                    : null
            if (parent !== expected) return false
        }
        return true
    }

    /** Whether the document's child list or a slot/name attribute changed since the last check. */
    #structureChanged(): boolean {
        if (
            this.#observers.Observer === undefined ||
            !this.#registry.document
        ) {
            return true
        }
        if (!this.#structureObserver) return true
        if (this.#structureDirty) {
            this.#structureDirty = false
            return true
        }
        return this.#structureObserver.takeRecords().length > 0
    }

    /** Starts observing the document's shape as of the tree pass that just ran. */
    #ensureStructureObserver(): void {
        if (
            this.#structureObserver ||
            this.#observers.Observer === undefined ||
            !this.#registry.document
        ) {
            return
        }
        this.#structureObserver = new this.#observers.Observer(() => {
            // the callback consumes its records; the flag is the later check's
            // only evidence that a structural mutation happened
            this.#structureDirty = true
        })
        this.#structureObserver.observe(this.#registry.document, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['slot', 'name'],
        })
    }

    /**
     * One pass's participant tree (a capture, a flush): the connected
     * participants, parents first, with their nearest participant ancestors
     * and their flat parents. Each participant's root is re-tracked first
     * (§4.6); the pass's flat tree is built after, and the shadow roots on the
     * chains its walks pass are the ones the listeners cover (§5.8).
     */
    pass(previous?: ParticipantTree | null): ParticipantTree {
        if (previous && this.#sameParticipantTree(previous)) {
            this.#lastTree = previous
            this.#roots.sync()
            return previous
        }
        const list: Participant[] = []
        for (const p of this.#registry.values()) {
            if (p.element.isConnected) list.push(p)
        }
        for (const p of list) this.#roots.trackRoot(p)
        const passed = new Set<ShadowRoot>()
        const tree = this.#roots.tree(passed)
        const above = new Map<Node, Participant | null>()
        const pass = ++this.#treePass
        const depthOf = (p: Participant): number => {
            if (p.treePass === pass) return p.treeDepth
            const first = flatParent(p.element, tree)
            const parent = this.#nearestParticipant(first, tree, above)
            const d = parent ? depthOf(parent) + 1 : 0
            p.treePass = pass
            p.treeDepth = d
            p.treeParent = parent
            p.treeFlat = first
            return d
        }
        // registration order is usually already parent-first; only sort when
        // the observed depths are not non-decreasing (one pass either way)
        let ordered = true
        let lastDepth = 0
        for (const p of list) {
            const d = depthOf(p)
            if (d < lastDepth) ordered = false
            lastDepth = d
        }
        if (!ordered)
            list.sort((a, b) => a.treeDepth - b.treeDepth || a.order - b.order)
        const index = new Map<Participant, number>()
        list.forEach((p, i) => index.set(p, i))
        const parents = list.map((p) => {
            const parent = p.treeParent
            return parent ? index.get(parent)! : -1
        })
        // every chain was walked, from each participant up: with their own
        // roots, the shadow roots on them
        for (const p of list) for (const root of p.roots) passed.add(root)
        this.#roots.setChain(passed)
        this.#roots.sync()
        const result: ParticipantTree = {
            list,
            parents,
            index,
            flat: list.map((p) => p.treeFlat),
            tree,
        }
        this.#lastTree = result
        this.#ensureStructureObserver()
        return result
    }

    /**
     * The nearest live participant at or above `first` (an element's flat
     * parent) in the pass's flat tree. Every ancestor walked that is not one
     * remembers the answer in `above` (one tree build, the registry
     * unchanged), so siblings share the walk of their common ancestors.
     */
    #nearestParticipant(
        first: HTMLElement | null,
        tree: FlatTree,
        above: Map<Node, Participant | null>
    ): Participant | null {
        let found: Participant | null = null
        const walked: Node[] = []
        for (
            let node: HTMLElement | null = first;
            node;
            node = flatParent(node, tree)
        ) {
            const known = above.get(node)
            if (known !== undefined) {
                found = known
                break
            }
            const p = this.#registry.get(node)
            if (p && !p.removed && node.isConnected) {
                found = p
                break
            }
            walked.push(node)
        }
        for (const node of walked) above.set(node, found)
        return found
    }
}
