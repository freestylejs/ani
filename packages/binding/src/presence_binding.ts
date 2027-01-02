import { type Clock, defaultClock } from '@freestylejs/ani-core'
import {
    createPresence,
    type PresenceHandle,
    type PresenceMotion,
    type PresenceOptions,
} from '@freestylejs/ani-layout'
import { PresencePhaseClock } from './phase_clock'
import {
    type Affine,
    borderBox,
    cornerOf,
    type PopReaders,
    popBox,
} from './pop_geometry'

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
 * The frames measured since the last change of the page, by parent and by what
 * of a child chooses its containing block. Many leave at once, and each measure
 * costs the browser a layout.
 */
let frames: Map<ParentNode, Map<string, Affine>> | null = null
const forget = () => {
    frames = null
}

/**
 * Where the browser draws an absolute box that stands for `node`. What its
 * containing block is, where it starts and how it is scaled, zoomed, turned
 * and scrolled all show in the rects of the element itself, set at three
 * places in it. Nothing is added to the page for it: a rule that counts
 * children (`:last-child`) would start its animations anew.
 */
function frameOf(
    node: HTMLElement,
    read: Pick<PopReaders<HTMLElement>, 'style' | 'rect'>
): Affine {
    const parent = node.parentNode
    const { gridArea, zoom } = getComputedStyle(node)
    // an inline box of several parts has a frame in each
    const inline =
        node.parentElement !== null &&
        getComputedStyle(node.parentElement).display === 'inline'
    if (!parent || inline) return measuredFrame(node, read)
    if (!frames) {
        frames = new Map()
        queueMicrotask(forget)
    }
    const key = `${node.slot};${gridArea};${zoom}`
    let of = frames.get(parent)
    if (!of) {
        of = new Map()
        frames.set(parent, of)
    }
    let frame = of.get(key)
    if (!frame) {
        frame = measuredFrame(node, read)
        of.set(key, frame)
    }
    return frame
}

function measuredFrame(
    node: HTMLElement,
    read: Pick<PopReaders<HTMLElement>, 'style' | 'rect'>
): Affine {
    const { style } = node
    const was = style.cssText
    const rect = node.getBoundingClientRect()
    // its own size: one that scrolls stays where it was scrolled to
    const own = borderBox(getComputedStyle(node))
    const width = own.width || rect.width
    const height = own.height || rect.height
    // the way nothing scrolls, so that no container gets longer by it
    const { direction, writingMode } = getComputedStyle(
        node.parentElement ?? node
    )
    const span =
        direction === 'rtl' || writingMode.endsWith('-rl') ? SPAN : -SPAN
    const at = (left: number, top: number) => {
        Object.assign(style, lifted(left, top, width, height), {
            width: `${width}px`,
            height: `${height}px`,
        })
        // a transition of the page would have it on its way there
        placed(node)
        return read.rect(node)
    }
    const o = at(0, 0)
    const u = at(span, 0)
    const v = at(0, -SPAN)
    const turned: Affine = [
        (u.left - o.left) / span,
        (u.top - o.top) / span,
        (o.left - v.left) / SPAN,
        (o.top - v.top) / SPAN,
        0,
        0,
    ]
    const [x, y] = cornerOf(turned, read.style(node), width, height)
    style.cssText = was
    placed(node)
    return [
        turned[0],
        turned[1],
        turned[2],
        turned[3],
        o.left - x,
        o.top - y,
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
    const read = {
        style: (node: HTMLElement) => getComputedStyle(still(node)),
        rect: (node: HTMLElement) => still(node).getBoundingClientRect(),
    }
    return { ...read, frame: (node) => frameOf(node, read) }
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
 * A length as no page writes it. A framework writes again only what changed: a
 * margin of the page that is the same here would be lost once this is gone.
 */
const spelled = (x: number) => `${x.toFixed(4)}px`
const NONE = /*@__PURE__*/ spelled(0)

/** The order of the sides in the `style` of what is lifted. */
const sides = /*@__PURE__*/ new WeakMap<Element, readonly string[]>()

/**
 * The style that lifts an exiting element out of the flow where it is
 * (`popLayout`). One inside another that is lifted with it stays where it is
 * in there. Margins and insets are given by both their names: whichever of them
 * the page has is written again as it comes back, after the other is taken away.
 */
export function popStyle(element: HTMLElement, context: PresenceContextValue) {
    if (carried(element, context)) return {}
    if (!sides.has(element)) sides.set(element, sidesOf(element))
    const { left, top, width, height } = popBox(element, popReaders())
    return lifted(left, top, width, height)
}

/** The style of an element out of the flow, its border box at `left` and `top`. */
function lifted(left: number, top: number, width: number, height: number) {
    const x = spelled(left)
    const y = spelled(top)
    return {
        position: 'absolute',
        inset: `${y} auto auto ${x}`,
        top: y,
        right: 'auto',
        bottom: 'auto',
        left: x,
        width,
        height,
        // those in percent count from another block now
        minWidth: NONE,
        minHeight: NONE,
        maxWidth: 'none',
        maxHeight: 'none',
        margin: NONE,
        marginTop: NONE,
        marginRight: NONE,
        marginBottom: NONE,
        marginLeft: NONE,
        boxSizing: 'border-box',
        pointerEvents: 'none',
    } as const
}

const PLACE =
    /^(?:margin|inset|top|right|bottom|left|(?:min-|max-)?(?:width|height)|position|box-sizing|pointer-events)/

/**
 * An element that was lifted out of the flow, or set back in it, is there at
 * once: a CSS `transition` on `all` would take it there slowly. Those of its
 * color and the like are the page's.
 */
function placed(element: HTMLElement): void {
    for (const one of element.getAnimations?.() ?? [])
        if (PLACE.test((one as Partial<CSSTransition>).transitionProperty ?? ''))
            one.cancel()
}

/** What the element's own `style` says of its margins and insets, in its order. */
function sidesOf({ style }: HTMLElement): string[] {
    return Array.from(style).filter((name) =>
        /^(?:margin|inset|top|right|bottom|left)/.test(name)
    )
}

/**
 * Of a margin and a `margin-inline` the later one counts. What was taken away
 * and written again came last.
 */
function inOrder({ style }: HTMLElement, names: readonly string[]): void {
    for (const name of names) {
        const value = style.getPropertyValue(name)
        const priority = style.getPropertyPriority(name)
        if (!value) continue
        style.removeProperty(name)
        style.setProperty(name, value, priority)
    }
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
    /** Whether the phase lifted the element out of the flow. */
    #lifted = false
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
        // the page changed
        forget()
        const { element } = this
        const lifts =
            !context.present &&
            context.popLayout &&
            element !== null &&
            !carried(element, context)
        if (element && (context.present ? this.#lifted : lifts)) {
            const order = context.present ? sides.get(element) : undefined
            if (order) sides.delete(element)
            const settle = () => {
                if (order) inOrder(element, order)
                placed(element)
            }
            settle()
            // a framework that writes the style after this is done by then
            queueMicrotask(settle)
        }
        this.#lifted = lifts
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
