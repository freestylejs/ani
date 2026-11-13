import {
    type Clock,
    createAniError,
    DEV,
    devKey,
    devWarn,
} from '@freestylejs/ani-core'
import {
    createLayoutGroup,
    type LayoutDriveHandle,
    type LayoutGroup,
    type LayoutGroupOptions,
    type LayoutMotion,
    type LayoutOptions,
    type LayoutReport,
    mergeLayoutMotion,
    sameLayoutMotion,
    validateMotion,
    validateMotionLayers,
} from '@freestylejs/ani-layout'
import { createContext, type Ref, type RefCallback } from 'react'
import { flushSync } from 'react-dom'

const NO_CHANGE: LayoutReport = { status: 'no-change', snapped: [] }

/**
 * The live scope that owns each registered participant (§7.3). It is the
 * dispatcher's routing table: an explicit group or an implicit root owns an
 * element from its `add` to its removal, including a StrictMode re-attach.
 */
const owners = new WeakMap<Element, LayoutScope>()

/** The live scope that owns `element`, or `undefined`. */
export function ownerOf(element: Element): LayoutScope | undefined {
    return owners.get(element)
}

export const hasDOM = (): boolean => typeof document !== 'undefined'

/**
 * The adapter's handle on one core scope (§4.1–§4.2): renders capture,
 * layout effects queue one flush per scope and commit. The core group is
 * created lazily and re-created (with every registration) when its options
 * change or after disposal.
 */
export interface LayoutScope {
    readonly document?: Document | undefined
    readonly clock?: Clock | undefined
    /** Render of a participant, group or presence: the before-boxes. */
    touch(): void
    /** Layout effect: queues the commit's one flush. */
    commit(): void
    add(element: HTMLElement, options: LayoutOptions): () => void
    set(element: HTMLElement, options: LayoutOptions): void
    /** Package-internal: a post-render mount takes its current box as B. */
    captureAdded(element: HTMLElement): void
    update(fn: () => void): Promise<LayoutReport>
    finish(): void
    /** Package-internal: takes a participant on this scope (§5.10). */
    take(element: HTMLElement): LayoutDriveHandle
    /** Re-creates the core group with new options. */
    recreate(options: LayoutGroupOptions): void
    dispose(): void
}

interface Member {
    options: LayoutOptions
    remove: () => void
    /** Removed, pending the end of the task. */
    leaving: boolean
}

const TRIGGER_WARNING =
    'The DOM around layout participants changed in a commit that rendered none of them, so nothing was captured and the change did not animate. Render a participant, LayoutGroup or AnimatePresence in that commit (put the LayoutGroup inside the component that owns the state), or wrap the change in useLayoutGroup().update(fn).'

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null

/** Same own enumerable fields, each equal by {@link sameValue}, in any key order. */
function sameFields(
    a: Record<string, unknown>,
    b: Record<string, unknown>
): boolean {
    const keys = Object.keys(a)
    return (
        keys.length === Object.keys(b).length &&
        keys.every((key) => Object.hasOwn(b, key) && sameValue(a[key], b[key]))
    )
}

/**
 * Equal by value: plain objects and arrays field by field, in any key order;
 * anything else by identity (`Object.is`).
 */
export function sameValue(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) return true
    if (!isObject(a) || !isObject(b)) return false
    const proto = Object.getPrototypeOf(a)
    if (
        proto !== Object.getPrototypeOf(b) ||
        (proto !== Object.prototype &&
            proto !== Array.prototype &&
            proto !== null)
    ) {
        return false
    }
    return sameFields(a, b)
}

/**
 * Declarations layout (`!important` poses, crossfade opacity, owned corners,
 * `overflow-anchor` under the scroll-anchoring fallback), presence and Core
 * (`transform`, `opacity`) write while they animate: they never change a
 * layout box, so changing them is no trigger-contract miss.
 */
