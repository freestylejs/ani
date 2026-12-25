import type { Resolver } from '@freestylejs/ani-core'
import { createStyleSheet } from '@freestylejs/ani-core/adapter'
import type { Action } from 'svelte/action'
import type { Readable } from 'svelte/store'

export type StyleResolver = Resolver<Record<string, number>>

export function isReadable<T>(value: unknown): value is Readable<T> {
    return (
        typeof (value as { subscribe?: unknown } | null | undefined)
            ?.subscribe === 'function'
    )
}

/** `{ resolver }` for core's `bind`, without an explicit `undefined`. */
export function bindOptions(resolver: StyleResolver | undefined): {
    resolver?: StyleResolver
} {
    return resolver === undefined ? {} : { resolver }
}

/**
 * CSS declaration string (`"transform: translateX(0px); opacity: 0"`) for the
 * server-rendered `style` attribute, made by core's `createStyleSheet`.
 */
export function toStyleString(
    values: object,
    resolver: StyleResolver | undefined
): string {
    return toDeclarations(
        createStyleSheet(values as Record<string, number>, resolver)
    )
}

/** The `style` string of a value that may not be given. */
export function initialStyle(
    initialValue: object | undefined,
    resolver: StyleResolver | undefined
): string | undefined {
    return initialValue && toStyleString(initialValue, resolver)
}

/** Binds the node of an action to an object that is always the same. */
export function bindTo(
    source: {
        bind(
            node: HTMLElement,
            options: { resolver?: StyleResolver }
        ): () => void
    },
    resolver: StyleResolver | undefined
): Action<HTMLElement> {
    return (node) => ({ destroy: source.bind(node, bindOptions(resolver)) })
}

/**
 * Keeps one binding to `source`, or to each that a store holds in turn.
 * `again` binds anew, `stop` lets go.
 */
export function bindEach<S>(
    source: S | Readable<S>,
    bind: (source: S) => () => void
): { again(): void; stop(): void } {
    let current: S
    let unbind: (() => void) | undefined
    const again = (): void => {
        unbind?.()
        unbind = bind(current)
    }
    const follow = (next: S): void => {
        current = next
        again()
    }
    const unsubscribe = isReadable<S>(source)
        ? source.subscribe(follow)
        : follow(source)
    return {
        again,
        stop() {
            unsubscribe?.()
            unbind?.()
            unbind = undefined
        },
    }
}

/** Styles by camelCase name or custom property, as the text of a `style` attribute. */
export function toDeclarations(
    sheet: Readonly<Record<string, string | number>>
): string {
    const declarations: string[] = []
    for (const key in sheet) {
        const name = key.includes('-')
            ? key
            : key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
        declarations.push(`${name}: ${String(sheet[key])}`)
    }
    return declarations.join('; ')
}
