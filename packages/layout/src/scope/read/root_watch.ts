import {
    type FlatTree,
    flatParent,
    flatTree,
    isShadowRoot,
    type KnownRoots,
} from '../../dom'
import type { LayoutOptions } from '../../motion'
import { MAX_SHADOW_DEPTH } from '../constants'
import type { Participants } from '../ledger/participants'
import type { Participant } from '../model'

type ScopeDocument = Pick<Participants, 'document'>

interface Scheduler {
    microtask(fn: () => void): void
}

/** Every shadow root containing `element`, innermost first, cycle-guarded. */
function rootChain(element: Element): ShadowRoot[] {
    const chain: ShadowRoot[] = []
    const seen = new Set<ShadowRoot>()
    let node: Node = element
    let root = node.getRootNode()
    for (
        let depth = 0;
        isShadowRoot(root) && !seen.has(root) && depth < MAX_SHADOW_DEPTH;
        depth++
    ) {
        seen.add(root)
        chain.push(root)
        node = root.host
        root = node.getRootNode()
    }
    return chain
}

/**
 * The members of `candidates` at or above a node in the flat tree,
 * outermost first, after `top`: one walk per DOM node, shared by every
 * node below it (one pass, the DOM unchanged).
 */
export function ancestorsAmong(
    candidates: Pick<ReadonlySet<EventTarget>, 'has'>,
    tree: FlatTree,
    top: readonly EventTarget[] = []
): (node: Node | null) => readonly EventTarget[] {
    const memo = new Map<Node, readonly EventTarget[]>()
    const of = (node: Node | null): readonly EventTarget[] => {
        if (!node) return top
        const known = memo.get(node)
        if (known) return known
        const above = of(flatParent(node, tree))
        const value = candidates.has(node) ? [...above, node] : above
        memo.set(node, value)
        return value
    }
    return of
}

/**
 * How long (ms) without a `scroll` event ends a scroll where the browser has
 * no `scrollend` (Safari before 26.2): a scroll under way sends one a frame.
 */
const SCROLL_QUIET = 150