const OWNED_STYLE = new Set([
    'translate',
    'scale',
    'transform',
    'opacity',
    'overflow-anchor',
    'border-radius',
    'border-top-left-radius',
    'border-top-right-radius',
    'border-bottom-right-radius',
    'border-bottom-left-radius',
    // Paint-only declarations: they never move a layout box, and an Ani
    // presence, follower or timeline writes them every frame on inner layers
    // (a blur, a shadow, a tint), outside any commit. Custom properties stay
    // suspect: a var() can feed a box-changing declaration.
    'filter',
    'backdrop-filter',
    '-webkit-backdrop-filter',
    'box-shadow',
    'color',
    'background-color',
    'outline-color',
    'text-shadow',
    'clip-path',
    'mask-position',
    'will-change',
])

/** An inline style's declarations other than the owned ones, normalized. */
function authoredStyle(text: string | null): string {
    if (!text) return ''
    return text
        .split(';')
        .map((declaration) => declaration.trim())
        .filter(
            (declaration) =>
                declaration !== '' &&
                !OWNED_STYLE.has(
                    declaration.slice(0, declaration.indexOf(':')).trim()
                )
        )
        .sort()
        .join(';')
}

let scratchStyle: CSSStyleDeclaration | null = null

/**
 * The authored declarations as the CSSOM parses them. A CSSOM write (an owned
 * pose) re-serializes the whole attribute, so a server-rendered `top:0` reads
 * back as `top: 0px` with no authored change: only parsed values compare.
 */
function canonicalStyle(text: string | null, doc: Document): string {
    if (!text) return ''
    scratchStyle ??= doc.createElement('div').style
    scratchStyle.cssText = text
    const declarations: string[] = []
    for (let i = 0; i < scratchStyle.length; i++) {
        const name = scratchStyle.item(i)
        if (OWNED_STYLE.has(name)) continue
        declarations.push(
            `${name}:${scratchStyle.getPropertyValue(name)}${scratchStyle.getPropertyPriority(name) ? '!' : ''}`
        )
    }
    scratchStyle.cssText = ''
    return declarations.sort().join(';')
}

/**
 * Whether a batch of mutations around participants can have moved one: any
 * node added or removed, any `class` change, and a `style` change beyond the
 * owned declarations (compared from each element's first old value to now).
 */
function movesLayout(records: readonly MutationRecord[]): boolean {
    const styles = new Map<Element, string | null>()
    for (const record of records) {
        if (record.type !== 'attributes' || record.attributeName !== 'style') {
            return true
        }
        const target = record.target as Element
        if (!styles.has(target)) styles.set(target, record.oldValue)
    }
    for (const [target, old] of styles) {
        const now = target.getAttribute('style')
        if (
            authoredStyle(old) !== authoredStyle(now) &&
            canonicalStyle(old, target.ownerDocument) !==
                canonicalStyle(now, target.ownerDocument)
        ) {
            return true
        }
    }
    return false
}

/**
 * Equal options keep a running track; a change retargets it (§5.5). Compared
 * by effect: an omitted option equals its default, a timing its parameters.
 */
export function sameOptions(a: LayoutOptions, b: LayoutOptions): boolean {
    return (
        (a.layout ?? true) === (b.layout ?? true) &&
        a.layoutId === b.layoutId &&
        a.layoutAnchor?.x === b.layoutAnchor?.x &&
        a.layoutAnchor?.y === b.layoutAnchor?.y &&
        (a.layoutCrossfade ?? true) === (b.layoutCrossfade ?? true) &&
        'layoutDependency' in a === 'layoutDependency' in b &&
        Object.is(a.layoutDependency, b.layoutDependency) &&
        Object.is(a.layoutKey, b.layoutKey) &&
        (a.radius ?? a.layoutId !== undefined) ===
            (b.radius ?? b.layoutId !== undefined) &&
        sameLayoutMotion(a.motion, b.motion)
    )
}

