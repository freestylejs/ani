import {
    type AnyPresenceOptions,
    PresenceBinding,
    type PresenceEngine,
    popStyle as popStyleOf,
} from '@freestylejs/ani-binding'
import type { GroupableRecord } from '@freestylejs/ani-core'
import { createStyleSheet, noteOwnedWrite } from '@freestylejs/ani-core/adapter'
import {
    createPresence,
    type PresenceMotion,
    type PresenceOptions,
} from '@freestylejs/ani-layout'
import { resolveMaxExit } from '@freestylejs/ani-layout/adapter'
import {
    type CSSProperties,
    type RefCallback,
    useContext,
    useMemo,
    useRef,
    useState,
} from 'react'
import { useIsoLayoutEffect } from '../../ani/owned'
import { LayoutContext, PresenceContext } from '../context'
import { DEV } from '../env'

export interface UsePresenceResult<E extends HTMLElement> {
    ref: RefCallback<E>
    style: CSSProperties | undefined
    isPresent: boolean
    /** Custom value passed through AnimatePresence. */
    custom: unknown
}

export type ReactPresenceEngine<M, O> = PresenceEngine<M, O, CSSProperties>

const ENGINE: ReactPresenceEngine<
    PresenceMotion<GroupableRecord>,
    PresenceOptions
> = {
    create: (element, motion, options) =>
        createPresence(element, motion, options),
    // the same resolver the enter writes with, so the first painted frame
    // (and SSR markup) carries the declarations the enter animates from
    entering: (motion, options) =>
        motion.initial &&
        (createStyleSheet(
            motion.initial as Record<string, number>,
            options?.resolver
        ) as CSSProperties),
    enteringOf: (motion, options) => [motion.initial, options?.resolver],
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
 * Creates a per-element presence handle bound to the surrounding
 * AnimatePresence. The returned style is undefined at rest; it carries
 * `motion.initial` for the first enter and popLayout positioning during exit.
 */
export function usePresence<
    G extends GroupableRecord,
    E extends HTMLElement = HTMLElement,
>(motion: PresenceMotion<G>, options?: PresenceOptions): UsePresenceResult<E> {
    return usePresenceOf(ENGINE, motion as never, options)
}

/** `usePresence`, whatever engine moves the element. */
export function usePresenceOf<
    M,
    O extends AnyPresenceOptions,
    E extends HTMLElement = HTMLElement,
>(
    engine: ReactPresenceEngine<M, O>,
    motion: M,
    options: O | undefined
): UsePresenceResult<E> {
    resolveMaxExit(options?.maxExit, 'usePresence')
    const context = useContext(PresenceContext)
    const groupClock = useContext(LayoutContext)?.presenceClock
    const [applyInitial, setApplyInitial] = useState(true)
    const [binding] = useState(
        () =>
            new PresenceBinding<M, O, E>(engine, motion, options, () =>
                setApplyInitial(false)
            )
    )
    binding.context = context
    binding.groupClock = groupClock
    binding.motion = motion
    binding.options = options

    useIsoLayoutEffect(() => {
        if (!binding.context) return
        binding.attach()
        return binding.detach
    }, [binding])

    useIsoLayoutEffect(() => {
        binding.start()
    }, [binding, context?.present, context?.willEnter, context?.token])

    const initialStyle = useMemo(
        () =>
            context?.willEnter ? engine.entering(motion, options) : undefined,
        [context?.willEnter, ...engine.enteringOf(motion, options)]
    )
    // measured in the render that exits, before React mutates the DOM
    const popping = context !== null && !context.present && context.popLayout
    const popStyle = useMemo<CSSProperties | undefined>(() => {
        const { element } = binding
        if (!popping || !element) return undefined
        // an entrance cut short: what it is drawing stays its own to write
        return {
            ...(applyInitial ? initialStyle : undefined),
            ...popStyleOf(element),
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