/** Owns tracked roots and their user counts, chain roots, shared count, active scroll targets and listener state. */
export class RootWatch {
    /**
     * The shadow roots that hold a participant, open or closed, by host,
     * with how many participants each holds: every flat-tree walk finds a
     * slot of a closed root through them (§4.6).
     */
    readonly #roots = new Map<Element, ShadowRoot>()
    readonly #rootUsers = new Map<ShadowRoot, number>()
    /**
     * Scroll event targets (a scroll container, or the document) from their
     * first `scroll` event until their `scrollend`, with when they scrolled
     * last (ms). Where `scrollend` is unavailable, until they have not
     * scrolled for `SCROLL_QUIET`; elsewhere time never clears it.
     */
    readonly #active = new Map<EventTarget, number>()
    /** Registered participants with a `layoutId`: the listeners are armed while there is one. */
    #shared = 0
    /**
     * Per event root, its listeners' removal: the document, every shadow root
     * holding a participant, and every shadow root on a participant's
     * flat-ancestor chain as the last pass walked it.
     */
    #listening: Map<Document | ShadowRoot, () => void> | null = null
    #scrollEnds = false
    /** The shadow roots on the flat-ancestor chains of the last capture or flush (§5.8). */
    #chainRoots: ReadonlySet<ShadowRoot> = new Set()
    /** The end-of-task check is queued. */
    #checking = false
    readonly #onScroll = (event: Event): void => {
        if (event.target) this.#active.set(event.target, performance.now())
    }
    readonly #onScrollEnd = (event: Event): void => {
        if (event.target) this.#active.delete(event.target)
    }
    readonly #listener = { capture: true, passive: true } as const
    readonly #document: ScopeDocument
    readonly #scheduler: Scheduler

    constructor(document: ScopeDocument, scheduler: Scheduler) {
        this.#document = document
        this.#scheduler = scheduler
    }

    rootOf(host: Element): ShadowRoot | undefined {
        return this.#roots.get(host)
    }

    get hasShadowRoots(): boolean {
        return this.#roots.size !== 0 || this.#chainRoots.size !== 0
    }

    tree(passed: Set<ShadowRoot>): FlatTree {
        return flatTree(this.#roots, passed)
    }

    setChain(roots: ReadonlySet<ShadowRoot>): void {
        this.#chainRoots = roots
    }

    get sharedCount(): number {
        return this.#shared
    }

    reset(): void {
        this.#shared = 0
        this.#chainRoots = new Set()
    }

    #addRoot(root: ShadowRoot): void {
        this.#rootUsers.set(root, (this.#rootUsers.get(root) ?? 0) + 1)
        this.#roots.set(root.host, root)
    }

    #removeRoot(root: ShadowRoot): void {
        const users = (this.#rootUsers.get(root) ?? 1) - 1
        if (users > 0) {
            this.#rootUsers.set(root, users)
            return
        }
        this.#rootUsers.delete(root)
        if (this.#roots.get(root.host) === root) this.#roots.delete(root.host)
    }

    /**
     * Tracks every shadow root containing a participant's element (§4.6,
     * H12-05), not only the immediate one: a nested closed root must be
     * walkable from its host. Run at `add` and, for every connected
     * participant, at each capture and flush; a root the element left is
     * dropped, a new one tracked (`getRootNode()`, no layout read).
     * An element not yet in a document tracks no root.
     */
    trackRoot(p: Participant): void {
        // the common case: no shadow root at all, so no root chain to build
        if (!isShadowRoot(p.element.getRootNode())) {
            if (p.roots.length === 0) return
            for (const root of p.roots) this.#removeRoot(root)
            p.roots = []
            this.sync()
            return
        }
        const chain = rootChain(p.element)
        const same =
            chain.length === p.roots.length &&
            chain.every((root, i) => p.roots[i] === root)
        if (same) return
        for (const root of p.roots) {
            if (!chain.includes(root)) this.#removeRoot(root)
        }
        for (const root of chain) {
            if (!p.roots.includes(root)) this.#addRoot(root)
        }
        p.roots = chain
        this.sync()
    }

    /** Drops every root a participant was tracked in. */
    readonly dropRoot = (p: Participant): void => {
        for (const root of p.roots) this.#removeRoot(root)
        if (p.roots.length === 0) return
        p.roots = []
        // its listeners stay until the end of the task (§5.8)
        this.sync()
    }

    /** The known roots with `element`'s chain, for a check before it is registered. */
    rootsWith(element: HTMLElement): KnownRoots {
        const chain = rootChain(element)
        if (chain.every((root) => this.#roots.get(root.host) === root))
            return this.#roots
        const next = new Map(this.#roots)
        for (const root of chain) next.set(root.host, root)
        return next
    }

    /**
     * The focused element, walked down through shadow roots (§8, H12-05):
     * `document.activeElement` is retargeted to a shadow host, so the innermost
     * focused element is the open root's `activeElement`, or the one of a
     * closed root the scope knows because a participant lives in it. The walk
     * is cycle-guarded and bounded.
     */
    #focusedElement(doc: Document): Element | null {
        let active: Element | null = doc.activeElement
        const seen = new Set<Element>()
        for (
            let depth = 0;
            active !== null && depth < MAX_SHADOW_DEPTH && !seen.has(active);
            depth++
        ) {
            seen.add(active)
            const root: ShadowRoot | null =
                (active as HTMLElement).shadowRoot ??
                this.#roots.get(active) ??
                null
            const next = root?.activeElement ?? null
            if (next === null || next === active) break
            active = next
        }
        return active
    }

    /** The flat-tree chain of the focused element, for containment by identity (§8). */
    focusedChain(doc: Document, tree: FlatTree): Set<Element> {
        const chain = new Set<Element>()
        // a copy: the focus walk must not add roots to the pass's listeners
        const walk = tree.passed === null ? tree : { ...tree, passed: null }
        for (
            let node: Node | null = this.#focusedElement(doc);
            node !== null;
            node = flatParent(node, walk)
        ) {
            if (node.nodeType === 1) chain.add(node as Element)
        }
        return chain
    }

    /** One passive capture-phase `scroll` and `scrollend` pair on an event root, while armed. */
    #listen(root: Document | ShadowRoot): void {
        if (!this.#listening || this.#listening.has(root)) return
        root.addEventListener('scroll', this.#onScroll, this.#listener)
        if (this.#scrollEnds)
            root.addEventListener(
                'scrollend',
                this.#onScrollEnd,
                this.#listener
            )
        this.#listening.set(root, () => {
            root.removeEventListener('scroll', this.#onScroll, this.#listener)
            if (this.#scrollEnds) {
                root.removeEventListener(
                    'scrollend',
                    this.#onScrollEnd,
                    this.#listener
                )
            }
        })
    }

    #unlisten(root: Document | ShadowRoot): void {
        const remove = this.#listening?.get(root)
        if (!remove) return
        remove()
        this.#listening!.delete(root)
    }

    /**
     * Arms the listeners while the scope has a shared participant: on the
     * document, every shadow root holding a participant and every shadow
     * root on the chains the last pass walked. What they no longer cover is
     * disarmed once, at the end of the task (§5.8).
     */
    sync(): void {
        if (this.#shared > 0 && this.#document.document) {
            if (!this.#listening) {
                this.#listening = new Map()
                const view = this.#document.document.defaultView
                this.#scrollEnds =
                    'onscrollend' in (view ?? this.#document.document)
                this.#listen(this.#document.document)
            }
            for (const root of this.#rootUsers.keys()) this.#listen(root)
            for (const root of this.#chainRoots) this.#listen(root)
        }
        if (this.#listening && !this.#checking) {
            this.#checking = true
            this.#scheduler.microtask(this.#endOfTask)
        }
    }

    /**
     * The end of the task (§5.8): with no shared participant left, a real
     * disarm, which clears the active state; otherwise a shadow root that no
     * participant's chain reaches any more stops listening. A lead removed
     * and re-added within the task keeps every listener and the state.
     */
    readonly #endOfTask = (): void => {
        this.#checking = false
        if (!this.#listening) return
        if (this.#shared === 0) {
            this.disarm()
            return
        }
        for (const root of [...this.#listening.keys()]) {
            if (
                isShadowRoot(root) &&
                !this.#rootUsers.has(root) &&
                !this.#chainRoots.has(root)
            ) {
                this.#unlisten(root)
            }
        }
    }

    /** Removes every listener and clears the active state (§3.3). */
    disarm(): void {
        if (this.#listening)
            for (const remove of this.#listening.values()) remove()
        this.#listening = null
        this.#active.clear()
    }

    /** Counts a participant's `layoutId` in or out (`sign` 1 or -1). */
    share(options: LayoutOptions, sign: 1 | -1): void {
        if (options.layoutId !== undefined) this.#shared += sign
    }

    /**
     * Per connected participant, the active containers it was inside (a
     * proper flat-tree ancestor; the document for every node) when the
     * capture read its B (§5.8). One walk per DOM node, shared by siblings.
     */
    scrollingAround(
        list: readonly Participant[],
        flat: readonly (HTMLElement | null)[],
        tree: FlatTree,
        into?: Map<Participant, readonly EventTarget[]>
    ): Map<Participant, readonly EventTarget[]> {
        const around = into ?? new Map<Participant, readonly EventTarget[]>()
        around.clear()
        if (this.#active.size === 0) return around
        const quiet = this.#scrollEnds
            ? Number.NEGATIVE_INFINITY
            : performance.now() - SCROLL_QUIET
        for (const [target, last] of this.#active) {
            // a removed container scrolls nothing a participant is drawn in
            const gone =
                target !== this.#document.document &&
                !(target as Node).isConnected
            if (gone || last < quiet) this.#active.delete(target)
        }
        const top: readonly EventTarget[] =
            this.#document.document && this.#active.has(this.#document.document)
                ? [this.#document.document]
                : []
        const containersOf = ancestorsAmong(this.#active, tree, top)
        list.forEach((p, i) => {
            const containers = containersOf(flat[i]!)
            if (containers.length > 0) around.set(p, containers)
        })
        return around
    }
}