export function createLayoutScope(
    initial: LayoutGroupOptions,
    onEmpty?: () => void,
    doc: Document | undefined = hasDOM() ? document : undefined
): LayoutScope {
    let options = initial
    let group: LayoutGroup | null = null
    const members = new Map<HTMLElement, Member>()
    let queued = false
    /** A run queued for a scope that has since been re-created is ignored. */
    let generation = 0
    /** A render touched after the commit's last layout effect (K14). */
    let touched = false
    /** The first commit captures the whole mount once every ref is attached. */
    let initialCapture = false
    /** That capture is queued and not taken yet. */
    let initialPending = false

    // development: the trigger contract (§7.2)
    let observer: MutationObserver | null = null
    let capturedSinceCheck = false
    let warned = false

    const live = (): LayoutGroup => {
        group ??= createLayoutGroup(options)
        return group
    }

    const run = (at: number): void => {
        if (at !== generation || !queued) return
        queued = false
        const current = group
        if (!current) return
        // A run can be queued before the mount's first `add` (an
        // AnimatePresence inside or before the first participant commits the
        // scope first): the mount's capture must still precede its flush.
        if (initialCapture || initialPending) {
            initialCapture = false
            initialPending = false
            current.capture()
        }
        void current.flush()
        // the next commit's mutations are covered only by a later capture
        capturedSinceCheck = touched
        // a render that started in the commit's task reused the capture this
        // flush consumed: its before-boxes are the after-boxes just read
        if (touched) {
            touched = false
            current.capture()
        }
    }

    const emptied = (): void => {
        if (!onEmpty) return
        queueMicrotask(() => {
            if (members.size === 0) onEmpty()
        })
    }

    /**
     * Development only: the elements a gesture holds. A held node's own
     * re-layout is read every frame and taken into the hold (§5.10), so the
     * gesture's style or class change on it is no trigger-contract miss.
     */
    const holds = new Map<HTMLElement, LayoutDriveHandle>()
    const heldTarget = (record: MutationRecord): boolean => {
        if (record.type !== 'attributes') return false
        const handle = holds.get(record.target as HTMLElement)
        if (!handle) return false
        if (handle.state === 'held') return true
        holds.delete(record.target as HTMLElement)
        return false
    }

    const observed = new Set<Element>()
    const watch = (element: HTMLElement): void => {
        if (!DEV || typeof MutationObserver === 'undefined') return
        observer ??= new MutationObserver((all) => {
            if (warned) return
            const records =
                holds.size === 0
                    ? all
                    : all.filter((record) => !heldTarget(record))
            if (records.length === 0 || !movesLayout(records)) return
            // nothing left on screen to jump (an unmount of the whole scope)
            if (![...members.keys()].some((element) => element.isConnected)) {
                return
            }
            if (capturedSinceCheck) {
                capturedSinceCheck = false
                return
            }
            warned = true
            // the syntactic detector cannot name the moved participant, so
            // its subject is the scope (`members`); the engine's measured
            // check (ARCHITECTURE §7.5) keys it per element
            devWarn(
                'ANI_DEV_LAYOUT_UNCAPTURED',
                TRIGGER_WARNING,
                devKey(members, 'ANI_DEV_LAYOUT_UNCAPTURED')
            )
        })
        // the parent's subtree: the parent itself, the participants and
        // their siblings, with everything inside them
        const parent = element.parentElement
        if (!parent || observed.has(parent)) return
        observed.add(parent)
        observer.observe(parent, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['class', 'style'],
            attributeOldValue: true,
        })
    }

    const scope: LayoutScope = {
        document: doc,
        get clock() {
            return options.clock
        },
        touch() {
            if (!hasDOM()) return
            touched = true
            capturedSinceCheck = true
            // a first render that knows no participant must not create the
            // scope's empty capture; the first ref's commit captures B = A
            if (members.size === 0 && group === null) return
            // a render after the commit's layout effects, before its flush:
            // the open capture holds that commit's before-boxes. Capturing
            // now would refresh it (a time-sliced render took it in an
            // earlier task) with the after-boxes; the flush's hand-off
            // captures for this render instead (K14)
            if (queued) return
            live().capture()
        },

        commit() {
            if (initialCapture) {
                // the first commit's refs are attached by now; capture in a
                // microtask before the flush microtask, after the whole mount
                initialCapture = false
                initialPending = true
                queueMicrotask(() => {
                    if (!initialPending) return
                    initialPending = false
                    group?.capture()
                })
            }
            touched = false
            if (queued) return
            queued = true
            const at = generation
            queueMicrotask(() => run(at))
        },

        add(element, participant) {
            let member = members.get(element)
            if (member?.leaving) {
                // re-attached in the task that detached it (StrictMode replays
                // the refs of mounted and moved fibers): it keeps its capture
                member.leaving = false
                if (!sameOptions(member.options, participant)) {
                    member.options = participant
                    group?.set(element, participant)
                }
            } else {
                // a group this registration creates captures once, in the
                // commit's first layout effect, after every ref of the mount is
                // attached: its first flush has B = A for every participant
                const created = group === null
                const current = live()
                member = {
                    options: participant,
                    remove: current.add(element, participant),
                    leaving: false,
                }
                if (created) initialCapture = true
                members.set(element, member)
                owners.set(element, scope)
                watch(element)
            }
            const self = member
            return () => {
                if (members.get(element) !== self || self.leaving) return
                self.leaving = true
                queueMicrotask(() => {
                    if (!self.leaving || members.get(element) !== self) return
                    members.delete(element)
                    if (owners.get(element) === scope) owners.delete(element)
                    self.remove()
                    if (members.size === 0) emptied()
                })
            }
        },

        set(element, participant) {
            const member = members.get(element)
            if (!member) return
            member.options = participant
            group?.set(element, participant)
        },

        captureAdded(element) {
            group?.captureAdded(element)
        },

        update(fn) {
            if (!hasDOM()) {
                fn()
                return Promise.resolve(NO_CHANGE)
            }
            // an earlier commit's pending flush keeps its own capture
            run(generation)
            capturedSinceCheck = true
            const report = live().update(() => flushSync(fn))
            // the commit inside `fn` was flushed by `update` itself
            queued = false
            touched = false
            return report
        },

        finish() {
            group?.finish()
        },

        take(element) {
            const current = group
            if (!current) {
                throw createAniError(
                    TypeError,
                    'ANI_INVALID_OPTIONS',
                    DEV
                        ? '[ani-react/layout] take: no layout scope owns the element.'
                        : ''
                )
            }
            const handle = current.take(element)
            if (DEV && handle.state === 'held') holds.set(element, handle)
            return handle
        },

        recreate(next) {
            options = next
            if (!group) return
            // a flush queued for the old scope is ignored; the new scope's
            // first commit queues its own flush
            generation += 1
            queued = false
            touched = false
            group.dispose()
            group = createLayoutGroup(options)
            for (const [element, member] of members) {
                member.remove = group.add(element, member.options)
            }
        },

        dispose() {
            generation += 1
            queued = false
            touched = false
            group?.dispose()
            group = null
            for (const element of members.keys()) {
                if (owners.get(element) === scope) owners.delete(element)
            }
            members.clear()
            observer?.disconnect()
            observer = null
            observed.clear()
        },
    }
    emptied()
    return scope
}

