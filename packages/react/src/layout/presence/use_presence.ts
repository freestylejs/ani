import {
    type AnimationClockInterface,
    defaultClock,
    type GroupableRecord,
} from '@freestylejs/ani-core'
import { createStyleSheet, noteOwnedWrite } from '@freestylejs/ani-core/adapter'
import {
    createPresence,
    type PresenceHandle,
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
import { hasDOM, LayoutContext, PresenceContext } from '../context'
import { DEV } from '../env'
import { PresencePhaseClock } from './phase_clock'
import { type PopReaders, popBox } from './pop_geometry'

const POP_READERS: PopReaders<HTMLElement> = {
    parent: (node) => node.parentElement,
    style: (node) => getComputedStyle(node),
    rect: (node) => node.getBoundingClientRect(),
    scrollLeft: (node) => node.scrollLeft,
    scrollTop: (node) => node.scrollTop,
    view: (node) => node.ownerDocument.defaultView,
}

export interface UsePresenceResult<E extends HTMLElement> {
    ref: RefCallback<E>
    style: CSSProperties | undefined
    isPresent: boolean
    /** Custom value passed through AnimatePresence. */
    custom: unknown
}

/** What {@link usePresenceOf} needs of the engine that moves the element. */
export interface PresenceEngine<M, O> {
    create(element: HTMLElement, motion: M, options: O): PresenceHandle
    /** The style of an element that is about to enter, `undefined` where nothing says. */
    entering(motion: M, options: O | undefined): CSSProperties | undefined
    /** What the entering style is worked out from: it is again when one changes. */
    enteringOf(motion: M, options: O | undefined): readonly [unknown, unknown]
}

interface AnyPresenceOptions {
    readonly clock?: AnimationClockInterface | undefined
    readonly maxExit?: number | undefined
}

const ENGINE: PresenceEngine<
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
    engine: PresenceEngine<M, O>,
    motion: M,
    options: O | undefined
): UsePresenceResult<E> {
    resolveMaxExit(options?.maxExit, 'usePresence')
    const context = useContext(PresenceContext)
    const contextRef = useRef(context)
    contextRef.current = context
    const groupClock = useContext(LayoutContext)?.presenceClock
    const groupClockRef = useRef(groupClock)
    groupClockRef.current = groupClock
    const motionRef = useRef(motion)
    motionRef.current = motion
    const optionsRef = useRef(options)
    optionsRef.current = options
    const elementRef = useRef<E | null>(null)
    const binding = useRef<{
        element: E
        phaseClock: PresencePhaseClock | null
        handle: PresenceHandle
    } | null>(null)
    const registration = useRef<number | null>(null)
    const bindingGeneration = useRef(0)
    /** The phase started on `handle` (`attachment:token:present:willEnter`). */
    const started = useRef<string | null>(null)
    /** A detach waiting for the end of the task. */
    const detaching = useRef(false)
    const [applyInitial, setApplyInitial] = useState(true)

    const release = useMemo(
        () => () => {
            binding.current?.handle.dispose()
            binding.current = null
            started.current = null
            const current = contextRef.current
            if (registration.current !== null) {
                current?.unregister(registration.current)
                registration.current = null
            }
        },
        []
    )

    // StrictMode replays the refs and effects of mounted and moved fibers
    // (K17): a detach waits until the end of the task, and a re-attach of the
    // same element in that task keeps the handle, its running enter or exit,
    // its registration and its holds.
    const detach = useMemo(
        () => () => {
            if (!binding.current || detaching.current) return
            detaching.current = true
            queueMicrotask(() => {
                if (!detaching.current) return
                detaching.current = false
                release()
            })
        },
        [release]
    )

    const startPhase = useMemo(
        () => () => {
            const current = contextRef.current
            const bound = binding.current
            if (!current || !bound) return
            const phase = `${bindingGeneration.current}:${current.token}:${current.present}:${current.willEnter}`
            // A new attachment gets the current phase even when the context
            // tuple did not change; the same handle/phase is still deduped.
            if (started.current === phase) return
            started.current = phase
            if (bound.phaseClock)
                bound.phaseClock.current = groupClockRef.current ?? defaultClock
            const active = bound.handle
            const live = () =>
                binding.current?.handle === active && started.current === phase
            if (!current.present) {
                void active.exit().then((result) => {
                    if (!live()) return
                    if (result === 'exited' || result === 'timeout') {
                        const id = registration.current
                        if (id !== null) current.reportExit(id, current.token)
                    }
                })
            } else if (current.willEnter) {
                // Keep the initial style until the enter has finished: React
                // would otherwise clear values the enter is writing.
                void active.enter().then(() => {
                    if (live() && contextRef.current?.present) {
                        setApplyInitial(false)
                    }
                })
            }
        },
        []
    )

    const attach = useMemo(
        () => (element: E) => {
            const current = contextRef.current
            if (!current) return
            detaching.current = false
            if (binding.current?.element === element) return
            release()
            const options = optionsRef.current
            const phaseClock =
                options?.clock === undefined
                    ? new PresencePhaseClock(
                          groupClockRef.current ?? defaultClock
                      )
                    : null
            const clock = phaseClock ?? options?.clock ?? defaultClock
            binding.current = {
                element,
                phaseClock,
                handle: engine.create(element, motionRef.current, {
                    ...options,
                    clock,
                } as O),
            }
            registration.current = current.register(element.ownerDocument)
            bindingGeneration.current += 1
            startPhase()
        },
        [engine, release, startPhase]
    )

    const ref = useMemo<RefCallback<E>>(
        () => (element) => {
            if (!element) {
                elementRef.current = null
                detach()
                return
            }
            elementRef.current = element
            attach(element)
        },
        [attach, detach]
    )

    useIsoLayoutEffect(() => {
        if (!contextRef.current) return
        if (elementRef.current) attach(elementRef.current)
        return detach
    }, [attach, detach])

    useIsoLayoutEffect(() => {
        startPhase()
    }, [startPhase, context?.present, context?.willEnter, context?.token])

    const initialStyle = useMemo(
        () =>
            context?.willEnter ? engine.entering(motion, options) : undefined,
        [context?.willEnter, ...engine.enteringOf(motion, options)]
    )
    // measured in the render that exits, before React mutates the DOM
    const popping = context !== null && !context.present && context.popLayout
    const popStyle = useMemo<CSSProperties | undefined>(() => {
        const element = elementRef.current
        if (!popping || !element || !hasDOM()) return undefined
        return {
            position: 'absolute',
            ...popBox(element, POP_READERS),
            margin: 0,
            boxSizing: 'border-box',
            pointerEvents: 'none',
        }
    }, [popping, context?.token])

    const style = popStyle ?? (applyInitial ? initialStyle : undefined)
    // The returned style is presence's own output, written through React's
    // `style` prop: in development its changed keys are noted in Ani's write
    // ledger right after the commit (layout's owned-write check, §7.6).
    const renderedStyle = useRef<CSSProperties | undefined>(undefined)
    useIsoLayoutEffect(() => {
        const previous = renderedStyle.current
        renderedStyle.current = style
        if (!DEV || previous === style) return
        const element = elementRef.current
        if (!element) return
        for (const key of new Set([
            ...Object.keys(previous ?? {}),
            ...Object.keys(style ?? {}),
        ])) {
            noteOwnedWrite(element, key)
        }
    })

    return {
        ref,
        style,
        isPresent: context?.present ?? true,
        custom: context?.custom,
    }
}
