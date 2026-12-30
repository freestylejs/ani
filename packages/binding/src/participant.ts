import type { EngineOptions } from '@freestylejs/ani-layout/adapter'
import {
    existingScopes,
    type LayoutContextValue,
    type LayoutScope,
    mergeMotion,
    sameOptions,
    scopeOf,
} from './scopes'

/**
 * The participant's options with its groups' namespace and `motion` applied:
 * what it left out stays out. `layoutDependency` and `layoutKey` count when
 * they are there, as `undefined` too.
 */
function resolve(
    options: EngineOptions,
    context: LayoutContextValue | null
): EngineOptions {
    const to: { -readonly [K in keyof EngineOptions]: EngineOptions[K] } = {}
    const { layout, layoutId, layoutAnchor, layoutCrossfade } = options
    const { radius, promote } = options
    if (layout !== undefined) to.layout = layout
    if (layoutId !== undefined)
        to.layoutId =
            context?.namespace === undefined
                ? layoutId
                : `${context.namespace}/${layoutId}`
    if (layoutAnchor !== undefined) to.layoutAnchor = layoutAnchor
    if (layoutCrossfade !== undefined) to.layoutCrossfade = layoutCrossfade
    if ('layoutDependency' in options)
        to.layoutDependency = options.layoutDependency
    if ('layoutKey' in options) to.layoutKey = options.layoutKey
    if (radius !== undefined) to.radius = radius
    if (promote !== undefined) to.promote = promote
    const motion = mergeMotion(context?.motion, options.motion)
    if (motion !== undefined) to.motion = motion
    return to
}

/** Whether {@link resolve} would answer the same for both. */
function resolvesAlike(
    a: EngineOptions,
    inA: LayoutContextValue | null,
    b: EngineOptions,
    inB: LayoutContextValue | null
): boolean {
    return (
        a.layoutId === b.layoutId &&
        a.motion === b.motion &&
        a.layout === b.layout &&
        a.layoutAnchor === b.layoutAnchor &&
        a.layoutCrossfade === b.layoutCrossfade &&
        a.radius === b.radius &&
        a.promote === b.promote &&
        Object.is(a.layoutDependency, b.layoutDependency) &&
        'layoutDependency' in a === 'layoutDependency' in b &&
        Object.is(a.layoutKey, b.layoutKey) &&
        'layoutKey' in a === 'layoutKey' in b &&
        inA?.namespace === inB?.namespace &&
        inA?.motion === inB?.motion
    )
}

/** One `useLayout`: what its last render said, and the element it registered. */
export class Participant<O extends EngineOptions> {
    protected element: HTMLElement | null = null
    #scope: LayoutScope | null = null
    /** Takes the element out of its scope, pending the end of the task. */
    #remove: (() => void) | null = null
    /** The options its scope has. */
    #registered: EngineOptions = {}
    #touched: readonly LayoutScope[] = []
    protected options = {} as O
    #context: LayoutContextValue | null = null
    #resolved: EngineOptions | null = null

    /** Render: the before-boxes of the whole scope (§4.1). */
    render(options: O, context: LayoutContextValue | null): void {
        if (
            !this.#resolved ||
            !resolvesAlike(this.options, this.#context, options, context)
        )
            this.#resolved = resolve(options, context)
        this.options = options
        this.#context = context
        this.touch()
    }

    /** The before-boxes, of a change that says nothing new of the participant. */
    touch(): void {
        // a first render knows no document yet and touches every implicit root
        this.#touched = existingScopes(
            this.#context,
            this.element ? [this.element.ownerDocument] : []
        )
        for (const scope of this.#touched) scope.touch()
    }

    commit(sameTask?: boolean): void {
        const { element } = this
        const scope = this.#scope
        if (element && scope) {
            const resolved = this.#resolved!
            if (!sameOptions(this.#registered, resolved)) {
                this.#registered = resolved
                scope.set(element, resolved)
            }
            scope.captureAdded(element)
            scope.commit(sameTask)
        }
        for (const touched of this.#touched) touched.commit(sameTask)
    }

    attach(element: HTMLElement): void {
        this.element = element
        // the namespace and motion reach a registration through `set`
        this.#scope = scopeOf(this.#context, element)
        this.#registered = this.#resolved!
        this.#remove = this.#scope.add(element, this.#registered)
    }

    /** Whether it had an element. */
    detach(): boolean {
        if (!this.element) return false
        this.#remove?.()
        this.#remove = null
        this.#scope = null
        this.element = null
        return true
    }
}
