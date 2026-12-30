import type { AniBrowserList, AniBrowserValue } from '@freestylejs/ani-core'
import { same } from '@freestylejs/ani-core/adapter'
import { type Readable, readable } from 'svelte/store'

type Source<V> = {
    readonly value: V
    onUpdate(listener: (frame: { readonly value: V }) => void): () => void
}

/**
 * What a value says now, as content of the page: a store that changes when it
 * does, so `select` as little as it shows.
 *
 * ```svelte
 * const percent = useAniValue(card, (v) => Math.round(v.opacity * 100))
 * <p>{$percent}%</p>
 * ```
 */
export function useAniValue<G>(value: AniBrowserValue<G>): Readable<Readonly<G>>
export function useAniValue<G, T>(
    value: AniBrowserValue<G>,
    select: (value: Readonly<G>) => T
): Readable<T>
export function useAniValue<G>(
    list: AniBrowserList<G>
): Readable<readonly Readonly<G>[]>
export function useAniValue<G, T>(
    list: AniBrowserList<G>,
    select: (values: readonly Readonly<G>[]) => T
): Readable<T>
export function useAniValue(
    source: Source<any>,
    select: (value: any) => unknown = (value) => value
): Readable<unknown> {
    let last = select(source.value)
    return readable(last, (set) => {
        const tell = (value: unknown): void => {
            const said = select(value)
            if (same(last, said)) return
            last = said
            set(said)
        }
        tell(source.value)
        return source.onUpdate(({ value }) => tell(value))
    })
}
