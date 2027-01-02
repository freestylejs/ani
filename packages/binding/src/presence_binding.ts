import { type Clock, defaultClock } from '@freestylejs/ani-core'
import {
    createPresence,
    type PresenceHandle,
    type PresenceMotion,
    type PresenceOptions,
} from '@freestylejs/ani-layout'
import { PresencePhaseClock } from './phase_clock'
import { type Affine, type PopReaders, popBox } from './pop_geometry'

/** What `AnimatePresence` tells an element inside. */
export interface PresenceContextValue {
    /** The `AnimatePresence` it is in. */
    readonly owner?: object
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

/** How far apart a frame is measured, in px: far, as rects are rounded. */
const SPAN = 1000

/**
 * Where the browser draws an absolute box that stands beside `node`. What its
 * containing block is, where it starts and how it is scaled, zoomed, turned
 * and scrolled all show in the rects of three points set in it.
 */
function frameOf(node: HTMLElement): Affine {
    const page = node.ownerDocument
    const point = (x: number, y: number, more: string) => {
        const at = page.createElement('ani-point')
        at.style.cssText = `all:initial;position:absolute;left:${x}px;top:${y}px;${more}`
        return at
    }
    const { gridArea, zoom } = getComputedStyle(node)
    // clipped, so that no scrolling container gets longer by it
    const origin = point(
        0,
        0,
        `width:0;height:0;overflow:hidden;visibility:hidden;grid-area:${gridArea};zoom:${zoom}`
    )
    const across = point(SPAN, 0, '')
    const down = point(0, SPAN, '')
    origin.append(across, down)
    origin.slot = node.slot
    // last, where the fewest rules count by it; an inline box of several parts
    // has a frame in each, so there next to the element
    const parent = node.parentElement
    const inline = parent && getComputedStyle(parent).display === 'inline'
    const { style } = node
    const position = style.getPropertyValue('position')
    const priority = style.getPropertyPriority('position')
    if (inline) {
        node.after(origin)
        // whether a block splits the inline box decides which part comes first
        style.setProperty('position', 'absolute', 'important')
    } else node.parentNode?.append(origin)
    const o = origin.getBoundingClientRect()
    const u = across.getBoundingClientRect()
    const v = down.getBoundingClientRect()
    origin.remove()
    if (inline) style.setProperty('position', position, priority)
    return [
        (u.left - o.left) / SPAN,
        (u.top - o.top) / SPAN,
        (v.left - o.left) / SPAN,
        (v.top - o.top) / SPAN,
        o.left,
        o.top,
    ]
}

/**
 * Reads of one moment. WebKit's rect of what its compositor moves is an old
 * one until the animation is set again, its computed style is always the
 * present one, and its time goes on between the two: each is read with the
 * running animations set to the time they had at the first.
 */
function popReaders(): PopReaders<HTMLElement> {
    const times = new Map<Animation, CSSNumberish>()
    const still = (node: HTMLElement): HTMLElement => {
        for (const one of node.getAnimations?.() ?? []) {
            const time = times.get(one) ?? one.currentTime
            if (one.playState !== 'running' || time === null) continue
            times.set(one, time)
            one.currentTime = time
        }
        return node
    }
    return {
        style: (node) => getComputedStyle(still(node)),
        rect: (node) => still(node).getBoundingClientRect(),
        frame: frameOf,
    }
}

/** What enters and leaves by a binding, by its element. */
const bound = /*@__PURE__*/ new WeakMap<Element, PresenceBinding<HTMLElement>>()

/** Whether an element around `element` leaves with it, and takes it along. */
function carried(
    element: HTMLElement,
    { key, owner }: PresenceContextValue
): boolean {
    if (owner === undefined) return false
    for (let at = element.parentElement; at; at = at.parentElement) {
        const around = bound.get(at)?.context
        if (around?.owner === owner && around.key === key) return true
    }
    return false
}

/**
 * The style that lifts an exiting element out of the flow where it is
 * (`popLayout`). One inside another that is lifted with it stays where it is
 * in there.
 */
export function popStyle(element: HTMLElement, context: PresenceContextValue) {
    if (carried(element, context)) return {}
    return {
        position: 'absolute',
        ...popBox(element, popReaders()),
        margin: 0,
        boxSizing: 'border-box',
        pointerEvents: 'none',
    } as const
}

/** The phase an element came in with: the one of now, or the one before an exit. */
export const entranceOf = ({ token, present }: PresenceContextValue): number =>
    present ? token : token - 1

/** One `usePresence`: what its last render said, and the handle of its element. */
export class PresenceBinding<E extends HTMLElement> {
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
        public motion: PresenceMotion,
        public options: PresenceOptions | undefined,
        /** The enter that `token` began finished: the initial style may go. */
        readonly entered: (token: number) => void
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
        this.#handle = createPresence(element, this.motion, {
            ...options,
            clock: this.#phaseClock ?? options?.clock,
        })
        this.#bound = element
        bound.set(element, this as unknown as PresenceBinding<HTMLElement>)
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
        if (this.#bound) bound.delete(this.#bound)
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
                if (live() && this.context?.present) this.entered(context.token)
            })
        }
    }
}
