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

/**
 * An effect whose errors all reach the `<Errored>` around it, as those of a
 * component do. Solid gives it what `says` throws, and only prints what
 * `reads` throws: options that are wrong would do nothing, and say so nowhere
 * a page can see.
 */
export function follow<T>(
    reads: () => T,
    // biome-ignore lint/suspicious/noConfusingVoidType: what an effect of Solid may return
    says: (now: T) => void | (() => void)
): void {
    createEffect(reads, {
        effect: says,
        error: (thrown) => {
            throw thrown
        },
    })
}

/**
 * Ends `made` with the component, once everything else of it has ended: a
 * gesture it cancels may still say where a value goes.
 */
export function ownAtEnd(made: { dispose(): void }): void {
    onCleanup(() => queueMicrotask(() => made.dispose()))
}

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
    says: (now: T) => void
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
    follow(
        () => {
            came()
            return asks()
        },
        (now) => {
            if (given !== shown) show(given!)
            first = false
            says(now)
        }
    )
    onCleanup(left)
    return (element) => {
        given = { element, owner: getOwner() }
        // the first ones are there by the time the effect runs
        if (!first) come(undefined)
    }
}
