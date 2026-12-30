import type { AniBrowserList, AniBrowserValue } from '@freestylejs/ani-core'
import { same } from '@freestylejs/ani-core/adapter'
import { useCallback, useRef, useSyncExternalStore } from 'react'

type Readable<V> = {
    readonly value: V
    onUpdate(listener: () => void): () => void
}

/**
 * What a value says now, as content of the page: the component renders when
 * it changes, so `select` as little as it shows.
 *
 * ```tsx
 * const percent = useAniValue(card, (v) => Math.round(v.opacity * 100))
 * ```
 *
 * To move an element, spread `ref` and `style` of `useAni`: that renders nothing.
 */
export function useAniValue<G>(value: AniBrowserValue<G>): Readonly<G>
export function useAniValue<G, T>(
    value: AniBrowserValue<G>,
    select: (value: Readonly<G>) => T
): T
export function useAniValue<G>(list: AniBrowserList<G>): readonly Readonly<G>[]
export function useAniValue<G, T>(
    list: AniBrowserList<G>,
    select: (values: readonly Readonly<G>[]) => T
): T
export function useAniValue(
    source: Readable<any>,
    select?: (value: any) => unknown
): unknown {
    /** What it said last: the same again is the same object, and renders nothing. */
    const last = useRef<{ readonly said: unknown } | null>(null)
    /** What this render's `select` said, and of what: React asks it more than once. */
    let answer: { readonly of: unknown; readonly said: unknown } | null = null
    const read = (): unknown => {
        const { value } = source
        if (answer !== null && same(answer.of, value)) return answer.said
        const said = select === undefined ? value : select(value)
        if (last.current === null || !same(last.current.said, said))
            last.current = { said }
        const { said: kept } = last.current
        answer = { of: value, said: kept }
        return kept
    }
    const subscribe = useCallback(
        (listener: () => void) => source.onUpdate(listener),
        [source]
    )
    return useSyncExternalStore(subscribe, read, read)
}
