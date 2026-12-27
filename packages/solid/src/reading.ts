import {
    type Accessor,
    createEffect,
    createSignal,
    getOwner,
    isDisposed,
    onCleanup,
    runWithOwner,
} from 'solid-js'

/**
 * What a hook is told: as it is, or a function that says it. What React says
 * again at every render, a function says again whenever what it reads changes.
 */
export type Said<T> = T | Accessor<T>

/** What it says now. Whoever watches knows what it reads, getters of the options too. */
export const read = <T extends object>(said: Said<T>): T =>
    typeof said === 'function' ? (said as Accessor<T>)() : { ...said }

/** Runs `fn` when `owner` ends, whoever asks for it. */
export function whenGone(
    owner: ReturnType<typeof getOwner>,
    fn: () => void
): void {
    if (owner !== null && !isDisposed(owner))
        runWithOwner(owner, () => onCleanup(fn))
}

/**
 * A `ref` whose element is given to `attach` once it is in the page: Solid
 * gives a `ref` its element before that. What `attach` returns runs when the
 * element goes, before the page changes.
 */
export function useElement<E extends Element>(
    attach: (element: E) => () => void
): (element: E | null) => void {
    interface Given {
        readonly element: E | null
        readonly owner: ReturnType<typeof getOwner>
    }
    let given: Given | null = null
    let shown: Given | null = null
    let leave: (() => void) | null = null
    let mounted = false
    const own = getOwner()
    const [came, come] = createSignal(undefined, {
        equals: false,
        ownedWrite: true,
    })
    const left = (): void => {
        leave?.()
        leave = null
    }
    createEffect(came, () => {
        mounted = true
        if (given === shown) return
        const now = given!
        shown = now
        left()
        if (now.element === null) return
        leave = attach(now.element)
        // an element of a part of the page that goes before the component does
        if (now.owner !== own)
            whenGone(now.owner, () => {
                if (shown === now) left()
            })
    })
    onCleanup(left)
    return (element) => {
        given = { element, owner: getOwner() }
        // the first ones are there by the time the effect runs
        if (mounted) come(undefined)
    }
}