/* ───────────────────────── implicit root ───────────────────────── */

interface Roots {
    readonly byDocument: WeakMap<Document, LayoutScope>
    /** The same scopes, iterable: those a render of unknown document touches. */
    readonly live: Set<LayoutScope>
}

const roots = new Map<Clock | undefined, Roots>()

/**
 * The implicit root scope of `(clock, document)` (§7.2): created on first
 * use, disposed when its last participant leaves, independent of every other
 * pair. `undefined` is the default clock.
 */
export function rootScope(
    clock: Clock | undefined,
    doc: Document
): LayoutScope {
    let partition = roots.get(clock)
    if (!partition) {
        partition = { byDocument: new WeakMap(), live: new Set() }
        roots.set(clock, partition)
    }
    const { byDocument, live } = partition
    let scope = byDocument.get(doc)
    if (!scope) {
        const created: LayoutScope = createLayoutScope(
            clock ? { clock } : {},
            () => {
                if (byDocument.get(doc) !== created) return
                byDocument.delete(doc)
                live.delete(created)
                created.dispose()
            },
            doc
        )
        scope = created
        byDocument.set(doc, scope)
        live.add(scope)
    }
    return scope
}

/** The root scope of `(clock, document)` if it exists. */
export function peekRootScope(
    clock: Clock | undefined,
    doc: Document
): LayoutScope | undefined {
    return roots.get(clock)?.byDocument.get(doc)
}

