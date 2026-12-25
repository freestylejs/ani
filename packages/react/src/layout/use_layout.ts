import type { LayoutOptions, LayoutReport } from '@freestylejs/ani-layout'
import {
    type Ref,
    type RefCallback,
    version as reactVersion,
    useContext,
    useMemo,
    useRef,
    useState,
} from 'react'

import { useIsoLayoutEffect } from '../ani/owned'
import {
    existingScope,
    existingScopes,
    hasDOM,
    LayoutContext,
    type LayoutContextValue,
    type LayoutScope,
    mergeMotion,
    sameOptions,
    scopeOf,
} from './context'

export interface UseLayoutOptions<E extends HTMLElement> extends LayoutOptions {
    ref?: Ref<E>
}

/** The options given to layout, each only where the participant set it. */
const PLAIN = [
    'layout',
    'layoutAnchor',
    'layoutCrossfade',
    'radius',
    'promote',
] as const
/** `undefined` is a value of these: they count when they are there. */
const IDENTITY = ['layoutDependency', 'layoutKey'] as const

/** The participant's options with its groups' namespace and `motion` applied. */
function resolve(
    options: LayoutOptions,
    context: LayoutContextValue | null
): LayoutOptions {
    const resolved: Record<string, unknown> = {}
    for (const name of PLAIN)
        if (options[name] !== undefined) resolved[name] = options[name]
    for (const name of IDENTITY)
        if (name in options) resolved[name] = options[name]
    if (options.layoutId !== undefined)
        resolved.layoutId =
            context?.namespace === undefined
                ? options.layoutId
                : `${context.namespace}/${options.layoutId}`
    const motion = mergeMotion(context?.motion, options.motion)
    if (motion !== undefined) resolved.motion = motion
    return resolved
}

/** Whether {@link resolve} would answer the same for both. */
function resolvesAlike(
    a: LayoutOptions,
    inA: LayoutContextValue | null,
    b: LayoutOptions,
    inB: LayoutContextValue | null
): boolean {
    return (
        a.layoutId === b.layoutId &&
        a.motion === b.motion &&
        PLAIN.every((name) => a[name] === b[name]) &&
        IDENTITY.every(
            (name) => name in a === name in b && Object.is(a[name], b[name])
        ) &&
        inA?.namespace === inB?.namespace &&
        inA?.motion === inB?.motion
    )
}

/** Gives `element` to the application's own ref; the result takes it back. */
function giveRef<E>(ref: Ref<E> | undefined, element: E): () => void {
    if (typeof ref === 'function') {
        const cleanup = ref(element)
        return typeof cleanup === 'function' ? cleanup : () => ref(null)
    }
    if (ref) ref.current = element
    return () => {
        if (ref) ref.current = null
    }
}

const supportsRefCleanup = Number.parseInt(reactVersion, 10) >= 19

/** One `useLayout`: what its last render said, and the element it registered. */
class Participant<E extends HTMLElement> {
    #element: E | null = null
    #scope: LayoutScope | null = null
    /** Takes the element out of its scope, pending the end of the task. */
    #remove: (() => void) | null = null
    /** The options its scope has. */
    #registered: LayoutOptions = {}
    #takeBack: (() => void) | null = null
    #ref: Ref<E> | undefined
    #touched: readonly LayoutScope[] = []

    constructor(
        private options: UseLayoutOptions<E>,
        private context: LayoutContextValue | null,
        private resolved = resolve(options, context)
    ) {}

    /** Render: the before-boxes of the whole scope (§4.1). */
    render(options: UseLayoutOptions<E>, context: LayoutContextValue | null) {
        if (!resolvesAlike(this.options, this.context, options, context))
            this.resolved = resolve(options, context)
        this.options = options
        this.context = context
        // a first render knows no document yet and touches every implicit root
        this.#touched = existingScopes(
            context,
            this.#element ? [this.#element.ownerDocument] : []
        )
        for (const scope of this.#touched) scope.touch()
    }

    commit(): void {
        const element = this.#element
        const scope = this.#scope
        if (element && scope) {
            if (!sameOptions(this.#registered, this.resolved)) {
                this.#registered = this.resolved
                scope.set(element, this.resolved)
            }
            scope.captureAdded(element)
            scope.commit()
        }
        for (const touched of this.#touched) touched.commit()
        if (this.#ref !== this.options.ref && element) this.#give(element)
    }

    #give(element: E): void {
        this.#takeBack?.()
        this.#ref = this.options.ref
        this.#takeBack = giveRef(this.#ref, element)
    }

    readonly attach = (element: E | null): void => {
        this.detach()
        if (!element) return
        this.#element = element
        this.#give(element)
        // the namespace and motion reach a registration through `set`
        this.#scope = scopeOf(this.context, element)
        this.#registered = this.resolved
        this.#remove = this.#scope.add(element, this.resolved)
    }

    detach(element: E | null = this.#element): void {
        if (!element || element !== this.#element) return
        this.#remove?.()
        this.#remove = null
        this.#scope = null
        this.#element = null
        this.#takeBack?.()
        this.#takeBack = null
    }
}

/**
 * Makes the element a participant of the nearest `LayoutGroup`'s scope, or of
 * the implicit root scope of its document. Every render captures the
 * before-boxes; the commit's layout effect queues the scope's one flush. The
 * returned callback is stable while the scope is.
 */
export function useLayout<E extends HTMLElement = HTMLElement>(
    options: UseLayoutOptions<E> = {}
): RefCallback<E> {
    const context = useContext(LayoutContext)
    const [participant] = useState(() => new Participant(options, context))
    participant.render(options, context)
    useIsoLayoutEffect(() => participant.commit())
    return useMemo<RefCallback<E>>(
        () => (element) => {
            participant.attach(element)
            if (supportsRefCleanup && element)
                return () => participant.detach(element)
        },
        // a participant of another scope is given its element again
        [participant, context?.scope]
    )
}

/**
 * Makes every commit of the calling component a layout trigger (§7.3, D6):
 * its render captures the nearest scope's before-boxes and its layout effect
 * queues that scope's one flush, exactly as a participant's render does,
 * without registering a participant. Call it in the component that owns state
 * whose change moves participants it does not render (memoized children).
 */
export function useLayoutTrigger(): void {
    const context = useContext(LayoutContext)
    // a scope that exists: the nearest group's, or the live implicit roots
    const touched = existingScopes(context, [])
    for (const scope of touched) scope.touch()
    const touchedRef = useRef(touched)
    touchedRef.current = touched
    useIsoLayoutEffect(() => {
        for (const scope of touchedRef.current) scope.commit()
    })
}

export interface LayoutGroupControl {
    /** `capture()` → `flushSync(fn)` → `flush()`, for changes no participant renders. */
    update(fn: () => void): Promise<LayoutReport>
    /** Every track of the scope jumps to its end and settles. */
    finish(): void
}

/** The nearest scope's control: the `LayoutGroup`'s, or the implicit root's. */
export function useLayoutGroup(): LayoutGroupControl {
    const context = useContext(LayoutContext)
    const scope = context?.scope
    return useMemo(
        () => ({
            update(fn) {
                if (!hasDOM()) {
                    fn()
                    return Promise.resolve({ status: 'no-change', snapped: [] })
                }
                return (scope ?? scopeOf(null)).update(fn)
            },
            finish() {
                ;(scope ?? existingScope(null))?.finish()
            },
        }),
        [scope]
    )
}
