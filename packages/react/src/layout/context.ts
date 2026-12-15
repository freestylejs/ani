import type { Clock } from '@freestylejs/ani-core'
import { createAniError } from '@freestylejs/ani-core/adapter'
import {
    createLayoutGroup,
    type LayoutDriveHandle,
    type LayoutGroup,
    type LayoutGroupOptions,
    type LayoutMotion,
    type LayoutOptions,
    type LayoutReport,
} from '@freestylejs/ani-layout'
import {
    mergeLayoutMotion,
    sameLayoutMotion,
    validateMotion,
    validateMotionLayers,
} from '@freestylejs/ani-layout/adapter'
import { createContext, type Ref, type RefCallback } from 'react'
import { flushSync } from 'react-dom'
import { DEV } from './env'
import { FlushSchedule } from './flush_schedule'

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
        (a.promote ?? false) === (b.promote ?? false) &&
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

    const live = (): LayoutGroup => {
        group ??= createLayoutGroup(options)
        return group
    }

    const schedule = new FlushSchedule({
        get group() {
            return group
        },
        get capturable() {
            return members.size > 0 || group !== null
        },
        live,
    })

    const emptied = (): void => {
        if (!onEmpty) return
        queueMicrotask(() => {
            if (members.size === 0) onEmpty()
        })
    }

    const scope: LayoutScope = {
        document: doc,
        get clock() {
            return options.clock
        },
        touch() {
            if (!hasDOM()) return
            schedule.touch()
        },

        commit() {
            schedule.commit()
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
                // a group this registration creates owes one capture, taken
                // before its first flush, after every ref of the mount is
                // attached: that flush has B = A for every participant
                const created = group === null
                const current = live()
                member = {
                    options: participant,
                    remove: current.add(element, participant),
                    leaving: false,
                }
                if (created) schedule.owe()
                members.set(element, member)
                owners.set(element, scope)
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
            // an earlier commit's pending flush runs first with its own
            // capture; the commit inside `fn` is flushed by `update` itself
            return schedule.update(() => flushSync(fn))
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
            return current.take(element)
        },

        recreate(next) {
            options = next
            if (!group) return
            group.dispose()
            group = createLayoutGroup(options)
            for (const [element, member] of members) {
                member.remove = group.add(element, member.options)
            }
            // a flush queued for the old group is void; the new group holds
            // the re-added registrations and owes their capture (B = A) to
            // the flush the next commit queues: the commit that changed the
            // options does not animate its own layout change
            schedule.reset(members.size > 0)
        },

        dispose() {
            schedule.reset(false)
            group?.dispose()
            group = null
            for (const element of members.keys()) {
                if (owners.get(element) === scope) owners.delete(element)
            }
            members.clear()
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
    /** The outermost group’s clock for this render, before its scope commits. */
    readonly presenceClock: Clock | undefined
    /** Joined ids of the enclosing groups; prefixes every `layoutId`. */
    readonly namespace: string | undefined
    /** The enclosing groups' `motion`, merged outermost first. */
    readonly motion: LayoutMotion | undefined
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

export function assignRef<T>(
    ref: Ref<T> | undefined,
    value: T | null
): (() => void) | undefined {
    if (typeof ref === 'function') {
        const cleanup = (ref as RefCallback<T>)(value)
        return typeof cleanup === 'function' ? cleanup : undefined
    } else if (ref) {
        ;(ref as { current: T | null }).current = value
    }
    return undefined
}
