import type { Resolver } from '@freestylejs/ani-core'
import { createStyleSheet } from '@freestylejs/ani-core/adapter'
import {
    type ComponentPublicInstance,
    type ComputedRef,
    computed,
    getCurrentScope,
    onScopeDispose,
    type StyleValue,
} from 'vue'

/** What a Vue function ref receives. */
export type ElementRef = Element | ComponentPublicInstance | null

export type StyleTarget = { style: CSSStyleDeclaration }

type StyleResolver = Resolver<Record<string, number>>

/** Runs `dispose` with the current scope; outside one the caller disposes. */
export function onDispose(dispose: () => void): void {
    if (getCurrentScope()) onScopeDispose(dispose)
}

/** The styleable element behind a ref value: a component resolves to its `$el`. */
export function resolveTarget(value: ElementRef): StyleTarget | null {
    // `any`: a component's root may be a text or a comment
    const el = value !== null && '$el' in value ? value.$el : value
    return el?.style ? el : null
}

/** `bind` options for an optional resolver (`exactOptionalPropertyTypes`). */
export function withResolver(resolver?: StyleResolver): {
    resolver?: StyleResolver
} {
    return resolver ? { resolver } : {}
}

/** Initial inline style of `initialValue`, `undefined` without one. */
export function createInitialStyle(options: {
    initialValue?: object
    resolver?: StyleResolver | undefined
}): ComputedRef<StyleValue | undefined> {
    return computed(() =>
        options.initialValue
            ? createStyleSheet(
                  options.initialValue as Record<string, number>,
                  options.resolver
              )
            : undefined
    )
}

export interface ElementBinder {
    /** Ref callback: moves the binding to `value` (unbinds on `null`). */
    set(value: ElementRef): void
    /** Binds the current element again, e.g. after its source was swapped. */
    rebind(): void
    /** Unbinds and forgets the element. */
    dispose(): void
}

/**
 * Keeps at most one binding alive for the element it was last given.
 * `attach` binds a target through core and returns the unbind.
 */
export function createElementBinder(
    attach: (target: StyleTarget) => () => void
): ElementBinder {
    let target: StyleTarget | null = null
    let unbind: (() => void) | undefined

    const release = () => {
        unbind?.()
        unbind = undefined
    }
    const rebind = () => {
        release()
        if (target) unbind = attach(target)
    }

    return {
        set(value) {
            const next = resolveTarget(value)
            if (next === target) return
            target = next
            rebind()
        },
        rebind,
        dispose() {
            target = null
            release()
        },
    }
}

/**
 * The ref of an element that an object of this scope writes: both are let go
 * with the scope, the element first.
 */
export function bindOwned<T extends StyleTarget>(
    owned: {
        bind(target: T, options: { resolver?: StyleResolver }): () => void
        dispose(): void
    },
    resolver: StyleResolver | undefined
): (element: ElementRef) => void {
    const binder = createElementBinder((target) =>
        owned.bind(target as T, withResolver(resolver))
    )
    onDispose(() => {
        binder.dispose()
        owned.dispose()
    })
    return binder.set
}
