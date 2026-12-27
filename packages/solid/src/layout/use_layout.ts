import {
    existingScope,
    existingScopes,
    hasDOM,
    Participant,
    scopeOf,
} from '@freestylejs/ani-binding'
import type { LayoutReport } from '@freestylejs/ani-layout'
import { layoutMotioned } from '@freestylejs/ani-layout/adapter'
import type { LayoutOptions } from '@freestylejs/ani-layout/next'
import {
    type Accessor,
    createEffect,
    flush,
    untrack,
    useContext,
} from 'solid-js'
import { read, type Said, useElement } from '../reading'
import { beforeNext, ends, LayoutContext } from './context'

export type UseLayoutOptions = LayoutOptions

/**
 * The element moves to where layout puts it, from where it was:
 * `<li ref={useLayout()} />`.
 *
 * It takes part in the nearest `LayoutGroup`, or in the page's own. Elements
 * that come or go are seen. What else moves them is told to the group
 * (`on`), to `useLayoutTrigger`, or read by the options of one of them.
 */
export function useLayout<E extends HTMLElement = HTMLElement>(
    options: Said<UseLayoutOptions> = {}
): (element: E | null) => void {
    const context = useContext(LayoutContext)
    const participant = new Participant()
    return useElement<E, void>(
        (element) => {
            participant.attach(element)
            return () => {
                // it goes before the page changes: those that stay move
                if (!ends(context && untrack(context).scope))
                    participant.touch()
                participant.detach()
                // after all that go with it
                queueMicrotask(() => participant.commit())
            }
        },
        () => {
            participant.render(
                layoutMotioned(read(options)),
                context?.() ?? null
            )
            if (typeof options === 'function')
                beforeNext(() => participant.touch())
        },
        () => participant.commit()
    )
}

/**
 * Elements of the nearest group move when what `on` reads changes, whoever
 * moves them: call it where that state is.
 *
 * ```tsx
 * useLayoutTrigger(() => [items(), isOpen()])
 * ```
 */
export function useLayoutTrigger(on: Accessor<unknown>): void {
    const context = useContext(LayoutContext)
    createEffect(
        () => {
            on()
            // a scope that exists: the nearest group's, or the live implicit roots
            const touched = existingScopes(context?.() ?? null, [])
            const touch = () => {
                for (const scope of touched) scope.touch()
            }
            touch()
            beforeNext(touch)
            return touched
        },
        (touched) => {
            for (const scope of touched) scope.commit()
        }
    )
}

export interface LayoutGroupControl {
    /** Runs `fn`, shows what it wrote at once, and moves what that moved. */
    update(fn: () => void): Promise<LayoutReport>
    /** Every track of the scope jumps to its end and settles. */
    finish(): void
}

/** The nearest scope's control: the `LayoutGroup`'s, or the implicit root's. */
export function useLayoutGroup(): LayoutGroupControl {
    const context = useContext(LayoutContext)
    const scope = context && untrack(context).scope
    return {
        update(fn) {
            if (!hasDOM()) {
                fn()
                return Promise.resolve({ status: 'no-change', snapped: [] })
            }
            return (scope ?? scopeOf(null)).update(() => flush(fn))
        },
        finish() {
            ;(scope ?? existingScope(null))?.finish()
        },
    }
}
