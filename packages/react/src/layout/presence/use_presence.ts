import {
    type AnimationClockInterface,
    type Clock,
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
import {
    LayoutContext,
    PresenceContext,
    type PresenceContextValue,
} from '../context'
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

/** One `usePresence`: what its last render said, and the handle of its element. */
class Binding<M, O extends AnyPresenceOptions, E extends HTMLElement> {
    context: PresenceContextValue | null = null
    groupClock: Clock | undefined
    /** The attached element, whether it has a handle or not. */
    element: E | null = null
    #handle: PresenceHandle | null = null
    /** The element of `#handle`. */
    #bound: E | null = null
    #phaseClock: PresencePhaseClock | null = null
    #registration: number | null = null
    /** The phase started on `#handle` (`token:present:willEnter`). */
    #started: string | null = null
    /** A detach waiting for the end of the task. */
    #detaching = false

    constructor(
        readonly engine: PresenceEngine<M, O>,
        public motion: M,
        public options: O | undefined,
        /** The enter finished: the initial style may go. */
        readonly entered: () => void
    ) {}

    readonly ref = (element: E | null): void => {
        this.element = element
        if (element) this.attach()
        else this.detach()
    }

    attach(): void {
        const { context, element, options } = this
        if (!context || !element) return
        this.#detaching = false
        if (this.#bound === element) return
        this.#release()
        if (options?.clock === undefined)
            this.#phaseClock = new PresencePhaseClock(
                this.groupClock ?? defaultClock
            )
        this.#handle = this.engine.create(element, this.motion, {
            ...options,
            clock: this.#phaseClock ?? options?.clock,
        } as O)
        this.#bound = element
        this.#registration = context.register(element.ownerDocument)
        this.start()
    }

    // StrictMode replays the refs and effects of mounted and moved fibers
    // (K17): a detach waits until the end of the task, and a re-attach of the
    // same element in that task keeps the handle, its running enter or exit,
    // its registration and its holds.
    readonly detach = (): void => {
        if (!this.#handle || this.#detaching) return
        this.#detaching = true
        queueMicrotask(() => {
            if (!this.#detaching) return
            this.#detaching = false
            this.#release()
        })
    }

    #release(): void {
        this.#handle?.dispose()
        this.#handle = null
        this.#bound = null
        this.#phaseClock = null
        this.#started = null
        if (this.#registration === null) return
        this.context?.unregister(this.#registration)
        this.#registration = null
    }

    /** Enters or leaves as the commit says, once per handle and phase. */
    start(): void {
        const { context } = this
        const handle = this.#handle
        if (!context || !handle) return
        const phase = `${context.token}:${context.present}:${context.willEnter}`
        if (this.#started === phase) return
        this.#started = phase
        if (this.#phaseClock)
            this.#phaseClock.current = this.groupClock ?? defaultClock
        const live = () => this.#handle === handle && this.#started === phase
        if (!context.present) {
            void handle.exit().then((result) => {
                if (!live() || this.#registration === null) return
                if (result === 'exited' || result === 'timeout')
                    context.reportExit(this.#registration, context.token)
            })
        } else if (context.willEnter) {
            // Keep the initial style until the enter has finished: React
            // would otherwise clear values the enter is writing.
            void handle.enter().then(() => {
                if (live() && this.context?.present) this.entered()
            })
        }
    }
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
    engine: PresenceEngine<M, O>,
    motion: M,
    options: O | undefined
): UsePresenceResult<E> {
    resolveMaxExit(options?.maxExit, 'usePresence')
    const context = useContext(PresenceContext)
    const groupClock = useContext(LayoutContext)?.presenceClock
    const [applyInitial, setApplyInitial] = useState(true)
    const [binding] = useState(
        () =>
            new Binding<M, O, E>(engine, motion, options, () =>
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
        return {
            position: 'absolute',
            ...popBox(element, POP_READERS),
            margin: 0,
            boxSizing: 'border-box',
            pointerEvents: 'none',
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
