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

/** Runs `fn` when `owner` ends, whoever asks for it; at once where it has. */
export function whenGone(
    owner: ReturnType<typeof getOwner>,
    fn: () => void
): void {
    if (owner === null) return
    if (isDisposed(owner)) fn()
    else runWithOwner(owner, () => onCleanup(fn))
}

interface Given {
    readonly element: Element | null
    readonly owner: ReturnType<typeof getOwner>
}

/**
 * A `ref` whose element is given to `attach` once it is in the page: Solid
 * gives a `ref` its element before that. What `attach` returns runs when the
 * element goes, before the page changes.
 *
 * `asks` reads what the hook goes by, before the page changes, and `says` is
 * told of it after, once the element is there.
 */
export function useElement<E extends Element, T>(
    attach: (element: E) => () => void,
    asks: () => T,
    says: (now: T, first: boolean) => void
): (element: E | null) => void {
    let given: Given | null = null
    let shown: Given | null = null
    let leave: (() => void) | null = null
    let first = true
    const own = getOwner()
    const [came, come] = createSignal(undefined, {
        equals: false,
        ownedWrite: true,
    })
    const left = (): void => {
        leave?.()
        leave = null
    }
    const show = (now: Given): void => {
        shown = now
        left()
        if (now.element === null) return
        leave = attach(now.element as E)
        // an element of a part of the page that goes before the component does
        if (now.owner !== own)
            whenGone(now.owner, () => {
                if (shown === now) left()
            })
    }
    createEffect(
        () => {
            came()
            return { now: asks() }
        },
        ({ now }) => {
            if (given !== shown) show(given!)
            says(now, first)
            first = false
        }
    )
    onCleanup(left)
    return (element) => {
        given = { element, owner: getOwner() }
        // the first ones are there by the time the effect runs
        if (!first) come(undefined)
    }
}
