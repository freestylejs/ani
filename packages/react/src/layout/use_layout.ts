import {
    existingScope,
    existingScopes,
    hasDOM,
    Participant,
    scopeOf,
} from '@freestylejs/ani-binding'
import type { LayoutOptions, LayoutReport } from '@freestylejs/ani-layout'
import {
    type EngineOptions,
    layoutMotioned,
} from '@freestylejs/ani-layout/adapter'
import {
    type Ref,
    type RefCallback,
    version as reactVersion,
    useContext,
    useMemo,
    useRef,
    useState,
} from 'react'
import { flushSync } from 'react-dom'
import { useIsoLayoutEffect } from '../owned'
import { LayoutContext } from './context'

export interface UseLayoutOptions<E extends HTMLElement> extends LayoutOptions {
    /** The application's own ref, given the element too. */
    ref?: Ref<E>
}

/** `UseLayoutOptions`, as the engine reads them. */
interface Said<E extends HTMLElement> extends EngineOptions {
    ref?: Ref<E>
}

/** Gives `element` to the application's own ref; the result takes it back. */
function giveRef<E>(ref: Ref<E> | undefined, element: E): () => void {
    if (typeof ref === 'function') {
        const cleanup = ref(element)
        return typeof cleanup === 'function' ? cleanup : () => ref(null)
    }
    if (ref) ref.current = element
    return () => {
        if (ref) ref.current = null
    }
}

const supportsRefCleanup = Number.parseInt(reactVersion, 10) >= 19

/** One `useLayout`, and the application's own ref. */
class ReactParticipant<E extends HTMLElement> extends Participant<Said<E>> {
    #takeBack: (() => void) | null = null
    #ref: Ref<E> | undefined

    override commit(): void {
        super.commit()
        if (this.#ref !== this.options.ref && this.element) this.#give()
    }

    #give(element = this.element as E): void {
        this.#takeBack?.()
        this.#ref = this.options.ref
        this.#takeBack = giveRef(this.#ref, element)
    }

    readonly ref = (element: E | null): void => {
        this.leave()
        if (!element) return
        this.#give(element)
        this.attach(element)
    }

    leave(element: HTMLElement | null = this.element): void {
        if (element !== this.element || !this.detach()) return
        this.#takeBack?.()
        this.#takeBack = null
    }
}

/**
 * The element moves to where layout puts it, from where it was:
 * `<li ref={useLayout()} />`.
 *
 * It takes part in the nearest `LayoutGroup`, or in its document's own. Every render captures the
 * before-boxes; the commit's layout effect queues the scope's one flush. The
 * returned callback is stable while the scope is.
 */
export function useLayout<E extends HTMLElement = HTMLElement>(
    options: UseLayoutOptions<E> = {}
): RefCallback<E> {
    const context = useContext(LayoutContext)
    const [participant] = useState(() => new ReactParticipant<E>())
    participant.render(layoutMotioned(options), context)
    useIsoLayoutEffect(() => participant.commit())
    return useMemo<RefCallback<E>>(
        () => (element) => {
            participant.ref(element)
            if (supportsRefCleanup && element)
                return () => participant.leave(element)
        },
        // a participant of another scope is given its element again
        [participant, context?.scope]
    )
}

/**
 * Makes every commit of the calling component a layout trigger (§7.3, D6):
 * its render captures the nearest scope's before-boxes and its layout effect
 * queues that scope's one flush, exactly as a participant's render does,
 * without registering a participant. Call it in the component that owns state
 * whose change moves participants it does not render (memoized children).
 */
export function useLayoutTrigger(): void {
    const context = useContext(LayoutContext)
    // a scope that exists: the nearest group's, or the live implicit roots
    const touched = existingScopes(context, [])
    for (const scope of touched) scope.touch()
    const touchedRef = useRef(touched)
    touchedRef.current = touched
    useIsoLayoutEffect(() => {
        for (const scope of touchedRef.current) scope.commit()
    })
}

export interface LayoutGroupControl {
    /** `capture()` → `flushSync(fn)` → `flush()`, for changes no participant renders. */
    update(fn: () => void): Promise<LayoutReport>
    /** Every track of the scope jumps to its end and settles. */
    finish(): void
}

/** The nearest scope's control: the `LayoutGroup`'s, or the implicit root's. */
export function useLayoutGroup(): LayoutGroupControl {
    const context = useContext(LayoutContext)
    const scope = context?.scope
    return useMemo(
        () => ({
            update(fn) {
                if (!hasDOM()) {
                    fn()
                    return Promise.resolve({ status: 'no-change', snapped: [] })
                }
                return (scope ?? scopeOf(null)).update(() => flushSync(fn))
            },
            finish() {
                ;(scope ?? existingScope(null))?.finish()
            },
        }),
        [scope]
    )
}
