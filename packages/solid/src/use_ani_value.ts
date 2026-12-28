import type { AniBrowserList, AniBrowserValue } from '@freestylejs/ani-core'
import { same } from '@freestylejs/ani-core/adapter'
import {
    type Accessor,
    createEffect,
    createMemo,
    createSignal,
    untrack,
} from 'solid-js'
import type { Said } from './reading'

type Source<V> = {
    readonly value: V
    onUpdate(listener: () => void): () => void
}

/**
 * What a value says now, as content of the page: whoever reads it runs again
 * when it changes, so `select` as little as it shows.
 *
 * ```tsx
 * const percent = useAniValue(card, (v) => Math.round(v.opacity * 100))
 * return <p>{percent()}</p>
 * ```
 *
 * To move an element, give it `ref` and `style` of `useAni`: that renders nothing.
 */
export function useAniValue<G>(
    value: Said<AniBrowserValue<G>>
): Accessor<Readonly<G>>
export function useAniValue<G, T>(
    value: Said<AniBrowserValue<G>>,
    select: (value: Readonly<G>) => T
): Accessor<T>
export function useAniValue<G>(
    list: Said<AniBrowserList<G>>
): Accessor<readonly Readonly<G>[]>
export function useAniValue<G, T>(
    list: Said<AniBrowserList<G>>,
    select: (values: readonly Readonly<G>[]) => T
): Accessor<T>
export function useAniValue(
    source: Said<Source<any>>,
    select: (value: any) => unknown = (value) => value
): Accessor<unknown> {
    const from = typeof source === 'function' ? source : () => source
    const [moved, move] = createSignal(undefined, {
        equals: false,
        ownedWrite: true,
    })
    // never on a server
    createEffect(from, (now) => {
        // it may have moved since it was read
        if (!same(now.value, read)) move(undefined)
        return now.onUpdate(() => move(undefined))
    })
    let read: unknown
    return createMemo(
        () => {
            moved()
            const now = from()
            read = untrack(() => now.value)
            return select(read)
        },
        { equals: same }
    )
}
