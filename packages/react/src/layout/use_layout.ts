import type { LayoutOptions, LayoutReport } from '@freestylejs/ani-layout'
import {
    type Ref,
    type RefCallback,
    version as reactVersion,
    useContext,
    useMemo,
    useRef,
} from 'react'

import { useIsoLayoutEffect } from '../ani/owned'
import {
    assignRef,
    existingScope,
    existingScopes,
    hasDOM,
    LayoutContext,
    type LayoutContextValue,
    type LayoutScope,
    mergeMotion,
    sameOptions,
    scopeOf,
    validateMotion,
    validateMotionLayers,
} from './context'

export interface UseLayoutOptions<E extends HTMLElement> extends LayoutOptions {
    ref?: Ref<E>
}

/** The participant's options with its groups' namespace and `motion` applied. */
function resolve(
    options: LayoutOptions,
    context: LayoutContextValue | null
): LayoutOptions {
    validateMotion(options.motion)
    validateMotionLayers([context?.motion, options.motion])
    const motion = mergeMotion(context?.motion, options.motion)
    const layoutId =
        options.layoutId !== undefined && context?.namespace !== undefined
            ? `${context.namespace}/${options.layoutId}`
            : options.layoutId
    return {
        ...(options.layout !== undefined && { layout: options.layout }),
        ...(layoutId !== undefined && { layoutId }),
        ...(options.layoutAnchor !== undefined && {
            layoutAnchor: options.layoutAnchor,
        }),
        ...(options.layoutCrossfade !== undefined && {
            layoutCrossfade: options.layoutCrossfade,
        }),
        ...('layoutDependency' in options && {
            layoutDependency: options.layoutDependency,
        }),
        ...('layoutKey' in options && {
            layoutKey: options.layoutKey,
        }),
        ...(options.radius !== undefined && { radius: options.radius }),
        ...(options.promote !== undefined && { promote: options.promote }),
        ...(motion !== undefined && { motion }),
    }
}

interface Registration {
    readonly scope: LayoutScope
    readonly remove: () => void
    options: LayoutOptions
}

const supportsRefCleanup = Number.parseInt(reactVersion, 10) >= 19

/**
 * Makes the element a participant of the nearest `LayoutGroup`'s scope, or of
 * the implicit root scope of its document. Every render captures the
 * before-boxes; the commit's layout effect queues the scope's one flush. The
 * returned callback is stable while the scope is.
 */
export function useLayout<E extends HTMLElement = HTMLElement>(
    options: UseLayoutOptions<E> = {}
): RefCallback<E> {
    const context = useContext(LayoutContext)
    const element = useRef<E | null>(null)
    const latest = useRef(options)
    latest.current = options
    const resolved = resolve(options, context)
    const latestResolved = useRef(resolved)
    latestResolved.current = resolved
    const registration = useRef<Registration | null>(null)
    const previousRef = useRef(options.ref)
    const forwardedCleanup = useRef<(() => void) | undefined>(undefined)

    // render: the before-boxes of the whole scope (§4.1); a first render
    // knows no document yet and touches every implicit root
    const touched = existingScopes(
        context,
        element.current ? [element.current.ownerDocument] : []
    )
    for (const scope of touched) scope.touch()
    const touchedRef = useRef(touched)
    touchedRef.current = touched

    useIsoLayoutEffect(() => {
        const current = registration.current
        if (current && element.current) {
            if (!sameOptions(current.options, latestResolved.current)) {
                current.options = latestResolved.current
                current.scope.set(element.current, current.options)
            }
            current.scope.captureAdded(element.current)
        }
        current?.scope.commit()
        for (const scope of touchedRef.current) scope.commit()
    })

    useIsoLayoutEffect(() => {
        const previous = previousRef.current
        if (previous === latest.current.ref) return
        if (element.current) {
            const cleanup = forwardedCleanup.current
            forwardedCleanup.current = undefined
            if (cleanup) cleanup()
            else assignRef(previous, null)
            forwardedCleanup.current = assignRef(
                latest.current.ref,
                element.current
            )
        }
        previousRef.current = latest.current.ref
    }, [options.ref])

    const scope = context?.scope
    const contextRef = useRef(context)
    contextRef.current = context
    return useMemo<RefCallback<E>>(
        () => (next) => {
            const detach = () => {
                if (!element.current) return
                registration.current?.remove()
                registration.current = null
                element.current = null
                const cleanup = forwardedCleanup.current
                forwardedCleanup.current = undefined
                if (cleanup) cleanup()
                else assignRef(previousRef.current, null)
            }

            detach()
            element.current = next
            if (!next) return
            const forwarded = latest.current.ref
            previousRef.current = forwarded
            forwardedCleanup.current = assignRef(forwarded, next)
            // the namespace and motion reach a registration through `set`
            const target = scopeOf(contextRef.current, next)
            const participant = latestResolved.current
            registration.current = {
                scope: target,
                remove: target.add(next, participant),
                options: participant,
            }
            if (supportsRefCleanup) {
                return () => {
                    if (element.current === next) detach()
                }
            }
        },
        [scope]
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
                return (scope ?? scopeOf(null)).update(fn)
            },
            finish() {
                ;(scope ?? existingScope(null))?.finish()
            },
        }),
        [scope]
    )
}
