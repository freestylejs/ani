import { same } from '@freestylejs/ani-core/adapter'
import type { AniList, AniValue } from '@freestylejs/ani-core/next'
import {
    type Accessor,
    createEffect,
    createMemo,
    createSignal,
    onCleanup,
    untrack,
} from 'solid-js'

type Source<V> = {
    readonly value: V
    onUpdate(listener: (frame: { readonly value: V }) => void): () => void
}

/**
 * What a value says now, as content of the page: whoever reads it runs again
 * when it changes, so `select` as little as it shows.
 *
 * ```tsx
 * const percent = createAniValue(card, (v) => Math.round(v.opacity * 100))
 * ```
 */
export function createAniValue<G>(value: AniValue<G>): Accessor<Readonly<G>>
export function createAniValue<G, T>(
    value: AniValue<G>,
    select: (value: Readonly<G>) => T
): Accessor<T>
export function createAniValue<G>(
    list: AniList<G>
): Accessor<readonly Readonly<G>[]>
export function createAniValue<G, T>(
    list: AniList<G>,
    select: (values: readonly Readonly<G>[]) => T
): Accessor<T>
export function createAniValue(
    source: Source<any>,
    select: (value: any) => unknown = (value) => value
): Accessor<unknown> {
    const [value, setValue] = createSignal(source.value)
    // never on a server
    createEffect(() => {
        untrack(() => setValue(() => source.value))
        onCleanup(source.onUpdate((frame) => setValue(() => frame.value)))
    })
    return createMemo(() => select(value()), undefined, { equals: same })
}
