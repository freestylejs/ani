import type { Resolver } from '@freestylejs/ani-core'
import { createStyleSheet } from '@freestylejs/ani-core/adapter'
import {
    type Accessor,
    createComputed,
    type JSX,
    on,
    onCleanup,
    untrack,
} from 'solid-js'

/**
 * Initial inline style of `initialValue` in Solid's CSS convention
 * (kebab-case keys; custom properties are kept), or `undefined`.
 */
export function createInitialStyle(
    initialValue: Record<string, number> | undefined,
    resolver: Resolver<Record<string, number>> | undefined
): JSX.CSSProperties | undefined {
    if (initialValue === undefined) return undefined
    return toCssNames(createStyleSheet(initialValue, resolver))
}

/** The names Solid writes, by those Ani gives. */
const NAMES = /*@__PURE__*/ new Map<string, string>()

function nameOf(key: string): string {
    if (key.includes('-')) return key
    let name = NAMES.get(key)
    if (name === undefined) {
        name = key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)
        NAMES.set(key, name)
    }
    return name
}

/** Styles by camelCase name or custom property, by the names Solid writes. */
export function toCssNames(
    sheet: Readonly<Record<string, string | number>>
): JSX.CSSProperties {
    const style: Record<string, string | number> = {}
    for (const key of Object.keys(sheet)) style[nameOf(key)] = sheet[key]!
    return style as JSX.CSSProperties
}

/** `resolver` as bind options (core rejects an explicit `undefined`). */
export function bindOptions(
    resolver: Resolver<Record<string, number>> | undefined
): { resolver?: Resolver<Record<string, number>> } {
    return resolver === undefined ? {} : { resolver }
}

/**
 * Binds elements to a source through core and releases each with the owner
 * that attached it. When `track` is set, a change of `source` rebinds every
 * attached element to the new source.
 */
export function createBinder<S>(source: Accessor<S>, track: boolean) {
    interface Slot {
        bind: (source: S) => () => void
        release: () => void
    }
    const slots = new Set<Slot>()

    if (track) {
        createComputed(
            on(
                source,
                (next) => {
                    for (const slot of slots) {
                        slot.release()
                        slot.release = slot.bind(next)
                    }
                },
                { defer: true }
            )
        )
    }

    return (bind: (source: S) => () => void): void => {
        const slot: Slot = { bind, release: bind(untrack(source)) }
        slots.add(slot)
        onCleanup(() => {
            slots.delete(slot)
            slot.release()
        })
    }
}
