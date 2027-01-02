import {
    entranceOf,
    PresenceBinding,
    popStyle as popStyleOf,
} from '@freestylejs/ani-binding'
import type { Style } from '@freestylejs/ani-core'
import { type Drawable, noteOwnedWrite } from '@freestylejs/ani-core/adapter'
import type {
    PresenceMotion,
    PresenceOptions,
    PresenceRender,
} from '@freestylejs/ani-layout'
import { enteringStyle, resolveMaxExit } from '@freestylejs/ani-layout/adapter'
import {
    type CSSProperties,
    type RefCallback,
    useContext,
    useMemo,
    useRef,
    useState,
} from 'react'
import { useIsoInsertionEffect, useIsoLayoutEffect } from '../../owned'
import { LayoutContext, PresenceContext } from '../context'
import { DEV } from '../env'

export interface UsePresenceResult<E extends HTMLElement> {
    ref: RefCallback<E>
    style: CSSProperties | undefined
    isPresent: boolean
    /** Custom value passed through AnimatePresence. */
    custom: unknown
}

/**
 * The returned style is presence's own output, written through React's
 * `style` prop: in development its changed keys are noted in Ani's write
 * ledger right after the commit (layout's owned-write check, §7.6).
 */
const useOwnedStyle: (
    binding: { readonly element: HTMLElement | null },
    style: CSSProperties | undefined
) => void = DEV
    ? (binding, style) => {
          const rendered = useRef<CSSProperties | undefined>(undefined)
          useIsoLayoutEffect(() => {
              const previous = rendered.current
              rendered.current = style
              const { element } = binding
              if (previous === style || !element) return
              for (const key of Object.keys({ ...previous, ...style }))
                  noteOwnedWrite(element, key)
          })
      }
    : () => undefined

/**
 * How an element inside `AnimatePresence` enters and leaves.
 *
 * ```tsx
 * const toast = usePresence({ enter: { opacity: 1 }, exit: { opacity: 0 } })
 * return <div ref={toast.ref} style={toast.style} />
 * ```
 *
 * It comes in from where `exit` ends unless `initial` says. Once it is in, its
 * styles are the page's own again, so `enter` ends as the page has it. Both are
 * read when the element mounts.
 */
export function usePresence<G, E extends HTMLElement, R extends Style>(
    motion: PresenceMotion<G>,
    options: PresenceOptions<G> & PresenceRender<G, R>
): UsePresenceResult<E>
/** Without a `render` each key is the style of its name, so each has to be one. */
export function usePresence<G = any, E extends HTMLElement = HTMLElement>(
    motion: PresenceMotion<G> & Drawable<G, unknown>,
    options?: PresenceOptions<G>
): UsePresenceResult<E>
export function usePresence<E extends HTMLElement>(
    motion: PresenceMotion,
    options?: PresenceOptions
): UsePresenceResult<E> {
    resolveMaxExit(options?.maxExit, 'usePresence')
    const context = useContext(PresenceContext)
    const groupClock = useContext(LayoutContext)?.presenceClock
    // the entrance that is over. One that turns an exit back is another: React
    // has to know its styles to take them away once it is over
    const [entered, setEntered] = useState<number | null>(null)
    const [binding] = useState(
        () => new PresenceBinding<E>(motion, options, setEntered)
    )
    const applyInitial = context !== null && entered !== entranceOf(context)
    // what the page shows, not what a render that waits for data would: told
    // before the element is given to `ref`
    useIsoInsertionEffect(() => {
        binding.context = context
        binding.groupClock = groupClock
        binding.motion = motion
        binding.options = options
    })

    useIsoLayoutEffect(() => {
        if (!binding.context) return
        binding.attach()
        return binding.detach
    }, [binding])

    useIsoLayoutEffect(() => {
        binding.start()
    }, [
        binding,
        context?.present,
        context?.willEnter,
        context?.token,
        context?.popLayout,
    ])

    // it enters once by the motion it has then
    const initialStyle = useMemo(
        () =>
            context?.willEnter
                ? (enteringStyle(motion, options) as CSSProperties)
                : undefined,
        [context?.willEnter]
    )
    // measured in the render that exits, before React mutates the DOM
    const popping = context !== null && !context.present && context.popLayout
    const popStyle = useMemo<CSSProperties | undefined>(() => {
        const { element } = binding
        if (!popping || !element) return undefined
        // an entrance cut short: what it is drawing stays its own to write
        return {
            ...(applyInitial ? initialStyle : undefined),
            ...popStyleOf(element, context!),
        }
    }, [popping, context?.token])

    const style = popStyle ?? (applyInitial ? initialStyle : undefined)
    useOwnedStyle(binding, style)

    return {
        ref: binding.ref,
        style,
        isPresent: context?.present ?? true,
        custom: context?.custom,
    }
}