/* ───────────────────────── contexts ───────────────────────── */

export interface LayoutContextValue {
    readonly scope: LayoutScope
    /** Joined ids of the enclosing groups; prefixes every `layoutId`. */
    readonly namespace: string | undefined
    /** The enclosing groups' `motion`, merged outermost first. */
    readonly motion: LayoutMotion | undefined
    /** The outermost group's `engine`, if set. */
    readonly engine?: LayoutGroupOptions['engine'] | undefined
}

export { validateMotion, validateMotionLayers }

export const LayoutContext = createContext<LayoutContextValue | null>(null)

/** The group's scope, else the implicit root of the element's document (created). */
export function scopeOf(
    context: LayoutContextValue | null,
    element?: Element | null
): LayoutScope {
    const doc = element?.ownerDocument ?? document
    if (context && (!element || context.scope.document === doc)) {
        return context.scope
    }
    return rootScope(context?.scope.clock, doc)
}

/**
 * Like {@link scopeOf}, but never creates a root: renders and effects only
 * touch and flush scopes that have participants (registration creates them).
 */
export function existingScope(
    context: LayoutContextValue | null,
    element?: Element | null
): LayoutScope | undefined {
    if (!hasDOM()) return undefined
    const doc = element?.ownerDocument ?? document
    if (context && (!element || context.scope.document === doc)) {
        return context.scope
    }
    return peekRootScope(context?.scope.clock, doc)
}

/**
 * The existing scopes a render touches when it knows its DOM only by
 * `documents` (§4.1, §7.2): the group's scope, else the implicit roots of
 * those documents. A render that knows no document yet (a first render,
 * `AnimatePresence` before any registration) touches every implicit root:
 * touching one too many costs a read, missing one loses the change.
 */
export function existingScopes(
    context: LayoutContextValue | null,
    documents: Iterable<Document>
): LayoutScope[] {
    if (!hasDOM()) return []
    const found: LayoutScope[] = []
    const add = (scope: LayoutScope | undefined) => {
        if (scope && !found.includes(scope)) found.push(scope)
    }
    let known = false
    for (const doc of documents) {
        known = true
        if (context && context.scope.document === doc) {
            add(context.scope)
        } else {
            add(peekRootScope(context?.scope.clock, doc))
        }
    }
    if (known) return found
    if (context) add(context.scope)
    for (const scope of roots.get(context?.scope.clock)?.live ?? []) {
        if (!context || scope.document !== context.scope.document) {
            add(scope)
        }
    }
    return found
}

/** `over` merged onto `base` by the kind-level rule of the layout engine (§5.1). */
export function mergeMotion(
    base: LayoutMotion | undefined,
    over: LayoutMotion | undefined
): LayoutMotion | undefined {
    if (!base) return over
    if (!over) return base
    return mergeLayoutMotion([base, over])
}

export interface PresenceContextValue {
    readonly key: string
    readonly token: number
    readonly present: boolean
    readonly willEnter: boolean
    readonly popLayout: boolean
    readonly custom?: unknown
    /** Registers an exit to wait for, with its element's document if it has one. */
    readonly register: (document?: Document) => number
    readonly unregister: (id: number) => void
    readonly settle: () => void
    readonly reportExit: (id: number, token: number) => void
}

export const PresenceContext = createContext<PresenceContextValue | null>(null)

export function assignRef<T>(ref: Ref<T> | undefined, value: T | null): void {
    if (typeof ref === 'function') {
        ;(ref as RefCallback<T>)(value)
    } else if (ref) {
        ;(ref as { current: T | null }).current = value
    }
}
