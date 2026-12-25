import type { Resolver } from '@freestylejs/ani-core'
import { createStyleSheet } from '@freestylejs/ani-core/adapter'
import { type CSSProperties, useMemo, useRef } from 'react'
import { type Owned, useOwned } from './owned'

export type ElementRef = (element: HTMLElement | null) => void

export type StyleResolver = Resolver<Record<string, number>>

/** A ref callback that binds the attached element and unbinds the detached one. */
export function createElementRef(
    bind: (element: HTMLElement) => () => void
): ElementRef {
    let unbind: (() => void) | null = null
    return (element) => {
        unbind?.()
        unbind = element ? bind(element) : null
    }
}

export function bindOptions(
    resolver: StyleResolver | undefined
): { resolver: StyleResolver } | undefined {
    return resolver ? { resolver } : undefined
}

/** Holds the latest value without causing renders. */
export function useLatest<T>(value: T): { readonly current: T } {
    const ref = useRef(value)
    ref.current = value
    return ref
}

/** The initial inline style: computed on the first render, then stable. */
export function useInitialStyle(
    initialValue: Record<string, number> | undefined,
    resolver: StyleResolver | undefined
): CSSProperties | undefined {
    const ref = useRef<{ style: CSSProperties | undefined } | null>(null)
    ref.current ??= {
        style: initialValue
            ? createStyleSheet(initialValue, resolver)
            : undefined,
    }
    return ref.current.style
}

interface Bindable {
    bind(
        element: HTMLElement,
        options?: { resolver: StyleResolver }
    ): () => void
    dispose(): void
}

/**
 * The ref of an element an owned object writes: stable while the object is,
 * its `resolver` read when an element attaches.
 */
export function useOwnedRef(
    { slot }: Owned<Bindable>,
    resolver: StyleResolver | undefined
): ElementRef {
    const latest = useLatest(resolver)
    return useMemo(
        () =>
            createElementRef((element) =>
                // disposed by a hide that outlasted the microtask: the
                // reveal's re-created object binds instead
                slot.disposed
                    ? () => undefined
                    : slot.value.bind(element, bindOptions(latest.current))
            ),
        [slot, latest]
    )
}

/** `useFollow` and `useWaapiFollow`: `make` says whose clock the follower runs on. */
export function useFollowerOf<
    G extends Record<string, number>,
    O extends object,
    F extends Bindable,
>(
    make: (initial: G, options: O) => F,
    initial: G,
    options: O & { resolver?: StyleResolver | undefined }
): { ref: ElementRef; style: CSSProperties | undefined; follower: F } {
    const first = useRef({ initial, options })
    const owned = useOwned(() => {
        const { resolver: _resolver, ...rest } = first.current.options
        return make(first.current.initial, rest as unknown as O)
    }, [])
    const style = useInitialStyle(initial, options.resolver)
    const ref = useOwnedRef(owned, options.resolver)
    return { ref, style, follower: owned.value }
}
