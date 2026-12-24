import { same } from '@freestylejs/ani-core/adapter'
import type { AniList, AniValue } from '@freestylejs/ani-core/next'
import {
    type ComputedRef,
    computed,
    getCurrentInstance,
    getCurrentScope,
    onMounted,
    onScopeDispose,
    shallowRef,
} from 'vue'

type Readable<V> = {
    readonly value: V
    onUpdate(listener: (frame: { readonly value: V }) => void): () => void
}

/**
 * What a value says now, as content of the page: whoever reads it renders when
 * it changes, so `select` as little as it shows.
 *
 * ```ts
 * const percent = useAniValue(card, (v) => Math.round(v.opacity * 100))
 * ```
 */
export function useAniValue<G>(value: AniValue<G>): ComputedRef<Readonly<G>>
export function useAniValue<G, T>(
    value: AniValue<G>,
    select: (value: Readonly<G>) => T
): ComputedRef<T>
export function useAniValue<G>(
    list: AniList<G>
): ComputedRef<readonly Readonly<G>[]>
export function useAniValue<G, T>(
    list: AniList<G>,
    select: (values: readonly Readonly<G>[]) => T
): ComputedRef<T>
export function useAniValue(
    source: Readable<any>,
    select: (value: any) => unknown = (value) => value
): ComputedRef<unknown> {
    const now = shallowRef(source.value)
    let undo: (() => void) | undefined
    const start = (): void => {
        now.value = source.value
        undo = source.onUpdate(({ value }) => {
            now.value = value
        })
    }
    if (getCurrentInstance()) onMounted(start)
    else start()
    if (getCurrentScope()) onScopeDispose(() => undo?.())
    /** What it said last: the same again is the same object, and renders nothing. */
    let last: { readonly said: unknown } | null = null
    return computed(() => {
        const said = select(now.value)
        if (last === null || !same(last.said, said)) last = { said }
        return last.said
    })
}
