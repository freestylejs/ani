import {
    type AnimationClockInterface,
    type Clock,
    defaultClock,
} from '@freestylejs/ani-core'
import type { PresenceHandle } from '@freestylejs/ani-layout'
import { PresencePhaseClock } from './phase_clock'
import { type PopReaders, popBox } from './pop_geometry'

/** What `AnimatePresence` tells an element inside. */
export interface PresenceContextValue {
    readonly key: string
    readonly token: number
    readonly present: boolean
    readonly willEnter: boolean
    readonly popLayout: boolean
    readonly custom?: unknown
    /** Registers an exit to wait for, with its element's document if it has one. */
    readonly register: (document?: Document) => number
    readonly unregister: (id: number) => void
    readonly settle: () => void
    readonly reportExit: (id: number, token: number) => void
}

const POP_READERS: PopReaders<HTMLElement> = {
    parent: (node) => node.parentElement,
    style: (node) => getComputedStyle(node),
    rect: (node) => node.getBoundingClientRect(),
    scrollLeft: (node) => node.scrollLeft,
    scrollTop: (node) => node.scrollTop,
    view: (node) => node.ownerDocument.defaultView,
}

/** The style that lifts an exiting element out of the flow where it is (`popLayout`). */
export function popStyle(element: HTMLElement) {
    return {
        position: 'absolute',
        ...popBox(element, POP_READERS),
        margin: 0,
        boxSizing: 'border-box',
        pointerEvents: 'none',
    } as const
}

/** What `usePresence` needs of the engine that moves the element. */
export interface PresenceEngine<M, O, S> {
    create(element: HTMLElement, motion: M, options: O): PresenceHandle
    /** The style of an element that is about to enter, `undefined` where nothing says. */
    entering(motion: M, options: O | undefined): S | undefined
    /** What the entering style is worked out from: it is again when one changes. */
    enteringOf(motion: M, options: O | undefined): readonly [unknown, unknown]
}

export interface AnyPresenceOptions {
    readonly clock?: AnimationClockInterface | undefined
    readonly maxExit?: number | undefined
}

/** One `usePresence`: what its last render said, and the handle of its element. */
export class PresenceBinding<
    M,
    O extends AnyPresenceOptions,
    E extends HTMLElement,
> {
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
        readonly engine: Pick<PresenceEngine<M, O, unknown>, 'create'>,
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
