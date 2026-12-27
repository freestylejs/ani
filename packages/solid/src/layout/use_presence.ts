import {
    PresenceBinding,
    type PresenceContextValue,
    popStyle as popStyleOf,
} from '@freestylejs/ani-binding'
import { noteOwnedWrite } from '@freestylejs/ani-core/adapter'
import { enteringStyle, resolveMaxExit } from '@freestylejs/ani-layout/adapter'
import {
    createPresence,
    type PresenceMotion,
    type PresenceOptions,
} from '@freestylejs/ani-layout/next'
import type { JSX } from '@solidjs/web'
import {
    createEffect,
    createMemo,
    createSignal,
    untrack,
    useContext,
} from 'solid-js'
import { toCssNames } from '../css'
import { DEV } from '../env'
import { read, type Said, useElement } from '../reading'
import { LayoutContext, PresenceContext } from './context'

export interface UsePresenceResult<E extends HTMLElement> {
    readonly ref: (element: E | null) => void
    /** Nothing at rest: read it where the element is made. */
    readonly style: JSX.CSSProperties
    readonly isPresent: boolean
    /** Custom value passed through AnimatePresence. */
    readonly custom: unknown
}

const ENGINE = { create: createPresence }

/** What Solid is given for no style: `undefined` would take away what others wrote. */
const NOTHING: JSX.CSSProperties = /*@__PURE__*/ Object.freeze({})

/** Numbers of `popStyle` are pixels. */
function popStyle(element: HTMLElement): JSX.CSSProperties {
    const style: Record<string, string> = {}
    for (const [key, value] of Object.entries(popStyleOf(element)))
        style[key] = typeof value === 'number' ? `${value}px` : value
    return toCssNames(style)
}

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
export function usePresence<G = any, E extends HTMLElement = HTMLElement>(
    motion: Said<PresenceMotion<G>>,
    options: Said<PresenceOptions<G>> = {}
): UsePresenceResult<E> {
    const context = useContext(PresenceContext)
    const group = useContext(LayoutContext)
    const motionNow = () => untrack(() => read(motion)) as PresenceMotion
    const optionsNow = () => untrack(() => read(options)) as PresenceOptions
    const said = optionsNow()
    resolveMaxExit(said.maxExit, 'usePresence')

    /** Once it is in, the page's own styles are what it has. */
    const [entering, enter] = createSignal(true, { ownedWrite: true })
    const binding = new PresenceBinding<PresenceMotion, PresenceOptions, E>(
        ENGINE,
        motionNow(),
        said,
        () => enter(false)
    )
    const hear = (now: PresenceContextValue | null): void => {
        binding.context = now
        binding.groupClock = group ? untrack(group).presenceClock : undefined
    }
    hear(context ? untrack(context) : null)

    const ref = useElement<E>((element) => {
        binding.motion = motionNow()
        binding.options = optionsNow()
        binding.ref(element)
        return () => binding.ref(null)
    })
    if (context)
        createEffect(context, (now) => {
            hear(now)
            binding.start()
        })

    const willEnter = createMemo(() => context?.().willEnter === true)
    const entrance = createMemo(() =>
        willEnter()
            ? toCssNames(enteringStyle(motionNow(), optionsNow()))
            : NOTHING
    )
    // measured before the page changes, as the element is about to leave it
    const pop = createMemo((): JSX.CSSProperties | null => {
        const now = context?.()
        const { element } = binding
        return now && !now.present && now.popLayout && element
            ? popStyle(element)
            : null
    })
    const style = createMemo(() => pop() ?? (entering() ? entrance() : NOTHING))
    if (DEV) noteStyle(binding, style)

    return {
        ref,
        get style() {
            return style()
        },
        get isPresent() {
            return context?.().present ?? true
        },
        get custom() {
            return context?.().custom
        },
    }
}

/**
 * The style is presence's own output, written by Solid: in development its
 * changed keys are noted in Ani's write ledger right after the page has them
 * (layout's owned-write check, §7.6).
 */
function noteStyle(
    binding: { readonly element: HTMLElement | null },
    style: () => JSX.CSSProperties
): void {
    createEffect(style, (now, before) => {
        const { element } = binding
        if (element)
            for (const key of Object.keys({ ...before, ...now }))
                noteOwnedWrite(element, key)
    })
}
