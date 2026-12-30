import {
    entranceOf,
    PresenceBinding,
    type PresenceContextValue,
    popStyle as popStyleOf,
} from '@freestylejs/ani-binding'
import type { Style } from '@freestylejs/ani-core'
import {
    type Drawable,
    noteOwnedWrite,
    sheetOf,
} from '@freestylejs/ani-core/adapter'
import type {
    PresenceMotion,
    PresenceOptions,
    PresenceRender,
} from '@freestylejs/ani-layout'
import { enteringStyle, resolveMaxExit } from '@freestylejs/ani-layout/adapter'
import type { JSX } from '@solidjs/web'
import { createEffect, createSignal, untrack, useContext } from 'solid-js'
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

/** What Solid is given for no style: `undefined` would take away what others wrote. */
const NOTHING: JSX.CSSProperties = /*@__PURE__*/ Object.freeze({})

/** What was said, as it is now. In development a copy, so what is read of it later is read here. */
const given = <T extends object>(said: Said<T>): T =>
    untrack(() =>
        DEV || typeof said === 'function' ? read(said) : (said as T)
    )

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
    motion: Said<PresenceMotion<G>>,
    options: Said<PresenceOptions<G> & PresenceRender<G, R>>
): UsePresenceResult<E>
/** Without a `render` each key is the style of its name, so each has to be one. */
export function usePresence<G = any, E extends HTMLElement = HTMLElement>(
    motion: Said<PresenceMotion<G> & Drawable<G, unknown>>,
    options?: Said<PresenceOptions<G>>
): UsePresenceResult<E>
export function usePresence<E extends HTMLElement>(
    motion: Said<PresenceMotion>,
    options: Said<PresenceOptions> = {}
): UsePresenceResult<E> {
    const context = useContext(PresenceContext)
    const group = useContext(LayoutContext)
    const motionNow = () => given(motion)
    const optionsNow = () => given(options)
    const said = optionsNow()
    resolveMaxExit(said.maxExit, 'usePresence')

    /** The entrance that is over: the page's own styles are what it has then. */
    const [entered, enter] = createSignal<number | null>(null, {
        ownedWrite: true,
    })
    const binding = new PresenceBinding<E>(motionNow(), said, (token) =>
        enter(token)
    )
    const hear = (now: PresenceContextValue | null): void => {
        binding.context = now
        binding.groupClock = group ? untrack(group).presenceClock : undefined
    }
    hear(context ? untrack(context) : null)

    const ref = useElement<E, PresenceContextValue | null>(
        (element) => {
            binding.motion = motionNow()
            binding.options = optionsNow()
            binding.ref(element)
            return () => binding.ref(null)
        },
        () => context?.() ?? null,
        (now) => {
            if (now === null) return
            hear(now)
            binding.start()
        }
    )

    let entrance: { readonly token: number; readonly style: JSX.CSSProperties }
    /** What the element of an exit took with it. */
    let popped: { readonly token: number; readonly style: JSX.CSSProperties }
    const style = (): JSX.CSSProperties => {
        const now = context?.()
        if (now === undefined) return NOTHING
        const entering = entered() !== entranceOf(now)
        const { element } = binding
        if (!now.present && now.popLayout && element) {
            // measured before the page changes, as the element is about to leave it
            if (popped?.token !== now.token)
                popped = {
                    token: now.token,
                    // an entrance cut short: what it is drawing stays its own to write
                    style: {
                        ...(entering ? entrance?.style : undefined),
                        ...toCssNames(sheetOf(popStyleOf(element, now))),
                    },
                }
            return popped.style
        }
        if (!now.willEnter || !entering) return NOTHING
        if (entrance?.token !== now.token)
            entrance = {
                token: now.token,
                style: toCssNames(enteringStyle(motionNow(), optionsNow())),
            }
        return entrance.style
    }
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
